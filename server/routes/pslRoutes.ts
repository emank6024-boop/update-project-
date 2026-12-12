import { Router, Request, Response } from 'express';
import {
  getGemini,
  callWithCandidateModels,
  getOrderedCandidateModels,
  getFastModelConfig,
  safeParseJsonResponse,
  sendGeminiError,
} from '../geminiService.js';
import { getGlobalLanguageDirective } from '../languageDirectives.js';
import { validateBase64Payload, ALLOWED_IMAGE_MIMES } from '../utils/fileValidation.js';
import {
  PSL_CATEGORIES,
  PSL_VERIFIED_SIGNS,
  PSLSignEntry,
  findVerifiedPSLSign,
} from '../../src/data/pslLibrary.js';

export const pslRouter = Router();

const MEDIAPIPE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let cachedHandLandmarkerBuffer: Buffer | null = null;
let pendingModelFetch: Promise<Buffer> | null = null;

async function fetchHandLandmarkerModel(): Promise<Buffer> {
  if (cachedHandLandmarkerBuffer) {
    return cachedHandLandmarkerBuffer;
  }
  if (!pendingModelFetch) {
    pendingModelFetch = (async () => {
      const response = await fetch(MEDIAPIPE_MODEL_URL);
      if (!response.ok) {
        throw new Error(`Failed to fetch MediaPipe hand_landmarker.task (HTTP ${response.status})`);
      }
      const arrBuf = await response.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      cachedHandLandmarkerBuffer = buf;
      return buf;
    })().finally(() => {
      pendingModelFetch = null;
    });
  }
  return pendingModelFetch;
}

function getMeaningHeader(language: string): string {
  if (language === 'ur') return 'اس سائن کا مطلب:';
  if (language === 'ps') return 'د دې اشارې مانا:';
  if (language === 'roman_ur' || language === 'roman') return 'Is sign ka matlab:';
  return 'Meaning of this sign / phrase:';
}

const VERIFIED_GLOSS_VOCAB = PSL_VERIFIED_SIGNS.filter(
  (s) => s.category !== 'sentences'
)
  .map((s) => `${s.gloss} (${s.word} / ${s.urdu})`)
  .join(', ');

