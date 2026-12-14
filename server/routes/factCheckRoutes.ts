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
  ServerLRUCache,
  deduplicateRequest,
} from '../geminiService.js';
import { getGlobalLanguageDirective } from '../languageDirectives.js';
import { ALLOWED_IMAGE_MIMES, validateBase64Payload } from '../utils/fileValidation.js';

export const factCheckRouter = Router();

const factCheckCache = new ServerLRUCache<any>(250, 60 * 60 * 1000);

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

  const cacheKey = !validatedImage
    ? `fc_${language}_${(url || '').trim().toLowerCase()}_${inputClaim.toLowerCase().slice(0, 300)}`
    : null;
  if (cacheKey) {
    const cached = factCheckCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Cache-Status', 'HIT');
      return res.json({ ...cached, cached: true });
    }
  }

  const systemInstruction = `You are a Senior Fact-Checking & Misinformation Analyst for Pakistan.
Evaluate viral messages, claims, WhatsApp forwards, public holiday rumours, banking notices, and scheme circulars rigorously.
NEVER fabricate facts, official press releases, or verification confidence scores. If live verification cannot confirm a claim, label it UNSUBSTANTIATED_RUMOR and explain what could not be confirmed.

${getGlobalLanguageDirective(language)}`;

  const runFactCheck = async () => {
    // Pass 1: Fast Google Search grounding on top model only (9s budget)
    const sources: Array<{ title: string; uri: string; domain?: string }> = [];
    let groundedNotes = '';

    if (!validatedImage) {
      const topModel = getOrderedCandidateModels()[0] || CANDIDATE_GEMINI_MODELS[0];
      try {
        const searchResp = await callGeminiWithTimeout(
          (signal) =>
            ai.models.generateContent({
              model: topModel,
              contents: `Verify this claim or URL using authoritative Pakistani sources (gov.pk, nadra.gov.pk, sbp.org.pk, bisp.gov.pk, pta.gov.pk, reputable news):
Claim: "${inputClaim}"
URL: "${url || 'None'}"
Summarize verified facts and cite official statuses.`,
              config: getFastModelConfig(topModel, {
                tools: [{ googleSearch: {} }],
                abortSignal: signal,
              }),
            }),
          9000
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
      } catch (err: any) {
        if (isAuthOrKeyError(err)) throw err;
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
      22000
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

    return {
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
    };
  };

  try {
    const resultPayload = cacheKey
      ? await deduplicateRequest(cacheKey, runFactCheck)
      : await runFactCheck();

    if (cacheKey) {
      factCheckCache.set(cacheKey, resultPayload);
    }
    res.setHeader('X-Cache-Status', 'MISS');
    return res.json(resultPayload);
  } catch (err: any) {
    console.error('Fact Check Error:', err?.message || err);
    return sendGeminiError(res, err, 'Fact Check Verification');
  }
});
