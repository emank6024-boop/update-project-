import { Router, Request, Response } from 'express';
import {
  getGemini,
  callWithCandidateModels,
  getOrderedCandidateModels,
  getFastModelConfig,
  safeParseJsonResponse,
  sendGeminiError,
  ServerLRUCache,
  deduplicateRequest,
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

const pslResponseCache = new ServerLRUCache<any>(350, 12 * 60 * 60 * 1000);

const MEDIAPIPE_MODELS: Record<string, string> = {
  hand_landmarker:
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  pose_landmarker_lite:
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  face_landmarker:
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
};

const cachedModelBuffers = new Map<string, Buffer>();
const pendingModelFetches = new Map<string, Promise<Buffer>>();

async function fetchMediaPipeModel(modelKey: keyof typeof MEDIAPIPE_MODELS): Promise<Buffer> {
  const existing = cachedModelBuffers.get(modelKey);
  if (existing) {
    return existing;
  }
  const pending = pendingModelFetches.get(modelKey);
  if (pending) {
    return pending;
  }
  const url = MEDIAPIPE_MODELS[modelKey];
  const promise = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch MediaPipe ${modelKey}.task (HTTP ${response.status})`);
    }
    const arrBuf = await response.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    cachedModelBuffers.set(modelKey, buf);
    return buf;
  })().finally(() => {
    pendingModelFetches.delete(modelKey);
  });
  pendingModelFetches.set(modelKey, promise);
  return promise;
}

function getMeaningHeader(language: string): string {
  if (language === 'ur') return 'اس سائن کا مطلب:';
  if (language === 'ps') return 'د دې اشارې مانا:';
  if (language === 'sd') return 'هن نشانيءَ جو مطلب:';
  if (language === 'roman_ur' || language === 'roman') return 'Is sign ka matlab:';
  return 'Meaning of this sign / phrase:';
}

const VERIFIED_GLOSS_VOCAB = PSL_VERIFIED_SIGNS.filter(
  (s) => s.category !== 'sentences'
)
  .map((s) => `${s.gloss} (${s.word} / ${s.urdu})`)
  .join(', ');

const FILLER_TOKENS = new Set([
  'is',
  'am',
  'are',
  'was',
  'were',
  'be',
  'the',
  'a',
  'an',
  'to',
  'for',
  'of',
  'in',
  'on',
  'at',
  'some',
  'and',
  'hai',
  'hain',
  'ho',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'ہے',
  'ہیں',
  'ہوں',
  'کی',
  'کا',
  'کے',
  'کو',
  'د',
  'دي',
  'ته',
]);

interface VerifiedPhraseRule {
  patterns: string[];
  signIds: string[];
  pslGloss: string;
  meaningEn: string;
  meaningUr: string;
  meaningPs: string;
  explanationEn: string;
  explanationUr: string;
  explanationPs: string;
}

const VERIFIED_PHRASE_RULES: VerifiedPhraseRule[] = [
  {
    patterns: [
      'water needed',
      'need water',
      'water please',
      'need some water',
      'want water',
      'پانی چاہیے',
      'پانی کی ضرورت',
      'پانی درکار',
      'اوبه پکار دي',
    ],
    signIds: ['water', 'need'],
    pslGloss: '[WATER] [NEED]',
    meaningEn: 'Water is needed (Requesting drinking water)',
    meaningUr: 'پانی کی ضرورت ہے / پانی چاہیے',
    meaningPs: 'اوبه پکار دي / اوبو ته اړتیا ده',
    explanationEn:
      'In Pakistan Sign Language (PSL), Topic-Comment order places the object first ([WATER]: 3-finger W tapped at chin) followed by the necessity verb ([NEED]: hooked index pulling downward at chest).',
    explanationUr:
      'پاکستانی اشاروں کی زبان (PSL) میں پہلے موضوع یعنی [پانی] (ٹھوڑی پر تین انگلیوں کا اشارہ) اور پھر [ضرورت/چاہیے] (سینے پر انگلی نیچے موڑنا) کا اشارہ کیا جاتا ہے۔',
    explanationPs:
      'په PSL کې لومړی [اوبه] (پر زنې د درې ګوتو نښه) او ورپسې [اړتیا/پکار] (د سینې پر وړاندې د ګوتې کښل) ښودل کېږي.',
  },
  {
    patterns: ['i need water', 'i want water', 'give me water', 'مجھے پانی چاہیے', 'ما ته اوبه پکار دي'],
    signIds: ['i_me', 'water', 'need'],
    pslGloss: '[ME] [WATER] [NEED]',
    meaningEn: 'I need water.',
    meaningUr: 'مجھے پانی چاہیے۔',
    meaningPs: 'زه اوبو ته اړتیا لرم.',
    explanationEn:
      'Authentic PSL SOV sequence: point to self ([ME]), sign [WATER] at the chin, and finish with [NEED] at the chest.',
    explanationUr:
      'مستند PSL ترتیب: پہلے اپنی طرف اشارہ [میں]، پھر ٹھوڑی پر [پانی]، اور آخر میں [چاہیے] کا اشارہ کریں۔',
    explanationPs:
      'د PSL سم ترتیب: لومړی خپل ځان ته [زه]، بیا پر زنې [اوبه] او په پای کې [پکار] وښایاست.',
  },
  {
    patterns: ['i need help', 'need help', 'help me', 'help needed', 'مجھے مدد چاہیے', 'مدد چاہیے', 'مرستې ته اړتیا'],
    signIds: ['i_me', 'help', 'need'],
    pslGloss: '[ME] [HELP] [NEED]',
    meaningEn: 'I need help.',
    meaningUr: 'مجھے مدد چاہیے۔',
    meaningPs: 'زه مرستې ته اړتیا لرم.',
    explanationEn:
      'Authentic PSL SOV order: [ME] followed by [HELP] (closed thumb-up fist lifted on open palm) and [NEED] with an urgent facial expression.',
    explanationUr:
      'پہلے [میں]، پھر کھلی ہتھیلی پر مٹھی رکھ کر [مدد] اور آخر میں [چاہیے] کا اشارہ کریں۔',
    explanationPs:
      'لومړی [زه]، بیا پر خلاص ورغوي د [مرستې] نښه او ورپسې [پکار] وښایاست.',
  },
  {
    patterns: ['how are you', 'kese hain', 'kaise ho', 'aap kaise hain', 'آپ کیسے ہیں', 'کیسے ہو', 'تاسو څنګه یاست'],
    signIds: ['you', 'how_are_you'],
    pslGloss: '[YOU] [HOW]',
    meaningEn: 'How are you?',
    meaningUr: 'آپ کیسے ہیں؟',
    meaningPs: 'تاسو څنګه یاست؟',
    explanationEn:
      'In PSL, point gently toward the listener ([YOU]) and turn both open palms upward ([HOW]) while raising eyebrows to mark the question.',
    explanationUr:
      'پہلے سامنے والے کی طرف اشارہ کریں [آپ]، پھر بھویں اٹھا کر دونوں ہتھیلیاں اوپر موڑیں [کیسے ہیں؟]۔',
    explanationPs:
      'لومړی مخاطب ته اشاره وکړئ [تاسو] او بیا د سوالیه وروځو سره ورغوي پورته وګرځوئ [څنګه؟].',
  },
  {
    patterns: ['my name is', 'my name', 'mera naam', 'میرا نام', 'میرا نام ہے', 'زما نوم'],
    signIds: ['my', 'name'],
    pslGloss: '[MY] [NAME]',
    meaningEn: 'My name is...',
    meaningUr: 'میرا نام ... ہے',
    meaningPs: 'زما نوم ... دی',
    explanationEn:
      'PSL omits "is": place flat palm against chest ([MY]), tap two joined fingers twice ([NAME]), then fingerspell your name.',
    explanationUr:
      'سینے پر کھلی ہتھیلی رکھیں [میرا] اور دو انگلیوں سے ہلکا سا دو بار اشارہ کریں [نام]۔',
    explanationPs:
      'پر سینه خلاص لاس کېږدئ [زما] او په دوو ګوتو دوه ځله اشاره وکړئ [نوم].',
  },
  {
    patterns: ['where are you going', 'where you going', 'kahan ja rahe ho', 'aap kahan ja rahe hain', 'آپ کہاں جا رہے ہیں', 'کہاں جا رہے ہو', 'تاسو چیرته ځئ'],
    signIds: ['you', 'go', 'where'],
    pslGloss: '[YOU] [GO] [WHERE]',
    meaningEn: 'Where are you going?',
    meaningUr: 'آپ کہاں جا رہے ہیں؟',
    meaningPs: 'تاسو چیرته ځئ؟',
    explanationEn:
      'Authentic PSL wh-question placement puts the question word at the end: [YOU] [GO] [WHERE] accompanied by raised question eyebrows.',
    explanationUr:
      'سوالیہ لفظ آخر میں آتا ہے: [آپ] [جانا] [کہاں]، اور بھویں اٹھا کر سوال ظاہر کیا جاتا ہے۔',
    explanationPs:
      'په PSL کې د پوښتنې کلمه په پای کې راځي: [تاسو] [تلل] [چیرته].',
  },
];

function getLocalizedExplanation(
  language: string,
  en: string,
  ur: string,
  ps: string
): string {
  if (language === 'ur' || language === 'pa' || language === 'skr' || language === 'hnd' || language === 'ks' || language === 'bal' || language === 'brh') {
    return ur;
  }
  if (language === 'ps') return ps;
  return en;
}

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

function resolveVerifiedPSLSequence(text: string, language: string) {
  const clean = text
    .toLowerCase()
    .replace(/[\[\]().,!؟?:"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;

  const meaningHeader = getMeaningHeader(language);

  // 1. Exact verified multi-word phrase rules (e.g. "Water needed", "I need water")
  for (const rule of VERIFIED_PHRASE_RULES) {
    if (rule.patterns.includes(clean)) {
      const entries = rule.signIds
        .map((id) => PSL_VERIFIED_SIGNS.find((s) => s.id === id))
        .filter((e): e is PSLSignEntry => Boolean(e));
      if (entries.length > 0) {
        const builtSigns = entries.map((e) => buildSignDemoPayload(e.gloss, e));
        return {
          success: true,
          source: 'verified-psl-dictionary',
          originalText: text,
          sentence: text,
          meaningHeader,
          meaning: getLocalizedExplanation(language, rule.meaningEn, rule.meaningUr, rule.meaningPs),
          meaningEn: rule.meaningEn,
          meaningUr: rule.meaningUr,
          meaningPs: rule.meaningPs,
          pslGloss: rule.pslGloss,
          urduGloss: builtSigns.map((s) => s.urdu).join(' • '),
          explanation: getLocalizedExplanation(
            language,
            rule.explanationEn,
            rule.explanationUr,
            rule.explanationPs
          ),
          grammaticalNotes: 'Authentic FESF / Deaf Reach PSL SOV grammar',
          signs: builtSigns,
          tokens: builtSigns,
          verifiedCount: builtSigns.length,
          unavailableWords: [] as string[],
          hasUnavailableSigns: false,
          practiceTip: getLocalizedExplanation(
            language,
            'Keep hands clearly visible between chest and chin height, and maintain direct eye contact.',
            'ہاتھ سینے اور ٹھوڑی کے درمیان واضح رکھیں اور سامنے والے سے آنکھوں کا رابطہ برقرار رکھیں۔',
            'لاسونه د سینې او زنې ترمنځ روښانه ونیسئ او د سترګو اړیکه وساتئ.'
          ),
        };
      }
    }
  }

  // 2. Direct single-entry verified lookup (non-sentence exact word/phrase match)
  const exactEntry = findVerifiedPSLSign(clean);
  if (exactEntry && exactEntry.category !== 'sentences') {
    const built = buildSignDemoPayload(exactEntry.gloss, exactEntry);
    return {
      success: true,
      source: 'verified-psl-dictionary',
      originalText: text,
      sentence: text,
      meaningHeader,
      meaning: getLocalizedExplanation(language, exactEntry.word, exactEntry.urdu, exactEntry.pashto),
      meaningEn: exactEntry.word,
      meaningUr: exactEntry.urdu,
      meaningPs: exactEntry.pashto,
      pslGloss: `[${exactEntry.gloss}]`,
      urduGloss: exactEntry.urdu,
      explanation: getLocalizedExplanation(
        language,
        exactEntry.instruction,
        exactEntry.urduInstruction,
        exactEntry.pashtoInstruction
      ),
      grammaticalNotes: exactEntry.culturalNote,
      signs: [built],
      tokens: [built],
      verifiedCount: 1,
      unavailableWords: [] as string[],
      hasUnavailableSigns: false,
      practiceTip: exactEntry.facialExpression,
    };
  }

  // 3. Token-by-token composition ONLY if every non-filler word maps to a verified PSL sign
  const rawWords = clean.split(' ').filter((w) => w && !FILLER_TOKENS.has(w));
  if (rawWords.length >= 2 && rawWords.length <= 6) {
    const matchedEntries: PSLSignEntry[] = [];
    let allVerified = true;
    for (const w of rawWords) {
      const m = findVerifiedPSLSign(w);
      if (!m || m.category === 'sentences') {
        allVerified = false;
        break;
      }
      matchedEntries.push(m);
    }

    if (allVerified && matchedEntries.length > 0) {
      // Apply PSL SOV tendency: move NEED/WANT verbs after object if preceding
      const ordered = [...matchedEntries].sort((a, b) => {
        if (a.id === 'i_me' && b.id !== 'i_me') return -1;
        if (b.id === 'i_me' && a.id !== 'i_me') return 1;
        if (a.id === 'need' && b.id !== 'need') return 1;
        if (b.id === 'need' && a.id !== 'need') return -1;
        return 0;
      });
      const builtSigns = ordered.map((e) => buildSignDemoPayload(e.gloss, e));
      return {
        success: true,
        source: 'verified-psl-dictionary',
        originalText: text,
        sentence: text,
        meaningHeader,
        meaning: getLocalizedExplanation(
          language,
          builtSigns.map((s) => s.word).join(' · '),
          builtSigns.map((s) => s.urdu).join(' '),
          builtSigns.map((s) => s.pashto).join(' ')
        ),
        meaningEn: text,
        meaningUr: builtSigns.map((s) => s.urdu).join(' '),
        meaningPs: builtSigns.map((s) => s.pashto).join(' '),
        pslGloss: builtSigns.map((s) => `[${s.gloss}]`).join(' '),
        urduGloss: builtSigns.map((s) => s.urdu).join(' • '),
        explanation: getLocalizedExplanation(
          language,
          'Signed in PSL Topic-Comment order using verified FESF vocabulary signs.',
          'تصدیق شدہ FESF اشاروں کی ترتیب کے ساتھ پاکستانی اشاروں کی زبان میں پیش کیا گیا ہے۔',
          'د FESF تایید شویو نښو په ترتیب سره په PSL کې وښودل شو.'
        ),
        grammaticalNotes: 'Verified PSL composition',
        signs: builtSigns,
        tokens: builtSigns,
        verifiedCount: builtSigns.length,
        unavailableWords: [] as string[],
        hasUnavailableSigns: false,
        practiceTip: getLocalizedExplanation(
          language,
          'Sign each concept clearly with a slight pause and matching facial expression.',
          'ہر اشارہ واضح انداز اور مناسب تاثر کے ساتھ ادا کریں۔',
          'هره نښه روښانه او له مناسب تاثر سره ترسره کړئ.'
        ),
      };
    }
  }

  return null;
}

// 1. Same-origin MediaPipe .task proxies & caches (Hands, Pose, Face)
pslRouter.get('/api/psl/model/hand_landmarker.task', async (_req: Request, res: Response) => {
  try {
    const modelBuffer = await fetchMediaPipeModel('hand_landmarker');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Length', String(modelBuffer.length));
    return res.send(modelBuffer);
  } catch (err: any) {
    console.error('PSL Hand Model Proxy Error:', err?.message || err);
    return res.status(502).json({
      error: 'MODEL_FETCH_FAILED',
      message: 'Could not load the MediaPipe hand landmarker model asset.',
    });
  }
});

pslRouter.get('/api/psl/model/pose_landmarker_lite.task', async (_req: Request, res: Response) => {
  try {
    const modelBuffer = await fetchMediaPipeModel('pose_landmarker_lite');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Length', String(modelBuffer.length));
    return res.send(modelBuffer);
  } catch (err: any) {
    console.error('PSL Pose Model Proxy Error:', err?.message || err);
    return res.status(502).json({
      error: 'MODEL_FETCH_FAILED',
      message: 'Could not load the MediaPipe pose landmarker model asset.',
    });
  }
});

pslRouter.get('/api/psl/model/face_landmarker.task', async (_req: Request, res: Response) => {
  try {
    const modelBuffer = await fetchMediaPipeModel('face_landmarker');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Length', String(modelBuffer.length));
    return res.send(modelBuffer);
  } catch (err: any) {
    console.error('PSL Face Model Proxy Error:', err?.message || err);
    return res.status(502).json({
      error: 'MODEL_FETCH_FAILED',
      message: 'Could not load the MediaPipe face landmarker model asset.',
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
      liveLandmarkDetection:
        'Multi-modal browser tracking: 2-hand 21-point HandLandmarker + upper-body PoseLandmarker + FaceLandmarker expression blendshapes',
      liveClassifier:
        'Temporal rolling motion analyzer (taps, outward/inward, upward/downward, circular, lateral wave, two-hand stacked/roof patterns) + body-relative anchor zones + 63D cosine k-NN custom sample calibration + optional Gemini multimodal sequence verification',
      dynamicTemporalModelNotice:
        'Dataset limitation notice: No large-scale labeled Pakistani PSL dynamic video/pose corpus is bundled locally. Built-in temporal rules + Gemini keyframe verification support calibrated everyday PSL signs/phrases and explicitly mark unrecognized gestures as Unrecognized Sign.',
      textToSign: 'Verified FESF/Deaf Reach PSL dictionary + Gemini PSL gloss translation (never invents missing signs)',
      imageRecognition: 'MediaPipe landmark overlay + Gemini Vision PSL gesture interpretation (refuses to guess when unclear)',
    },
  });
});

// Shared Text/Speech -> Verified PSL Sequence Handler
async function processTextToPSL(text: string, language: string) {
  // Fast deterministic path for verified FESF/Deaf Reach PSL signs & phrases (e.g., "Water needed")
  const verifiedSequence = resolveVerifiedPSLSequence(text, language);
  if (verifiedSequence) {
    return verifiedSequence;
  }

  const cacheKey = `psl_t2s_${language}_${text.trim().toLowerCase()}`;
  const cached = pslResponseCache.get(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  return deduplicateRequest(cacheKey, async () => {
    const ai = getGemini();
    if (!ai) {
      throw Object.assign(new Error('Gemini API key is not configured on the server for open-ended PSL translation.'), {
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
   - "Water needed" -> tokens ["WATER", "NEED"], pslGloss "[WATER] [NEED]"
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

  const payload = {
    success: true,
    source: 'gemini-psl-linguistic-engine',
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

  pslResponseCache.set(cacheKey, payload);
  return payload;
  });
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

// 7. Sign Glosses -> Natural English, Urdu, Roman Urdu & Pashto Sentences (Sign-to-Text & Voice)
pslRouter.post('/api/psl/sign-to-text', async (req: Request, res: Response) => {
  const { glosses, language = 'en', conversationContext = [] } = req.body;
  const tokens: string[] = Array.isArray(glosses)
    ? glosses.map((g) => String(g).trim()).filter(Boolean)
    : typeof glosses === 'string'
      ? glosses.split(/[,+\s]+/).map((g) => g.trim()).filter(Boolean)
      : [];

  if (tokens.length === 0) {
    return res.status(400).json({ error: 'At least one recognized PSL sign or gloss word is required.' });
  }

  const normalizedKey = tokens.map((t) => t.toUpperCase()).join(' ');
  const contextList: string[] = Array.isArray(conversationContext)
    ? conversationContext.map((c) => String(c).trim()).filter(Boolean).slice(-4)
    : [];

  // Fast verified mapping for core canonical PSL phrases when no prior conversation context modifies meaning
  const CANONICAL_SIGN_TO_TEXT: Record<
    string,
    { englishSentence: string; urduSentence: string; romanUrduSentence: string; pashtoSentence: string; explanation: string }
  > = {
    'ME WATER NEED': {
      englishSentence: 'I need water.',
      urduSentence: 'مجھے پانی چاہیے۔',
      romanUrduSentence: 'Mujhe paani chahiye.',
      pashtoSentence: 'ما ته اوبه پکار دي.',
      explanation: 'PSL Topic-Comment/SOV order ([ME] [WATER] [NEED]) translated to natural English, Urdu, and Roman Urdu.',
    },
    'WATER NEED': {
      englishSentence: 'I need water.',
      urduSentence: 'مجھے پانی چاہیے۔',
      romanUrduSentence: 'Mujhe paani chahiye.',
      pashtoSentence: 'اوبه پکار دي.',
      explanation: 'PSL [WATER] [NEED] converted to a polite drinking water request.',
    },
    'YOU HOW': {
      englishSentence: 'How are you?',
      urduSentence: 'آپ کیسے ہیں؟',
      romanUrduSentence: 'Aap kaise hain?',
      pashtoSentence: 'تاسو څنګه یاست؟',
      explanation: 'PSL [YOU] [HOW] with questioning eyebrow non-manual marker.',
    },
    'HOW': {
      englishSentence: 'How are you?',
      urduSentence: 'آپ کیسے ہیں؟',
      romanUrduSentence: 'Aap kaise hain?',
      pashtoSentence: 'تاسو څنګه یاست؟',
      explanation: 'Greeting inquiry using PSL [HOW] sign.',
    },
    'MY NAME': {
      englishSentence: 'My name is...',
      urduSentence: 'میرا نام ... ہے',
      romanUrduSentence: 'Mera naam ... hai.',
      pashtoSentence: 'زما نوم ... دی.',
      explanation: 'PSL possessive introduction ([MY] [NAME]) omitting linking verb "is".',
    },
    'ME HELP NEED': {
      englishSentence: 'I need help.',
      urduSentence: 'مجھے مدد چاہیے۔',
      romanUrduSentence: 'Mujhe madad chahiye.',
      pashtoSentence: 'زه مرستې ته اړتیا لرم.',
      explanation: 'PSL emergency/assistance SOV structure ([ME] [HELP] [NEED]).',
    },
    'HELP NEED': {
      englishSentence: 'I need help.',
      urduSentence: 'مجھے مدد چاہیے۔',
      romanUrduSentence: 'Mujhe madad chahiye.',
      pashtoSentence: 'مرستې ته اړتیا ده.',
      explanation: 'PSL urgent assistance sequence ([HELP] [NEED]).',
    },
    'THANK-YOU': {
      englishSentence: 'Thank you.',
      urduSentence: 'شکریہ۔',
      romanUrduSentence: 'Shukriya.',
      pashtoSentence: 'مننه.',
      explanation: 'Direct PSL gratitude sign ([THANK-YOU]).',
    },
    'YOU GO WHERE': {
      englishSentence: 'Where are you going?',
      urduSentence: 'آپ کہاں جا رہے ہیں؟',
      romanUrduSentence: 'Aap kahan ja rahe hain?',
      pashtoSentence: 'تاسو چیرته ځئ؟',
      explanation: 'PSL Wh-question order placing WHERE at the end ([YOU] [GO] [WHERE]).',
    },
  };

  if (contextList.length === 0 && CANONICAL_SIGN_TO_TEXT[normalizedKey]) {
    const fast = CANONICAL_SIGN_TO_TEXT[normalizedKey];
    return res.json({
      success: true,
      glosses: tokens,
      ...fast,
      source: 'verified-psl-grammar',
    });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server.',
    });
  }

  const systemInstruction = `You are a Pakistan Sign Language (PSL) Interpreter converting a sequence of recognized PSL sign glosses into natural, polite, grammatically complete spoken/written sentences in English, Urdu (اردو), Roman Urdu, and Pashto.

PSL glosses follow Topic-Comment / SOV order (for example: ["ME", "WATER", "NEED"] -> "I need water." / "مجھے پانی چاہیے۔" / "Mujhe paani chahiye.").

RULES:
1. Preserve the exact intended meaning of the gloss sequence without adding unrelated concepts.
2. Maintain conversational context from previous turns if provided (${contextList.length > 0 ? contextList.join(' | ') : 'None'}).
3. Produce:
   - "englishSentence": Natural English sentence
   - "urduSentence": قدرتی اور درست اردو جملہ
   - "romanUrduSentence": Natural Pakistani Roman Urdu sentence (e.g., "Mujhe paani chahiye.")
   - "pashtoSentence": طبیعي او سمه پښتو جمله
   - "explanation": Brief note explaining how the PSL glosses formed the sentence.
4. ${getGlobalLanguageDirective(language)}

OUTPUT VALID JSON ONLY:
{
  "englishSentence": "...",
  "urduSentence": "...",
  "romanUrduSentence": "...",
  "pashtoSentence": "...",
  "explanation": "..."
}`;

  const cacheKey = `psl_s2t_v2_${language}_${tokens.join('_').toLowerCase()}_${contextList.join('|').toLowerCase()}`;
  const cached = pslResponseCache.get(cacheKey);
  if (cached) {
    res.setHeader('X-Cache-Status', 'HIT');
    return res.json({ ...cached, cached: true });
  }

  try {
    const payload = await deduplicateRequest(cacheKey, async () => {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        'PSL Sign-to-Text',
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: `Convert these recognized PSL sign glosses into natural English, Urdu, Roman Urdu, and Pashto sentences:\nGlosses: ${JSON.stringify(tokens)}\nPrior conversation context: ${JSON.stringify(contextList)}`,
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
      return {
        success: true,
        glosses: tokens,
        englishSentence: parsed.englishSentence || tokens.join(' '),
        urduSentence: parsed.urduSentence || tokens.join(' '),
        romanUrduSentence: parsed.romanUrduSentence || parsed.englishSentence || tokens.join(' '),
        pashtoSentence: parsed.pashtoSentence || parsed.urduSentence || tokens.join(' '),
        explanation: parsed.explanation || 'Converted PSL gloss sequence into natural spoken grammar.',
      };
    });
    pslResponseCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error('PSL Sign-to-Text Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL sign-to-text');
  }
});

// 7B. Real-Time Live Camera Temporal Sequence + Optional Multimodal Frame Verification
pslRouter.post('/api/psl/live-translate', async (req: Request, res: Response) => {
  const {
    glosses = [],
    trajectoryEvents = [],
    facialCues = {},
    keyframesBase64 = [],
    conversationContext = [],
    verifyFrames = false,
    language = 'en',
  } = req.body;

  const cleanGlosses: string[] = Array.isArray(glosses)
    ? glosses.map((g) => String(g).trim()).filter(Boolean).slice(-16)
    : [];

  const validFrames: string[] = [];
  if (verifyFrames && Array.isArray(keyframesBase64)) {
    for (const rawFrame of keyframesBase64.slice(0, 3)) {
      if (typeof rawFrame !== 'string' || !rawFrame.trim()) continue;
      const check = validateBase64Payload(rawFrame, 'image/jpeg', ALLOWED_IMAGE_MIMES);
      if (check.ok) {
        validFrames.push(check.cleanBase64);
      }
    }
  }

  if (cleanGlosses.length === 0 && validFrames.length === 0) {
    return res.status(400).json({
      error: 'EMPTY_SEQUENCE',
      message: 'At least one recognized PSL gloss or captured camera keyframe is required.',
    });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server for contextual live PSL translation.',
    });
  }

  const contextList: string[] = Array.isArray(conversationContext)
    ? conversationContext.map((c) => String(c).trim()).filter(Boolean).slice(-5)
    : [];

  const telemetrySummary = Array.isArray(trajectoryEvents)
    ? trajectoryEvents.slice(-10).map((ev: any) => ({
        gloss: ev?.gloss || ev?.word || '',
        motion: ev?.motionPattern || 'hold',
        anchor: ev?.bodyAnchor || 'neutral',
        facialCue: ev?.facialCue || 'neutral',
        twoHanded: Boolean(ev?.twoHanded),
        confidence: typeof ev?.confidence === 'number' ? ev.confidence : 0,
      }))
    : [];

  const systemInstruction = `You are the PakLingo Real-Time Pakistan Sign Language (PSL / FESF / Deaf Reach) Multimodal Sequence Interpreter.

TASK:
1. If camera keyframes are attached alongside MediaPipe telemetry, inspect the actual visible hands, posture, and facial expression across the frames carefully:
   - Identify if a genuine PSL sign is clearly being performed.
   - CRITICAL ANTI-HALLUCINATION RULE: If the keyframes show NO hands, blurred hands, resting pose, or a gesture that does NOT match authentic PSL, set "recognized": false, "detectedSign": "Unrecognized Sign", and "confidenceScore": 0.15 (never invent a fake sign!).
2. Translate the accumulated recognized PSL gloss sequence + non-manual facial markers (${JSON.stringify(facialCues)}) + prior conversation context (${JSON.stringify(contextList)}) into natural, context-aware sentences in:
   - "englishSentence"
   - "urduSentence" (قدرتی اردو)
   - "romanUrduSentence" (natural Pakistani Roman Urdu, e.g., "Mujhe paani chahiye.", "Aap kaise hain?", "Mera naam ... hai.", "Mujhe madad chahiye.", "Shukriya.", "Aap kahan ja rahe hain?")
   - "pashtoSentence"
3. Keep the output concise, polite, and grounded strictly in the observed signs + context.
4. ${getGlobalLanguageDirective(language)}

OUTPUT VALID JSON ONLY:
{
  "recognized": true,
  "detectedSign": "Sign name or Unrecognized Sign",
  "detectedGloss": "GLOSS",
  "confidenceScore": 0.86,
  "englishSentence": "...",
  "urduSentence": "...",
  "romanUrduSentence": "...",
  "pashtoSentence": "...",
  "contextNote": "How facial cues, motion, and context shaped the sentence."
}`;

  try {
    const parts: any[] = validFrames.map((b64) => ({
      inlineData: { mimeType: 'image/jpeg', data: b64 },
    }));
    parts.push({
      text: `Analyze this live Pakistan Sign Language (PSL) session telemetry and produce contextual English, Urdu, Roman Urdu, and Pashto translations.
Recognized gloss buffer: ${JSON.stringify(cleanGlosses)}
Temporal motion & body-anchor events: ${JSON.stringify(telemetrySummary)}
Facial cues: ${JSON.stringify(facialCues)}
Prior conversation context: ${JSON.stringify(contextList)}
Verify camera keyframes strictly: ${verifyFrames && validFrames.length > 0 ? 'YES' : 'NO'}`,
    });

    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'PSL Live Sequence Translate',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: parts,
          config: getFastModelConfig(modelName, {
            systemInstruction,
            responseMimeType: 'application/json',
            abortSignal: signal,
          }),
        });
      },
      28000
    );

    const parsed = safeParseJsonResponse<any>(response, 'PSL live translate', usedModel);
    const recognized =
      parsed.recognized === false
        ? false
        : Boolean(parsed.recognized) || cleanGlosses.length > 0;
    const confidenceScore =
      typeof parsed.confidenceScore === 'number'
        ? Math.max(0, Math.min(1, parsed.confidenceScore))
        : recognized
          ? 0.82
          : 0.25;

    return res.json({
      success: true,
      recognized,
      detectedSign: parsed.detectedSign || (recognized ? cleanGlosses[cleanGlosses.length - 1] || 'PSL Sign' : 'Unrecognized Sign'),
      detectedGloss: parsed.detectedGloss || cleanGlosses[cleanGlosses.length - 1] || '',
      confidenceScore: Number(confidenceScore.toFixed(2)),
      glosses: cleanGlosses,
      englishSentence: parsed.englishSentence || '',
      urduSentence: parsed.urduSentence || '',
      romanUrduSentence: parsed.romanUrduSentence || '',
      pashtoSentence: parsed.pashtoSentence || '',
      contextNote: parsed.contextNote || 'Contextualized using PSL Topic-Comment grammar and facial expression cues.',
      modelHonestyNotice:
        'Uses MediaPipe multi-landmark temporal tracking + Gemini multimodal interpretation. Untrained signs outside the calibrated PSL lexicon are marked Unrecognized Sign.',
    });
  } catch (err: any) {
    console.error('PSL Live Translate Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL live translate');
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

  const cacheKey = `psl_ill_${language}_${phrase.toLowerCase()}`;
  const cached = pslResponseCache.get(cacheKey);
  if (cached) {
    res.setHeader('X-Cache-Status', 'HIT');
    return res.json({ ...cached, cached: true });
  }

  try {
    const payload = await deduplicateRequest(cacheKey, async () => {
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

      return {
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
      };
    });

    pslResponseCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error('PSL Illustration Error:', err?.message || err);
    return sendGeminiError(res, err, 'PSL instructional illustration');
  }
});
