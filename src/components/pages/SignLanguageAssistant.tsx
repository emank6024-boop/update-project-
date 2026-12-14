import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  HandHelping,
  Search,
  RefreshCw,
  AlertCircle,
  Mic,
  Square,
  Upload,
  Camera,
  Play,
  Pause,
  RotateCcw,
  SkipBack,
  SkipForward,
  CheckCircle2,
  BookOpen,
  MessageSquareText,
  SwitchCamera,
  Plus,
  Trash2,
  Sparkles,
  Volume2,
  AlertTriangle,
  Undo2,
  X,
  Copy,
  Check,
  Bookmark,
  Activity,
  Info,
} from 'lucide-react';
import { LanguageCode } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useVoiceSettings } from '../../context/VoiceSettingsContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { getAuthHeaders, workspaceService } from '../../lib/workspaceService';
import { saveFeatureHistoryItem, loadFeatureHistory, FeatureHistoryItem } from '../../lib/firestoreService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';
import {
  useDebouncedValue,
  useAbortableRequest,
  isAbortError,
  getCachedSearchResult,
  setCachedSearchResult,
  buildSearchCacheKey,
} from '../../utils/useOptimizedSearch';
import { getLocalizedLanguageDisplay } from '../../data/languages';
import { MediaAttachmentZone, UploadedMediaItem } from '../MediaAttachmentZone';
import {
  PSL_CATEGORIES,
  PSL_VERIFIED_SIGNS,
  PSLCategoryId,
  PSLSignEntry,
} from '../../data/pslLibrary';
import {
  CustomLandmarkSample,
  LiveRecognitionPrediction,
  MultiModalVisionBundle,
  TemporalPSLRecognizer,
  TrajectoryEventSummary,
  captureCompactFrameSnapshot,
  classifyPSLLandmarks,
  drawHandLandmarksOverlay,
  drawMultiModalPSLOverlay,
  getImageHandLandmarker,
  getMultiModalVideoVision,
} from '../../utils/pslVisionEngine';
import { PSLSignStage, PSLStageSignData } from '../psl/PSLSignStage';

interface SignLanguageAssistantProps {
  selectedLanguage: LanguageCode;
}

type PSLTabMode = 'text' | 'live' | 'upload' | 'voice' | 'sign_to_text' | 'library';

