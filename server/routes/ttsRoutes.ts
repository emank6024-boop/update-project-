import { Router, Request, Response } from 'express';
import { Modality } from '@google/genai';
import {
  getTtsGemini,
  callGeminiWithTimeout,
  isQuotaExhaustedError,
  isAuthOrKeyError,
  classifyGeminiError,
  buildEmptyResponseError,
  extractGeminiResponseMetadata,
  logGeminiDiagnostic,
  deduplicateRequest,
} from '../geminiService.js';
import { getGeminiApiKey, getGeminiKeySource } from '../env.js';
import { resolveEffectiveLanguage } from '../languageDirectives.js';

export const ttsRouter = Router();

// Helper: Convert 16-bit linear PCM buffer to standard WAV format (only used if buffer is raw headerless PCM)
export function pcmToWav(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  // Check if buffer already has a RIFF WAVE header (e.g. from gemini-3.8-flash-tts)
  if (
    pcmBuffer.length > 44 &&
    pcmBuffer.toString('ascii', 0, 4) === 'RIFF' &&
    pcmBuffer.toString('ascii', 8, 12) === 'WAVE'
  ) {
    return pcmBuffer;
  }

  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // Linear PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

// Clean markdown, LaTeX math delimiters, and decorative symbols while preserving all Urdu & regional script letters
export function cleanTextForNaturalSpeech(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/gm, ' ')
    .replace(/\|/g, '، ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/[📘💡✅📝📌📊🌍🔎⚠️🎯🏛️🌾⚖️🩺📚🧠🔬💻🔢⚛️🧪🧬📖🖋️🌙🔊🎤]/gu, '')
    .replace(/\n{2,}/g, '۔ ')
    .replace(/\n/g, '، ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// High-speed in-memory cache for synthesized audio
const ttsAudioCache = new Map<
  string,
  { audioBase64: string; mimeType: string; timestamp: number }
>();

// Prioritize fast, active Gemini 3.8 TTS models
const TTS_CANDIDATE_MODELS = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
];

let preferredTtsModel: string | null = 'gemini-3.8-flash-lite-tts';

function getOrderedTtsModels(): string[] {
  if (!preferredTtsModel) return TTS_CANDIDATE_MODELS;
  return [
    preferredTtsModel,
    ...TTS_CANDIDATE_MODELS.filter((m) => m !== preferredTtsModel),
  ];
}

// PakLingo AI Text-to-Speech Engine Status & Voices
ttsRouter.get('/api/tts/status', (_req: Request, res: Response) => {
  const hasKey = Boolean(getGeminiApiKey());
  res.json({
    geminiTTSAvailable: hasKey,
    hasGeminiKey: hasKey,
    keySource: getGeminiKeySource(),
    voices: [
      { id: 'Kore', name: 'Kore (Natural & Clear - Recommended)', gender: 'Female' },
      { id: 'Zephyr', name: 'Zephyr (Warm & Expressive)', gender: 'Female' },
      { id: 'Puck', name: 'Puck (Friendly & Engaging)', gender: 'Male' },
      { id: 'Fenrir', name: 'Fenrir (Deep & Professional)', gender: 'Male' },
      { id: 'Charon', name: 'Charon (Calm & Informative)', gender: 'Male' },
    ],
  });
});

// PakLingo AI Multilingual Text-to-Speech Generation Endpoint
ttsRouter.post('/api/tts', async (req: Request, res: Response) => {
  const { text, language = 'ur', voice = 'Kore' } = req.body;
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required for TTS synthesis.' });
  }

  const cleanedText = cleanTextForNaturalSpeech(text);
  if (!cleanedText) {
    return res.status(400).json({ error: 'No speakable text found.' });
  }

  const effectiveLang = resolveEffectiveLanguage(cleanedText, language);

  // Keep each TTS request concise for low-latency response; client chunks longer text automatically
  const safeText = cleanedText.slice(0, 800);

  const validVoices = ['Kore', 'Zephyr', 'Puck', 'Fenrir', 'Charon'];
  const chosenVoice = validVoices.includes(voice) ? voice : 'Kore';

  const cacheKey = `${effectiveLang}_${chosenVoice}_${safeText}`;
  const cached = ttsAudioCache.get(cacheKey);
  if (cached) {
    return res.json({
      success: true,
      audioBase64: cached.audioBase64,
      mimeType: cached.mimeType,
      provider: 'gemini-tts-cached',
      language: effectiveLang,
      voice: chosenVoice,
    });
  }

  const ai = getTtsGemini();
  if (!ai) {
    return res.status(503).json({
      success: false,
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini TTS is not configured on the server. Using browser speech synthesis.',
      fallbackToBrowser: true,
    });
  }

  try {
    const result = await deduplicateRequest(`tts_${cacheKey}`, async () => {
      let lastError: any = null;
      const models = getOrderedTtsModels();

      for (const modelName of models) {
        try {
          logGeminiDiagnostic('tts_request_started', {
            model: modelName,
            language: effectiveLang,
            voice: chosenVoice,
            textLength: safeText.length,
          });
          const response = await callGeminiWithTimeout(
            (signal) =>
              ai.models.generateContent({
                model: modelName,
                contents: [{ parts: [{ text: safeText }] }],
                config: {
                  responseModalities: [Modality.AUDIO],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: chosenVoice },
                    },
                  },
                  abortSignal: signal,
                },
              }),
            16000
          );

          const parts = response?.candidates?.[0]?.content?.parts || [];
          const audioPart = parts.find((p: any) => p?.inlineData?.data);
          const inlineData = audioPart?.inlineData;
          if (inlineData?.data) {
            preferredTtsModel = modelName;
            const rawBuffer = Buffer.from(inlineData.data, 'base64');
            // Avoid double WAV headers: pcmToWav checks if RIFF header is already present
            const wavBuffer = pcmToWav(rawBuffer, 24000, 1, 16);
            const audioBase64 = wavBuffer.toString('base64');
            const mimeType = 'audio/wav';

            logGeminiDiagnostic('tts_response_received', {
              model: modelName,
              candidateCount: response?.candidates?.length || 1,
              audioBytes: wavBuffer.length,
              status: 'ok',
            });

            if (ttsAudioCache.size > 400) {
              const oldestKey = ttsAudioCache.keys().next().value;
              if (oldestKey) ttsAudioCache.delete(oldestKey);
            }
            ttsAudioCache.set(cacheKey, { audioBase64, mimeType, timestamp: Date.now() });

            return {
              audioBase64,
              mimeType,
              provider: 'gemini-tts',
            };
          }

          const meta = extractGeminiResponseMetadata(response);
          logGeminiDiagnostic('tts_response_empty', {
            model: modelName,
            candidateCount: meta.candidateCount,
            finishReason: meta.finishReason || 'none',
            promptBlockReason: meta.promptBlockReason || 'none',
          });
          lastError = buildEmptyResponseError(meta, 'Cloud TTS', modelName);
          if (lastError.code === 'SAFETY_FILTERED') {
            throw lastError;
          }
        } catch (err: any) {
          lastError = err;
          if (isAuthOrKeyError(err) || err?.code === 'SAFETY_FILTERED') {
            throw err;
          }
        }
      }

      throw lastError || buildEmptyResponseError({ candidateCount: 0 }, 'Cloud TTS', models[0] || 'gemini-3.8-flash-lite-tts');
    });

    return res.json({
      success: true,
      audioBase64: result.audioBase64,
      mimeType: result.mimeType,
      provider: result.provider,
      language: effectiveLang,
      voice: chosenVoice,
    });
  } catch (lastError: any) {
    console.error('Gemini TTS error across candidate models:', lastError?.message || lastError);
    const classified = classifyGeminiError(lastError, 'Cloud TTS');
    return res.status(classified.status).json({
      success: false,
      error: classified.code,
      code: classified.code,
      message: classified.message,
      fallbackToBrowser: true,
    });
  }
});
