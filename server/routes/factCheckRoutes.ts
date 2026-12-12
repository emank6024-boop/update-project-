import { Router, Request, Response } from 'express';
import {
  getGemini,
  callWithCandidateModels,
  getOrderedCandidateModels,
  getFastModelConfig,
  callGeminiWithTimeout,
  CANDIDATE_GEMINI_MODELS,
  isQuotaExhaustedError,
  isAuthOrKeyError,
  extractGeminiResponseMetadata,
  safeParseJsonResponse,
  sendGeminiError,
} from '../geminiService.js';
import { getGlobalLanguageDirective } from '../languageDirectives.js';
import { ALLOWED_IMAGE_MIMES, validateBase64Payload } from '../utils/fileValidation.js';

export const factCheckRouter = Router();

factCheckRouter.post('/api/fact-check', async (req: Request, res: Response) => {
  const { text, claim, url, imageBase64, mimeType, language = 'en' } = req.body || {};
  const inputClaim = (claim || text || '').trim();
  if (!inputClaim && !url && !imageBase64) {
    return res.status(400).json({ error: 'Please provide a claim, message text, link, or image to verify.' });
  }

  let validatedImage: { cleanBase64: string; mimeType: string } | null = null;
  if (imageBase64) {
    const check = validateBase64Payload(imageBase64, mimeType || 'image/jpeg', ALLOWED_IMAGE_MIMES);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    validatedImage = { cleanBase64: check.cleanBase64, mimeType: check.mimeType };
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({ error: 'AI_UNAVAILABLE', message: 'Fact-checking requires GEMINI_API_KEY.' });
  }

  const systemInstruction = `You are a Senior Fact-Checking & Misinformation Analyst for Pakistan.
Evaluate viral messages, claims, WhatsApp forwards, public holiday rumours, banking notices, and scheme circulars rigorously.
NEVER fabricate facts, official press releases, or verification confidence scores. If live verification cannot confirm a claim, label it UNSUBSTANTIATED_RUMOR and explain what could not be confirmed.

${getGlobalLanguageDirective(language)}`;

  try {
    // Pass 1: Attempt Google Search grounding (text/URL claims) to gather live web sources
    const sources: Array<{ title: string; uri: string; domain?: string }> = [];
    let groundedNotes = '';

    if (!validatedImage) {
      for (const modelName of CANDIDATE_GEMINI_MODELS) {
        try {
          const searchResp = await callGeminiWithTimeout(
            (signal) =>
              ai.models.generateContent({
                model: modelName,
                contents: `Verify this claim or URL using authoritative Pakistani sources (gov.pk, nadra.gov.pk, sbp.org.pk, bisp.gov.pk, pta.gov.pk, reputable news):
Claim: "${inputClaim}"
URL: "${url || 'None'}"
Summarize verified facts and cite official statuses.`,
                config: getFastModelConfig(modelName, {
                  tools: [{ googleSearch: {} }],
                  abortSignal: signal,
                }),
              }),
            16000
          );

          const candidate = searchResp?.candidates?.[0];
          groundedNotes = extractGeminiResponseMetadata(searchResp).text;
          const chunks = (candidate?.groundingMetadata as any)?.groundingChunks || [];
          const seen = new Set<string>();
          for (const ch of chunks) {
            const uri = ch?.web?.uri;
            if (uri && !seen.has(uri)) {
              seen.add(uri);
              let domain = '';
              try {
                domain = new URL(uri).hostname.replace(/^www\./, '');
              } catch {}
              sources.push({
                title: ch?.web?.title || domain || 'Web Source',
                uri,
                domain,
              });
            }
          }
          if (groundedNotes) break;
        } catch (err: any) {
          if (isAuthOrKeyError(err)) throw err;
          if (isQuotaExhaustedError(err)) break;
        }
      }
    }

    // Pass 2: Structured JSON verdict synthesis
    const jsonInstruction = `${systemInstruction}

OUTPUT FORMAT (Respond with valid JSON only):
{
  "verdict": "VERIFIED_TRUE" | "MISLEADING_MANIPULATED" | "FALSE_HOAX" | "UNSUBSTANTIATED_RUMOR" | "MALICIOUS_PHISHING",
  "verdictTitle": "Short punchy badge in the target language",
  "confidence": 0-100,
  "summary": "Clear 2-3 sentence verdict.",
  "evidence": ["Key factual finding 1", "Key factual finding 2"],
  "redFlags": ["Specific red flags or indicators observed"],
  "verificationAdvice": "Actionable steps for the user to verify directly.",
  "officialSource": "Relevant official authority/portal"
}`;

    const analysisContents: any = validatedImage
      ? [
          {
            inlineData: {
              mimeType: validatedImage.mimeType,
              data: validatedImage.cleanBase64,
            },
          },
          {
            text: `Inspect this circular/screenshot for authenticity. Claim/Context: "${inputClaim}". URL: "${url || 'None'}"`,
          },
        ]
      : `Evaluate this viral message/claim:\nClaim/Text: "${inputClaim}"\nURL: "${url || 'None'}"${groundedNotes ? `\n\nLive Web Grounding Notes:\n${groundedNotes}` : ''}`;

    let usedModel = getOrderedCandidateModels()[0] || CANDIDATE_GEMINI_MODELS[0];
    const response = await callWithCandidateModels(
      'Fact Check',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: analysisContents,
          config: getFastModelConfig(modelName, {
            systemInstruction: jsonInstruction,
            responseMimeType: 'application/json',
            abortSignal: signal,
          }),
        });
      },
      24000
    );

    const parsed = safeParseJsonResponse<any>(response, 'Fact Check Verification', usedModel);
    const rawConf = typeof parsed.confidence === 'number' ? parsed.confidence : 70;
    const isTrue = parsed.verdict === 'VERIFIED_TRUE';
    const credibilityScore =
      typeof parsed.credibilityScore === 'number'
        ? parsed.credibilityScore
        : isTrue
          ? rawConf
          : Math.max(10, 100 - rawConf);

    const fullExplanation = [
      parsed.summary,
      Array.isArray(parsed.evidence) && parsed.evidence.length > 0
        ? `\n\nKey Findings:\n• ${parsed.evidence.join('\n• ')}`
        : '',
      parsed.verificationAdvice ? `\n\nRecommended Action: ${parsed.verificationAdvice}` : '',
    ]
      .filter(Boolean)
      .join('');

    return res.json({
      ...parsed,
      sources,
      explanation: fullExplanation || parsed.summary || '',
      analysis: fullExplanation || parsed.summary || '',
      credibilityScore,
      confidenceScore: rawConf,
      confidence: rawConf,
      recommendedAction:
        parsed.recommendedAction ||
        parsed.verificationAdvice ||
        'Verify with official authorities before sharing.',
      verificationAdvice:
        parsed.verificationAdvice ||
        parsed.recommendedAction ||
        'Verify with official authorities before sharing.',
    });
  } catch (err: any) {
    console.error('Fact Check Error:', err?.message || err);
    return sendGeminiError(res, err, 'Fact Check Verification');
  }
});