export const SignLanguageAssistant: React.FC<SignLanguageAssistantProps> = ({ selectedLanguage }) => {
  const { user } = useAuth();
  const { isRTL, t } = useLanguage();
  const {
    speak,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
    isSpeaking,
    isPaused,
    isLoadingAudio,
    activeSourceId,
  } = useVoiceSettings();

  const [activeTab, setActiveTab] = useState<PSLTabMode>('live');
  const [error, setError] = useState<string | null>(null);

  const textToSignReq = useAbortableRequest();
  const aiAidReq = useAbortableRequest();
  const voiceToSignReq = useAbortableRequest();
  const signToTextReq = useAbortableRequest();
  const liveTranslateReq = useAbortableRequest();

  // ---------------- A. TEXT TO SIGN STATE ----------------
  const [textInput, setTextInput] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [textResult, setTextResult] = useState<any>(null);
  const [activeSignIdx, setActiveSignIdx] = useState(0);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [isPlayingSeq, setIsPlayingSeq] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [aiAidLoading, setAiAidLoading] = useState(false);
  const [aiAidByIdx, setAiAidByIdx] = useState<Record<number, PSLStageSignData>>({});

  // ---------------- B. LIVE CAMERA RECOGNITION STATE ----------------
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'loading' | 'running' | 'paused'>('idle');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [videoDevices, setVideoDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [trackerCapabilities, setTrackerCapabilities] = useState<{ hands: boolean; pose: boolean; face: boolean }>({
    hands: true,
    pose: false,
    face: false,
  });
  const [liveFps, setLiveFps] = useState<number>(0);
  const [livePrediction, setLivePrediction] = useState<LiveRecognitionPrediction | null>(null);
  const [recognizedWords, setRecognizedWords] = useState<
    Array<{
      id: string;
      gloss: string;
      word: string;
      urdu: string;
      romanUrdu?: string;
      confidence: number;
      motionPattern: string;
      bodyAnchor: string;
      facialCue: string;
    }>
  >([]);
  const [trajectoryEvents, setTrajectoryEvents] = useState<TrajectoryEventSummary[]>([]);
  const [liveTranslation, setLiveTranslation] = useState<{
    recognized: boolean;
    detectedSign?: string;
    confidenceScore?: number;
    englishSentence: string;
    urduSentence: string;
    romanUrduSentence: string;
    pashtoSentence?: string;
    contextNote?: string;
  } | null>(null);
  const [liveTranslating, setLiveTranslating] = useState(false);
  const [conversationContext, setConversationContext] = useState<string[]>([]);
  const [liveTtsLang, setLiveTtsLang] = useState<'ur' | 'en'>(selectedLanguage === 'en' ? 'en' : 'ur');
  const [copiedLive, setCopiedLive] = useState(false);
  const [savedLiveToast, setSavedLiveToast] = useState<string | null>(null);
  const [savedLiveHistory, setSavedLiveHistory] = useState<FeatureHistoryItem[]>([]);
  const [customSamples, setCustomSamples] = useState<CustomLandmarkSample[]>([]);
  const [newSampleWord, setNewSampleWord] = useState('');
  const [newSampleUrdu, setNewSampleUrdu] = useState('');
  const [autoAppendLive, setAutoAppendLive] = useState(true);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const liveRafRef = useRef<number | null>(null);
  const temporalRecognizerRef = useRef<TemporalPSLRecognizer>(new TemporalPSLRecognizer());
  const keyframeBufferRef = useRef<string[]>([]);
  const lastKeyframeTimeRef = useRef<number>(0);
  const lastInferenceTimeRef = useRef<number>(0);
  const cameraStatusRef = useRef(cameraStatus);
  const customSamplesRef = useRef(customSamples);
  const autoAppendRef = useRef(autoAppendLive);
  const stabilityRef = useRef<{ signKey: string; count: number; lastCommittedAt: number; lastCommittedKey: string }>({
    signKey: '',
    count: 0,
    lastCommittedAt: 0,
    lastCommittedKey: '',
  });

  useEffect(() => {
    cameraStatusRef.current = cameraStatus;
  }, [cameraStatus]);

  useEffect(() => {
    customSamplesRef.current = customSamples;
  }, [customSamples]);

  useEffect(() => {
    autoAppendRef.current = autoAppendLive;
  }, [autoAppendLive]);

  useEffect(() => {
    const items = loadFeatureHistory('tools', user?.id).filter(
      (item) => item.topic === 'psl_live_session'
    );
    setSavedLiveHistory(items.slice(0, 6));
  }, [user?.id]);

  // ---------------- C. UPLOAD IMAGE STATE ----------------
  const [uploadedItems, setUploadedItems] = useState<UploadedMediaItem[]>([]);
  const activeUpload = uploadedItems[0] || null;
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadResult, setUploadResult] = useState<any>(null);
  const [uploadLandmarksInfo, setUploadLandmarksInfo] = useState<LiveRecognitionPrediction | null>(null);
  const uploadImgRef = useRef<HTMLImageElement | null>(null);
  const uploadCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // ---------------- D. VOICE TO SIGN STATE ----------------
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceResult, setVoiceResult] = useState<any>(null);
  const [voiceSignIdx, setVoiceSignIdx] = useState(0);
  const [voicePlaying, setVoicePlaying] = useState(false);

  // ---------------- E. SIGN TO TEXT & VOICE STATE ----------------
  const [glossQueue, setGlossQueue] = useState<string[]>(['ME', 'WATER', 'NEED']);
  const [signToTextLoading, setSignToTextLoading] = useState(false);
  const [signToTextResult, setSignToTextResult] = useState<{
    englishSentence: string;
    urduSentence: string;
    romanUrduSentence?: string;
    pashtoSentence: string;
    explanation: string;
  } | null>(null);

  // ---------------- F. LEARN PSL LIBRARY STATE ----------------
  const [selectedCategory, setSelectedCategory] = useState<PSLCategoryId | 'all'>('all');
  const [libraryQuery, setLibraryQuery] = useState('');
  const debouncedLibraryQuery = useDebouncedValue(libraryQuery, 240);
  const [selectedLesson, setSelectedLesson] = useState<PSLSignEntry>(PSL_VERIFIED_SIGNS[0]);
  const [lessonStepIdx, setLessonStepIdx] = useState(0);
  const [lessonPlaying, setLessonPlaying] = useState(true);
  const [quizChoice, setQuizChoice] = useState<string | null>(null);

  const quickExamples = useMemo(
    () => [
      { label: t('psl.exWaterNeeded', 'Water needed'), query: 'Water needed' },
      { label: t('psl.exNeedWater', 'I need water'), query: 'I need water' },
      { label: t('psl.exThankYou', 'Thank you'), query: 'Thank you' },
      { label: t('psl.exNeedHelp', 'I need help'), query: 'I need help' },
      { label: t('psl.exSalam', 'Assalam-o-Alaikum'), query: 'Assalam-o-Alaikum' },
      { label: t('psl.exHospital', 'Where is the hospital?'), query: 'Where is the hospital?' },
    ],
    [t]
  );

  // ---------------- CLEANUP CAMERA & VOICE ON UNMOUNT / TAB CHANGE ----------------
  const stopLiveCamera = useCallback(() => {
    if (liveRafRef.current !== null) {
      cancelAnimationFrame(liveRafRef.current);
      liveRafRef.current = null;
    }
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((tr) => tr.stop());
      liveStreamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    if (liveCanvasRef.current) {
      const ctx = liveCanvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, liveCanvasRef.current.width, liveCanvasRef.current.height);
    }
    temporalRecognizerRef.current.reset();
    keyframeBufferRef.current = [];
    stabilityRef.current = { signKey: '', count: 0, lastCommittedAt: 0, lastCommittedKey: '' };
    setCameraStatus('idle');
    setLivePrediction(null);
    setLiveFps(0);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveCamera();
      stopSpeaking();
    };
  }, [stopLiveCamera, stopSpeaking]);

  const handleTabChange = (nextTab: PSLTabMode) => {
    if (nextTab !== 'live' && cameraStatus !== 'idle') {
      stopLiveCamera();
    }
    setError(null);
    setActiveTab(nextTab);
  };

  // ---------------- A. TEXT TO SIGN LOGIC ----------------
  const handleTextToSign = useCallback(
    async (overrideText?: string) => {
      const query = (overrideText !== undefined ? overrideText : textInput).trim();
      if (!query) return;

      setError(null);
      setAiAidByIdx({});

      const cacheKey = buildSearchCacheKey({ text: query, language: selectedLanguage });
      const cached = getCachedSearchResult<any>('psl_text_to_sign', cacheKey, user?.id);
      if (cached) {
        setTextResult(cached);
        setActiveSignIdx(0);
        setActiveStepIdx(0);
        setIsPlayingSeq(Array.isArray(cached.signs) && cached.signs.length > 0);
        return;
      }

      const { signal, isCurrent } = textToSignReq.nextSignal();
      setTextLoading(true);
      try {
        const res = await apiFetch('/api/psl/text-to-sign', {
          method: 'POST',
          headers: getAuthHeaders(),
          signal,
          body: JSON.stringify({
            text: query,
            language: selectedLanguage,
          }),
        });
        const data = await parseApiJsonOrThrow(
          res,
          '/api/psl/text-to-sign',
          t('psl.errLookupFailed', 'Sign language translation failed.')
        );
        if (!isCurrent()) return;

        setCachedSearchResult('psl_text_to_sign', cacheKey, data, 180_000, user?.id);
        setTextResult(data);
        setActiveSignIdx(0);
        setActiveStepIdx(0);
        setIsPlayingSeq(Array.isArray(data.signs) && data.signs.length > 0);
        Telemetry.trackEvent('psl_text_to_sign', {
          feature: 'sign_language',
          language: selectedLanguage,
          summary: query.slice(0, 80),
        });
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setError(err.message || t('psl.errLookupProcess', 'Error translating sentence into PSL.'));
      } finally {
        if (isCurrent()) {
          setTextLoading(false);
        }
      }
    },
    [selectedLanguage, t, textInput, textToSignReq, user?.id]
  );

  // Sequential playback timer for Text-to-Sign
  useEffect(() => {
    if (!isPlayingSeq || !textResult?.signs?.length) return;
    const totalSigns = textResult.signs.length;
    const current = textResult.signs[activeSignIdx];
    const currentStepsCount = current?.steps?.length || 1;
    const intervalMs = Math.max(700, Math.round(2000 / playbackSpeed));

    const timer = window.setInterval(() => {
      setActiveStepIdx((prevStep) => {
        if (prevStep + 1 < currentStepsCount) {
          return prevStep + 1;
        }
        setActiveSignIdx((prevSign) => {
          if (prevSign + 1 < totalSigns) {
            return prevSign + 1;
          }
          setIsPlayingSeq(false);
          return prevSign;
        });
        return 0;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [activeSignIdx, isPlayingSeq, playbackSpeed, textResult]);

  const handleRequestAiIllustration = async (signIdx: number, phrase: string) => {
    const { signal, isCurrent } = aiAidReq.nextSignal();
    setAiAidLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/psl/illustration', {
        method: 'POST',
        headers: getAuthHeaders(),
        signal,
        body: JSON.stringify({ phrase, language: selectedLanguage }),
      });
      const data = await parseApiJsonOrThrow(res, '/api/psl/illustration', 'Could not generate AI visual cue.');
      if (!isCurrent()) return;
      setAiAidByIdx((prev) => ({
        ...prev,
        [signIdx]: {
          word: data.phrase || phrase,
          gloss: phrase.toUpperCase(),
          verified: false,
          isUnverifiedAiAid: true,
          sourceReference: data.disclaimer,
          handShape: data.handShape,
          facialExpression: data.facialCue,
          instruction: data.disclaimer,
          pose: data.pose,
          steps: (data.visualSteps || []).map((st: any) => ({
            title: st.title || 'Instructional Cue',
            detail: st.detail || '',
            handPose: data.pose,
          })),
        },
      }));
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setError(err.message || 'Could not generate AI instructional aid.');
    } finally {
      if (isCurrent()) {
        setAiAidLoading(false);
      }
    }
  };

  // ---------------- B. LIVE CAMERA MULTI-MODAL TEMPORAL LOOP ----------------
  const refreshVideoDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      setVideoDevices(cams);
    } catch {
      // Ignore permission-restricted enumerateDevices failures
    }
  }, []);

  const translateLiveSequence = useCallback(
    async (
      wordsList: typeof recognizedWords,
      eventsList: TrajectoryEventSummary[],
      useKeyframes = false
    ) => {
      const glosses = wordsList.map((w) => w.gloss || w.word);
      const frames = useKeyframes ? keyframeBufferRef.current.slice(-3) : [];
      if (glosses.length === 0 && frames.length === 0) return;

      // Fast canonical preview immediately before/alongside server refinement
      const joined = glosses.map((g) => g.toUpperCase()).join(' ');
      const quickCanonical: Record<
        string,
        { englishSentence: string; urduSentence: string; romanUrduSentence: string }
      > = {
        'ME WATER NEED': {
          englishSentence: 'I need water.',
          urduSentence: 'مجھے پانی چاہیے۔',
          romanUrduSentence: 'Mujhe paani chahiye.',
        },
        'YOU HOW': {
          englishSentence: 'How are you?',
          urduSentence: 'آپ کیسے ہیں؟',
          romanUrduSentence: 'Aap kaise hain?',
        },
        HOW: {
          englishSentence: 'How are you?',
          urduSentence: 'آپ کیسے ہیں؟',
          romanUrduSentence: 'Aap kaise hain?',
        },
        'MY NAME': {
          englishSentence: 'My name is...',
          urduSentence: 'میرا نام ... ہے',
          romanUrduSentence: 'Mera naam ... hai.',
        },
        'ME HELP NEED': {
          englishSentence: 'I need help.',
          urduSentence: 'مجھے مدد چاہیے۔',
          romanUrduSentence: 'Mujhe madad chahiye.',
        },
        'THANK-YOU': {
          englishSentence: 'Thank you.',
          urduSentence: 'شکریہ۔',
          romanUrduSentence: 'Shukriya.',
        },
        'YOU GO WHERE': {
          englishSentence: 'Where are you going?',
          urduSentence: 'آپ کہاں جا رہے ہیں؟',
          romanUrduSentence: 'Aap kahan ja rahe hain?',
        },
      };

      if (!useKeyframes && conversationContext.length === 0 && quickCanonical[joined]) {
        setLiveTranslation({
          recognized: true,
          detectedSign: glosses[glosses.length - 1],
          confidenceScore: 0.92,
          ...quickCanonical[joined],
          contextNote: 'Matched verified PSL Topic-Comment phrase structure.',
        });
        return;
      }

      const { signal, isCurrent } = liveTranslateReq.nextSignal();
      setLiveTranslating(true);
      try {
        const res = await apiFetch('/api/psl/live-translate', {
          method: 'POST',
          headers: getAuthHeaders(),
          signal,
          body: JSON.stringify({
            glosses,
            trajectoryEvents: eventsList.slice(-8),
            facialCues: {
              expressionCue: livePrediction?.facialCue || 'neutral',
              headMotion: livePrediction?.headMotion || 'steady',
            },
            keyframesBase64: frames,
            verifyFrames: useKeyframes,
            conversationContext: conversationContext.slice(-4),
            language: selectedLanguage,
          }),
        });
        const data = await parseApiJsonOrThrow<any>(
          res,
          '/api/psl/live-translate',
          'Could not translate live PSL sequence.'
        );
        if (!isCurrent()) return;
        setLiveTranslation({
          recognized: Boolean(data.recognized),
          detectedSign: data.detectedSign,
          confidenceScore: data.confidenceScore,
          englishSentence: data.englishSentence || '',
          urduSentence: data.urduSentence || '',
          romanUrduSentence: data.romanUrduSentence || '',
          pashtoSentence: data.pashtoSentence || '',
          contextNote: data.contextNote,
        });
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setError(err?.message || 'Live PSL translation failed.');
      } finally {
        if (isCurrent()) {
          setLiveTranslating(false);
        }
      }
    },
    [
      conversationContext,
      livePrediction?.facialCue,
      livePrediction?.headMotion,
      liveTranslateReq,
      selectedLanguage,
    ]
  );

  // Auto-translate whenever recognizedWords updates
  useEffect(() => {
    if (recognizedWords.length === 0) {
      setLiveTranslation(null);
      return;
    }
    const timer = window.setTimeout(() => {
      translateLiveSequence(recognizedWords, trajectoryEvents, false);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [recognizedWords, trajectoryEvents, translateLiveSequence]);

  const runLiveDetectionLoop = useCallback(
    (visionBundle: MultiModalVisionBundle, activeFacing: 'user' | 'environment') => {
      let lastVideoTime = -1;
      let frameCounter = 0;
      let tickCounter = 0;
      let fpsWindowStart = performance.now();
      let cachedPoseLandmarks: any[] = [];
      let cachedFaceLandmarks: any[] = [];
      let cachedFaceBlendshapes: any[] = [];

      const tick = () => {
        if (cameraStatusRef.current === 'idle') return;

        const video = liveVideoRef.current;
        const canvas = liveCanvasRef.current;
        const nowMs = performance.now();

        if (
          cameraStatusRef.current === 'running' &&
          video &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          nowMs - lastInferenceTimeRef.current >= 75
        ) {
          lastInferenceTimeRef.current = nowMs;
          if (canvas && (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }

          if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            tickCounter += 1;
            try {
              const handRes = visionBundle.handLandmarker.detectForVideo(video, nowMs);
              const allHandLandmarks = handRes?.landmarks || [];

              // Run Pose & Face every 2nd inference tick (~6–7Hz) to keep CPU lightweight
              if (tickCounter % 2 === 1) {
                if (visionBundle.poseLandmarker) {
                  const poseRes = visionBundle.poseLandmarker.detectForVideo(video, nowMs);
                  cachedPoseLandmarks = poseRes?.landmarks?.[0] || [];
                }
                if (visionBundle.faceLandmarker) {
                  const faceRes = visionBundle.faceLandmarker.detectForVideo(video, nowMs);
                  cachedFaceLandmarks = faceRes?.faceLandmarks?.[0] || [];
                  cachedFaceBlendshapes = faceRes?.faceBlendshapes?.[0]?.categories || [];
                }
              }
              const poseLandmarks = cachedPoseLandmarks;
              const faceLandmarks = cachedFaceLandmarks;
              const faceBlendshapes = cachedFaceBlendshapes;

              // Primary check against Temporal PSL Engine (continuous motion + 2-hand + body anchor + face)
              let prediction = temporalRecognizerRef.current.processFrame({
                handLandmarks: allHandLandmarks,
                handedness: handRes?.handedness,
                poseLandmarks,
                faceLandmarks,
                faceBlendshapes,
                timestamp: nowMs,
              });

              // Also check custom 63D k-NN calibrated samples if any
              if (customSamplesRef.current.length > 0 && allHandLandmarks.length > 0) {
                const knnPred = classifyPSLLandmarks(
                  allHandLandmarks,
                  customSamplesRef.current,
                  prediction.motionPattern === 'wave' || prediction.motionPattern === 'shake'
                );
                if (knnPred.identified && knnPred.modelSource === 'custom-knn-sample') {
                  prediction = {
                    ...prediction,
                    identified: true,
                    unrecognizedSign: false,
                    signId: knnPred.signId,
                    gloss: knnPred.gloss,
                    word: knnPred.word,
                    urdu: knnPred.urdu,
                    confidence: knnPred.confidence,
                    modelSource: 'custom-knn-sample',
                    guidance: knnPred.guidance,
                  };
                }
              }

              setLivePrediction(prediction);

              // Maintain compact 3-frame rolling keyframe buffer (max 1 every 500ms) for optional AI verify
              if (allHandLandmarks.length > 0 && nowMs - lastKeyframeTimeRef.current >= 500) {
                lastKeyframeTimeRef.current = nowMs;
                const snap = captureCompactFrameSnapshot(video, 320, 240, 0.65);
                if (snap) {
                  keyframeBufferRef.current = [...keyframeBufferRef.current.slice(-2), snap];
                }
              }

              if (canvas) {
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  drawMultiModalPSLOverlay(
                    ctx,
                    canvas.width,
                    canvas.height,
                    prediction,
                    activeFacing === 'user'
                  );
                }
              }

              // FPS counter
              frameCounter += 1;
              if (nowMs - fpsWindowStart >= 1000) {
                setLiveFps(Math.round((frameCounter * 1000) / (nowMs - fpsWindowStart)));
                frameCounter = 0;
                fpsWindowStart = nowMs;
              }

              // Temporal Stability Gate: avoid flicker, require consecutive high-confidence frames
              if (
                autoAppendRef.current &&
                prediction.identified &&
                prediction.word &&
                prediction.confidence >= 0.78
              ) {
                const key = prediction.gloss || prediction.signId || prediction.word;
                const st = stabilityRef.current;
                if (st.signKey === key) {
                  st.count += 1;
                } else {
                  st.signKey = key;
                  st.count = 1;
                }
                const nowCommit = Date.now();
                if (st.count >= 5 && (st.lastCommittedKey !== key || nowCommit - st.lastCommittedAt > 2800)) {
                  st.lastCommittedKey = key;
                  st.lastCommittedAt = nowCommit;
                  setRecognizedWords((prev) => [
                    ...prev,
                    {
                      id: `${key}_${nowCommit}`,
                      gloss: prediction.gloss || key,
                      word: prediction.word!,
                      urdu: prediction.urdu || prediction.word!,
                      romanUrdu: prediction.romanUrdu,
                      confidence: prediction.confidence,
                      motionPattern: prediction.motionPattern,
                      bodyAnchor: prediction.bodyAnchor,
                      facialCue: prediction.facialCue,
                    },
                  ]);
                  setTrajectoryEvents((prev) => [
                    ...prev.slice(-11),
                    {
                      signId: prediction.signId || key,
                      gloss: prediction.gloss || key,
                      word: prediction.word!,
                      urdu: prediction.urdu || prediction.word!,
                      confidence: prediction.confidence,
                      motionPattern: prediction.motionPattern,
                      bodyAnchor: prediction.bodyAnchor,
                      facialCue: prediction.facialCue,
                      twoHanded: prediction.handsDetected >= 2,
                      timestamp: nowCommit,
                    },
                  ]);
                }
              } else if (!prediction.identified) {
                stabilityRef.current.count = 0;
              }
            } catch {
              // Ignore single-frame inference hiccups during device switches or teardown
            }
          }
        }

        liveRafRef.current = requestAnimationFrame(tick);
      };

      liveRafRef.current = requestAnimationFrame(tick);
    },
    []
  );

  const startLiveCamera = useCallback(
    async (
      requestedFacing: 'user' | 'environment' = facingMode,
      explicitDeviceId?: string
    ) => {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t('psl.errCameraUnsupported', 'Camera access is not supported in this browser.'));
        return;
      }

      stopLiveCamera();
      setCameraStatus('loading');

      try {
        const videoConstraints: MediaTrackConstraints = explicitDeviceId
          ? { deviceId: { exact: explicitDeviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : { facingMode: requestedFacing, width: { ideal: 640 }, height: { ideal: 480 } };

        const [stream, visionBundle] = await Promise.all([
          navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false }),
          getMultiModalVideoVision(),
        ]);

        liveStreamRef.current = stream;
        setTrackerCapabilities(visionBundle.activeTrackers);

        const activeTrack = stream.getVideoTracks()[0];
        const trackDeviceId = activeTrack?.getSettings()?.deviceId || explicitDeviceId || '';
        if (trackDeviceId) setSelectedDeviceId(trackDeviceId);
        await refreshVideoDevices();

        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          await liveVideoRef.current.play().catch(() => {});
        }
        setCameraStatus('running');
        cameraStatusRef.current = 'running';
        runLiveDetectionLoop(visionBundle, requestedFacing);
      } catch (err: any) {
        stopLiveCamera();
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError(t('psl.errCameraDenied', 'Camera permission denied. Allow webcam access in browser settings and retry.'));
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setError(t('psl.errNoCamera', 'No webcam detected on this device. Connect a camera and retry.'));
        } else {
          setError(err?.message || t('psl.errCameraOpen', 'Could not start live PSL camera.'));
        }
      }
    },
    [facingMode, refreshVideoDevices, runLiveDetectionLoop, stopLiveCamera, t]
  );

  const handleTogglePauseCamera = () => {
    if (cameraStatus === 'running') {
      setCameraStatus('paused');
    } else if (cameraStatus === 'paused') {
      setCameraStatus('running');
    }
  };

  const handleSwitchCamera = async () => {
    if (videoDevices.length > 1) {
      const idx = videoDevices.findIndex((d) => d.deviceId === selectedDeviceId);
      const nextCam = videoDevices[(idx + 1) % videoDevices.length];
      setSelectedDeviceId(nextCam.deviceId);
      if (cameraStatus === 'running' || cameraStatus === 'paused') {
        await startLiveCamera(facingMode, nextCam.deviceId);
      }
      return;
    }
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (cameraStatus === 'running' || cameraStatus === 'paused') {
      await startLiveCamera(nextFacing);
    }
  };

  const handleCommitToContext = () => {
    if (!liveTranslation?.englishSentence) return;
    setConversationContext((prev) => [...prev.slice(-4), liveTranslation.englishSentence]);
    setRecognizedWords([]);
    setTrajectoryEvents([]);
  };

  const handleCopyLiveTranslation = async () => {
    if (!liveTranslation) return;
    const textBlock = [
      liveTranslation.englishSentence ? `English: ${liveTranslation.englishSentence}` : '',
      liveTranslation.urduSentence ? `Urdu: ${liveTranslation.urduSentence}` : '',
      liveTranslation.romanUrduSentence ? `Roman Urdu: ${liveTranslation.romanUrduSentence}` : '',
      recognizedWords.length > 0 ? `PSL Gloss: ${recognizedWords.map((w) => `[${w.gloss}]`).join(' ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(textBlock);
      setCopiedLive(true);
      setTimeout(() => setCopiedLive(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveLiveConversation = async () => {
    if (!liveTranslation && recognizedWords.length === 0) return;
    const title =
      liveTranslation?.englishSentence ||
      recognizedWords.map((w) => w.word).join(' ') ||
      'PSL Live Session';
    const summaryText = [
      liveTranslation?.englishSentence || '',
      liveTranslation?.urduSentence || '',
      liveTranslation?.romanUrduSentence ? `Roman Urdu: ${liveTranslation.romanUrduSentence}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const saved = saveFeatureHistoryItem(
      'tools',
      {
        title: title.slice(0, 100),
        subtitle: summaryText.slice(0, 140),
        query: recognizedWords.map((w) => `[${w.gloss}]`).join(' '),
        resultText: summaryText,
        topic: 'psl_live_session',
        language: selectedLanguage,
      },
      user?.id
    );
    setSavedLiveHistory((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)].slice(0, 6));

    await workspaceService
      .saveConversation(
        {
          module: 'sign_language',
          title: `PSL: ${title.slice(0, 80)}`,
          subtitle: summaryText.slice(0, 160),
          query: recognizedWords.map((w) => `[${w.gloss}]`).join(' '),
          resultText: summaryText,
          language: selectedLanguage,
        },
        user?.id
      )
      .catch(() => {});

    setSavedLiveToast(t('psl.savedSessionConfirm', 'Saved to History & Workspace'));
    setTimeout(() => setSavedLiveToast(null), 2600);
  };

  const handleCalibrateCustomSample = () => {
    const label = newSampleWord.trim();
    if (!label || !livePrediction?.featureVector) return;
    const sample: CustomLandmarkSample = {
      id: `custom_${Date.now()}`,
      label,
      urdu: newSampleUrdu.trim() || label,
      vector: livePrediction.featureVector,
      createdAt: new Date().toISOString(),
    };
    setCustomSamples((prev) => [...prev, sample]);
    setNewSampleWord('');
    setNewSampleUrdu('');
  };

  // ---------------- C. UPLOAD IMAGE DETECTION ----------------
  const runLandmarkDetectionOnImage = useCallback(async (imgEl: HTMLImageElement) => {
    try {
      const landmarker = await getImageHandLandmarker();
      const res = landmarker.detect(imgEl);
      const allLandmarks = res?.landmarks || [];
      const pred = classifyPSLLandmarks(allLandmarks, customSamplesRef.current, false);
      setUploadLandmarksInfo(pred);

      const canvas = uploadCanvasRef.current;
      if (canvas) {
        canvas.width = imgEl.naturalWidth || imgEl.width;
        canvas.height = imgEl.naturalHeight || imgEl.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          drawHandLandmarksOverlay(ctx, canvas.width, canvas.height, allLandmarks, false, '#0d9488');
        }
      }
      return pred;
    } catch {
      return null;
    }
  }, []);

  const handleAnalyzeUploadedSign = async () => {
    if (!activeUpload?.dataBase64 || uploadLoading) return;
    setUploadLoading(true);
    setError(null);
    setUploadResult(null);

    try {
      let pred = uploadLandmarksInfo;
      if (!pred && uploadImgRef.current) {
        pred = await runLandmarkDetectionOnImage(uploadImgRef.current);
      }

      const res = await apiFetch('/api/psl/analyze-sign', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          imageBase64: activeUpload.dataBase64,
          mimeType: activeUpload.mimeType,
          language: selectedLanguage,
          notes: uploadNotes.trim(),
          detectedLandmarks: pred
            ? {
                handsDetected: pred.handsDetected,
                fingerStates: pred.fingerStates,
                anchorZone: pred.anchorZone,
              }
            : null,
          landmarkPrediction: pred?.identified ? { word: pred.word, confidence: pred.confidence } : null,
        }),
      });
      const data = await parseApiJsonOrThrow(
        res,
        '/api/psl/analyze-sign',
        t('psl.errAnalyzeFailed', 'Unable to analyze uploaded sign image.')
      );
      setUploadResult(data);
    } catch (err: any) {
      setError(err.message || t('psl.errRecognitionFailed', 'Sign recognition failed.'));
    } finally {
      setUploadLoading(false);
    }
  };

  // ---------------- D. VOICE TO SIGN ----------------
  const handleVoiceToSign = useCallback(
    async (spokenText: string) => {
      const clean = spokenText.trim();
      if (!clean) return;
      setVoiceTranscript(clean);
      setError(null);

      const cacheKey = buildSearchCacheKey({ transcript: clean, language: selectedLanguage });
      const cached = getCachedSearchResult<any>('psl_voice_to_sign', cacheKey, user?.id);
      if (cached) {
        setVoiceResult(cached);
        setVoiceSignIdx(0);
        setVoicePlaying(Array.isArray(cached.signs) && cached.signs.length > 0);
        return;
      }

      const { signal, isCurrent } = voiceToSignReq.nextSignal();
      setVoiceLoading(true);
      try {
        const res = await apiFetch('/api/psl/speech-to-sign', {
          method: 'POST',
          headers: getAuthHeaders(),
          signal,
          body: JSON.stringify({ transcript: clean, language: selectedLanguage }),
        });
        const data = await parseApiJsonOrThrow(res, '/api/psl/speech-to-sign', 'Voice-to-sign translation failed.');
        if (!isCurrent()) return;
        setCachedSearchResult('psl_voice_to_sign', cacheKey, data, 180_000, user?.id);
        setVoiceResult(data);
        setVoiceSignIdx(0);
        setVoicePlaying(Array.isArray(data.signs) && data.signs.length > 0);
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setError(err.message || 'Voice-to-sign failed.');
      } finally {
        if (isCurrent()) {
          setVoiceLoading(false);
        }
      }
    },
    [selectedLanguage, user?.id, voiceToSignReq]
  );

  const {
    isListening,
    isTranscribing,
    interimTranscript,
    recordingSeconds,
    audioLevels,
    error: sttError,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      if (activeTab === 'text') {
        setTextInput(spokenText);
        handleTextToSign(spokenText);
      } else {
        handleVoiceToSign(spokenText);
      }
    },
  });

  useEffect(() => {
    if (!voicePlaying || !voiceResult?.signs?.length) return;
    const total = voiceResult.signs.length;
    const timer = window.setInterval(() => {
      setVoiceSignIdx((prev) => {
        if (prev + 1 < total) return prev + 1;
        setVoicePlaying(false);
        return prev;
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [voicePlaying, voiceResult]);

  // ---------------- E. SIGN TO TEXT & VOICE ----------------
  const handleConvertSignsToSentence = useCallback(
    async (glossesToUse?: string[]) => {
      const list = glossesToUse || glossQueue;
      if (list.length === 0) return;

      setError(null);
      const cacheKey = buildSearchCacheKey({ glosses: list.join(','), language: selectedLanguage });
      const cached = getCachedSearchResult<any>('psl_sign_to_text', cacheKey, user?.id);
      if (cached) {
        setSignToTextResult(cached);
        return;
      }

      const { signal, isCurrent } = signToTextReq.nextSignal();
      setSignToTextLoading(true);
      try {
        const res = await apiFetch('/api/psl/sign-to-text', {
          method: 'POST',
          headers: getAuthHeaders(),
          signal,
          body: JSON.stringify({ glosses: list, language: selectedLanguage }),
        });
        const data = await parseApiJsonOrThrow(res, '/api/psl/sign-to-text', 'Could not convert PSL signs to text.');
        if (!isCurrent()) return;
        setCachedSearchResult('psl_sign_to_text', cacheKey, data, 180_000, user?.id);
        setSignToTextResult(data);
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setError(err.message || 'Could not convert PSL signs to sentence.');
      } finally {
        if (isCurrent()) {
          setSignToTextLoading(false);
        }
      }
    },
    [glossQueue, selectedLanguage, signToTextReq, user?.id]
  );

  // ---------------- F. LEARN PSL LIBRARY FILTERING ----------------
  const filteredLessons = useMemo(() => {
    const q = (libraryQuery.trim() ? debouncedLibraryQuery : '').trim().toLowerCase();
    return PSL_VERIFIED_SIGNS.filter((entry) => {
      const matchesCat = selectedCategory === 'all' || entry.category === selectedCategory;
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        entry.word.toLowerCase().includes(q) ||
        entry.urdu.toLowerCase().includes(q) ||
        entry.pashto.toLowerCase().includes(q) ||
        entry.gloss.toLowerCase().includes(q) ||
        entry.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [libraryQuery, debouncedLibraryQuery, selectedCategory]);

  // Active sign for Text-to-Sign stage (checking opt-in AI visual aid overrides)
  const activeTextSign: PSLStageSignData | null = useMemo(() => {
    if (!textResult?.signs?.length) return null;
    if (aiAidByIdx[activeSignIdx]) return aiAidByIdx[activeSignIdx];
    return textResult.signs[activeSignIdx] || null;
  }, [activeSignIdx, aiAidByIdx, textResult]);

  const tabs: Array<{ id: PSLTabMode; label: string; icon: React.ReactNode }> = [
    { id: 'live', label: t('psl.modeLiveCam', 'Live Camera'), icon: <Camera className="w-3.5 h-3.5" /> },
    { id: 'text', label: t('psl.modeTextToSign', 'Text to Sign'), icon: <Search className="w-3.5 h-3.5" /> },
    { id: 'upload', label: t('psl.modeUpload', 'Upload Image'), icon: <Upload className="w-3.5 h-3.5" /> },
    { id: 'voice', label: t('psl.modeVoice', 'Voice to Sign'), icon: <Mic className="w-3.5 h-3.5" /> },
    { id: 'sign_to_text', label: t('psl.modeSignToText', 'Sign to Text & Voice'), icon: <MessageSquareText className="w-3.5 h-3.5" /> },
    { id: 'library', label: t('psl.modeLibrary', 'Learn PSL Library'), icon: <BookOpen className="w-3.5 h-3.5" /> },
  ];

  const liveTtsText =
    liveTtsLang === 'ur'
      ? liveTranslation?.urduSentence || ''
      : liveTranslation?.englishSentence || '';
  const isLiveSpeakingThis = activeSourceId === 'psl-live-output' && isSpeaking && !isPaused;
  const isLivePausedThis = activeSourceId === 'psl-live-output' && isPaused;

  return (
    <div className="w-full space-y-5 py-3" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* Header + Quick Start Live Camera CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-teal-500/10 text-teal-700 dark:text-teal-400 flex items-center justify-center border border-teal-500/20">
            <HandHelping className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
              {t('psl.title', 'Pakistan Sign Language (PSL) Assistant')}
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {t(
                'psl.subtitle',
                'FESF / Deaf Reach PSL · Dual-Hand + Posture + Expression Tracking · English, Urdu & Roman Urdu'
              )}{' '}
              · {getLocalizedLanguageDisplay(selectedLanguage, selectedLanguage)}
            </p>
          </div>
        </div>

        {activeTab !== 'live' && (
          <button
            type="button"
            onClick={() => {
              handleTabChange('live');
              startLiveCamera(facingMode, selectedDeviceId || undefined);
            }}
            className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-xs"
          >
            <Camera className="w-4 h-4" />
            <span>{t('psl.startCamera', 'Start Live Camera')}</span>
          </button>
        )}
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-3">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => handleTabChange(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-teal-600 text-white shadow-xs'
                : 'bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {(error || sttError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error || sttError}</span>
        </div>
      )}

      {/* ==================== A. TEXT TO PAKISTAN SIGN LANGUAGE ==================== */}
      {activeTab === 'text' && (
        <div className="space-y-5">
          {/* Quick Authentic PSL Sentences */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {t('psl.commonPhrases', 'Try Authentic PSL Phrases')}:
            </span>
            {quickExamples.map((item) => (
              <button
                key={item.query}
                type="button"
                onClick={() => {
                  setTextInput(item.query);
                  handleTextToSign(item.query);
                }}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-medium text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Search Input Bar */}
          <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <input
                  type="text"
                  dir="auto"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleTextToSign()}
                  placeholder={t('psl.searchPlaceholder', 'Enter a sentence in English, Urdu, or Pashto (e.g., "I need water")...')}
                  aria-label={t('psl.searchPlaceholder', 'Enter sentence to convert to PSL')}
                  className="w-full ps-4 pe-9 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
                />
                {textInput && (
                  <button
                    type="button"
                    onClick={() => setTextInput('')}
                    aria-label={t('common.clear', 'Clear input')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={toggleListening}
                disabled={isTranscribing}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                  isListening
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border-[var(--border)]'
                }`}
              >
                {isListening ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                <span>{isListening ? t('voice.stopBtn', 'Stop') : t('assistant.mic', 'Speak')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleTextToSign()}
                disabled={!textInput.trim()}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {textLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                <span>{t('psl.translateToSign', 'Convert to PSL')}</span>
              </button>
            </div>
          </div>

          {/* Sequenced Stage & Playback Controls */}
          {textResult && (
            <div className="space-y-5">
              {/* Sentence Summary Banner */}
              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-[220px]">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {t('psl.originalInputLabel', 'Original Text')}:
                      </span>
                      <span dir="auto" className="font-medium text-[var(--text-primary)]">
                        "{textResult.originalText || textResult.sentence}"
                      </span>
                      <span>·</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {t('psl.sentenceMeaning', 'Sign Meaning')}
                      </span>
                      <span>·</span>
                      <Bdi dir="ltr" className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {textResult.pslGloss}
                      </Bdi>
                    </div>
                    <h2 className="text-base font-bold text-[var(--text-primary)]" dir="auto">
                      {textResult.meaningEn || textResult.meaning}
                    </h2>
                    {textResult.meaningUr && (
                      <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300" dir="rtl">
                        {textResult.meaningUr}
                      </p>
                    )}
                    {textResult.meaningPs && textResult.meaningPs !== textResult.meaningUr && (
                      <p className="text-xs text-[var(--text-secondary)]" dir="rtl">
                        {textResult.meaningPs}
                      </p>
                    )}
                    {textResult.explanation && (
                      <p className="text-xs text-[var(--text-secondary)] pt-1 leading-relaxed" dir="auto">
                        {textResult.explanation}
                      </p>
                    )}
                  </div>
                  <AudioControlBar
                    text={
                      selectedLanguage === 'ur'
                        ? textResult.meaningUr
                        : selectedLanguage === 'ps'
                          ? textResult.meaningPs
                          : textResult.meaningEn || textResult.meaning
                    }
                    language={selectedLanguage}
                  />
                </div>

                {textResult.hasUnavailableSigns && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {t(
                        'psl.unavailableSignNotice',
                        'Verified PSL assets are unavailable for: {words}. PakLingo explicitly marks unavailable words instead of inventing gestures.',
                        { words: (textResult.unavailableWords || []).join(', ') }
                      )}
                    </span>
                  </div>
                )}
              </div>

              {/* Playback Deck + Sign Sequence Strip */}
              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Playback controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSignIdx((i) => Math.max(0, i - 1));
                        setActiveStepIdx(0);
                      }}
                      disabled={activeSignIdx === 0}
                      className="p-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
                      aria-label="Previous sign"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPlayingSeq((p) => !p)}
                      className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {isPlayingSeq ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlayingSeq ? t('voice.pauseBtn', 'Pause') : t('voice.play', 'Play Sequence')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSignIdx(0);
                        setActiveStepIdx(0);
                        setIsPlayingSeq(true);
                      }}
                      className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{t('voice.replayBtn', 'Replay')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSignIdx((i) => Math.min((textResult.signs?.length || 1) - 1, i + 1));
                        setActiveStepIdx(0);
                      }}
                      disabled={activeSignIdx >= (textResult.signs?.length || 1) - 1}
                      className="p-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
                      aria-label="Next sign"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Speed selector */}
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-[var(--text-secondary)] font-medium">{t('voice.speed', 'Speed')}:</span>
                    {[0.5, 1, 1.5, 2].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => setPlaybackSpeed(sp)}
                        className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                          playbackSpeed === sp
                            ? 'bg-teal-600 text-white'
                            : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border)]'
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Clickable Sign Sequence Strip (highlights playing sign) */}
                {Array.isArray(textResult.signs) && textResult.signs.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {textResult.signs.map((sign: any, idx: number) => {
                      const isActive = idx === activeSignIdx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setActiveSignIdx(idx);
                            setActiveStepIdx(0);
                            setIsPlayingSeq(false);
                          }}
                          className={`px-3.5 py-2 rounded-xl text-start border transition-all cursor-pointer ${
                            isActive
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)] hover:border-emerald-500/50'
                          }`}
                        >
                          <div className="text-xs font-bold flex items-center gap-1.5">
                            <span>{idx + 1}. {sign.word}</span>
                            {!sign.verified && (
                              <AlertTriangle className={`w-3 h-3 ${isActive ? 'text-amber-200' : 'text-amber-500'}`} />
                            )}
                          </div>
                          <div className={`text-[11px] ${isActive ? 'text-teal-50' : 'text-[var(--text-secondary)]'}`} dir="rtl">
                            {sign.urdu}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Visual Animated PSL Sign Stage */}
                <PSLSignStage
                  sign={activeTextSign}
                  isPlaying={isPlayingSeq}
                  playbackSpeed={playbackSpeed}
                  activeStepIndex={activeStepIdx}
                  language={selectedLanguage}
                  aiAidLoading={aiAidLoading}
                  onRequestAiAid={
                    activeTextSign && !activeTextSign.verified
                      ? () => handleRequestAiIllustration(activeSignIdx, activeTextSign.word)
                      : undefined
                  }
                />

                {textResult.practiceTip && (
                  <p className="text-xs text-[var(--text-secondary)] pt-1" dir="auto">
                    <strong className="text-[var(--text-primary)]">{t('psl.practiceTip', 'Practice Tip')}: </strong>
                    {textResult.practiceTip}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== B. LIVE CAMERA SIGN RECOGNITION ==================== */}
      {activeTab === 'live' && (
        <div className="space-y-4">
          {/* Dataset & Model Capability Transparency Strip */}
          <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-secondary)] flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-[var(--text-primary)] font-medium">
                {t(
                  'psl.liveModelNotice',
                  'Tracks both hands (21 landmarks each), upper-body posture zones, facial cues, and continuous temporal motion directly in-browser via MediaPipe, paired with Gemini contextual PSL translation.'
                )}
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                {t(
                  'psl.dynamicVideoNotice',
                  'Honest Model Limitation: No large-scale labeled Pakistani PSL dynamic video corpus is bundled locally. Calibrated PSL signs & everyday phrases are recognized directly; untrained gestures display "Unrecognized Sign" with exact confidence rather than guessing.'
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Webcam Stage + Telemetry */}
            <div className="lg:col-span-7 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3.5">
              {/* Camera Control Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {cameraStatus === 'idle' ? (
                    <button
                      type="button"
                      onClick={() => startLiveCamera(facingMode, selectedDeviceId || undefined)}
                      className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-xs"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{t('psl.startCamera', 'Start Live Camera')}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleTogglePauseCamera}
                        className="px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                      >
                        {cameraStatus === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        <span>{cameraStatus === 'paused' ? t('voice.resumeBtn', 'Resume') : t('voice.pauseBtn', 'Pause')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopLiveCamera}
                        className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>{t('psl.stopCamera', 'Stop Camera')}</span>
                      </button>
                    </>
                  )}

                  {/* Switch Camera / Multi-Camera Selector */}
                  {videoDevices.length > 1 ? (
                    <select
                      aria-label={t('psl.selectCamera', 'Select camera')}
                      value={selectedDeviceId}
                      onChange={async (e) => {
                        const nextId = e.target.value;
                        setSelectedDeviceId(nextId);
                        if (cameraStatus === 'running' || cameraStatus === 'paused') {
                          await startLiveCamera(facingMode, nextId);
                        }
                      }}
                      className="px-2.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] max-w-[160px]"
                    >
                      {videoDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                    >
                      <SwitchCamera className="w-3.5 h-3.5" />
                      <span>{facingMode === 'user' ? t('psl.frontCam', 'Front') : t('psl.rearCam', 'Rear')}</span>
                    </button>
                  )}

                  {cameraStatus === 'running' && (
                    <button
                      type="button"
                      disabled={liveTranslating}
                      onClick={() => translateLiveSequence(recognizedWords, trajectoryEvents, true)}
                      className="px-3 py-2 rounded-xl bg-[var(--accent-subtle)] hover:bg-[var(--surface-hover)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      title={t('psl.verifyAiTitle', 'Inspect compact keyframes + motion with Gemini PSL interpreter')}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{t('psl.verifyWithAi', 'Verify Frame with AI')}</span>
                    </button>
                  )}
                </div>

                <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoAppendLive}
                    onChange={(e) => setAutoAppendLive(e.target.checked)}
                    className="rounded accent-teal-600"
                  />
                  <span>{t('psl.autoBuildSentence', 'Auto-add continuous signs')}</span>
                </label>
              </div>

              {/* Video + Dual-Hand + Posture + Face Landmark Overlay */}
              <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-[var(--border)] flex items-center justify-center">
                <video
                  ref={liveVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
                />
                <canvas
                  ref={liveCanvasRef}
                  className="absolute inset-0 w-full h-full pointer-events-none object-cover"
                />

                {cameraStatus === 'idle' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-300 space-y-3 bg-slate-950/90">
                    <div className="w-14 h-14 rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center">
                      <Camera className="w-7 h-7 text-teal-400" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-white">
                        {t('psl.cameraIdleTitle', 'Real-Time PSL Live Translator')}
                      </p>
                      <p className="text-xs text-slate-400 max-w-sm">
                        {t('psl.cameraIdleDesc', 'Detects both hands, upper posture, and facial expressions continuously to translate Pakistan Sign Language into English, Urdu, and Roman Urdu.')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startLiveCamera(facingMode, selectedDeviceId || undefined)}
                      className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{t('psl.startCamera', 'Start Live Camera')}</span>
                    </button>
                  </div>
                )}

                {cameraStatus === 'paused' && (
                  <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center text-white space-y-2">
                    <Pause className="w-8 h-8 text-amber-400" />
                    <p className="text-xs font-semibold">{t('psl.cameraPaused', 'Camera Paused — Click Resume to continue tracking')}</p>
                  </div>
                )}

                {cameraStatus === 'loading' && (
                  <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center text-white space-y-2">
                    <RefreshCw className="w-7 h-7 animate-spin text-teal-400" />
                    <p className="text-xs font-medium">
                      {t('psl.loadingVisionModel', 'Loading MediaPipe Hand, Pose & Facial Expression models...')}
                    </p>
                  </div>
                )}

                {/* Compact Top Telemetry Strip on Active Camera */}
                {cameraStatus === 'running' && (
                  <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                    <div className="px-2.5 py-1 rounded-lg bg-slate-950/80 text-white text-[11px] font-medium flex items-center gap-2 tabular-nums">
                      <span>Hands: {livePrediction?.handsDetected ?? 0}/2</span>
                      <span>·</span>
                      <span>{trackerCapabilities.pose ? 'Posture: On' : 'Posture: Frame'}</span>
                      <span>·</span>
                      <span>{trackerCapabilities.face ? `Face: ${livePrediction?.facialCue || 'neutral'}` : 'Face: Off'}</span>
                    </div>
                    <div className="px-2.5 py-1 rounded-lg bg-slate-950/80 text-teal-300 text-[11px] font-mono tabular-nums">
                      {liveFps} FPS
                    </div>
                  </div>
                )}

                {/* Live Recognition HUD Banner */}
                {cameraStatus === 'running' && livePrediction && (
                  <div className="absolute bottom-3 left-3 right-3 px-3.5 py-2.5 rounded-xl bg-slate-950/85 text-white text-xs flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      {livePrediction.handsDetected === 0 ? (
                        <span className="text-slate-300">
                          {t('psl.noHandGuidance', 'No hands detected — bring your hand(s) clearly into frame.')}
                        </span>
                      ) : livePrediction.identified ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-emerald-400">{livePrediction.word}</span>
                          <span className="text-teal-200" dir="rtl">{livePrediction.urdu}</span>
                          <span className="font-mono text-[11px] tabular-nums text-emerald-300">
                            {Math.round(livePrediction.confidence * 100)}%
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-amber-300">
                            {t('psl.unrecognizedSign', 'Unrecognized Sign')}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-amber-200">
                            {Math.round(livePrediction.confidence * 100)}%
                          </span>
                        </div>
                      )}
                    </div>
                    {livePrediction.handsDetected > 0 && (
                      <span className="font-mono text-[11px] text-teal-300 shrink-0">
                        {livePrediction.bodyAnchor} · {livePrediction.motionPattern}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Live Output, Contextual Sentence & Voice Controls */}
            <div className="lg:col-span-5 space-y-4">
              {/* Current Instant Recognition Card */}
              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>{t('psl.currentSign', 'Live Sign Detection')}</span>
                  </h3>
                  {livePrediction && livePrediction.handsDetected > 0 && (
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        livePrediction.identified
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {Math.round(livePrediction.confidence * 100)}% {t('psl.confidenceShort', 'confidence')}
                    </span>
                  )}
                </div>

                {livePrediction?.identified ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <div className="text-lg font-bold text-[var(--text-primary)]">{livePrediction.word}</div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          [{livePrediction.gloss}] · {livePrediction.bodyAnchor} · {livePrediction.motionPattern}
                        </div>
                      </div>
                      <div className="text-base font-semibold text-teal-700 dark:text-teal-300" dir="rtl">
                        {livePrediction.urdu}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nowCommit = Date.now();
                        setRecognizedWords((prev) => [
                          ...prev,
                          {
                            id: `manual_${nowCommit}`,
                            gloss: livePrediction.gloss || livePrediction.word!.toUpperCase(),
                            word: livePrediction.word!,
                            urdu: livePrediction.urdu || livePrediction.word!,
                            romanUrdu: livePrediction.romanUrdu,
                            confidence: livePrediction.confidence,
                            motionPattern: livePrediction.motionPattern,
                            bodyAnchor: livePrediction.bodyAnchor,
                            facialCue: livePrediction.facialCue,
                          },
                        ]);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('psl.addWordToSentence', 'Add Sign to Sentence')}</span>
                    </button>
                  </div>
                ) : livePrediction && livePrediction.handsDetected > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{t('psl.unrecognizedSign', 'Unrecognized Sign')}</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">{livePrediction.guidance}</p>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {cameraStatus === 'running'
                      ? livePrediction?.guidance || t('psl.positionHandPrompt', 'Position hands clearly inside the frame.')
                      : t('psl.startCameraPrompt', 'Click Start Live Camera to track hands, posture, and facial expressions.')}
                  </p>
                )}
              </div>

              {/* Contextual Translated Sentence Output + TTS + Copy + Save */}
              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    {t('psl.liveTranslationTitle', 'Translated Sentence Output')}
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRecognizedWords((prev) => prev.slice(0, -1))}
                      disabled={recognizedWords.length === 0}
                      className="p-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
                      title={t('common.undo', 'Undo last sign')}
                      aria-label="Undo last sign"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRecognizedWords([]);
                        setTrajectoryEvents([]);
                        setLiveTranslation(null);
                      }}
                      disabled={recognizedWords.length === 0 && !liveTranslation}
                      className="p-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
                      title={t('common.clear', 'Clear')}
                      aria-label="Clear recognized sentence"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Recognized Gloss Stream */}
                <div className="p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] min-h-[40px] flex flex-wrap gap-1.5 items-center">
                  {recognizedWords.length === 0 ? (
                    <span className="text-xs text-[var(--text-secondary)]">
                      {t('psl.noWordsYet', 'Recognized continuous PSL signs will collect here to build a contextual sentence.')}
                    </span>
                  ) : (
                    recognizedWords.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setRecognizedWords((prev) => prev.filter((w) => w.id !== item.id))}
                        className="px-2.5 py-1 rounded-lg bg-teal-500/12 border border-teal-500/25 text-xs font-semibold text-teal-800 dark:text-teal-200 cursor-pointer"
                        title={t('common.remove', 'Click to remove')}
                      >
                        [{item.gloss}] · {item.urdu} ×
                      </button>
                    ))
                  )}
                </div>

                {/* Translated Sentences: English, Urdu, Roman Urdu */}
                {liveTranslating && (
                  <div className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-300">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('psl.translatingContext', 'Interpreting PSL sequence & context...')}</span>
                  </div>
                )}

                {liveTranslation && (
                  <div className="space-y-2.5 pt-1">
                    {!liveTranslation.recognized && (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {liveTranslation.detectedSign || 'Unrecognized Sign'} ({Math.round((liveTranslation.confidenceScore || 0) * 100)}%)
                        </span>
                      </div>
                    )}

                    <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-2">
                      <div>
                        <div className="text-[11px] font-bold uppercase text-[var(--text-secondary)]">English</div>
                        <div className="text-sm font-bold text-[var(--text-primary)]">{liveTranslation.englishSentence || '—'}</div>
                      </div>
                      <div dir="rtl" className="border-t border-[var(--border)] pt-2">
                        <div className="text-[11px] font-bold text-[var(--text-secondary)]">اردو</div>
                        <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300">{liveTranslation.urduSentence || '—'}</div>
                      </div>
                      <div className="border-t border-[var(--border)] pt-2">
                        <div className="text-[11px] font-bold uppercase text-[var(--text-secondary)]">Roman Urdu</div>
                        <div className="text-sm font-medium text-[var(--text-primary)]">{liveTranslation.romanUrduSentence || '—'}</div>
                      </div>
                    </div>

                    {/* Voice Playback (English / Urdu) + Copy + Save Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={t('psl.voiceOutputLang', 'Voice language')}
                          value={liveTtsLang}
                          onChange={(e) => setLiveTtsLang(e.target.value === 'en' ? 'en' : 'ur')}
                          className="px-2 py-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)]"
                        >
                          <option value="ur">Urdu Voice</option>
                          <option value="en">English Voice</option>
                        </select>

                        {!isLiveSpeakingThis ? (
                          <button
                            type="button"
                            disabled={!liveTtsText || isLoadingAudio}
                            onClick={() => {
                              if (isLivePausedThis) resumeSpeaking();
                              else speak(liveTtsText, liveTtsLang, 'psl-live-output');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>{isLivePausedThis ? t('voice.resumeBtn', 'Resume') : t('voice.play', 'Speak')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={pauseSpeaking}
                            className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            <span>{t('voice.pauseBtn', 'Pause')}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!isSpeaking && !isPaused && !isLoadingAudio}
                          onClick={stopSpeaking}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-400 disabled:opacity-40 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>{t('voice.stopBtn', 'Stop Speaking')}</span>
                        </button>

                        <button
                          type="button"
                          disabled={!liveTtsText}
                          onClick={() => {
                            stopSpeaking();
                            speak(liveTtsText, liveTtsLang, 'psl-live-output');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
                          title={t('voice.replayBtn', 'Replay')}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{t('voice.replayBtn', 'Replay')}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleCopyLiveTranslation}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
                        >
                          {copiedLive ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedLive ? t('common.copied', 'Copied') : t('common.copy', 'Copy')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveLiveConversation}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
                        >
                          <Bookmark className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                          <span>{t('common.save', 'Save')}</span>
                        </button>
                      </div>
                    </div>

                    {savedLiveToast && (
                      <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {savedLiveToast}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Context turns: {conversationContext.length}
                      </span>
                      <button
                        type="button"
                        onClick={handleCommitToContext}
                        className="text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                      >
                        {t('psl.nextSentenceContext', 'Keep in Context & Start Next Sentence →')}
                      </button>
                    </div>
                  </div>
                )}

                {!liveTranslation && recognizedWords.length > 0 && (
                  <button
                    type="button"
                    disabled={liveTranslating}
                    onClick={() => translateLiveSequence(recognizedWords, trajectoryEvents, false)}
                    className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    <span>{t('psl.translateSequenceBtn', 'Translate Recognized Signs')}</span>
                  </button>
                )}
              </div>

              {/* Calibrate Custom PSL Sign (Real 63D k-NN) */}
              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2.5">
                <h4 className="text-xs font-bold text-[var(--text-primary)]">
                  {t('psl.calibrateTitle', 'Train Custom PSL Sign Sample (Session k-NN)')}
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newSampleWord}
                    onChange={(e) => setNewSampleWord(e.target.value)}
                    placeholder="English word (e.g. School)"
                    className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                  />
                  <input
                    type="text"
                    dir="rtl"
                    value={newSampleUrdu}
                    onChange={(e) => setNewSampleUrdu(e.target.value)}
                    placeholder="اردو (مثلاً اسکول)"
                    className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                  />
                </div>
                <button
                  type="button"
                  disabled={!newSampleWord.trim() || !livePrediction?.featureVector}
                  onClick={handleCalibrateCustomSample}
                  className="w-full py-2 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border)] disabled:opacity-40 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  {t('psl.captureSampleBtn', 'Record Current Hand Pose')} ({customSamples.length} saved)
                </button>
              </div>

              {/* Recent Saved PSL Conversations */}
              {savedLiveHistory.length > 0 && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
                  <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                    {t('psl.savedConversations', 'Saved PSL Translations')}
                  </h4>
                  <div className="space-y-1.5">
                    {savedLiveHistory.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs space-y-0.5"
                      >
                        <div className="font-semibold text-[var(--text-primary)]">{item.title}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]" dir="auto">{item.subtitle}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== C. UPLOAD SIGN IMAGE ==================== */}
      {activeTab === 'upload' && (
        <div className="space-y-5">
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <MediaAttachmentZone
              mode="image"
              items={uploadedItems}
              onAddItems={(items) => {
                setUploadedItems(items.slice(0, 1));
                setUploadResult(null);
                setUploadLandmarksInfo(null);
              }}
              onRemoveItem={() => {
                setUploadedItems([]);
                setUploadResult(null);
                setUploadLandmarksInfo(null);
              }}
              multiple={false}
              allowCamera={false}
              title={t('psl.uploadSignPhoto', 'Upload Sign Photo (JPG, JPEG, PNG, WebP)')}
              hint={t('media.supportedImages', 'JPG, JPEG, PNG, WebP up to 10 MB')}
              error={null}
              onError={setError}
            />

            {activeUpload?.previewUrl && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <div className="relative rounded-2xl overflow-hidden border border-[var(--border)] bg-slate-950/10">
                  <img
                    ref={uploadImgRef}
                    src={activeUpload.previewUrl}
                    alt="Uploaded PSL sign gesture"
                    onLoad={(e) => runLandmarkDetectionOnImage(e.currentTarget)}
                    className="w-full max-h-72 object-contain mx-auto"
                  />
                  <canvas
                    ref={uploadCanvasRef}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  />
                </div>

                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs space-y-1">
                    <div className="font-bold text-[var(--text-primary)]">
                      {t('psl.handLandmarkScan', 'Pre-scan Hand & Posture Detection')}
                    </div>
                    <p className="text-[var(--text-secondary)]">
                      {uploadLandmarksInfo
                        ? uploadLandmarksInfo.handsDetected > 0
                          ? t(
                              'psl.handsDetectedZone',
                              'Detected {count} hand(s) in {zone} frame zone.',
                              { count: uploadLandmarksInfo.handsDetected, zone: uploadLandmarksInfo.anchorZone }
                            )
                          : t(
                              'psl.noSkeletonFallback',
                              'No 21-point hand skeleton detected automatically — Gemini Vision will still inspect full posture.'
                            )
                        : t('psl.scanningUploadedImage', 'Scanning uploaded image...')}
                    </p>
                  </div>

                  <input
                    type="text"
                    dir="auto"
                    value={uploadNotes}
                    onChange={(e) => setUploadNotes(e.target.value)}
                    placeholder={t('psl.visionPlaceholder', 'Optional hint (e.g., greeting, medical, number)...')}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleAnalyzeUploadedSign}
                      disabled={uploadLoading}
                      className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {uploadLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <HandHelping className="w-3.5 h-3.5" />}
                      <span>{t('psl.identifySign', 'Identify PSL Sign')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedItems([]);
                        setUploadResult(null);
                        setUploadLandmarksInfo(null);
                        setUploadNotes('');
                      }}
                      className="px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                    >
                      {t('psl.tryAnotherImage', 'Try Another Image')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {uploadResult && (
            <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                <div className="flex items-center gap-2.5">
                  {uploadResult.identified ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  )}
                  <div>
                    <h3 className="text-base font-bold text-[var(--text-primary)]" dir="auto">
                      {uploadResult.signName}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t('psl.confidence', 'Confidence:')} {uploadResult.confidence}
                      {uploadResult.confidenceScore ? ` (${Math.round(uploadResult.confidenceScore * 100)}%)` : ''}
                    </p>
                  </div>
                </div>
                <AudioControlBar
                  text={selectedLanguage === 'ur' ? uploadResult.meaningUr : uploadResult.meaningEn}
                  language={selectedLanguage}
                  compact
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1">
                  <span className="text-[11px] font-bold uppercase text-[var(--text-secondary)]">
                    {t('psl.englishMeaningLabel', 'English Meaning')}
                  </span>
                  <p className="text-sm font-medium text-[var(--text-primary)]">{uploadResult.meaningEn}</p>
                </div>
                <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1" dir="rtl">
                  <span className="text-[11px] font-bold text-[var(--text-secondary)]">
                    {t('psl.urduMeaningLabel', 'اردو مطلب')}
                  </span>
                  <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{uploadResult.meaningUr}</p>
                </div>
              </div>

              <div className="space-y-2 text-xs text-[var(--text-primary)]">
                <p dir="auto">
                  <strong>{t('psl.observedHandshape', 'Observed Handshape & Posture: ')}</strong>
                  {uploadResult.gestureDescription}
                </p>
                <p className="text-teal-800 dark:text-teal-300" dir="auto">
                  <strong>{t('psl.guidance', 'Guidance: ')}</strong>
                  {uploadResult.tips}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== D. VOICE TO SIGN LANGUAGE ==================== */}
      {activeTab === 'voice' && (
        <div className="space-y-5">
          <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {t('psl.voiceToSignTitle', 'Speak in English, Urdu, or Pashto to Play PSL Signs')}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t('psl.voiceToSignDesc', 'Press the microphone, speak clearly (e.g., "I need help"), and PakLingo translates your speech into sequenced PSL signs.')}
                </p>
              </div>

              <button
                type="button"
                onClick={toggleListening}
                disabled={isTranscribing || voiceLoading}
                className={`px-5 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
                  isListening
                    ? 'bg-rose-600 text-white'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
                }`}
              >
                {isListening ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
                <span>
                  {isListening
                    ? `${t('voice.stopBtn', 'Stop')} (${recordingSeconds}s)`
                    : isTranscribing
                      ? t('assistant.transcribing', 'Transcribing...')
                      : t('voice.clickToSpeak', 'Speak Now')}
                </span>
              </button>
            </div>

            {isListening && (
              <div className="flex items-center gap-1.5 h-8 px-3 rounded-xl bg-[var(--surface-secondary)]">
                {audioLevels.map((lvl, idx) => (
                  <div
                    key={idx}
                    className="w-1.5 rounded-full bg-teal-500 transition-all duration-75"
                    style={{ height: `${Math.max(20, Math.round(lvl * 100))}%` }}
                  />
                ))}
                {interimTranscript && (
                  <span className="ms-3 text-xs text-[var(--text-secondary)] truncate" dir="auto">
                    {interimTranscript}
                  </span>
                )}
              </div>
            )}

            {/* Also allow quick test voice phrases or editable spoken input */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="relative flex-1 min-w-[220px]">
                <input
                  type="text"
                  dir="auto"
                  value={voiceTranscript}
                  onChange={(e) => setVoiceTranscript(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleVoiceToSign(voiceTranscript)}
                  placeholder={t('psl.voiceTranscriptPlaceholder', 'Spoken transcript will appear here (or type to test voice pipeline)...')}
                  aria-label={t('psl.voiceTranscriptPlaceholder', 'Spoken transcript')}
                  className="w-full ps-4 pe-9 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
                {voiceTranscript && (
                  <button
                    type="button"
                    onClick={() => setVoiceTranscript('')}
                    aria-label={t('common.clear', 'Clear input')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleVoiceToSign(voiceTranscript)}
                disabled={!voiceTranscript.trim()}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {voiceLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{voiceLoading ? t('common.loading', 'Processing...') : t('psl.playSpokenSigns', 'Play PSL Signs')}</span>
              </button>
            </div>
          </div>

          {voiceResult && (
            <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {t('voice.transcript', 'Spoken Sentence')}: <strong className="text-[var(--text-primary)]" dir="auto">{voiceResult.transcript}</strong>
                  </div>
                  <div className="text-xs font-mono font-bold text-teal-700 dark:text-teal-300 mt-1">
                    {voiceResult.pslGloss}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setVoiceSignIdx(0);
                    setVoicePlaying((p) => !p);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {voicePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{voicePlaying ? t('voice.pauseBtn', 'Pause') : t('voice.replayBtn', 'Replay')}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {(voiceResult.signs || []).map((s: any, idx: number) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setVoiceSignIdx(idx);
                      setVoicePlaying(false);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                      idx === voiceSignIdx
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                    }`}
                  >
                    {idx + 1}. {s.word} ({s.urdu})
                  </button>
                ))}
              </div>

              <PSLSignStage
                sign={voiceResult.signs?.[voiceSignIdx] || null}
                isPlaying={voicePlaying}
                playbackSpeed={1}
                language={selectedLanguage}
              />
            </div>
          )}
        </div>
      )}

      {/* ==================== E. SIGN TO TEXT & VOICE ==================== */}
      {activeTab === 'sign_to_text' && (
        <div className="space-y-5">
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {t('psl.signToTextTitle', 'Sign Gloss Sequence to English & Urdu Speech')}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {t('psl.signToTextDesc', 'Build or import recognized PSL signs from your live camera and convert them into natural spoken English, Urdu, and Pashto sentences.')}
              </p>
            </div>

            {/* Quick gloss adder */}
            <div className="flex flex-wrap gap-1.5">
              {['ME', 'WATER', 'NEED', 'HELP', 'THANK-YOU', 'HOSPITAL', 'HOME', 'FAMILY', 'DOCTOR', 'FOOD'].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGlossQueue((prev) => [...prev, g])}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  + {g}
                </button>
              ))}
            </div>

            {/* Active sequence chips */}
            <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex flex-wrap items-center gap-2 min-h-[48px]">
              {glossQueue.length === 0 ? (
                <span className="text-xs text-[var(--text-secondary)]">
                  {t('psl.glossQueueEmpty', 'Click signs above or recognize signs in Live Camera to compose a sentence.')}
                </span>
              ) : (
                glossQueue.map((g, i) => (
                  <button
                    key={`${g}_${i}`}
                    type="button"
                    onClick={() => setGlossQueue((prev) => prev.filter((_, idx) => idx !== i))}
                    className="px-3 py-1 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    title={t('common.remove', 'Remove')}
                  >
                    <span>{g}</span>
                    <span className="opacity-75">×</span>
                  </button>
                ))
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={glossQueue.length === 0 || signToTextLoading}
                onClick={() => handleConvertSignsToSentence()}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {signToTextLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <MessageSquareText className="w-3.5 h-3.5" />}
                <span>{t('psl.generateSentenceBtn', 'Generate Natural Sentences')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGlossQueue([]);
                  setSignToTextResult(null);
                }}
                className="px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                {t('common.clear', 'Clear')}
              </button>
            </div>
          </div>

          {signToTextResult && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-[var(--text-secondary)]">
                    {t('psl.englishSentenceLabel', 'English Sentence')}
                  </span>
                  <AudioControlBar text={signToTextResult.englishSentence} language="en" compact />
                </div>
                <p className="text-base font-bold text-[var(--text-primary)]">{signToTextResult.englishSentence}</p>
              </div>

              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3" dir="rtl">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text-secondary)]">
                    {t('psl.urduSentenceLabel', 'اردو جملہ (صوتی آواز)')}
                  </span>
                  <AudioControlBar text={signToTextResult.urduSentence} language="ur" compact />
                </div>
                <p className="text-base font-bold text-emerald-700 dark:text-emerald-300">{signToTextResult.urduSentence}</p>
              </div>

              {signToTextResult.romanUrduSentence && (
                <div className="md:col-span-2 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
                  <span className="text-xs font-bold uppercase text-[var(--text-secondary)]">Roman Urdu</span>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{signToTextResult.romanUrduSentence}</p>
                </div>
              )}

              {signToTextResult.pashtoSentence && (
                <div className="md:col-span-2 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                  <div dir="rtl">
                    <span className="text-xs font-bold text-[var(--text-secondary)]">پښتو جمله: </span>
                    <span className="text-sm font-semibold text-[var(--text-primary)]">{signToTextResult.pashtoSentence}</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]" dir="auto">
                    {signToTextResult.explanation}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== F. LEARN PSL LIBRARY (10 CATEGORIES) ==================== */}
      {activeTab === 'library' && (
        <div className="space-y-5">
          {/* Category Filter + Search */}
          <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="auto"
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  placeholder={t('psl.filterLibraryPlaceholder', 'Search verified PSL signs in English, Urdu, or Pashto...')}
                  aria-label={t('psl.filterLibraryPlaceholder', 'Search PSL library')}
                  className="w-full ps-8 pe-8 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
                {libraryQuery && (
                  <button
                    type="button"
                    onClick={() => setLibraryQuery('')}
                    aria-label={t('common.clear', 'Clear search')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-teal-600 text-white'
                    : 'bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)]'
                }`}
              >
                {t('common.all', 'All')} ({PSL_VERIFIED_SIGNS.length})
              </button>
              {PSL_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'bg-teal-600 text-white'
                      : 'bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)]'
                  }`}
                >
                  {selectedLanguage === 'ur' ? cat.titleUr : selectedLanguage === 'ps' ? cat.titlePs : cat.titleEn}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Lesson Cards */}
            <div className="lg:col-span-4 space-y-2 max-h-[540px] overflow-y-auto pe-1">
              {filteredLessons.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {t('psl.noSignsFound', 'No PSL signs matched your filter.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryQuery('');
                      setSelectedCategory('all');
                    }}
                    className="px-3 py-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    {t('common.clear', 'Reset Filters')}
                  </button>
                </div>
              ) : (
                filteredLessons.map((entry) => {
                  const isSelected = selectedLesson.id === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        setSelectedLesson(entry);
                        setLessonStepIdx(0);
                        setLessonPlaying(true);
                        setQuizChoice(null);
                      }}
                      className={`w-full p-3.5 rounded-xl border text-start transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">{entry.word}</span>
                        <span className={`text-xs font-semibold ${isSelected ? 'text-emerald-50' : 'text-emerald-700 dark:text-emerald-400'}`} dir="rtl">
                          {entry.urdu}
                        </span>
                      </div>
                      <div className={`text-[11px] mt-1 ${isSelected ? 'text-emerald-100' : 'text-[var(--text-secondary)]'}`}>
                        {entry.gloss} · {entry.location}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Active Lesson Demonstration + Interactive Practice Activity */}
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLessonPlaying((p) => !p)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {lessonPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{lessonPlaying ? t('voice.pauseBtn', 'Pause') : t('voice.play', 'Animate')}</span>
                  </button>
                  {selectedLesson.steps.length > 1 && (
                    <div className="flex items-center gap-1">
                      {selectedLesson.steps.map((st, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setLessonStepIdx(idx)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                            lessonStepIdx === idx
                              ? 'bg-[var(--text-primary)] text-[var(--background)]'
                              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)]'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <AudioControlBar
                  text={
                    selectedLanguage === 'ur'
                      ? `${selectedLesson.urdu}. ${selectedLesson.urduInstruction}`
                      : selectedLanguage === 'ps'
                        ? `${selectedLesson.pashto}. ${selectedLesson.pashtoInstruction}`
                        : `${selectedLesson.word}. ${selectedLesson.instruction}`
                  }
                  language={selectedLanguage}
                  compact
                />
              </div>

              <PSLSignStage
                sign={selectedLesson}
                isPlaying={lessonPlaying}
                playbackSpeed={1}
                activeStepIndex={lessonStepIdx}
                language={selectedLanguage}
              />

              {/* Interactive Practice Check */}
              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                  {t('psl.practiceCheck', 'Interactive Practice Activity')}
                </div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {selectedLesson.practicePrompt}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {selectedLesson.practiceOptions.map((opt, idx) => {
                    const isCorrect = idx === 0;
                    const chosen = quizChoice === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setQuizChoice(opt)}
                        className={`p-3 rounded-xl border text-xs font-medium text-start cursor-pointer transition-all ${
                          chosen
                            ? isCorrect
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300'
                              : 'bg-rose-500/15 border-rose-500 text-rose-800 dark:text-rose-300'
                            : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)] hover:border-emerald-500/50'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {quizChoice && (
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {quizChoice === selectedLesson.practiceOptions[0]
                      ? t('psl.practiceCorrect', 'Correct! Well done — authentic PSL practice verified.')
                      : t('psl.practiceIncorrect', 'Not quite. Review the visual stage above ({note}).', {
                          note: selectedLesson.culturalNote,
                        })}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