function buildSignDemoPayload(
  tokenRaw: string,
  aiItem?: any
) {
  const tokenClean = (tokenRaw || '').replace(/[\[\]]/g, '').trim();
  const matched = findVerifiedPSLSign(tokenClean) || (aiItem?.word ? findVerifiedPSLSign(aiItem.word) : null);

  if (matched) {
    return {
      id: matched.id,
      gloss: matched.gloss,
      word: matched.word,
      token: matched.word,
      urdu: matched.urdu,
      pashto: matched.pashto,
      category: matched.category,
      verified: true,
      verificationStatus: 'verified' as const,
      sourceReference: matched.sourceReference,
      handShape: matched.handShape,
      handMovement: matched.movement,
      movement: matched.movement,
      location: matched.location,
      facialExpression: matched.facialExpression,
      instruction: matched.instruction,
      urduInstruction: matched.urduInstruction,
      pashtoInstruction: matched.pashtoInstruction,
      description: matched.instruction,
      culturalNote: matched.culturalNote,
      pose: matched.pose,
      steps: matched.steps,
      unavailableNotice: null,
    };
  }

  return {
    id: `unverified_${tokenClean.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    gloss: tokenClean.toUpperCase() || 'UNKNOWN',
    word: aiItem?.word || tokenClean,
    token: aiItem?.word || tokenClean,
    urdu: aiItem?.urdu || tokenClean,
    pashto: aiItem?.pashto || aiItem?.urdu || tokenClean,
    category: 'unverified',
    verified: false,
    verificationStatus: 'unavailable' as const,
    sourceReference: 'Not in verified PSL asset library',
    handShape: 'Verified PSL asset unavailable for this term',
    handMovement: 'Not available — use PSL fingerspelling or request instructional overview',
    movement: 'Not available',
    location: 'Neutral signing space',
    facialExpression: 'Natural eye contact',
    instruction:
      aiItem?.instruction ||
      `Verified PSL sign demonstration for "${aiItem?.word || tokenClean}" is not yet in our authentic PSL library. You may fingerspell it using PSL Urdu/English letters instead of guessing.`,
    urduInstruction: `لفظ "${aiItem?.urdu || tokenClean}" کے لیے تصدیق شدہ PSL اشارہ ابھی لائبریری میں موجود نہیں ہے۔ غلط اشارے کے بجائے حروفِ تہجی (فنگر اسپیلنگ) استعمال کریں۔`,
    pashtoInstruction: `د "${aiItem?.pashto || tokenClean}" لپاره تایید شوی PSL اشاره لا تر اوسه په کتابتون کې نشته. پر ځای یې د ګوتو املا وکاروئ.`,
    description: `Verified PSL sign unavailable for "${aiItem?.word || tokenClean}".`,
    culturalNote: 'PakLingo does not fabricate unverified PSL signs.',
    pose: null,
    steps: [],
    unavailableNotice: `No verified PSL demonstration available for "${aiItem?.word || tokenClean}".`,
  };
}

// 1. Same-origin MediaPipe hand_landmarker.task proxy & cache
pslRouter.get('/api/psl/model/hand_landmarker.task', async (_req: Request, res: Response) => {
  try {
    const modelBuffer = await fetchHandLandmarkerModel();
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Length', String(modelBuffer.length));
    return res.send(modelBuffer);
  } catch (err: any) {
    console.error('PSL Model Proxy Error:', err?.message || err);
    return res.status(502).json({
      error: 'MODEL_FETCH_FAILED',
      message: 'Could not load the MediaPipe hand landmarker model asset.',
    });
  }
});

// 2. Verified PSL Dictionary & Capabilities Metadata
pslRouter.get('/api/psl/library', (_req: Request, res: Response) => {
  return res.json({
    success: true,
    categories: PSL_CATEGORIES,
    signs: PSL_VERIFIED_SIGNS,
    totalVerifiedSigns: PSL_VERIFIED_SIGNS.length,
    capabilities: {
      liveLandmarkDetection: 'MediaPipe HandLandmarker (21 3D landmarks per hand, real-time webcam)',
      liveClassifier:
        'Geometric 21-point prototype classifier for static PSL handshapes & numbers + session 63D cosine k-NN custom sample calibration',
      dynamicTemporalModelNotice:
        'Continuous multi-word dynamic PSL video recognition across arbitrary vocabulary requires an external labeled PSL video/pose sequence dataset.',
      textToSign: 'Gemini PSL gloss translation + verified FESF/Deaf Reach sign sequence playback (never invents missing signs)',
      imageRecognition: 'MediaPipe landmark overlay + Gemini Vision PSL gesture interpretation (refuses to guess when unclear)',
    },
  });
});

// Shared Text/Speech -> Verified PSL Sequence Handler
async function processTextToPSL(text: string, language: string) {
  const ai = getGemini();
  if (!ai) {
    throw Object.assign(new Error('Gemini API key is not configured on the server.'), {
      statusCode: 503,
      code: 'AI_UNAVAILABLE',
    });
  }

  const meaningHeader = getMeaningHeader(language);
  const systemInstruction = `You are the PakLingo Pakistan Sign Language (PSL / پاکستانی اشاروں کی زبان) Linguistic Engine grounded in FESF / Deaf Reach Pakistan and Pakistan Association of the Deaf (PAD) conventions (NOT ASL).

Given an input sentence or word in English, Urdu, Pashto, or Roman Urdu, convert it into authentic PSL Topic-Comment / SOV gloss order.

VERIFIED PSL VOCABULARY GLOSSES IN OUR ASSET LIBRARY:
${VERIFIED_GLOSS_VOCAB}

IMPORTANT RULES:
1. Map concepts to our verified PSL glosses whenever semantically accurate (for example:
   - "I need water" -> tokens ["ME", "WATER", "NEED"], pslGloss "[ME] [WATER] [NEED]"
   - "Thank you" -> tokens ["THANK-YOU"], pslGloss "[THANK-YOU]"
   - "I need help" -> tokens ["ME", "HELP", "NEED"], pslGloss "[ME] [HELP] [NEED]"
   - "Where is the hospital?" -> tokens ["HOSPITAL", "WHERE"], pslGloss "[HOSPITAL] [WHERE]"
   - "Assalam-o-Alaikum" -> tokens ["ASSALAM-O-ALAIKUM"], pslGloss "[ASSALAM-O-ALAIKUM]")
2. Omit English/Urdu grammatical filler particles (like "is", "am", "the", "a", "to", "ہے", "کو") unless needed for meaning, following natural PSL gloss grammar.
3. If a concept word does NOT match any gloss in the verified library, still include the concept word in "tokens" with its exact English word and Urdu translation — NEVER pretend a random word maps to an unrelated verified sign.
4. Provide accurate complete sentence meanings in English ("meaningEn"), Urdu ("meaningUr"), and Pashto ("meaningPs"), plus "meaning" in the requested language (${language}).
5. ${getGlobalLanguageDirective(language)}

OUTPUT VALID JSON ONLY:
{
  "originalText": "${text.replace(/"/g, '')}",
  "meaningHeader": "${meaningHeader}",
  "meaning": "Natural sentence meaning in ${language}",
  "meaningEn": "Natural English meaning",
  "meaningUr": "قدرتی اردو مطلب",
  "meaningPs": "طبیعي پښتو مانا",
  "pslGloss": "[TOKEN1] [TOKEN2]",
  "urduGloss": "اشارہ ۱ • اشارہ ۲",
  "explanation": "Brief grammatical explanation of how this sentence is signed in PSL.",
  "tokens": [
    {
      "gloss": "TOKEN1",
      "word": "English word",
      "urdu": "اردو لفظ",
      "pashto": "پښتو کلمه",
      "instruction": "Brief note if not in verified library"
    }
  ],
  "practiceTip": "Helpful signing tip focusing on rhythm, clarity, and non-manual facial markers."
}`;

  let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
  const response = await callWithCandidateModels(
    'PSL Text-to-Sign',
    (modelName, signal) => {
      usedModel = modelName;
      return ai.models.generateContent({
        model: modelName,
        contents: `Convert this sentence into authentic Pakistan Sign Language (PSL) gloss sequence:\n"${text}"`,
        config: getFastModelConfig(modelName, {
          systemInstruction,
          responseMimeType: 'application/json',
          abortSignal: signal,
        }),
      });
    },
    35000
  );

  const parsed = safeParseJsonResponse<any>(response, 'PSL text-to-sign', usedModel);
  const rawTokens: any[] = Array.isArray(parsed.tokens) && parsed.tokens.length > 0
    ? parsed.tokens
    : text
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => ({ gloss: w.toUpperCase(), word: w }));

  const builtSigns = rawTokens.map((item) => {
    const lookupKey = item?.gloss || item?.word || String(item || '');
    return buildSignDemoPayload(lookupKey, item);
  });

  const unavailableWords = builtSigns
    .filter((s) => !s.verified)
    .map((s) => s.word);

  return {
    success: true,
    originalText: parsed.originalText || text,
    sentence: parsed.originalText || text,
    meaningHeader: parsed.meaningHeader || meaningHeader,
    meaning: parsed.meaning || parsed.meaningEn || `PSL communication for "${text}".`,
    meaningEn: parsed.meaningEn || parsed.meaning || text,
    meaningUr: parsed.meaningUr || text,
    meaningPs: parsed.meaningPs || parsed.meaningUr || text,
    pslGloss:
      parsed.pslGloss ||
      builtSigns.map((s) => `[${s.gloss}]`).join(' '),
    urduGloss:
      parsed.urduGloss ||
      builtSigns.map((s) => s.urdu).join(' • '),
    explanation:
      parsed.explanation ||
      'Pakistan Sign Language places topics first and action/need signs at the end, accompanied by clear facial cues.',
    grammaticalNotes: parsed.explanation || 'PSL Topic-Comment visual grammar',
    signs: builtSigns,
    tokens: builtSigns,
    verifiedCount: builtSigns.filter((s) => s.verified).length,
    unavailableWords,
    hasUnavailableSigns: unavailableWords.length > 0,
    practiceTip:
      parsed.practiceTip ||
      'Keep your shoulders relaxed, sign cleanly between chest and forehead height, and maintain expressive eye contact.',
  };
}

// 3. Text to Pakistan Sign Language (both /text-to-sign and legacy /breakdown)
pslRouter.post('/api/psl/text-to-sign', async (req: Request, res: Response) => {
  const rawText = req.body.text || req.body.sentence || req.body.input || '';
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  const { language = 'en' } = req.body;

  if (!text) {
    return res.status(400).json({ error: 'Text or sentence is required for Pakistan Sign Language translation.' });
  }

  try {
    const payload = await processTextToPSL(text, language);
    return res.json(payload);
  } catch (err: any) {
    if (err?.statusCode === 503) {
      return res.status(503).json({ error: err.code, code: err.code, message: err.message });
    }
    console.error('PSL Text-to-Sign Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL text-to-sign');
  }
});

pslRouter.post('/api/psl/breakdown', async (req: Request, res: Response) => {
  const rawText = req.body.text || req.body.sentence || req.body.input || '';
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  const { language = 'ur' } = req.body;

  if (!text) {
    return res.status(400).json({ error: 'Text or sentence is required for Pakistan Sign Language breakdown.' });
  }

  try {
    const payload = await processTextToPSL(text, language);
    return res.json(payload);
  } catch (err: any) {
    if (err?.statusCode === 503) {
      return res.status(503).json({ error: err.code, code: err.code, message: err.message });
    }
    console.error('PSL Breakdown Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL breakdown');
  }
});

// 4. Voice / Speech to Pakistan Sign Language
pslRouter.post('/api/psl/speech-to-sign', async (req: Request, res: Response) => {
  const rawTranscript = req.body.transcript || req.body.text || req.body.sentence || '';
  const transcript = typeof rawTranscript === 'string' ? rawTranscript.trim() : '';
  const { language = 'en' } = req.body;

  if (!transcript) {
    return res.status(400).json({ error: 'Spoken transcript text is required for Voice-to-Sign.' });
  }

  try {
    const payload = await processTextToPSL(transcript, language);
    return res.json({
      ...payload,
      transcript,
    });
  } catch (err: any) {
    if (err?.statusCode === 503) {
      return res.status(503).json({ error: err.code, code: err.code, message: err.message });
    }
    console.error('PSL Speech-to-Sign Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL speech-to-sign');
  }
});

// 5. Image Upload Sign Recognition (MediaPipe hints + Gemini Vision, strict anti-hallucination)
pslRouter.post('/api/psl/analyze-sign', async (req: Request, res: Response) => {
  const {
    imageBase64,
    mimeType = 'image/jpeg',
    language = 'en',
    notes,
    detectedLandmarks,
    landmarkPrediction,
  } = req.body;

  if (!imageBase64 || typeof imageBase64 !== 'string') {
    return res.status(400).json({ error: 'Image is required for sign recognition.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const validation = validateBase64Payload(imageBase64, mimeType || 'image/jpeg', ALLOWED_IMAGE_MIMES);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }

  const meaningHeader = getMeaningHeader(language);
  const landmarkContext = detectedLandmarks
    ? `MediaPipe 21-point HandLandmarker telemetry: Hands detected=${detectedLandmarks.handsDetected ?? 0}, Extended fingers [thumb,index,middle,ring,pinky]=${JSON.stringify(detectedLandmarks.fingerStates || [])}, Frame zone=${detectedLandmarks.anchorZone || 'unknown'}. Prototype candidate=${landmarkPrediction?.word || 'None'} (${landmarkPrediction?.confidence ? Math.round(landmarkPrediction.confidence * 100) + '%' : 'N/A'}).`
    : 'MediaPipe client landmarks were not attached; inspect image pixels directly.';

  const systemInstruction = `You are the PakLingo Pakistan Sign Language (PSL / پاکستانی اشاروں کی زبان) Vision & Gesture Interpreter.
