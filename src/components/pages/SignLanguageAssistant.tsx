import React, { useState, useCallback, useRef } from 'react';
import {
  HandHelping,
  Search,
  RefreshCw,
  AlertCircle,
  Mic,
  Square,
  Upload,
  Camera,
  X,
  CheckCircle2,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { LanguageCode } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { getAuthHeaders } from '../../lib/workspaceService';
import { Telemetry } from '../../lib/telemetry';
import { Bdi, detectTextDir } from '../../utils/bidi';

interface SignLanguageAssistantProps {
  selectedLanguage: LanguageCode;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const SignLanguageAssistant: React.FC<SignLanguageAssistantProps> = ({ selectedLanguage }) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const [activeMode, setActiveMode] = useState<'lookup' | 'vision'>('lookup');
  const [text, setText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [visionResult, setVisionResult] = useState<any>(null);
  const [signImageBase64, setSignImageBase64] = useState<string | null>(null);
  const [signImageMime, setSignImageMime] = useState<string>('image/jpeg');
  const [signNotes, setSignNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const commonSigns = [
    t('psl.phraseGreet', 'Assalam-o-Alaikum (Greetings)'),
    t('psl.phraseThanks', 'Thank you'),
    t('psl.phraseWater', 'Need water'),
    t('psl.phraseHospital', 'Where is the hospital?'),
    t('psl.phraseHelp', 'Need help'),
  ];

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  const handleOpenCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(t('psl.errCameraUnsupported', 'Camera capture is not supported in this browser. Please upload a photo instead.'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 60);
    } catch (err: any) {
      setError(
        err?.name === 'NotAllowedError'
          ? t('psl.errCameraDenied', 'Camera permission denied. You can upload a hand-sign photo below instead.')
          : t('psl.errCameraOpen', 'Could not open webcam. Please upload a photo.')
      );
    }
  };

  const handleCaptureSnapshot = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      setSignImageBase64(dataUrl);
      setSignImageMime('image/jpeg');
    }
    stopCamera();
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError(t('psl.errImageFormat', 'Please upload a JPG, PNG, WebP, or GIF image showing a hand gesture.'));
      e.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError(t('psl.errImageSize', 'Image exceeds the 10 MB limit.'));
      e.target.value = '';
      return;
    }
    setError(null);
    setSignImageMime(file.type);
    const reader = new FileReader();
    reader.onload = () => setSignImageBase64(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleLookup = useCallback(
    async (inputSign?: string) => {
      const query = (inputSign !== undefined ? inputSign : text).trim();
      if (!query || isLoading) return;

      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/psl/breakdown', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            text: query,
            language: selectedLanguage,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || data.error || t('psl.errLookupFailed', 'Sign language lookup failed.'));
        setResult(data);
        Telemetry.trackEvent('psl_breakdown', {
          feature: 'sign_language',
          language: selectedLanguage,
          summary: query.slice(0, 80),
        });
      } catch (err: any) {
        setError(err.message || t('psl.errLookupProcess', 'Error processing sign language breakdown.'));
      } finally {
        setIsLoading(false);
      }
    },
    [isLoading, selectedLanguage, t, text]
  );

  const handleAnalyzeSignImage = async () => {
    if (!signImageBase64 || isLoading) return;
    setIsLoading(true);
    setError(null);
    setVisionResult(null);
    try {
      const res = await fetch('/api/psl/analyze-sign', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          imageBase64: signImageBase64,
          mimeType: signImageMime,
          language: selectedLanguage,
          notes: signNotes.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || t('psl.errAnalyzeFailed', 'Unable to analyze sign gesture right now.'));
      setVisionResult(data);
      Telemetry.trackEvent('psl_vision_analyze', {
        feature: 'sign_language',
        language: selectedLanguage,
        summary: data.signName || 'Sign Gesture Analysis',
      });
    } catch (err: any) {
      setError(err.message || t('psl.errRecognitionFailed', 'Sign recognition failed.'));
    } finally {
      setIsLoading(false);
    }
  };

  const {
    isListening,
    isTranscribing,
    error: sttError,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      setText(spokenText);
      handleLookup(spokenText);
    },
  });

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-teal-500/10 text-teal-700 dark:text-teal-400 flex items-center justify-center border border-teal-500/20">
          <HandHelping className="w-6 h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('psl.title', 'Pakistan Sign Language (PSL) Assistant')}
            </h1>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-800 dark:text-teal-300 font-bold">
              {currentLanguage.nativeName}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {t(
              'psl.subtitle',
              'Interactive PSL dictionary, fingerspelling alphabet, and visual accessibility communication tools'
            )}
          </p>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-2">
        <button
          type="button"
          onClick={() => {
            stopCamera();
            setActiveMode('lookup');
            setError(null);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
            activeMode === 'lookup'
              ? 'bg-teal-600 text-white'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)]'
          }`}
        >
          {t('psl.tabBreakdown', 'Text / Speech to PSL Breakdown')}
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveMode('vision');
            setError(null);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
            activeMode === 'vision'
              ? 'bg-teal-600 text-white'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)]'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          <span>{t('psl.tabRecognition', 'Sign Image / Camera Recognition')}</span>
        </button>
      </div>

      {(error || sttError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error || sttError}</span>
        </div>
      )}

      {/* MODE 1: TEXT TO PSL */}
      {activeMode === 'lookup' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {t('psl.commonPhrases', 'Everyday Greetings & Emergency Phrases')}:
            </span>
            {commonSigns.map((sign, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setText(sign);
                  handleLookup(sign);
                }}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium transition-all cursor-pointer shadow-2xs"
              >
                {sign}
              </button>
            ))}
          </div>

          <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="auto"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLookup()}
                placeholder={t('psl.searchPlaceholder', 'Search word or phrase in PSL...')}
                className="flex-1 min-w-[200px] px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
              />
              <button
                type="button"
                onClick={toggleListening}
                disabled={isTranscribing}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
                  isListening
                    ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                    : 'bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border-[var(--border)]'
                }`}
              >
                {isListening ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>{t('voice.stopBtn', 'Stop')}</span>
                  </>
                ) : isTranscribing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('assistant.transcribing', 'Transcribing speech...')}</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    <span>{t('assistant.mic', 'Mic')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleLookup()}
                disabled={!text.trim() || isLoading}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
              >
                {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                <span>{t('psl.searchBtn', 'Search Sign')}</span>
              </button>
            </div>
          </div>

          {result && (
            <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                    {result.meaningHeader || t('psl.breakdownHeader', 'PSL Breakdown')}
                  </span>
                  <h3
                    className="text-base font-bold text-[var(--text-primary)]"
                    dir={detectTextDir(result.originalText || text, isRTL ? 'rtl' : 'ltr')}
                  >
                    {result.originalText || text}
                  </h3>
                </div>
                <AudioControlBar
                  text={result.meaning || result.explanation || ''}
                  language={selectedLanguage}
                  label={`${currentLanguage.nativeName} — ${t('voice.listenBtn', 'Listen Audio')}`}
                />
              </div>

              {result.pslGloss && (
                <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/20 text-xs font-mono font-bold text-teal-900 dark:text-teal-200">
                  {t('psl.glossSequence', 'PSL Gloss Sequence:')} <Bdi dir="ltr">{result.pslGloss}</Bdi>
                </div>
              )}

              <p
                className="text-xs sm:text-sm leading-relaxed text-[var(--text-primary)]"
                dir={detectTextDir(result.meaning || result.explanation || '', isRTL ? 'rtl' : 'ltr')}
              >
                {result.meaning || result.explanation}
              </p>

              {Array.isArray(result.signs) && result.signs.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {result.signs.map((sign: any, idx: number) => (
                    <div
                      key={idx}
                      className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-2 text-xs text-[var(--text-primary)]"
                    >
                      <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                        <span className="font-bold text-sm text-[var(--text-primary)]" dir="auto">
                          {sign.word} {sign.urdu ? `(${sign.urdu})` : ''}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-800 dark:text-teal-300 text-[10px] font-bold">
                          {t('psl.signNumber', 'Sign #{num}', { num: idx + 1 })}
                        </span>
                      </div>
                      <p dir="auto"><strong>{t('psl.handShape', 'Hand Shape')}:</strong> {sign.handShape}</p>
                      <p dir="auto"><strong>{t('psl.location', 'Location')}:</strong> {sign.location}</p>
                      <p dir="auto"><strong>{t('psl.movement', 'Movement')}:</strong> {sign.movement}</p>
                      <p dir="auto"><strong>{t('psl.expression', 'Expression')}:</strong> {sign.facialExpression}</p>
                      <p className="text-teal-800 dark:text-teal-300 font-medium pt-1" dir="auto">
                        {sign.instruction}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {result.practiceTip && (
                <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]" dir="auto">
                  <strong>{t('psl.practiceTip', 'Practice Tip')}:</strong> {result.practiceTip}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* MODE 2: VISION GESTURE RECOGNITION */}
      {activeMode === 'vision' && (
        <div className="space-y-4">
          <div className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span>{t('psl.uploadSignPhoto', 'Upload Sign Photo')} (<Bdi dir="ltr">JPG/PNG</Bdi>)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={cameraOpen ? stopCamera : handleOpenCamera}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>{cameraOpen ? t('psl.closeCamera', 'Close Camera') : t('psl.useWebcam', 'Use Webcam Snapshot')}</span>
              </button>
            </div>

            {cameraOpen && (
              <div className="space-y-3">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-black"
                />
                <button
                  type="button"
                  onClick={handleCaptureSnapshot}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  {t('psl.captureGesture', 'Capture Hand Gesture')}
                </button>
              </div>
            )}

            {signImageBase64 && (
              <div className="relative inline-block">
                <img
                  src={signImageBase64}
                  alt={t('psl.uploadSignPhoto', 'Sign gesture preview')}
                  className="max-h-60 rounded-2xl border border-[var(--border)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSignImageBase64(null);
                    setVisionResult(null);
                  }}
                  aria-label={t('common.close', 'Close')}
                  className="absolute -top-2 -end-2 p-1 rounded-full bg-rose-600 text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <input
              type="text"
              dir="auto"
              value={signNotes}
              onChange={(e) => setSignNotes(e.target.value)}
              placeholder={t('psl.visionPlaceholder', 'Optional hint (e.g., greeting, hospital, emergency)...')}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
            />

            <button
              type="button"
              onClick={handleAnalyzeSignImage}
              disabled={!signImageBase64 || isLoading}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
            >
              {isLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <HandHelping className="w-4 h-4" />}
              <span>{t('psl.identifySign', 'Identify PSL Sign')}</span>
            </button>
          </div>

          {visionResult && (
            <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    className={`w-5 h-5 ${visionResult.identified ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}
                  />
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]" dir="auto">
                      {visionResult.signName}
                    </h3>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {t('psl.confidence', 'Confidence:')} <Bdi dir="ltr">{visionResult.confidence}</Bdi>
                    </span>
                  </div>
                </div>
                <AudioControlBar
                  text={visionResult.meaning || visionResult.fullExplanation || ''}
                  language={selectedLanguage}
                  compact
                />
              </div>

              <FormattedMarkdown
                content={visionResult.fullExplanation || visionResult.meaning || ''}
                isRTL={isRTL}
              />

              {visionResult.gestureDescription && (
                <p className="text-xs text-[var(--text-primary)]" dir="auto">
                  <strong>{t('psl.observedHandshape', 'Observed Handshape:')}</strong> {visionResult.gestureDescription}
                </p>
              )}
              {visionResult.tips && (
                <p className="text-xs text-teal-800 dark:text-teal-300" dir="auto">
                  <strong>{t('psl.guidance', 'Guidance:')}</strong> {visionResult.tips}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
