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
} from 'lucide-react';
import { LanguageCode } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { getAuthHeaders } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { Bdi, detectTextDir } from '../../utils/bidi';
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
  classifyPSLLandmarks,
  drawHandLandmarksOverlay,
  getImageHandLandmarker,
  getVideoHandLandmarker,
} from '../../utils/pslVisionEngine';
import { PSLSignStage, PSLStageSignData } from '../psl/PSLSignStage';

interface SignLanguageAssistantProps {
  selectedLanguage: LanguageCode;
}

type PSLTabMode = 'text' | 'live' | 'upload' | 'voice' | 'sign_to_text' | 'library';

export const SignLanguageAssistant: React.FC<SignLanguageAssistantProps> = ({ selectedLanguage }) => {
  const { isRTL, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<PSLTabMode>('text');
  const [error, setError] = useState<string | null>(null);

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
  const [livePrediction, setLivePrediction] = useState<LiveRecognitionPrediction | null>(null);
  const [recognizedWords, setRecognizedWords] = useState<Array<{ id: string; word: string; urdu: string }>>([]);
  const [customSamples, setCustomSamples] = useState<CustomLandmarkSample[]>([]);
  const [newSampleWord, setNewSampleWord] = useState('');
  const [newSampleUrdu, setNewSampleUrdu] = useState('');
  const [autoAppendLive, setAutoAppendLive] = useState(true);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const liveRafRef = useRef<number | null>(null);
  const cameraStatusRef = useRef(cameraStatus);
  const customSamplesRef = useRef(customSamples);
  const autoAppendRef = useRef(autoAppendLive);
  const wristHistoryRef = useRef<number[]>([]);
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
    pashtoSentence: string;
    explanation: string;
  } | null>(null);

  // ---------------- F. LEARN PSL LIBRARY STATE ----------------
  const [selectedCategory, setSelectedCategory] = useState<PSLCategoryId | 'all'>('all');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [selectedLesson, setSelectedLesson] = useState<PSLSignEntry>(PSL_VERIFIED_SIGNS[0]);
  const [lessonStepIdx, setLessonStepIdx] = useState(0);
  const [lessonPlaying, setLessonPlaying] = useState(true);
  const [quizChoice, setQuizChoice] = useState<string | null>(null);

  const quickExamples = useMemo(
    () => [
      { label: t('psl.exNeedWater', 'I need water'), query: 'I need water' },
      { label: t('psl.exThankYou', 'Thank you'), query: 'Thank you' },
      { label: t('psl.exNeedHelp', 'I need help'), query: 'I need help' },
      { label: t('psl.exSalam', 'Assalam-o-Alaikum'), query: 'Assalam-o-Alaikum' },
      { label: t('psl.exHospital', 'Where is the hospital?'), query: 'Where is the hospital?' },
    ],
    [t]
  );

  // ---------------- CLEANUP CAMERA ON UNMOUNT / TAB CHANGE ----------------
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
    setCameraStatus('idle');
    setLivePrediction(null);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveCamera();
    };
  }, [stopLiveCamera]);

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
      if (!query || textLoading) return;

      setTextLoading(true);
      setError(null);
      setAiAidByIdx({});
      try {
        const res = await apiFetch('/api/psl/text-to-sign', {
          method: 'POST',
          headers: getAuthHeaders(),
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
        setError(err.message || t('psl.errLookupProcess', 'Error translating sentence into PSL.'));
      } finally {
        setTextLoading(false);
      }
    },
    [selectedLanguage, t, textInput, textLoading]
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
    if (aiAidLoading) return;
    setAiAidLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/psl/illustration', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ phrase, language: selectedLanguage }),
      });
      const data = await parseApiJsonOrThrow(res, '/api/psl/illustration', 'Could not generate AI visual cue.');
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
      setError(err.message || 'Could not generate AI instructional aid.');
    } finally {
      setAiAidLoading(false);
    }
  };

  // ---------------- B. LIVE CAMERA MEDIAPIPE LOOP ----------------
  const runLiveDetectionLoop = useCallback(
    async (landmarker: any) => {
      let lastVideoTime = -1;

      const tick = () => {
        if (cameraStatusRef.current === 'idle') return;

        const video = liveVideoRef.current;
        const canvas = liveCanvasRef.current;

        if (
          cameraStatusRef.current === 'running' &&
          video &&
          video.readyState >= 2 &&
          video.videoWidth > 0
        ) {
          if (canvas && (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }

          if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            try {
              const res = landmarker.detectForVideo(video, performance.now());
              const allLandmarks = res?.landmarks || [];

              // Track lateral wrist movement to support wave/shake dynamic signs
              let hasLateralMotion = false;
              if (allLandmarks.length > 0 && allLandmarks[0][0]) {
                const wx = allLandmarks[0][0].x;
                const hist = wristHistoryRef.current;
                hist.push(wx);
                if (hist.length > 10) hist.shift();
                if (hist.length >= 5) {
                  const spread = Math.max(...hist) - Math.min(...hist);
                  hasLateralMotion = spread > 0.045;
                }
              } else {
                wristHistoryRef.current = [];
              }

              const prediction = classifyPSLLandmarks(
                allLandmarks,
                customSamplesRef.current,
                hasLateralMotion
              );
              setLivePrediction(prediction);

              if (canvas) {
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  drawHandLandmarksOverlay(
                    ctx,
                    canvas.width,
                    canvas.height,
                    allLandmarks,
                    facingMode === 'user',
                    prediction.identified ? '#10b981' : '#0d9488'
                  );
                }
              }

              // Stability gate for auto-building sentence without flicker
              if (autoAppendRef.current && prediction.identified && prediction.word && prediction.confidence >= 0.78) {
                const key = prediction.signId || prediction.word;
                const st = stabilityRef.current;
                if (st.signKey === key) {
                  st.count += 1;
                } else {
                  st.signKey = key;
                  st.count = 1;
                }
                const now = Date.now();
                if (st.count >= 6 && (st.lastCommittedKey !== key || now - st.lastCommittedAt > 3200)) {
                  st.lastCommittedKey = key;
                  st.lastCommittedAt = now;
                  setRecognizedWords((prev) => [
                    ...prev,
                    { id: `${key}_${now}`, word: prediction.word!, urdu: prediction.urdu || prediction.word! },
                  ]);
                }
              } else if (!prediction.identified) {
                stabilityRef.current.count = 0;
              }
            } catch {
              // Ignore single-frame inference errors during stream teardown
            }
          }
        }

        liveRafRef.current = requestAnimationFrame(tick);
      };

      liveRafRef.current = requestAnimationFrame(tick);
    },
    [facingMode]
  );

  const startLiveCamera = useCallback(
    async (requestedFacing: 'user' | 'environment' = facingMode) => {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t('psl.errCameraUnsupported', 'Camera access is not supported in this browser.'));
        return;
      }

      stopLiveCamera();
      setCameraStatus('loading');

      try {
        const [stream, landmarker] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: requestedFacing, width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          }),
          getVideoHandLandmarker(),
        ]);

        liveStreamRef.current = stream;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          await liveVideoRef.current.play().catch(() => {});
        }
        setCameraStatus('running');
        cameraStatusRef.current = 'running';
        runLiveDetectionLoop(landmarker);
      } catch (err: any) {
        stopLiveCamera();
        setError(
          err?.name === 'NotAllowedError'
            ? t('psl.errCameraDenied', 'Camera permission denied. Please allow webcam access in browser settings.')
            : err?.message || t('psl.errCameraOpen', 'Could not start live PSL camera.')
        );
      }
    },
    [facingMode, runLiveDetectionLoop, stopLiveCamera, t]
  );

  const handleTogglePauseCamera = () => {
    if (cameraStatus === 'running') {
      setCameraStatus('paused');
    } else if (cameraStatus === 'paused') {
      setCameraStatus('running');
    }
  };

  const handleSwitchCamera = async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (cameraStatus === 'running' || cameraStatus === 'paused') {
      await startLiveCamera(nextFacing);
    }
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
      setVoiceLoading(true);
      setError(null);
      try {
        const res = await apiFetch('/api/psl/speech-to-sign', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ transcript: clean, language: selectedLanguage }),
        });
        const data = await parseApiJsonOrThrow(res, '/api/psl/speech-to-sign', 'Voice-to-sign translation failed.');
        setVoiceResult(data);
        setVoiceSignIdx(0);
        setVoicePlaying(Array.isArray(data.signs) && data.signs.length > 0);
      } catch (err: any) {
        setError(err.message || 'Voice-to-sign failed.');
      } finally {
        setVoiceLoading(false);
      }
    },
    [selectedLanguage]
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
      if (list.length === 0 || signToTextLoading) return;
      setSignToTextLoading(true);
      setError(null);
      try {
        const res = await apiFetch('/api/psl/sign-to-text', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ glosses: list, language: selectedLanguage }),
        });
        const data = await parseApiJsonOrThrow(res, '/api/psl/sign-to-text', 'Could not convert PSL signs to text.');
        setSignToTextResult(data);
      } catch (err: any) {
        setError(err.message || 'Could not convert PSL signs to sentence.');
      } finally {
        setSignToTextLoading(false);
      }
    },
    [glossQueue, selectedLanguage, signToTextLoading]
  );

  // ---------------- F. LEARN PSL LIBRARY FILTERING ----------------
  const filteredLessons = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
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
  }, [libraryQuery, selectedCategory]);

  // Active sign for Text-to-Sign stage (checking opt-in AI visual aid overrides)
  const activeTextSign: PSLStageSignData | null = useMemo(() => {
    if (!textResult?.signs?.length) return null;
    if (aiAidByIdx[activeSignIdx]) return aiAidByIdx[activeSignIdx];
    return textResult.signs[activeSignIdx] || null;
  }, [activeSignIdx, aiAidByIdx, textResult]);

  const tabs: Array<{ id: PSLTabMode; label: string; icon: React.ReactNode }> = [
    { id: 'text', label: t('psl.modeTextToSign', 'Text to Sign'), icon: <Search className="w-3.5 h-3.5" /> },
    { id: 'live', label: t('psl.modeLiveCam', 'Live Camera'), icon: <Camera className="w-3.5 h-3.5" /> },
    { id: 'upload', label: t('psl.modeUpload', 'Upload Image'), icon: <Upload className="w-3.5 h-3.5" /> },
    { id: 'voice', label: t('psl.modeVoice', 'Voice to Sign'), icon: <Mic className="w-3.5 h-3.5" /> },
    { id: 'sign_to_text', label: t('psl.modeSignToText', 'Sign to Text & Voice'), icon: <MessageSquareText className="w-3.5 h-3.5" /> },
    { id: 'library', label: t('psl.modeLibrary', 'Learn PSL Library'), icon: <BookOpen className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/10 text-teal-700 dark:text-teal-400 flex items-center justify-center border border-teal-500/20">
            <HandHelping className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('psl.title', 'Pakistan Sign Language (PSL) Assistant')}
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {t(
                'psl.subtitle',
                'Authentic FESF / Deaf Reach PSL conventions · MediaPipe 21-point hand tracking · Urdu, English & Pashto'
              )}{' '}
              · {getLocalizedLanguageDisplay(selectedLanguage, selectedLanguage)}
            </p>
          </div>
        </div>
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
              <input
                type="text"
                dir="auto"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTextToSign()}
                placeholder={t('psl.searchPlaceholder', 'Enter a sentence in English, Urdu, or Pashto (e.g., "I need water")...')}
                className="flex-1 min-w-[220px] px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
              />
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
                disabled={!textInput.trim() || textLoading}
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
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                      {t('psl.sentenceMeaning', 'Complete Sentence Meaning')} · <Bdi dir="ltr">{textResult.pslGloss}</Bdi>
                    </div>
                    <h2 className="text-base font-bold text-[var(--text-primary)]" dir="auto">
                      {textResult.meaningEn || textResult.meaning}
                    </h2>
                    {textResult.meaningUr && (
                      <p className="text-sm font-semibold text-teal-800 dark:text-teal-300" dir="rtl">
                        {textResult.meaningUr}
                      </p>
                    )}
                    {textResult.meaningPs && textResult.meaningPs !== textResult.meaningUr && (
                      <p className="text-xs text-[var(--text-secondary)]" dir="rtl">
                        {textResult.meaningPs}
                      </p>
                    )}
                  </div>
                  <AudioControlBar
                    text={selectedLanguage === 'ur' ? textResult.meaningUr : selectedLanguage === 'ps' ? textResult.meaningPs : textResult.meaningEn}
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
                          className={`px-3.5 py-2 rounded-xl text-left border transition-all cursor-pointer ${
                            isActive
                              ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                              : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)] hover:border-teal-500/50'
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
        <div className="space-y-5">
          {/* Honest capability notice */}
          <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-secondary)] flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
            <p>
              {t(
                'psl.liveModelNotice',
                'Real-time 21-point hand landmark tracking runs directly in your browser using MediaPipe HandLandmarker. Built-in recognition classifies core calibrated static PSL handshapes & numbers, and you can record custom 63D k-NN sign samples below.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Webcam Stage */}
            <div className="lg:col-span-7 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {cameraStatus === 'idle' ? (
                    <button
                      type="button"
                      onClick={() => startLiveCamera(facingMode)}
                      className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{t('psl.startCamera', 'Start Live Camera')}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleTogglePauseCamera}
                        className="px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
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
                        <span>{t('voice.stopBtn', 'Stop')}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handleSwitchCamera}
                    className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    <span>{facingMode === 'user' ? t('psl.frontCam', 'Front') : t('psl.rearCam', 'Rear')}</span>
                  </button>
                </div>

                <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoAppendLive}
                    onChange={(e) => setAutoAppendLive(e.target.checked)}
                    className="rounded accent-teal-600"
                  />
                  <span>{t('psl.autoBuildSentence', 'Auto-add held signs')}</span>
                </label>
              </div>

              {/* Video + 21-point Landmark Overlay */}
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
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-300 space-y-2">
                    <Camera className="w-10 h-10 text-teal-400 opacity-80" />
                    <p className="text-sm font-semibold">
                      {t('psl.cameraIdleTitle', 'Live PSL Hand Recognition Ready')}
                    </p>
                    <p className="text-xs text-slate-400 max-w-sm">
                      {t('psl.cameraIdleDesc', 'Click Start Live Camera to detect 21 hand landmarks continuously and recognize PSL signs.')}
                    </p>
                  </div>
                )}

                {cameraStatus === 'loading' && (
                  <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center text-white space-y-2">
                    <RefreshCw className="w-7 h-7 animate-spin text-teal-400" />
                    <p className="text-xs font-medium">
                      {t('psl.loadingVisionModel', 'Loading MediaPipe hand tracking model...')}
                    </p>
                  </div>
                )}

                {/* Live Guidance Banner */}
                {cameraStatus === 'running' && livePrediction && (
                  <div className="absolute bottom-3 left-3 right-3 px-3.5 py-2 rounded-xl bg-slate-950/80 backdrop-blur-xs text-white text-xs flex items-center justify-between gap-2">
                    <span>
                      {livePrediction.handsDetected === 0
                        ? t('psl.noHandGuidance', 'No hands visible — bring your hand into clear frame & lighting.')
                        : livePrediction.identified
                          ? `${livePrediction.word} (${livePrediction.urdu}) · ${Math.round(livePrediction.confidence * 100)}%`
                          : livePrediction.guidance}
                    </span>
                    {livePrediction.handsDetected > 0 && (
                      <span className="font-mono text-[11px] text-teal-300 shrink-0">
                        {livePrediction.anchorZone}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Live Output & Sentence Builder */}
            <div className="lg:col-span-5 space-y-4">
              {/* Current Detection Card */}
              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    {t('psl.currentSign', 'Detected Sign')}
                  </h3>
                  {livePrediction?.identified && (
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      {Math.round(livePrediction.confidence * 100)}% {t('psl.confidenceShort', 'confidence')}
                    </span>
                  )}
                </div>

                {livePrediction?.identified ? (
                  <div className="space-y-1">
                    <div className="text-xl font-bold text-[var(--text-primary)]">{livePrediction.word}</div>
                    <div className="text-base font-semibold text-teal-700 dark:text-teal-300" dir="rtl">
                      {livePrediction.urdu}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setRecognizedWords((prev) => [
                          ...prev,
                          {
                            id: `manual_${Date.now()}`,
                            word: livePrediction.word!,
                            urdu: livePrediction.urdu || livePrediction.word!,
                          },
                        ])
                      }
                      className="mt-2 px-3 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('psl.addWordToSentence', 'Add Word to Sentence')}</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {cameraStatus === 'running'
                      ? livePrediction?.guidance || 'Position hand clearly inside the frame.'
                      : 'Start camera to see live PSL sign predictions.'}
                  </p>
                )}
              </div>

              {/* Recognized Sentence Builder */}
              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    {t('psl.sentenceBuilder', 'Recognized Sentence Builder')}
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRecognizedWords((prev) => prev.slice(0, -1))}
                      disabled={recognizedWords.length === 0}
                      className="p-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
                      aria-label="Undo last word"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecognizedWords([])}
                      disabled={recognizedWords.length === 0}
                      className="p-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
                      aria-label="Clear sentence"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {recognizedWords.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t('psl.noWordsYet', 'Recognized signs held steady will collect here to form a sentence.')}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {recognizedWords.map((item) => (
                      <span
                        key={item.id}
                        className="px-2.5 py-1 rounded-lg bg-teal-500/10 border border-teal-500/20 text-xs font-semibold text-teal-800 dark:text-teal-200"
                      >
                        {item.word} ({item.urdu})
                      </span>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  disabled={recognizedWords.length === 0}
                  onClick={() => {
                    const nextGlosses = recognizedWords.map((w) => w.word);
                    setGlossQueue(nextGlosses);
                    handleTabChange('sign_to_text');
                    handleConvertSignsToSentence(nextGlosses);
                  }}
                  className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t('psl.sendToTextAndVoice', 'Convert to Natural Sentence & Voice')}</span>
                </button>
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
                          ? `Detected ${uploadLandmarksInfo.handsDetected} hand(s) in ${uploadLandmarksInfo.anchorZone} frame zone.`
                          : 'No 21-point hand skeleton detected automatically — Gemini Vision will still inspect full posture.'
                        : 'Scanning uploaded image...'}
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
                  <span className="text-[11px] font-bold uppercase text-[var(--text-secondary)]">English Meaning</span>
                  <p className="text-sm font-medium text-[var(--text-primary)]">{uploadResult.meaningEn}</p>
                </div>
                <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1" dir="rtl">
                  <span className="text-[11px] font-bold text-[var(--text-secondary)]">اردو مطلب</span>
                  <p className="text-sm font-semibold text-teal-800 dark:text-teal-300">{uploadResult.meaningUr}</p>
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
                  <span className="ml-3 text-xs text-[var(--text-secondary)] truncate" dir="auto">
                    {interimTranscript}
                  </span>
                )}
              </div>
            )}

            {/* Also allow quick test voice phrases or editable spoken input */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                dir="auto"
                value={voiceTranscript}
                onChange={(e) => setVoiceTranscript(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleVoiceToSign(voiceTranscript)}
                placeholder={t('psl.voiceTranscriptPlaceholder', 'Spoken transcript will appear here (or type to test voice pipeline)...')}
                className="flex-1 min-w-[220px] px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              />
              <button
                type="button"
                onClick={() => handleVoiceToSign(voiceTranscript)}
                disabled={!voiceTranscript.trim() || voiceLoading}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
              >
                {voiceLoading ? t('common.loading', 'Processing...') : t('psl.playSpokenSigns', 'Play PSL Signs')}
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
                  Click signs above or recognize signs in Live Camera to compose a sentence.
                </span>
              ) : (
                glossQueue.map((g, i) => (
                  <button
                    key={`${g}_${i}`}
                    type="button"
                    onClick={() => setGlossQueue((prev) => prev.filter((_, idx) => idx !== i))}
                    className="px-3 py-1 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    title="Click to remove"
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
                  <span className="text-xs font-bold uppercase text-[var(--text-secondary)]">English Sentence</span>
                  <AudioControlBar text={signToTextResult.englishSentence} language="en" compact />
                </div>
                <p className="text-base font-bold text-[var(--text-primary)]">{signToTextResult.englishSentence}</p>
              </div>

              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3" dir="rtl">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text-secondary)]">اردو جملہ (صوتی آواز)</span>
                  <AudioControlBar text={signToTextResult.urduSentence} language="ur" compact />
                </div>
                <p className="text-base font-bold text-teal-700 dark:text-teal-300">{signToTextResult.urduSentence}</p>
              </div>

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
              <input
                type="text"
                dir="auto"
                value={libraryQuery}
                onChange={(e) => setLibraryQuery(e.target.value)}
                placeholder={t('psl.filterLibraryPlaceholder', 'Search verified PSL signs in English, Urdu, or Pashto...')}
                className="flex-1 min-w-[200px] px-4 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
              />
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
            <div className="lg:col-span-4 space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filteredLessons.map((entry) => {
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
                    className={`w-full p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{entry.word}</span>
                      <span className={`text-xs font-semibold ${isSelected ? 'text-teal-50' : 'text-teal-700 dark:text-teal-400'}`} dir="rtl">
                        {entry.urdu}
                      </span>
                    </div>
                    <div className={`text-[11px] mt-1 ${isSelected ? 'text-teal-100' : 'text-[var(--text-secondary)]'}`}>
                      {entry.gloss} · {entry.location}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Lesson Demonstration + Interactive Practice Activity */}
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLessonPlaying((p) => !p)}
                    className="px-3.5 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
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
                <div className="text-xs font-bold text-teal-700 dark:text-teal-400 uppercase tracking-wider">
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
                        className={`p-3 rounded-xl border text-xs font-medium text-left cursor-pointer transition-all ${
                          chosen
                            ? isCorrect
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300'
                              : 'bg-rose-500/15 border-rose-500 text-rose-800 dark:text-rose-300'
                            : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)] hover:border-teal-500/50'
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
                      ? 'Correct! Well done — authentic PSL practice verified.'
                      : `Not quite. Review the visual stage above (${selectedLesson.culturalNote}).`}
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