You analyze uploaded photographs (JPG, JPEG, PNG, WebP) containing a person performing a sign in Pakistan Sign Language (FESF / Deaf Reach Pakistan / PAD conventions).

COMPUTER VISION TELEMETRY CONTEXT:
${landmarkContext}

CRITICAL HONESTY & ACCURACY MANDATES:
1. INSPECT HANDS & POSTURE FIRST:
   - Examine visible hands, finger extension/curl, palm orientation, and location relative to chin, forehead, mouth, or chest.
2. CONFIDENT IDENTIFICATION:
   - Only if a clear human hand/posture is visible AND matches a recognizable PSL sign (e.g., Assalam-o-Alaikum, Thank You, Water, Food, Help, Yes, No, Please, Family, Hospital, Doctor, Numbers 1–5, Urdu PSL letters Alif/Bay/Jeem/Meem):
     - Set "identified": true
     - "signName": Clean sign title (e.g. "Water (پانی)")
     - "meaningEn": Clear English meaning & usage
     - "meaningUr": واضح اردو معنی اور استعمال
     - "meaningPs": روښانه پښتو مانا او کارونه
     - "meaning": Explanation in requested language (${language})
     - "confidence": "High" or "Medium"
     - "confidenceScore": number between 0.65 and 0.96
3. UNCLEAR / NO HAND / AMBIGUOUS IMAGE:
   - If no hand is visible, the image is blurry, poorly lit, cropped, or not a recognizable PSL sign:
     - NEVER invent a translation.
     - Set "identified": false
     - "signName": "Unclear / Unrecognized Gesture"
     - "meaningEn": "Could not confidently recognize a Pakistan Sign Language gesture. Please upload a clearer photo showing your hand and upper posture."
     - "meaningUr": "تصویر میں اشارہ واضح طور پر شناخت نہیں ہو سکا۔ براہِ کرم بہتر روشنی میں واضح تصویر اپ لوڈ کریں جس میں ہاتھ اور اشارہ صاف دکھائی دیں۔"
     - "meaningPs": "په انځور کې د لاس اشاره روښانه ونه پېژندل شوه. مهرباني وکړئ یو روښانه انځور پورته کړئ."
     - "confidence": "Uncertain"
     - "confidenceScore": 0
