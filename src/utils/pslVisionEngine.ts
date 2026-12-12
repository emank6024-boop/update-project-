import { FilesetResolver, HandLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { PSL_VERIFIED_SIGNS, PSLSignEntry } from '../data/pslLibrary';

export interface CustomLandmarkSample {
  id: string;
  label: string;
  urdu: string;
  vector: number[];
  createdAt: string;
}

export interface LiveRecognitionPrediction {
  handsDetected: number;
  identified: boolean;
  signId?: string;
  word?: string;
  urdu?: string;
  pashto?: string;
  confidence: number; // 0..1
  modelSource: 'mediapipe-landmark-classifier' | 'custom-knn-sample' | 'none';
  fingerStates: [boolean, boolean, boolean, boolean, boolean];
  anchorZone: 'upper' | 'mid' | 'lower';
  guidance: string;
  landmarks: NormalizedLandmark[][];
  featureVector: number[] | null;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // Pinky & Palm
];

let videoLandmarkerPromise: Promise<HandLandmarker> | null = null;
let imageLandmarkerPromise: Promise<HandLandmarker> | null = null;

async function createLandmarker(runningMode: 'VIDEO' | 'IMAGE'): Promise<HandLandmarker> {
  const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  try {
    return await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: '/api/psl/model/hand_landmarker.task',
        delegate: 'GPU',
      },
      runningMode,
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  } catch {
    // Fallback to CPU delegate if WebGL/GPU unavailable
    return await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: '/api/psl/model/hand_landmarker.task',
        delegate: 'CPU',
      },
      runningMode,
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  }
}

export function getVideoHandLandmarker(): Promise<HandLandmarker> {
  if (!videoLandmarkerPromise) {
    videoLandmarkerPromise = createLandmarker('VIDEO').catch((err) => {
      videoLandmarkerPromise = null;
      throw err;
    });
  }
  return videoLandmarkerPromise;
}

export function getImageHandLandmarker(): Promise<HandLandmarker> {
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = createLandmarker('IMAGE').catch((err) => {
      imageLandmarkerPromise = null;
      throw err;
    });
  }
  return imageLandmarkerPromise;
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Extracts scale-invariant 63-dimensional wrist-centered landmark vector for KNN matching.
 */
