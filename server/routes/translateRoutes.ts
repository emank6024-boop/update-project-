import { Router, Request, Response } from 'express';
import {
  getGemini,
  callWithCandidateModels,
  getFastModelConfig,
  ServerLRUCache,
  deduplicateRequest,
} from '../geminiService.js';
import { getLanguageName } from '../languageDirectives.js';

export const translateRouter = Router();

const serverTranslationCache = new ServerLRUCache<any>(500, 24 * 60 * 60 * 1000);

// Live Translator endpoint
translateRouter.post('/api/translate', async (req: Request, res: Response) => {
  const { text, sourceLang = 'en', targetLang = 'ur' } = req.body;
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required.' });
  }

  const trimmed = text.trim();
  const isAuto = !sourceLang || sourceLang === 'auto';

  // Short-circuit if explicit source and target language are identical
  if (!isAuto && sourceLang === targetLang) {
    return res.json({
      translatedText: trimmed,
      phoneticText: trimmed,
      detectedSourceLang: sourceLang,
    });
  }

  const cacheKey = `${sourceLang}_${targetLang}_${trimmed.toLowerCase()}`;
  const cached = serverTranslationCache.get(cacheKey);
  if (cached) {
    res.setHeader('X-Cache-Status', 'HIT');
    return res.json(cached);
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({ error: 'AI_UNAVAILABLE', message: 'Gemini API not configured.' });
  }

  const sLang = isAuto
    ? 'Auto-detect source language (identify whether English, Urdu, Roman Urdu, Punjabi, Sindhi, Pashto, Balochi, Saraiki, Hindko, Kashmiri, Brahui, or another language)'
    : getLanguageName(sourceLang);
  const tLang = getLanguageName(targetLang);

  const prompt = `You are the PakLingo Multilingual Translation Engine for Pakistan.
Translate the following text accurately, preserving nuance and natural cultural idiom.
Source Language: ${sLang}
Target Language: ${tLang}
Input text: "${trimmed}"

Respond in valid JSON format only:
{
  "detectedSourceLang": "Short human-readable name of detected source language (e.g. Urdu, English, Punjabi)",
  "translatedText": "Exact translation in the target script/language",
  "phoneticText": "Romanized pronunciation / phonetic transliteration in Latin letters"
}`;

  try {
    const translationResult = await deduplicateRequest(`trans_${cacheKey}`, async () => {
      const response = await callWithCandidateModels(
        'Live Translate',
        (modelName) =>
          ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, {
              responseMimeType: 'application/json',
              temperature: 0.15,
            }),
          }),
        14000
      );

      const rawText = response.text || '{}';
      let parsed: any = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const match = rawText.match(/\{[\s\S]*\}/);
        if (match) parsed = JSON.parse(match[0]);
      }

      if (parsed.translatedText) {
        return {
          detectedSourceLang: parsed.detectedSourceLang || (isAuto ? 'Auto-detected' : getLanguageName(sourceLang)),
          translatedText: parsed.translatedText,
          phoneticText: parsed.phoneticText || parsed.translatedText,
        };
      }
      throw new Error('Empty translation response');
    });

    serverTranslationCache.set(cacheKey, translationResult);
    return res.json(translationResult);
  } catch (err: any) {
    console.error('Translation Error:', err?.message || err);
    return res.status(503).json({ error: 'Translation could not be completed.' });
  }
});