4. ${getGlobalLanguageDirective(language)}

OUTPUT VALID JSON ONLY:
{
  "identified": true,
  "handsVisible": true,
  "signName": "Concept name",
  "meaningHeader": "${meaningHeader}",
  "meaning": "Clear meaning in ${language}",
  "meaningEn": "English meaning",
  "meaningUr": "اردو مطلب",
  "meaningPs": "پښتو مانا",
  "gestureDescription": "Observed handshape, fingers, and posture relative to body",
  "usageContext": "Everyday PSL communication context",
  "confidence": "High" | "Medium" | "Uncertain",
  "confidenceScore": 0.85,
  "tips": "Helpful guidance for signing or photo clarity",
  "fullExplanation": "Concise markdown summary with English & Urdu explanation"
}`;

  try {
    const contents = [
      {
        inlineData: {
          mimeType: validation.mimeType,
          data: validation.cleanBase64,
        },
      },
      {
        text: `Detect visible hands and body posture, analyze the gesture, and identify if it matches an authentic Pakistan Sign Language (PSL) sign.\nUser context: "${notes || 'Identify this PSL sign'}"`,
      },
    ];

    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'PSL Vision Gesture Analysis',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents,
          config: getFastModelConfig(modelName, {
            systemInstruction,
            responseMimeType: 'application/json',
            abortSignal: signal,
          }),
        });
      },
      35000
    );

    const parsed = safeParseJsonResponse<any>(response, 'PSL sign image analysis', usedModel);
    const verifiedMatch = parsed.identified && parsed.signName
      ? findVerifiedPSLSign(parsed.signName)
      : null;

    return res.json({
      success: true,
      identified: Boolean(parsed.identified),
      handsVisible: parsed.handsVisible ?? Boolean(detectedLandmarks?.handsDetected),
      signName: parsed.signName || 'Unrecognized Gesture',
      meaningHeader: parsed.meaningHeader || meaningHeader,
      meaning: parsed.meaning || parsed.meaningEn || 'Could not confidently identify this gesture.',
      meaningEn: parsed.meaningEn || parsed.meaning || 'Could not confidently identify this gesture.',
      meaningUr: parsed.meaningUr || 'تصویر میں اشارہ واضح طور پر شناخت نہیں ہو سکا۔',
      meaningPs: parsed.meaningPs || parsed.meaningUr || 'انځور روښانه نه دی.',
      gestureDescription: parsed.gestureDescription || 'Analyzed visible hand shape and posture.',
      usageContext: parsed.usageContext || 'Pakistan Sign Language (PSL) communication.',
      confidence: parsed.confidence || (parsed.identified ? 'Medium' : 'Uncertain'),
      confidenceScore: typeof parsed.confidenceScore === 'number' ? parsed.confidenceScore : (parsed.identified ? 0.72 : 0),
      tips: parsed.tips || 'Show your palm, fingers, and face/chest posture clearly in good lighting.',
      fullExplanation:
        parsed.fullExplanation ||
        `### ${parsed.meaningHeader || meaningHeader}\n\n**${parsed.signName || 'Result'}**\n\n${parsed.meaningEn || parsed.meaning || ''}\n\n${parsed.meaningUr || ''}`,
      verifiedReference: verifiedMatch
        ? { id: verifiedMatch.id, word: verifiedMatch.word, urdu: verifiedMatch.urdu, pose: verifiedMatch.pose }
        : null,
    });
  } catch (err: any) {
    console.error('PSL Vision Analysis Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL sign image analysis');
  }
});