export function extractNormalizedFeatureVector(landmarks: NormalizedLandmark[]): number[] {
  if (!landmarks || landmarks.length < 21) return [];
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const palmScale = Math.max(0.03, Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y, (middleMcp.z || 0) - (wrist.z || 0)));

  const vec: number[] = [];
  for (let i = 0; i < 21; i++) {
    const lm = landmarks[i];
    vec.push((lm.x - wrist.x) / palmScale);
    vec.push((lm.y - wrist.y) / palmScale);
    vec.push(((lm.z || 0) - (wrist.z || 0)) / palmScale);
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Computes finger extension booleans [thumb, index, middle, ring, pinky]
 * using wrist-to-tip vs wrist-to-PIP ratios (invariant to hand size & camera distance).
 */
export function analyzeFingerStates(landmarks: NormalizedLandmark[]): {
  fingersExtended: [boolean, boolean, boolean, boolean, boolean];
  pinchThumbIndex: boolean;
  anchorZone: 'upper' | 'mid' | 'lower';
} {
  const wrist = landmarks[0];
  const palmScale = Math.max(0.04, dist2D(wrist, landmarks[9]));

  // Thumb: compare distance from thumb tip (4) to pinky MCP (17) vs thumb IP (3) to pinky MCP (17)
  const thumbExtended =
    dist2D(landmarks[4], landmarks[17]) > dist2D(landmarks[3], landmarks[17]) * 1.15 &&
    dist2D(landmarks[4], landmarks[5]) > palmScale * 0.45;

  const isFingerExtended = (mcpIdx: number, pipIdx: number, tipIdx: number): boolean => {
    const dTip = dist2D(wrist, landmarks[tipIdx]);
    const dPip = dist2D(wrist, landmarks[pipIdx]);
    const dMcp = dist2D(wrist, landmarks[mcpIdx]);
    return dTip > dPip * 1.08 && dTip > dMcp * 1.35;
  };

  const indexExtended = isFingerExtended(5, 6, 8);
  const middleExtended = isFingerExtended(9, 10, 12);
  const ringExtended = isFingerExtended(13, 14, 16);
  const pinkyExtended = isFingerExtended(17, 18, 20);

  const pinchThumbIndex = dist2D(landmarks[4], landmarks[8]) < palmScale * 0.42;

  // Vertical anchor zone in normalized video coordinates (0=top, 1=bottom)
  const avgY = (wrist.y + landmarks[9].y) / 2;
  const anchorZone: 'upper' | 'mid' | 'lower' =
    avgY < 0.36 ? 'upper' : avgY < 0.64 ? 'mid' : 'lower';

  return {
    fingersExtended: [thumbExtended, indexExtended, middleExtended, ringExtended, pinkyExtended],
    pinchThumbIndex,
    anchorZone,
  };
}

/**
 * Classifies detected 21-point hand landmarks against:
 * 1) User-recorded custom PSL KNN samples (if any, cosine sim >= 0.90)
 * 2) Calibrated verified PSL geometric landmark prototypes
 * Returns identified: false when uncertain — never invents a guess.
 */
export function classifyPSLLandmarks(
  allHandLandmarks: NormalizedLandmark[][],
  customSamples: CustomLandmarkSample[] = [],
  hasLateralMotion = false
): LiveRecognitionPrediction {
  if (!allHandLandmarks || allHandLandmarks.length === 0) {
    return {
      handsDetected: 0,
      identified: false,
      confidence: 0,
      modelSource: 'none',
      fingerStates: [false, false, false, false, false],
      anchorZone: 'lower',
      guidance: 'No hand detected — bring your hand clearly into the camera frame with good lighting.',
      landmarks: [],
      featureVector: null,
    };
  }

  const primary = allHandLandmarks[0];
  const { fingersExtended, pinchThumbIndex, anchorZone } = analyzeFingerStates(primary);
  const featureVector = extractNormalizedFeatureVector(primary);

  // 1. Check Custom KNN samples first (real cosine similarity on normalized 63D skeleton)
  if (customSamples.length > 0 && featureVector.length === 63) {
    let bestSample: CustomLandmarkSample | null = null;
    let bestSim = 0;
    for (const sample of customSamples) {
      const sim = cosineSimilarity(featureVector, sample.vector);
      if (sim > bestSim) {
        bestSim = sim;
        bestSample = sample;
      }
    }
    if (bestSample && bestSim >= 0.90) {
      return {
        handsDetected: allHandLandmarks.length,
        identified: true,
        signId: bestSample.id,
        word: bestSample.label,
        urdu: bestSample.urdu || bestSample.label,
        confidence: Math.min(0.99, Number(((bestSim - 0.75) / 0.25).toFixed(2))),
        modelSource: 'custom-knn-sample',
        fingerStates: fingersExtended,
        anchorZone,
        guidance: `Matched calibrated PSL sample "${bestSample.label}".`,
        landmarks: allHandLandmarks,
        featureVector,
      };
    }
  }

  // 2. Match against calibrated PSL verified landmark signatures
  let bestMatch: { entry: PSLSignEntry; score: number } | null = null;

  for (const entry of PSL_VERIFIED_SIGNS) {
    const sig = entry.landmarkSignature;
    if (!sig) continue;

    // If sign requires thumb-index pinch, enforce it
    if (sig.pinchThumbIndex && !pinchThumbIndex) continue;
    if (sig.requiresMotion && !hasLateralMotion) continue;

    const mask = sig.strictMask || [true, true, true, true, true];
    let matchedFingers = 0;
    let checkedFingers = 0;
    let mismatch = false;

    for (let i = 0; i < 5; i++) {
      if (!mask[i]) continue;
      checkedFingers++;
      if (fingersExtended[i] === sig.fingersExtended[i]) {
        matchedFingers++;
      } else {
        mismatch = true;
      }
    }

    if (mismatch || checkedFingers === 0) continue;

    let score = 0.80 + (matchedFingers / checkedFingers) * 0.08;

    // Anchor zone bonus / penalty so e.g. Assalam-o-Alaikum (upper), Thank You (mid), Please (lower) are separated cleanly
    if (sig.anchorZone && sig.anchorZone !== 'any') {
      if (sig.anchorZone === anchorZone) {
        score += 0.09;
      } else {
        // Do not confuse upper-head vs lower-chest signs with identical 5-finger pose
        continue;
      }
    } else {
      score += 0.04;
    }

    if (!bestMatch || score > bestMatch.score) {
      bestMatch = { entry, score };
    }
  }

  if (bestMatch && bestMatch.score >= 0.78) {
    return {
      handsDetected: allHandLandmarks.length,
      identified: true,
      signId: bestMatch.entry.id,
      word: bestMatch.entry.word,
      urdu: bestMatch.entry.urdu,
      pashto: bestMatch.entry.pashto,
      confidence: Math.min(0.97, Number(bestMatch.score.toFixed(2))),
      modelSource: 'mediapipe-landmark-classifier',
      fingerStates: fingersExtended,
      anchorZone,
      guidance: `Recognized "${bestMatch.entry.word}" from 21-point hand landmarks.`,
      landmarks: allHandLandmarks,
      featureVector,
    };
  }

  return {
    handsDetected: allHandLandmarks.length,
    identified: false,
    confidence: 0.35,
    modelSource: 'mediapipe-landmark-classifier',
    fingerStates: fingersExtended,
    anchorZone,
    guidance: 'Hands detected — hold a clear PSL sign steady or calibrate a custom sign sample.',
    landmarks: allHandLandmarks,
    featureVector,
  };
}

/**
 * Draws 21 MediaPipe hand landmarks & anatomical bone connections onto an overlay canvas.
 */
export function drawHandLandmarksOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  allLandmarks: NormalizedLandmark[][],
  mirror = false,
  accentColor = '#0d9488'
): void {
  ctx.clearRect(0, 0, width, height);
  if (!allLandmarks || allLandmarks.length === 0) return;

  for (const landmarks of allLandmarks) {
    // Draw bone lines
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = accentColor;
    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const p1 = landmarks[startIdx];
      const p2 = landmarks[endIdx];
      if (!p1 || !p2) continue;
      const x1 = (mirror ? 1 - p1.x : p1.x) * width;
      const y1 = p1.y * height;
      const x2 = (mirror ? 1 - p2.x : p2.x) * width;
      const y2 = p2.y * height;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Draw landmark joints
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      const x = (mirror ? 1 - lm.x : lm.x) * width;
      const y = lm.y * height;
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.beginPath();
      ctx.arc(x, y, isTip ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = isTip ? '#f59e0b' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = accentColor;
      ctx.stroke();
    }
  }
}
