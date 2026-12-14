import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  NormalizedLandmark,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import { PSL_VERIFIED_SIGNS, PSLSignEntry } from '../data/pslLibrary';

export interface CustomLandmarkSample {
  id: string;
  label: string;
  urdu: string;
  vector: number[];
  createdAt: string;
}

export type FacialExpressionCue = 'neutral' | 'question' | 'warm' | 'urgent';
export type BodyRelativeAnchor = 'forehead' | 'chin' | 'mouth' | 'chest' | 'shoulder' | 'neutral';
export type MotionPatternType =
  | 'hold'
  | 'tap'
  | 'outward'
  | 'inward'
  | 'upward'
  | 'downward'
  | 'wave'
  | 'circular'
  | 'nod'
  | 'shake';

export interface FacialSignals {
  faceDetected: boolean;
  expressionCue: FacialExpressionCue;
  eyebrowRaiseScore: number; // 0..1
  smileScore: number; // 0..1
  browFurrowScore: number; // 0..1
  headMotion: 'steady' | 'nod' | 'shake';
  noseAnchor?: { x: number; y: number };
  mouthAnchor?: { x: number; y: number };
  chinAnchor?: { x: number; y: number };
  foreheadAnchor?: { x: number; y: number };
}

export interface PostureSignals {
  poseDetected: boolean;
  shoulderMid?: { x: number; y: number };
  torsoScale: number;
  chestAnchor?: { x: number; y: number };
  leftShoulder?: { x: number; y: number };
  rightShoulder?: { x: number; y: number };
  landmarks?: NormalizedLandmark[];
}

export interface HandFrameObservation {
  handedness: 'Left' | 'Right' | 'Unknown';
  fingersExtended: [boolean, boolean, boolean, boolean, boolean];
  fingerCurlScores: [number, number, number, number, number]; // 0=curled, 1=open
  pinchThumbIndex: boolean;
  palmFacing: 'forward' | 'inward' | 'side' | 'up_down';
  wrist: { x: number; y: number; z: number };
  palmCenter: { x: number; y: number; z: number };
  indexTip: { x: number; y: number; z: number };
  bodyAnchor: BodyRelativeAnchor;
  featureVector: number[];
}

export interface TemporalObservation {
  timestamp: number;
  hands: HandFrameObservation[];
  posture: PostureSignals;
  face: FacialSignals;
}

export interface TrajectoryEventSummary {
  signId: string;
  gloss: string;
  word: string;
  urdu: string;
  confidence: number;
  motionPattern: MotionPatternType;
  bodyAnchor: BodyRelativeAnchor;
  facialCue: FacialExpressionCue;
  twoHanded: boolean;
  timestamp: number;
}

export interface LiveRecognitionPrediction {
  handsDetected: number;
  identified: boolean;
  unrecognizedSign: boolean;
  signId?: string;
  gloss?: string;
  word?: string;
  urdu?: string;
  romanUrdu?: string;
  pashto?: string;
  confidence: number; // 0..1
  modelSource:
    | 'temporal-psl-engine'
    | 'mediapipe-landmark-classifier'
    | 'custom-knn-sample'
    | 'none';
  fingerStates: [boolean, boolean, boolean, boolean, boolean];
  secondaryFingerStates?: [boolean, boolean, boolean, boolean, boolean];
  anchorZone: 'upper' | 'mid' | 'lower';
  bodyAnchor: BodyRelativeAnchor;
  motionPattern: MotionPatternType;
  facialCue: FacialExpressionCue;
  headMotion: 'steady' | 'nod' | 'shake';
  postureDetected: boolean;
  faceDetected: boolean;
  guidance: string;
  landmarks: NormalizedLandmark[][];
  handednessLabels: string[];
  poseLandmarks: NormalizedLandmark[];
  faceLandmarks: NormalizedLandmark[];
  featureVector: number[] | null;
}