// 6. Server-side 21-point Hand Landmark Classification
interface Point3D {
  x: number;
  y: number;
  z?: number;
}

function dist2DServer(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

pslRouter.post('/api/psl/recognize-landmarks', (req: Request, res: Response) => {
  const { landmarks, hasLateralMotion = false } = req.body;

  if (!Array.isArray(landmarks) || landmarks.length < 21) {
    return res.status(400).json({
      identified: false,
      error: 'A valid 21-point hand landmark array is required.',
    });
  }

  const pts: Point3D[] = landmarks;
  const wrist = pts[0];
  const middleMcp = pts[9];
  const palmScale = Math.max(0.04, dist2DServer(wrist, middleMcp));

  const thumbExtended =
    dist2DServer(pts[4], pts[17]) > dist2DServer(pts[3], pts[17]) * 1.15 &&
    dist2DServer(pts[4], pts[5]) > palmScale * 0.45;

  const isExt = (mcp: number, pip: number, tip: number) => {
    const dTip = dist2DServer(wrist, pts[tip]);
    const dPip = dist2DServer(wrist, pts[pip]);
    const dMcp = dist2DServer(wrist, pts[mcp]);
    return dTip > dPip * 1.08 && dTip > dMcp * 1.35;
  };

  const fingersExtended: [boolean, boolean, boolean, boolean, boolean] = [
    thumbExtended,
    isExt(5, 6, 8),
    isExt(9, 10, 12),
    isExt(13, 14, 16),
    isExt(17, 18, 20),
  ];

  const pinchThumbIndex = dist2DServer(pts[4], pts[8]) < palmScale * 0.42;
  const avgY = (wrist.y + middleMcp.y) / 2;
  const anchorZone: 'upper' | 'mid' | 'lower' = avgY < 0.36 ? 'upper' : avgY < 0.64 ? 'mid' : 'lower';

  let best: { entry: PSLSignEntry; score: number } | null = null;
  for (const entry of PSL_VERIFIED_SIGNS) {
    const sig = entry.landmarkSignature;
    if (!sig) continue;
    if (sig.pinchThumbIndex && !pinchThumbIndex) continue;
    if (sig.requiresMotion && !hasLateralMotion) continue;

    const mask = sig.strictMask || [true, true, true, true, true];
    let matched = 0;
    let checked = 0;
    let mismatch = false;
    for (let i = 0; i < 5; i++) {
      if (!mask[i]) continue;
      checked++;
      if (fingersExtended[i] === sig.fingersExtended[i]) {
        matched++;
      } else {
        mismatch = true;
      }
    }
    if (mismatch || checked === 0) continue;

    let score = 0.8 + (matched / checked) * 0.08;
    if (sig.anchorZone && sig.anchorZone !== 'any') {
      if (sig.anchorZone === anchorZone) {
        score += 0.09;
      } else {
        continue;
      }
    } else {
      score += 0.04;
    }

    if (!best || score > best.score) {
      best = { entry, score };
    }
  }

  if (best && best.score >= 0.78) {
    return res.json({
      success: true,
      identified: true,
      signId: best.entry.id,
      gloss: best.entry.gloss,
      word: best.entry.word,
      urdu: best.entry.urdu,
      pashto: best.entry.pashto,
      confidence: Number(Math.min(0.97, best.score).toFixed(2)),
      fingerStates: fingersExtended,
      anchorZone,
      modelSource: 'mediapipe-landmark-classifier',
      guidance: `Recognized "${best.entry.word}" from 21-point hand landmarks.`,
    });
  }

  return res.json({
    success: true,
    identified: false,
    confidence: 0.35,
    fingerStates: fingersExtended,
    anchorZone,
    modelSource: 'mediapipe-landmark-classifier',
    guidance: 'Hand detected, but gesture did not match a calibrated static PSL prototype.',
  });
});

// 7. Sign Glosses -> Natural English, Urdu & Pashto Sentences (Sign-to-Text & Voice)
pslRouter.post('/api/psl/sign-to-text', async (req: Request, res: Response) => {
  const { glosses, language = 'en' } = req.body;
  const tokens: string[] = Array.isArray(glosses)
    ? glosses.map((g) => String(g).trim()).filter(Boolean)
    : typeof glosses === 'string'
      ? glosses.split(/[,+\s]+/).map((g) => g.trim()).filter(Boolean)
      : [];

  if (tokens.length === 0) {
    return res.status(400).json({ error: 'At least one recognized PSL sign or gloss word is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server.',
    });
  }

  const systemInstruction = `You are a Pakistan Sign Language (PSL) Interpreter converting a sequence of recognized PSL sign glosses into natural, polite, grammatically complete spoken/written sentences in English, Urdu, and Pashto.

PSL glosses follow Topic-Comment / SOV order (for example: ["ME", "WATER", "NEED"] -> "I need water." / "مجھے پانی چاہیے۔").

RULES:
1. Preserve the exact intended meaning of the gloss sequence without adding unrelated concepts.
2. Produce:
   - "englishSentence": Natural English sentence
   - "urduSentence": قدرتی اور درست اردو جملہ
   - "pashtoSentence": طبیعي او سمه پښتو جمله
   - "explanation": Brief note explaining how the PSL glosses formed the sentence.
3. ${getGlobalLanguageDirective(language)}

OUTPUT VALID JSON ONLY:
{
  "englishSentence": "...",
  "urduSentence": "...",
  "pashtoSentence": "...",
  "explanation": "..."
}`;

  try {
    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'PSL Sign-to-Text',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: `Convert these recognized PSL sign glosses into natural English, Urdu, and Pashto sentences:\n${JSON.stringify(tokens)}`,
          config: getFastModelConfig(modelName, {
            systemInstruction,
            responseMimeType: 'application/json',
            abortSignal: signal,
          }),
        });
      },
      25000
    );

    const parsed = safeParseJsonResponse<any>(response, 'PSL sign-to-text', usedModel);
    return res.json({
      success: true,
      glosses: tokens,
      englishSentence: parsed.englishSentence || tokens.join(' '),
      urduSentence: parsed.urduSentence || tokens.join(' '),
      pashtoSentence: parsed.pashtoSentence || parsed.urduSentence || tokens.join(' '),
      explanation: parsed.explanation || 'Converted PSL gloss sequence into natural spoken grammar.',
    });
  } catch (err: any) {
    console.error('PSL Sign-to-Text Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL sign-to-text');
  }
});

// 8. Opt-in Unverified AI Instructional Visual Aid (Explicitly Marked NOT Verified PSL)
pslRouter.post('/api/psl/illustration', async (req: Request, res: Response) => {
  const rawPhrase = req.body.phrase || req.body.text || '';
  const phrase = typeof rawPhrase === 'string' ? rawPhrase.trim() : '';
  const { language = 'en' } = req.body;

  if (!phrase) {
    return res.status(400).json({ error: 'A word or phrase is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({ error: 'AI_UNAVAILABLE', message: 'Gemini API key is not configured.' });
  }

  const systemInstruction = `You are a Pakistan Sign Language (PSL) visual coach generating a structured instructional visual guide for a phrase not yet fully covered in a static asset pack.

CRITICAL TRANSPARENCY RULE:
Because AI-generated pose guidance must NOT be mistaken for an official video-verified Deaf Reach / FESF sign, always keep instructions descriptive, safe, and respectful, and recommend verifying with an official PSL reference.

${getGlobalLanguageDirective(language)}

OUTPUT VALID JSON ONLY:
{
  "phrase": "${phrase.replace(/"/g, '')}",
  "handShape": "Hand shape visual cue",
  "bodyAnchor": "forehead" | "temple" | "chin" | "mouth" | "chest" | "shoulder" | "neutral",
  "motion": "outward" | "inward" | "upward" | "downward" | "tap" | "wave" | "shake" | "circular" | "hold",
  "palmOrientation": "forward" | "inward" | "up" | "down" | "side",
  "fingers": [0.5, 1, 1, 0.2, 0.2],
  "expression": "warm" | "neutral" | "question" | "urgent" | "empathetic",
  "twoHanded": false,
  "visualSteps": [
    { "title": "Step 1", "detail": "Detailed visual guidance for hand, movement, and face" }
  ],
  "facialCue": "Recommended non-manual facial expression"
}`;

  try {
    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'PSL Instructional Illustration',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: `Create a structured visual instructional aid (hand position, movement vector, and facial cue) for signing "${phrase}" in PSL.`,
          config: getFastModelConfig(modelName, {
            systemInstruction,
            responseMimeType: 'application/json',
            abortSignal: signal,
          }),
        });
      },
      25000
    );

    const parsed = safeParseJsonResponse<any>(response, 'PSL instructional illustration', usedModel);
    const fingers = Array.isArray(parsed.fingers) && parsed.fingers.length === 5
      ? parsed.fingers.map((v: any) => Math.max(0, Math.min(1, Number(v) || 0.5)))
      : [0.6, 0.9, 0.9, 0.2, 0.2];

    return res.json({
      success: true,
      isVerifiedPSL: false,
      disclaimer:
        'AI-generated instructional guide — NOT a verified PSL sign. Please confirm with an authentic FESF / Deaf Reach PSL reference.',
      phrase: parsed.phrase || phrase,
      handShape: parsed.handShape || 'Structured instructional hand position',
      facialCue: parsed.facialCue || 'Maintain clear eye contact and natural expression',
      pose: {
        fingers,
        palmOrientation: parsed.palmOrientation || 'forward',
        bodyAnchor: parsed.bodyAnchor || 'chest',
        motion: parsed.motion || 'outward',
        twoHanded: Boolean(parsed.twoHanded),
        expression: parsed.expression || 'neutral',
      },
      visualSteps: Array.isArray(parsed.visualSteps) ? parsed.visualSteps : [],
    });
  } catch (err: any) {
    console.error('PSL Illustration Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL instructional illustration');
  }
});