export interface MultiModalVisionBundle {
  handLandmarker: HandLandmarker;
  poseLandmarker: PoseLandmarker | null;
  faceLandmarker: FaceLandmarker | null;
  activeTrackers: {
    hands: boolean;
    pose: boolean;
    face: boolean;
  };
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const UPPER_POSE_CONNECTIONS: Array<[number, number]> = [
  [11, 12], // shoulders
  [11, 13], [13, 15], // left arm
  [12, 14], [14, 16], // right arm
];

let videoLandmarkerPromise: Promise<HandLandmarker> | null = null;
let imageLandmarkerPromise: Promise<HandLandmarker> | null = null;
let videoBundlePromise: Promise<MultiModalVisionBundle> | null = null;
let wasmVisionPromise: Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>> | null = null;

function getWasmVision() {
  if (!wasmVisionPromise) {
    wasmVisionPromise = FilesetResolver.forVisionTasks('/mediapipe/wasm').catch((err) => {
      wasmVisionPromise = null;
      throw err;
    });
  }
  return wasmVisionPromise;
}

async function createHandLandmarker(runningMode: 'VIDEO' | 'IMAGE'): Promise<HandLandmarker> {
  const vision = await getWasmVision();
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

async function createPoseLandmarker(): Promise<PoseLandmarker | null> {
  try {
    const vision = await getWasmVision();
    try {
      return await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: '/api/psl/model/pose_landmarker_lite.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    } catch {
      return await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: '/api/psl/model/pose_landmarker_lite.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    }
  } catch {
    return null;
  }
}

async function createFaceLandmarker(): Promise<FaceLandmarker | null> {
  try {
    const vision = await getWasmVision();
    try {
      return await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: '/api/psl/model/face_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    } catch {
      return await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: '/api/psl/model/face_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    }
  } catch {
    return null;
  }
}

export function getVideoHandLandmarker(): Promise<HandLandmarker> {
  if (!videoLandmarkerPromise) {
    videoLandmarkerPromise = createHandLandmarker('VIDEO').catch((err) => {
      videoLandmarkerPromise = null;
      throw err;
    });
  }
  return videoLandmarkerPromise;
}

export function getImageHandLandmarker(): Promise<HandLandmarker> {
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = createHandLandmarker('IMAGE').catch((err) => {
      imageLandmarkerPromise = null;
      throw err;
    });
  }
  return imageLandmarkerPromise;
}

export function getMultiModalVideoVision(): Promise<MultiModalVisionBundle> {
  if (!videoBundlePromise) {
    videoBundlePromise = (async () => {
      const handLandmarker = await getVideoHandLandmarker();
      const [poseLandmarker, faceLandmarker] = await Promise.all([
        createPoseLandmarker(),
        createFaceLandmarker(),
      ]);
      return {
        handLandmarker,
        poseLandmarker,
        faceLandmarker,
        activeTrackers: {
          hands: true,
          pose: Boolean(poseLandmarker),
          face: Boolean(faceLandmarker),
        },
      };
    })().catch((err) => {
      videoBundlePromise = null;
      throw err;
    });
  }
  return videoBundlePromise;
}

function dist2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Extracts scale-invariant 63-dimensional wrist-centered landmark vector for KNN matching.
 */
export function extractNormalizedFeatureVector(landmarks: NormalizedLandmark[]): number[] {
  if (!landmarks || landmarks.length < 21) return [];
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const palmScale = Math.max(
    0.03,
    Math.hypot(
      middleMcp.x - wrist.x,
      middleMcp.y - wrist.y,
      (middleMcp.z || 0) - (wrist.z || 0)
    )
  );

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
  fingerCurlScores: [number, number, number, number, number];
  pinchThumbIndex: boolean;
  anchorZone: 'upper' | 'mid' | 'lower';
} {
  const wrist = landmarks[0];
  const palmScale = Math.max(0.04, dist2D(wrist, landmarks[9]));

  const thumbRatio =
    dist2D(landmarks[4], landmarks[17]) / Math.max(0.01, dist2D(landmarks[3], landmarks[17]));
  const thumbExtended = thumbRatio > 1.15 && dist2D(landmarks[4], landmarks[5]) > palmScale * 0.45;
  const thumbScore = Math.max(0, Math.min(1, (thumbRatio - 0.85) / 0.55));

  const analyzeFinger = (mcpIdx: number, pipIdx: number, tipIdx: number): [boolean, number] => {
    const dTip = dist2D(wrist, landmarks[tipIdx]);
    const dPip = dist2D(wrist, landmarks[pipIdx]);
    const dMcp = dist2D(wrist, landmarks[mcpIdx]);
    const extended = dTip > dPip * 1.07 && dTip > dMcp * 1.32;
    const score = Math.max(0, Math.min(1, (dTip / Math.max(0.01, dMcp) - 1.0) / 0.85));
    return [extended, score];
  };

  const [indexExtended, indexScore] = analyzeFinger(5, 6, 8);
  const [middleExtended, middleScore] = analyzeFinger(9, 10, 12);
  const [ringExtended, ringScore] = analyzeFinger(13, 14, 16);
  const [pinkyExtended, pinkyScore] = analyzeFinger(17, 18, 20);

  const pinchThumbIndex = dist2D(landmarks[4], landmarks[8]) < palmScale * 0.42;

  const avgY = (wrist.y + landmarks[9].y) / 2;
  const anchorZone: 'upper' | 'mid' | 'lower' =
    avgY < 0.36 ? 'upper' : avgY < 0.64 ? 'mid' : 'lower';

  return {
    fingersExtended: [
      thumbExtended,
      indexExtended,
      middleExtended,
      ringExtended,
      pinkyExtended,
    ],
    fingerCurlScores: [thumbScore, indexScore, middleScore, ringScore, pinkyScore],
    pinchThumbIndex,
    anchorZone,
  };
}

/**
 * Resolves exact body-relative zone (forehead, chin, mouth, chest, shoulder, neutral)
 * using live Face & Pose landmarks when available, falling back to normalized frame coords.
 */
export function resolveBodyRelativeAnchor(
  handPoint: { x: number; y: number },
  face: FacialSignals,
  posture: PostureSignals
): BodyRelativeAnchor {
  const refScale = Math.max(0.12, posture.torsoScale || 0.25);

  if (face.foreheadAnchor && dist2D(handPoint, face.foreheadAnchor) < refScale * 0.65) {
    return 'forehead';
  }
  if (face.mouthAnchor && dist2D(handPoint, face.mouthAnchor) < refScale * 0.45) {
    return 'mouth';
  }
  if (face.chinAnchor && dist2D(handPoint, face.chinAnchor) < refScale * 0.52) {
    return 'chin';
  }
  if (posture.chestAnchor) {
    const chestDist = dist2D(handPoint, posture.chestAnchor);
    if (chestDist < refScale * 0.65 || handPoint.y >= posture.chestAnchor.y - 0.04) {
      return 'chest';
    }
  }
  if (posture.leftShoulder && dist2D(handPoint, posture.leftShoulder) < refScale * 0.42) {
    return 'shoulder';
  }
  if (posture.rightShoulder && dist2D(handPoint, posture.rightShoulder) < refScale * 0.42) {
    return 'shoulder';
  }

  if (face.noseAnchor) {
    const dy = handPoint.y - face.noseAnchor.y;
    const dx = Math.abs(handPoint.x - face.noseAnchor.x);
    if (dy < -0.04 && dx < 0.24) return 'forehead';
    if (dy >= -0.04 && dy <= 0.12 && dx < 0.22) return 'chin';
    if (dy > 0.12 && dx < 0.26) return 'chest';
  }

  if (handPoint.y < 0.34) return 'forehead';
  if (handPoint.y < 0.56) return 'chin';
  if (handPoint.y < 0.78) return 'chest';
  return 'neutral';
}

export function extractPostureSignals(poseLandmarks?: NormalizedLandmark[]): PostureSignals {
  if (!poseLandmarks || poseLandmarks.length < 17) {
    return { poseDetected: false, torsoScale: 0.25 };
  }
  const ls = poseLandmarks[11];
  const rs = poseLandmarks[12];
  if (!ls || !rs) {
    return { poseDetected: false, torsoScale: 0.25 };
  }
  const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const shoulderWidth = Math.max(0.12, dist2D(ls, rs));
  const chestAnchor = {
    x: shoulderMid.x,
    y: shoulderMid.y + shoulderWidth * 0.42,
  };
  return {
    poseDetected: true,
    shoulderMid,
    torsoScale: shoulderWidth,
    chestAnchor,
    leftShoulder: { x: ls.x, y: ls.y },
    rightShoulder: { x: rs.x, y: rs.y },
    landmarks: poseLandmarks,
  };
}

export function extractFacialSignals(
  faceLandmarks?: NormalizedLandmark[],
  blendshapes?: Array<{ categoryName: string; score: number }>,
  noseHistory: Array<{ x: number; y: number; t: number }> = []
): FacialSignals {
  if (!faceLandmarks || faceLandmarks.length < 200) {
    return {
      faceDetected: false,
      expressionCue: 'neutral',
      eyebrowRaiseScore: 0,
      smileScore: 0,
      browFurrowScore: 0,
      headMotion: 'steady',
    };
  }

  const findScore = (name: string) =>
    blendshapes?.find((b) => b.categoryName === name)?.score ?? 0;

  const browRaise = Math.min(
    1,
    (findScore('browInnerUp') + findScore('browOuterUpLeft') + findScore('browOuterUpRight')) / 1.4
  );
  const smile = Math.min(1, (findScore('mouthSmileLeft') + findScore('mouthSmileRight')) / 1.1);
  const browFurrow = Math.min(1, (findScore('browDownLeft') + findScore('browDownRight')) / 1.1);

  let expressionCue: FacialExpressionCue = 'neutral';
  if (browRaise >= 0.35) expressionCue = 'question';
  else if (browFurrow >= 0.38) expressionCue = 'urgent';
  else if (smile >= 0.32) expressionCue = 'warm';

  // Detect head nod / head shake over recent nose frames
  let headMotion: 'steady' | 'nod' | 'shake' = 'steady';
  if (noseHistory.length >= 8) {
    const xs = noseHistory.map((n) => n.x);
    const ys = noseHistory.map((n) => n.y);
    const dx = Math.max(...xs) - Math.min(...xs);
    const dy = Math.max(...ys) - Math.min(...ys);
    if (dx > 0.032 && dx > dy * 1.6) headMotion = 'shake';
    else if (dy > 0.028 && dy > dx * 1.5) headMotion = 'nod';
  }

  const foreheadLm = faceLandmarks[10]; // top forehead
  const noseLm = faceLandmarks[1];
  const mouthLm = faceLandmarks[13];
  const chinLm = faceLandmarks[152];

  return {
    faceDetected: true,
    expressionCue,
    eyebrowRaiseScore: Number(browRaise.toFixed(2)),
    smileScore: Number(smile.toFixed(2)),
    browFurrowScore: Number(browFurrow.toFixed(2)),
    headMotion,
    foreheadAnchor: foreheadLm ? { x: foreheadLm.x, y: foreheadLm.y } : undefined,
    noseAnchor: noseLm ? { x: noseLm.x, y: noseLm.y } : undefined,
    mouthAnchor: mouthLm ? { x: mouthLm.x, y: mouthLm.y } : undefined,
    chinAnchor: chinLm ? { x: chinLm.x, y: chinLm.y } : undefined,
  };
}

/**
 * Classifies single-frame 21-point hand landmarks (used for Image Upload & baseline fallback).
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
      unrecognizedSign: false,
      confidence: 0,
      modelSource: 'none',
      fingerStates: [false, false, false, false, false],
      anchorZone: 'lower',
      bodyAnchor: 'neutral',
      motionPattern: 'hold',
      facialCue: 'neutral',
      headMotion: 'steady',
      postureDetected: false,
      faceDetected: false,
      guidance: 'No hand detected — bring your hand clearly into the camera frame with good lighting.',
      landmarks: [],
      handednessLabels: [],
      poseLandmarks: [],
      faceLandmarks: [],
      featureVector: null,
    };
  }

  const primary = allHandLandmarks[0];
  const { fingersExtended, pinchThumbIndex, anchorZone } = analyzeFingerStates(primary);
  const featureVector = extractNormalizedFeatureVector(primary);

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
        unrecognizedSign: false,
        signId: bestSample.id,
        gloss: bestSample.label.toUpperCase(),
        word: bestSample.label,
        urdu: bestSample.urdu || bestSample.label,
        confidence: Math.min(0.99, Number(((bestSim - 0.75) / 0.25).toFixed(2))),
        modelSource: 'custom-knn-sample',
        fingerStates: fingersExtended,
        anchorZone,
        bodyAnchor: anchorZone === 'upper' ? 'forehead' : anchorZone === 'mid' ? 'chin' : 'chest',
        motionPattern: hasLateralMotion ? 'wave' : 'hold',
        facialCue: 'neutral',
        headMotion: 'steady',
        postureDetected: false,
        faceDetected: false,
        guidance: `Matched calibrated PSL sample "${bestSample.label}".`,
        landmarks: allHandLandmarks,
        handednessLabels: allHandLandmarks.map((_, idx) => `H${idx + 1}`),
        poseLandmarks: [],
        faceLandmarks: [],
        featureVector,
      };
    }
  }

  let bestMatch: { entry: PSLSignEntry; score: number } | null = null;
  for (const entry of PSL_VERIFIED_SIGNS) {
    const sig = entry.landmarkSignature;
    if (!sig) continue;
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

    let score = 0.8 + (matchedFingers / checkedFingers) * 0.08;
    if (sig.anchorZone && sig.anchorZone !== 'any') {
      if (sig.anchorZone === anchorZone) {
        score += 0.09;
      } else {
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
      unrecognizedSign: false,
      signId: bestMatch.entry.id,
      gloss: bestMatch.entry.gloss,
      word: bestMatch.entry.word,
      urdu: bestMatch.entry.urdu,
      pashto: bestMatch.entry.pashto,
      confidence: Math.min(0.97, Number(bestMatch.score.toFixed(2))),
      modelSource: 'mediapipe-landmark-classifier',
      fingerStates: fingersExtended,
      anchorZone,
      bodyAnchor: anchorZone === 'upper' ? 'forehead' : anchorZone === 'mid' ? 'chin' : 'chest',
      motionPattern: hasLateralMotion ? 'wave' : 'hold',
      facialCue: 'neutral',
      headMotion: 'steady',
      postureDetected: false,
      faceDetected: false,
      guidance: `Recognized "${bestMatch.entry.word}" from 21-point hand landmarks.`,
      landmarks: allHandLandmarks,
      handednessLabels: allHandLandmarks.map((_, idx) => `H${idx + 1}`),
      poseLandmarks: [],
      faceLandmarks: [],
      featureVector,
    };
  }

  return {
    handsDetected: allHandLandmarks.length,
    identified: false,
    unrecognizedSign: true,
    confidence: 0.34,
    modelSource: 'mediapipe-landmark-classifier',
    fingerStates: fingersExtended,
    anchorZone,
    bodyAnchor: anchorZone === 'upper' ? 'forehead' : anchorZone === 'mid' ? 'chin' : 'chest',
    motionPattern: hasLateralMotion ? 'wave' : 'hold',
    facialCue: 'neutral',
    headMotion: 'steady',
    postureDetected: false,
    faceDetected: false,
    guidance: 'Unrecognized Sign — gesture does not match a calibrated static PSL prototype.',
    landmarks: allHandLandmarks,
    handednessLabels: allHandLandmarks.map((_, idx) => `H${idx + 1}`),
    poseLandmarks: [],
    faceLandmarks: [],
    featureVector,
  };
}

/**
 * Rolling Temporal Sequence Analyzer for Continuous Pakistan Sign Language (PSL) Movements.
 * Evaluates both-hand trajectories, body-relative zones (Face + Pose), and non-manual facial expressions.
 */
export class TemporalPSLRecognizer {
  private buffer: TemporalObservation[] = [];
  private noseHistory: Array<{ x: number; y: number; t: number }> = [];
  private readonly maxFrames = 28; // ~1.8–2.3s rolling window at 12-15fps

  reset(): void {
    this.buffer = [];
    this.noseHistory = [];
  }

  private estimateMotionPattern(frames: TemporalObservation[]): MotionPatternType {
    const withHands = frames.filter((f) => f.hands.length > 0);
    if (withHands.length < 4) return 'hold';

    const pts = withHands.map((f) => f.hands[0].palmCenter);
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);

    const spreadX = Math.max(...xs) - Math.min(...xs);
    const spreadY = Math.max(...ys) - Math.min(...ys);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const netDx = last.x - first.x;
    const netDy = last.y - first.y;
    const netDz = last.z - first.z;

    // Count direction reversals on X and Y for wave/tap oscillations
    let xReversals = 0;
    let yReversals = 0;
    for (let i = 2; i < pts.length; i++) {
      const prevDx = pts[i - 1].x - pts[i - 2].x;
      const currDx = pts[i].x - pts[i - 1].x;
      if (Math.abs(prevDx) > 0.004 && Math.abs(currDx) > 0.004 && prevDx * currDx < 0) {
        xReversals++;
      }
      const prevDy = pts[i - 1].y - pts[i - 2].y;
      const currDy = pts[i].y - pts[i - 1].y;
      if (Math.abs(prevDy) > 0.004 && Math.abs(currDy) > 0.004 && prevDy * currDy < 0) {
        yReversals++;
      }
    }

    if (spreadX > 0.045 && spreadY > 0.045 && xReversals >= 1 && yReversals >= 1) {
      return 'circular';
    }
    if (spreadX > 0.045 && xReversals >= 2) {
      return 'wave';
    }
    if (spreadY > 0.025 && yReversals >= 2) {
      return 'tap';
    }
    if (netDy < -0.045 && Math.abs(netDy) > spreadX * 0.8) {
      return 'upward';
    }
    if (netDy > 0.045 && Math.abs(netDy) > spreadX * 0.8) {
      return 'downward';
    }
    // Moving forward/closer to camera (negative Z delta in MediaPipe or slight downward release)
    if (netDz < -0.03 || (spreadX > 0.04 && Math.abs(netDx) > 0.04)) {
      return 'outward';
    }
    if (netDz > 0.03) {
      return 'inward';
    }

    const latestFace = withHands[withHands.length - 1].face;
    if (latestFace.headMotion === 'nod') return 'nod';
    if (latestFace.headMotion === 'shake') return 'shake';

    return 'hold';
  }

  private detectTwoHandPattern(
    hands: HandFrameObservation[]
  ): 'stacked_lift' | 'roof' | 'symmetric_palms' | 'none' {
    if (hands.length < 2) return 'none';
    const [h1, h2] = hands;
    const palmDist = dist2D(h1.palmCenter, h2.palmCenter);
    const tipDist = dist2D(h1.indexTip, h2.indexTip);

    const h1OpenCount = h1.fingersExtended.filter(Boolean).length;
    const h2OpenCount = h2.fingersExtended.filter(Boolean).length;

    // Stacked (HELP: closed fist / thumb-up resting over open palm)
    const oneClosedOneOpen =
      (h1OpenCount <= 1 && h2OpenCount >= 4) || (h2OpenCount <= 1 && h1OpenCount >= 4);
    if (oneClosedOneOpen && palmDist < 0.22) {
      return 'stacked_lift';
    }

    // Roof (HOME: both open palms whose fingertips meet near center above wrists)
    if (
      h1OpenCount >= 4 &&
      h2OpenCount >= 4 &&
      tipDist < 0.14 &&
      h1.indexTip.y < h1.wrist.y &&
      h2.indexTip.y < h2.wrist.y &&
      palmDist > 0.06
    ) {
      return 'roof';
    }

    // Symmetric Open Palms (HOW / BOOK / FAMILY)
    if (h1OpenCount >= 4 && h2OpenCount >= 4 && palmDist < 0.36) {
      return 'symmetric_palms';
    }

    return 'none';
  }

  processFrame(input: {
    handLandmarks: NormalizedLandmark[][];
    handedness?: Array<Array<{ categoryName?: string }>>;
    poseLandmarks?: NormalizedLandmark[];
    faceLandmarks?: NormalizedLandmark[];
    faceBlendshapes?: Array<{ categoryName: string; score: number }>;
    timestamp?: number;
  }): LiveRecognitionPrediction {
    const now = input.timestamp || performance.now();
    const posture = extractPostureSignals(input.poseLandmarks);

    if (input.faceLandmarks && input.faceLandmarks[1]) {
      this.noseHistory.push({
        x: input.faceLandmarks[1].x,
        y: input.faceLandmarks[1].y,
        t: now,
      });
      if (this.noseHistory.length > 18) this.noseHistory.shift();
    } else if (this.noseHistory.length > 0 && now - this.noseHistory[this.noseHistory.length - 1].t > 800) {
      this.noseHistory = [];
    }

    const face = extractFacialSignals(
      input.faceLandmarks,
      input.faceBlendshapes,
      this.noseHistory
    );

    const hands: HandFrameObservation[] = (input.handLandmarks || []).slice(0, 2).map((lms, idx) => {
      const { fingersExtended, fingerCurlScores, pinchThumbIndex } = analyzeFingerStates(lms);
      const wrist = { x: lms[0].x, y: lms[0].y, z: lms[0].z || 0 };
      const palmCenter = { x: lms[9].x, y: lms[9].y, z: lms[9].z || 0 };
      const indexTip = { x: lms[8].x, y: lms[8].y, z: lms[8].z || 0 };
      const handLabelRaw = input.handedness?.[idx]?.[0]?.categoryName;
      const handedness: 'Left' | 'Right' | 'Unknown' =
        handLabelRaw === 'Left' || handLabelRaw === 'Right' ? handLabelRaw : 'Unknown';

      const dxPalm = Math.abs(lms[5].x - lms[17].x);
      const dyPalm = Math.abs(lms[5].y - lms[17].y);
      const palmFacing: HandFrameObservation['palmFacing'] =
        dxPalm > dyPalm * 1.3 ? 'forward' : dxPalm < 0.04 ? 'side' : 'up_down';

      return {
        handedness,
        fingersExtended,
        fingerCurlScores,
        pinchThumbIndex,
        palmFacing,
        wrist,
        palmCenter,
        indexTip,
        bodyAnchor: resolveBodyRelativeAnchor(palmCenter, face, posture),
        featureVector: extractNormalizedFeatureVector(lms),
      };
    });

    this.buffer.push({
      timestamp: now,
      hands,
      posture,
      face,
    });
    if (this.buffer.length > this.maxFrames) {
      this.buffer.shift();
    }

    if (hands.length === 0) {
      return {
        handsDetected: 0,
        identified: false,
        unrecognizedSign: false,
        confidence: 0,
        modelSource: 'none',
        fingerStates: [false, false, false, false, false],
        anchorZone: 'mid',
        bodyAnchor: 'neutral',
        motionPattern: 'hold',
        facialCue: face.expressionCue,
        headMotion: face.headMotion,
        postureDetected: posture.poseDetected,
        faceDetected: face.faceDetected,
        guidance: 'No hands detected — bring one or both hands clearly into the camera view.',
        landmarks: [],
        handednessLabels: [],
        poseLandmarks: input.poseLandmarks || [],
        faceLandmarks: input.faceLandmarks || [],
        featureVector: null,
      };
    }

    const primary = hands[0];
    const motionPattern = this.estimateMotionPattern(this.buffer);
    const twoHandPattern = this.detectTwoHandPattern(hands);
    const anchorZone: 'upper' | 'mid' | 'lower' =
      primary.bodyAnchor === 'forehead'
        ? 'upper'
        : primary.bodyAnchor === 'chin' || primary.bodyAnchor === 'mouth'
          ? 'mid'
          : 'lower';

    const handednessLabels = hands.map((h, i) =>
      h.handedness !== 'Unknown' ? h.handedness[0] : `H${i + 1}`
    );

    const buildOutput = (
      partial: Partial<LiveRecognitionPrediction> & {
        identified: boolean;
        confidence: number;
        guidance: string;
      }
    ): LiveRecognitionPrediction => ({
      handsDetected: hands.length,
      unrecognizedSign: !partial.identified,
      modelSource: 'temporal-psl-engine',
      fingerStates: primary.fingersExtended,
      secondaryFingerStates: hands[1]?.fingersExtended,
      anchorZone,
      bodyAnchor: primary.bodyAnchor,
      motionPattern,
      facialCue: face.expressionCue,
      headMotion: face.headMotion,
      postureDetected: posture.poseDetected,
      faceDetected: face.faceDetected,
      landmarks: input.handLandmarks,
      handednessLabels,
      poseLandmarks: input.poseLandmarks || [],
      faceLandmarks: input.faceLandmarks || [],
      featureVector: primary.featureVector,
      ...partial,
    });

    // Temporal Motion + Multi-Modal PSL Sequence Rules (FESF / Deaf Reach aligned)
    const [thumb, index, middle, ring, pinky] = primary.fingersExtended;
    const fourOpen = index && middle && ring && pinky;
    const openPalm = thumb && fourOpen;
    const indexOnly = !thumb && index && !middle && !ring && !pinky;
    const twoFingers = !thumb && index && middle && !ring && !pinky;
    const wWaterShape = !thumb && index && middle && ring && !pinky;
    const thumbUpFist = thumb && !index && !middle && !ring && !pinky;
    const closedFist = !thumb && !index && !middle && !ring && !pinky;

    // 1. Two-Handed PSL Gestures
    if (twoHandPattern === 'stacked_lift') {
      const conf = motionPattern === 'upward' ? 0.93 : 0.85;
      return buildOutput({
        identified: true,
        signId: 'help',
        gloss: 'HELP',
        word: 'Help',
        urdu: 'مدد',
        romanUrdu: 'Madad',
        pashto: 'مرسته',
        confidence: conf,
        guidance: `Detected two-handed PSL "HELP" (fist on open palm${motionPattern === 'upward' ? ' lifting upward' : ''}).`,
      });
    }

    if (twoHandPattern === 'roof') {
      return buildOutput({
        identified: true,
        signId: 'home',
        gloss: 'HOME',
        word: 'Home',
        urdu: 'گھر',
        romanUrdu: 'Ghar',
        pashto: 'کور',
        confidence: 0.88,
        guidance: 'Detected two-handed peaked roof shape for PSL "HOME".',
      });
    }

    if (
      twoHandPattern === 'symmetric_palms' &&
      (face.expressionCue === 'question' || motionPattern === 'upward' || motionPattern === 'outward')
    ) {
      return buildOutput({
        identified: true,
        signId: 'how_are_you',
        gloss: 'HOW',
        word: 'How are you?',
        urdu: 'آپ کیسے ہیں؟',
        romanUrdu: 'Aap kaise hain?',
        pashto: 'تاسو څنګه یاست؟',
        confidence: face.expressionCue === 'question' ? 0.91 : 0.82,
        guidance: 'Detected two-handed upturned palms' + (face.expressionCue === 'question' ? ' + raised question eyebrows (HOW).' : ' (HOW).'),
      });
    }

    // 2. Body-Anchored + Motion PSL Signs
    // Assalam-o-Alaikum (open palm near forehead moving outward or held respectfully)
    if (fourOpen && primary.bodyAnchor === 'forehead') {
      const conf = motionPattern === 'outward' ? 0.93 : 0.87;
      return buildOutput({
        identified: true,
        signId: 'salam',
        gloss: 'ASSALAM-O-ALAIKUM',
        word: 'Assalam-o-Alaikum',
        urdu: 'السلام علیکم',
        romanUrdu: 'Assalam-o-Alaikum',
        pashto: 'السلام علیکم',
        confidence: conf,
        guidance: 'Detected open palm at forehead zone for PSL "Assalam-o-Alaikum".',
      });
    }

    // Water (3-finger W near chin/mouth) vs Number 3 (chest/neutral steady)
    if (wWaterShape) {
      if (primary.bodyAnchor === 'chin' || primary.bodyAnchor === 'mouth') {
        const conf = motionPattern === 'tap' ? 0.94 : 0.86;
        return buildOutput({
          identified: true,
          signId: 'water',
          gloss: 'WATER',
          word: 'Water',
          urdu: 'پانی',
          romanUrdu: 'Paani',
          pashto: 'اوبه',
          confidence: conf,
          guidance: `Detected 3-finger W handshape at chin/mouth for PSL "Water"${motionPattern === 'tap' ? ' (tapping)' : ''}.`,
        });
      }
      return buildOutput({
        identified: true,
        signId: 'num_3',
        gloss: 'THREE (3)',
        word: '3 (Three)',
        urdu: '۳ (تین)',
        romanUrdu: 'Teen (3)',
        pashto: '۳ (درې)',
        confidence: 0.84,
        guidance: 'Detected 3 fingers extended in neutral space for "3 (Three)".',
      });
    }

    // Food / Eat (pinched fingertips near mouth)
    if (primary.pinchThumbIndex && (primary.bodyAnchor === 'mouth' || primary.bodyAnchor === 'chin')) {
      return buildOutput({
        identified: true,
        signId: 'food',
        gloss: 'FOOD / EAT',
        word: 'Food / Eat',
        urdu: 'کھانا',
        romanUrdu: 'Khana',
        pashto: 'خواړه',
        confidence: motionPattern === 'tap' ? 0.9 : 0.83,
        guidance: 'Detected clustered fingertips at mouth for PSL "Food / Eat".',
      });
    }

    // Thank You (flat open hand at chin/mouth moving outward or warm smile)
    if (fourOpen && (primary.bodyAnchor === 'chin' || primary.bodyAnchor === 'mouth')) {
      const conf = motionPattern === 'outward' || face.expressionCue === 'warm' ? 0.93 : 0.86;
      return buildOutput({
        identified: true,
        signId: 'thank_you',
        gloss: 'THANK-YOU',
        word: 'Thank you',
        urdu: 'شکریہ',
        romanUrdu: 'Shukriya',
        pashto: 'مننه',
        confidence: conf,
        guidance: 'Detected open palm near chin moving forward for PSL "Thank you".',
      });
    }

    // Please (open palm at chest with circular motion) vs My (open palm steady/inward at chest)
    if (fourOpen && primary.bodyAnchor === 'chest') {
      if (motionPattern === 'circular') {
        return buildOutput({
          identified: true,
          signId: 'please',
          gloss: 'PLEASE',
          word: 'Please',
          urdu: 'براہِ کرم',
          romanUrdu: 'Barah-e-karam / Meherbani',
          pashto: 'مهرباني',
          confidence: 0.89,
          guidance: 'Detected circular open-palm motion on chest for PSL "Please".',
        });
      }
      if (motionPattern === 'inward' || motionPattern === 'hold') {
        return buildOutput({
          identified: true,
          signId: 'my',
          gloss: 'MY',
          word: 'My',
          urdu: 'میرا',
          romanUrdu: 'Mera',
          pashto: 'زما',
          confidence: 0.84,
          guidance: 'Detected flat open palm placed on chest for PSL "My".',
        });
      }
    }

    // Sorry (closed fist at chest with circular motion)
    if (closedFist && primary.bodyAnchor === 'chest' && motionPattern === 'circular') {
      return buildOutput({
        identified: true,
        signId: 'sorry',
        gloss: 'SORRY',
        word: 'Sorry',
        urdu: 'معاف کیجیے',
        romanUrdu: 'Maaf kijiye',
        pashto: 'بښنه غواړم',
        confidence: 0.86,
        guidance: 'Detected circular fist at chest for PSL "Sorry".',
      });
    }

    // Need (hooked index pulling downward at chest)
    const hookedIndex =
      !middle &&
      !ring &&
      !pinky &&
      primary.fingerCurlScores[1] >= 0.42 &&
      primary.fingerCurlScores[1] < 0.85 &&
      (motionPattern === 'downward' || primary.bodyAnchor === 'chest');
    if (hookedIndex && motionPattern === 'downward') {
      return buildOutput({
        identified: true,
        signId: 'need',
        gloss: 'NEED',
        word: 'Need',
        urdu: 'چاہیے / ضرورت',
        romanUrdu: 'Chahiye / Zaroorat',
        pashto: 'پکار / اړتیا',
        confidence: 0.86,
        guidance: 'Detected downward hooked-index pull at chest for PSL "Need".',
      });
    }

    // Single Index Finger signs (WHERE / ME / YOU / GO / 1)
    if (indexOnly) {
      if (motionPattern === 'wave' || (face.expressionCue === 'question' && primary.bodyAnchor !== 'chest')) {
        return buildOutput({
          identified: true,
          signId: 'where',
          gloss: 'WHERE',
          word: 'Where',
          urdu: 'کہاں',
          romanUrdu: 'Kahan',
          pashto: 'چیرته',
          confidence: face.expressionCue === 'question' ? 0.91 : 0.84,
          guidance: 'Detected lateral wagging index' + (face.expressionCue === 'question' ? ' + raised eyebrows for "Where?".' : ' for "Where?".'),
        });
      }
      if (primary.bodyAnchor === 'chest' && (motionPattern === 'inward' || motionPattern === 'hold' || motionPattern === 'tap')) {
        return buildOutput({
          identified: true,
          signId: 'i_me',
          gloss: 'ME',
          word: 'I / Me',
          urdu: 'میں',
          romanUrdu: 'Main',
          pashto: 'زه',
          confidence: 0.89,
          guidance: 'Detected index finger pointing to chest for PSL "I / Me".',
        });
      }
      if (motionPattern === 'outward') {
        return buildOutput({
          identified: true,
          signId: 'go',
          gloss: 'GO',
          word: 'Go / Going',
          urdu: 'جانا',
          romanUrdu: 'Jana / Ja rahe hain',
          pashto: 'تلل',
          confidence: 0.84,
          guidance: 'Detected forward index sweep for PSL "Go / Going".',
        });
      }
      if (primary.bodyAnchor === 'shoulder' || primary.bodyAnchor === 'neutral') {
        return buildOutput({
          identified: true,
          signId: 'you',
          gloss: 'YOU',
          word: 'You',
          urdu: 'آپ',
          romanUrdu: 'Aap',
          pashto: 'تاسو',
          confidence: 0.82,
          guidance: 'Detected forward-oriented index finger for PSL "You".',
        });
      }
      return buildOutput({
        identified: true,
        signId: 'num_1',
        gloss: 'ONE (1)',
        word: '1 (One)',
        urdu: '۱ (ایک)',
        romanUrdu: 'Ek (1)',
        pashto: '۱ (یو)',
        confidence: 0.83,
        guidance: 'Detected upright index finger for "1 (One)".',
      });
    }

    // Two Fingers (NAME with tap motion vs Number 2)
    if (twoFingers) {
      if (motionPattern === 'tap' || primary.bodyAnchor === 'chest') {
        return buildOutput({
          identified: true,
          signId: 'name',
          gloss: 'NAME',
          word: 'Name',
          urdu: 'نام',
          romanUrdu: 'Naam',
          pashto: 'نوم',
          confidence: motionPattern === 'tap' ? 0.88 : 0.81,
          guidance: 'Detected two-finger sign at chest/tap for PSL "Name".',
        });
      }
      return buildOutput({
        identified: true,
        signId: 'num_2',
        gloss: 'TWO (2)',
        word: '2 (Two)',
        urdu: '۲ (دو)',
        romanUrdu: 'Do (2)',
        pashto: '۲ (دوه)',
        confidence: 0.84,
        guidance: 'Detected index + middle V handshape for "2 (Two)".',
      });
    }

    // Thumbs-up YES
    if (thumbUpFist) {
      return buildOutput({
        identified: true,
        signId: 'yes',
        gloss: 'YES',
        word: 'Yes',
        urdu: 'ہاں',
        romanUrdu: 'Haan',
        pashto: 'هو',
        confidence: face.headMotion === 'nod' ? 0.92 : 0.85,
        guidance: 'Detected thumbs-up fist' + (face.headMotion === 'nod' ? ' + head nod' : '') + ' for PSL "Yes".',
      });
    }

    // Emergency shake / Stop / Open 5
    if (openPalm && motionPattern === 'wave') {
      return buildOutput({
        identified: true,
        signId: 'emergency',
        gloss: 'EMERGENCY',
        word: 'Emergency',
        urdu: 'ایمرجنسی',
        romanUrdu: 'Emergency / Madad',
        pashto: 'بېړنی حالت',
        confidence: face.expressionCue === 'urgent' ? 0.9 : 0.82,
        guidance: 'Detected brisk shaking open hand for PSL "Emergency".',
      });
    }

    if (openPalm && primary.palmFacing === 'forward' && motionPattern === 'hold') {
      return buildOutput({
        identified: true,
        signId: 'stop',
        gloss: 'STOP / WAIT',
        word: 'Stop / Wait',
        urdu: 'رکو / انتظار',
        romanUrdu: 'Ruko / Intezaar',
        pashto: 'ودریږئ',
        confidence: 0.82,
        guidance: 'Detected open forward-facing palm for PSL "Stop / Wait".',
      });
    }

    // Fall back to static/kNN classifier (handles custom 63D k-NN samples and remaining signatures)
    const fallback = classifyPSLLandmarks(
      input.handLandmarks,
      [],
      motionPattern === 'wave' || motionPattern === 'shake'
    );
    if (fallback.identified) {
      return buildOutput({
        identified: true,
        signId: fallback.signId,
        gloss: fallback.gloss,
        word: fallback.word,
        urdu: fallback.urdu,
        pashto: fallback.pashto,
        confidence: fallback.confidence,
        modelSource: fallback.modelSource,
        guidance: fallback.guidance,
      });
    }

    return buildOutput({
      identified: false,
      confidence: 0.36,
      guidance: `Unrecognized Sign (${primary.bodyAnchor}, ${motionPattern}) — perform a clear PSL sign or click Verify Sequence with AI.`,
    });
  }
}

/**
 * Draws lightweight multi-modal PSL landmarks (two hands + subtle shoulder posture + facial cue badge)
 * onto the video overlay canvas.
 */
export function drawMultiModalPSLOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  prediction: LiveRecognitionPrediction,
  mirror = false
): void {
  ctx.clearRect(0, 0, width, height);

  // 1. Subtle upper-body shoulder/arm frame (Pose)
  if (prediction.poseLandmarks && prediction.poseLandmarks.length >= 17) {
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.45)';
    ctx.setLineDash([4, 4]);
    for (const [a, b] of UPPER_POSE_CONNECTIONS) {
      const p1 = prediction.poseLandmarks[a];
      const p2 = prediction.poseLandmarks[b];
      if (!p1 || !p2 || (p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;
      ctx.beginPath();
      ctx.moveTo((mirror ? 1 - p1.x : p1.x) * width, p1.y * height);
      ctx.lineTo((mirror ? 1 - p2.x : p2.x) * width, p2.y * height);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Minimal facial brow/mouth marker when FaceLandmarker detects expression cues
  if (prediction.faceLandmarks && prediction.faceLandmarks.length >= 200) {
    const facePts = [70, 63, 105, 336, 296, 300, 61, 291]; // eyebrows & mouth corners
    ctx.save();
    ctx.fillStyle =
      prediction.facialCue === 'question'
        ? '#f59e0b'
        : prediction.facialCue === 'urgent'
          ? '#fb7185'
          : '#34d399';
    for (const idx of facePts) {
      const pt = prediction.faceLandmarks[idx];
      if (!pt) continue;
      ctx.beginPath();
      ctx.arc((mirror ? 1 - pt.x : pt.x) * width, pt.y * height, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Both Hands 21-point Skeletons
  const handColors = prediction.identified ? ['#10b981', '#06b6d4'] : ['#0d9488', '#0284c7'];
  prediction.landmarks.forEach((landmarks, handIdx) => {
    const color = handColors[handIdx % handColors.length];
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = color;

    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const p1 = landmarks[startIdx];
      const p2 = landmarks[endIdx];
      if (!p1 || !p2) continue;
      ctx.beginPath();
      ctx.moveTo((mirror ? 1 - p1.x : p1.x) * width, p1.y * height);
      ctx.lineTo((mirror ? 1 - p2.x : p2.x) * width, p2.y * height);
      ctx.stroke();
    }

    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      const x = (mirror ? 1 - lm.x : lm.x) * width;
      const y = lm.y * height;
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.beginPath();
      ctx.arc(x, y, isTip ? 4.8 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = isTip ? '#f59e0b' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = color;
      ctx.stroke();
    }

    // Handedness badge next to wrist
    const wrist = landmarks[0];
    if (wrist) {
      const wx = (mirror ? 1 - wrist.x : wrist.x) * width;
      const wy = Math.min(height - 10, wrist.y * height + 16);
      const label = prediction.handednessLabels[handIdx] || `H${handIdx + 1}`;
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.fillStyle = color;
      ctx.fillText(label, wx - 6, wy);
    }
  });
}

/**
 * Legacy helper for single-hand image upload canvas overlay.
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
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = accentColor;
    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const p1 = landmarks[startIdx];
      const p2 = landmarks[endIdx];
      if (!p1 || !p2) continue;
      ctx.beginPath();
      ctx.moveTo((mirror ? 1 - p1.x : p1.x) * width, p1.y * height);
      ctx.lineTo((mirror ? 1 - p2.x : p2.x) * width, p2.y * height);
      ctx.stroke();
    }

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

/**
 * Captures a compact 320x240 JPEG snapshot from the live video element (base64 without data URL prefix)
 * for optional server-side multimodal PSL sequence verification — never streams raw HD video.
 */
export function captureCompactFrameSnapshot(
  video: HTMLVideoElement | null,
  maxWidth = 320,
  maxHeight = 240,
  quality = 0.68
): string | null {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }
  const scale = Math.min(maxWidth / video.videoWidth, maxHeight / video.videoHeight, 1);
  const targetW = Math.max(64, Math.round(video.videoWidth * scale));
  const targetH = Math.max(48, Math.round(video.videoHeight * scale));
  const offscreen = document.createElement('canvas');
  offscreen.width = targetW;
  offscreen.height = targetH;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, targetW, targetH);
  const dataUrl = offscreen.toDataURL('image/jpeg', quality);
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : null;
}
