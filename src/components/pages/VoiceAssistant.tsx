import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Mic,
  Volume2,
  Bot,
  User,
  AlertCircle,
  Play,
  Pause,
  RotateCcw,
  Square,
  CheckCircle2,
  Copy,
  Trash2,
  Radio,
  Languages,
  Send,
} from 'lucide-react';
import { LanguageCode } from '../../types';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../../data/languages';
import { useLanguage } from '../../context/LanguageContext';
import { useVoiceSettings, detectSpeechLanguage } from '../../context/VoiceSettingsContext';
import { getLanguageConfig } from '../../config/languageConfig';
import { getAuthHeaders } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { Bdi, detectTextDir } from '../../utils/bidi';
import { LiveAudioVisualizer } from '../LiveAudioVisualizer';
import { AudioControlBar } from '../AudioControlBar';

interface VoiceAssistantProps {
  selectedLanguage: LanguageCode;
  initialMode?: 'assistant' | 'tts' | 'stt';
}

export const VoiceAssistant: React.FC<VoiceAssistantProps> = ({
  selectedLanguage,
  initialMode = 'assistant',
}) => {
  const { isRTL, t } = useLanguage();
  const {
    speak,
    stopSpeaking,
    checkVoiceSupport,
    updateSettings,
  } = useVoiceSettings();

  const [activeTab, setActiveTab] = useState<'assistant' | 'tts' | 'stt'>(initialMode);
  const [voiceLanguage, setVoiceLanguage] = useState<LanguageCode>(selectedLanguage);
  const [speechRate, setSpeechRate] = useState(1.0);

  useEffect(() => {
    setVoiceLanguage(selectedLanguage);
  }, [selectedLanguage]);

  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [autoSendVoice, setAutoSendVoice] = useState(false);
  const [detectedInputLang, setDetectedInputLang] = useState<LanguageCode | null>(null);
  const [response, setResponse] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [ttsInput, setTtsInput] = useState('');
  const [ttsPitch, setTtsPitch] = useState(1);

  const [dictatedText, setDictatedText] = useState('');
  const [isDictating, setIsDictating] = useState(false);
  const [sttCopied, setSttCopied] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(() => new Array(14).fill(0.18));

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const pulseIntervalRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const voiceSupport = checkVoiceSupport(voiceLanguage);
  const langMeta = getLanguageConfig(voiceLanguage);

  const stopVisualMonitors = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pulseIntervalRef.current !== null) {
      window.clearInterval(pulseIntervalRef.current);
      pulseIntervalRef.current = null;
    }
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setAudioLevels(new Array(14).fill(0.18));
    setRecordingSeconds(0);
  }, []);

  const startTimerAndAnalyzer = useCallback((stream?: MediaStream) => {
    setRecordingSeconds(0);
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
    }
    timerIntervalRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);

    if (stream) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioContextRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          analyser.smoothingTimeConstant = 0.72;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          let last = 0;
          const stepLoop = (now: number) => {
            if (now - last >= 60) {
              last = now;
              analyser.getByteFrequencyData(buf);
              const step = Math.max(1, Math.floor(buf.length / 14));
              setAudioLevels(
                Array.from({ length: 14 }, (_, i) => {
                  const val = buf[Math.min(i * step, buf.length - 1)] || 0;
                  return Math.max(0.16, Math.min(1, val / 180));
                })
              );
            }
            rafRef.current = requestAnimationFrame(stepLoop);
          };
          rafRef.current = requestAnimationFrame(stepLoop);
          return;
        }
      } catch {
        // fall through to gentle pulse
      }
    }

    if (pulseIntervalRef.current !== null) {
      window.clearInterval(pulseIntervalRef.current);
    }
    pulseIntervalRef.current = window.setInterval(() => {
      setAudioLevels(
        Array.from({ length: 14 }, (_, idx) =>
          Math.max(0.18, Math.min(0.85, 0.28 + Math.sin(Date.now() / 160 + idx * 0.7) * 0.28 + Math.random() * 0.22))
        )
      );
    }, 110);
  }, []);

  const cleanupRecording = useCallback(() => {
    stopVisualMonitors();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
  }, [stopVisualMonitors]);

  useEffect(() => {
    return () => {
      cleanupRecording();
      stopSpeaking();
    };
  }, [cleanupRecording, stopSpeaking]);

  const handleSendVoiceQuery = useCallback(
    async (queryText: string) => {
      if (!queryText.trim()) return;

      const resolvedLang = (detectSpeechLanguage(queryText, voiceLanguage) || voiceLanguage) as LanguageCode;
      setDetectedInputLang(resolvedLang);
      setIsLoading(true);
      setError(null);
      try {
        const res = await apiFetch('/api/chat', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            message: queryText,
            language: resolvedLang,
          }),
        });

        const data = await parseApiJsonOrThrow(
          res,
          '/api/chat',
          t('voice.errFailed', 'Voice assistant response failed.')
        );
        const replyText = String(data.reply || '').trim();
        if (!replyText) {
          throw new Error(data.message || data.error || t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.'));
        }
        setResponse(replyText);

        Telemetry.trackEvent('voice_assistant_query', {
          feature: 'voice_assistant',
          language: resolvedLang,
          summary: queryText.slice(0, 80),
        });

        if (replyText) {
          const replyLang = detectSpeechLanguage(replyText, resolvedLang);
          await speak(replyText, replyLang, 'voice-assistant-reply');
        }
      } catch (err: any) {
        setError(err.message || t('voice.errProcess', 'Failed to process voice query.'));
      } finally {
        setIsLoading(false);
      }
    },
    [voiceLanguage, speak, t]
  );

  const startCloudAudioCapture = useCallback(
    async (mode: 'assistant' | 'stt') => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError(t('voice.errNoMicBrowser', 'Microphone access is not supported in this browser environment.'));
        return;
      }

      try {
        stopSpeaking();
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        mediaRecorderRef.current = recorder;
        if (mode === 'assistant') setIsListening(true);
        else setIsDictating(true);
        startTimerAndAnalyzer(stream);

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            audioChunksRef.current.push(e.data);
          }
        };

        recorder.onstop = async () => {
          stopVisualMonitors();
          if (mediaStreamRef.current) {
            mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
            mediaStreamRef.current = null;
          }
          if (mode === 'assistant') setIsListening(false);
          else setIsDictating(false);

          const chunks = audioChunksRef.current;
          if (!chunks.length) return;
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 300) return;

          setIsLoading(true);
          try {
            const base64Audio = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(String(reader.result || ''));
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });

            const res = await apiFetch('/api/chat/transcribe', {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify({
                audioBase64: base64Audio,
                mimeType: blob.type || 'audio/webm',
                language: voiceLanguage,
              }),
            });
            const data = await parseApiJsonOrThrow(
              res,
              '/api/chat/transcribe',
              t('voice.errTranscribe', 'Could not transcribe audio.')
            );

            const text = (data.transcript || '').trim();
            if (text) {
              const detected = detectSpeechLanguage(text, voiceLanguage) as LanguageCode;
              setDetectedInputLang(detected);
              if (mode === 'assistant') {
                setTranscript(text);
                if (autoSendVoice) {
                  await handleSendVoiceQuery(text);
                }
              } else {
                setDictatedText((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
              }
            } else {
              setError(t('voice.errNoSpeech', 'No clear speech was detected. Please speak clearly and try again.'));
            }
          } catch (err: any) {
            setError(err.message || t('voice.errTranscribeFailed', 'Audio transcription failed.'));
          } finally {
            setIsLoading(false);
          }
        };

        recorder.start(250);
      } catch (err: any) {
        setIsListening(false);
        setIsDictating(false);
        setError(
          err?.name === 'NotAllowedError'
            ? t('voice.errMicDenied', 'Microphone permission was denied. Please allow microphone access in your browser.')
            : err?.message || t('voice.errMicAccess', 'Could not access microphone.')
        );
      }
    },
    [voiceLanguage, autoSendVoice, stopSpeaking, handleSendVoiceQuery, startTimerAndAnalyzer, stopVisualMonitors, t]
  );

  const startListening = () => {
    setError(null);
    if (isListening) {
      cleanupRecording();
      setIsListening(false);
      return;
    }

    if (typeof window === 'undefined') return;
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition || langMeta.browserSttSupport === 'cloud-fallback') {
      startCloudAudioCapture('assistant');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = langMeta.speechRecognitionCode;
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
        startTimerAndAnalyzer();
        stopSpeaking();
      };

      recognition.onresult = (event: any) => {
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalText += piece + ' ';
          } else {
            interimText += piece;
          }
        }
        const combined = (finalText || interimText).trim();
        if (combined) {
          setTranscript(combined);
          setDetectedInputLang(detectSpeechLanguage(combined, voiceLanguage) as LanguageCode);
        }
        if (finalText.trim() && autoSendVoice) {
          handleSendVoiceQuery(finalText.trim());
        }
      };

      recognition.onerror = (event: any) => {
        stopVisualMonitors();
        setIsListening(false);
        if (event.error === 'not-allowed') {
          setError(t('voice.errMicDenied', 'Microphone permission was denied. Please allow microphone access in your browser.'));
        } else if (event.error === 'language-not-supported') {
          startCloudAudioCapture('assistant');
        } else if (event.error !== 'aborted') {
          setError(t('voice.errMicGeneric', 'Microphone error: {err}', { err: event.error || 'unknown' }));
        }
      };

      recognition.onend = () => {
        stopVisualMonitors();
        setIsListening(false);
      };
      recognition.start();
    } catch {
      startCloudAudioCapture('assistant');
    }
  };

  const handlePlayTTS = () => {
    if (!ttsInput.trim()) return;
    updateSettings({ rate: speechRate, pitch: ttsPitch });
    const detected = detectSpeechLanguage(ttsInput.trim(), voiceLanguage);
    speak(ttsInput.trim(), detected, 'voice-studio-tts');
  };

  const startSTTDictation = () => {
    setError(null);
    if (isDictating) {
      cleanupRecording();
      setIsDictating(false);
      return;
    }

    if (typeof window === 'undefined') return;
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition || langMeta.browserSttSupport === 'cloud-fallback') {
      startCloudAudioCapture('stt');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = langMeta.speechRecognitionCode;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsDictating(true);
        startTimerAndAnalyzer();
      };
      recognition.onresult = (event: any) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript + ' ';
          }
        }
        if (finalTranscript) setDictatedText((prev) => prev + finalTranscript);
      };
      recognition.onerror = (event: any) => {
        stopVisualMonitors();
        setIsDictating(false);
        if (event.error === 'language-not-supported') {
          startCloudAudioCapture('stt');
        } else if (event.error !== 'aborted') {
          setError(t('voice.errMicGeneric', 'Microphone error: {err}', { err: event.error || 'unknown' }));
        }
      };
      recognition.onend = () => {
        stopVisualMonitors();
        setIsDictating(false);
      };
      recognition.start();
    } catch {
      startCloudAudioCapture('stt');
    }
  };

  return (
    <div className="w-full max-w-full min-w-0 space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20 shrink-0">
            <Volume2 className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-[var(--text-primary)] break-words">
              {t('voice.title', 'PakLingo Regional Voice Assistant')}
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {t('voice.subtitle', 'Speak in your regional language and receive instant spoken and written answers')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2">
          <Languages className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <select
            value={voiceLanguage}
            onChange={(e) => setVoiceLanguage(e.target.value as LanguageCode)}
            aria-label={t('voice.studioLanguage', 'Voice Studio Language')}
            className="bg-transparent text-xs font-semibold text-[var(--text-primary)] cursor-pointer focus:outline-hidden"
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code} className="bg-[var(--surface)] text-[var(--text-primary)]">
                {l.flag} {getLocalizedLanguageDisplay(l.code, selectedLanguage)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Speech Support Banner */}
      <div
        className={`p-4 rounded-2xl border text-xs flex items-start gap-3 min-w-0 ${
          voiceSupport.isSupported
            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-900 dark:text-emerald-200'
            : 'bg-amber-500/10 border-amber-500/25 text-amber-900 dark:text-amber-200'
        }`}
      >
        {voiceSupport.isSupported ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
        ) : (
          <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        )}
        <div className="space-y-1 min-w-0">
          <div className="font-semibold flex flex-wrap items-center gap-2">
            <span>
              {t('voice.activeProfile', 'Active Speech Profile')}: {getLocalizedLanguageDisplay(voiceLanguage, selectedLanguage)}
            </span>
            <Bdi dir="ltr" className="text-[10px] px-2 py-0.5 rounded-md bg-black/10 dark:bg-white/10 font-mono">
              BCP-47: {langMeta.speechSynthesisCode}
            </Bdi>
          </div>
          <p className="text-[11px] break-words" dir="auto">{voiceSupport.message}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-2">
        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            setActiveTab('assistant');
          }}
          className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'assistant'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border)]'
          }`}
        >
          <Radio className="w-3.5 h-3.5 shrink-0" />
          <span>{t('voice.tabAssistant', 'Voice Conversation')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            setActiveTab('tts');
          }}
          className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'tts'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border)]'
          }`}
        >
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          <span>{t('voice.tabTTS', 'Text-to-Speech (TTS)')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            setActiveTab('stt');
          }}
          className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'stt'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border)]'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          <span>{t('voice.tabSTT', 'Speech-to-Text (STT)')}</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error}</span>
        </div>
      )}

      {/* TAB 1: VOICE CONVERSATION */}
      {activeTab === 'assistant' && (
        <div className="space-y-5">
          <div className="p-6 sm:p-8 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm text-center flex flex-col items-center justify-center space-y-5">
            <div className="relative">
              {isListening && <div className="absolute inset-0 rounded-full bg-emerald-500/20 animate-ping" />}
              <button
                type="button"
                onClick={startListening}
                disabled={isLoading}
                aria-label={isListening ? t('voice.stopBtn', 'Stop') : t('voice.clickToSpeak', 'Press to Speak')}
                className={`relative w-20 h-20 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-lg ${
                  isListening
                    ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-500/30'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/30'
                } disabled:opacity-50`}
              >
                {isListening ? <Square className="w-8 h-8 fill-current" /> : <Mic className="w-9 h-9" />}
              </button>
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {isListening
                  ? t('voice.listening', 'Listening to your voice...')
                  : isLoading
                  ? t('voice.processing', 'Analyzing and generating response...')
                  : t('voice.clickToSpeak', 'Press to Speak')}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                {t('voice.editBeforeSendHint', 'Review or edit your transcribed speech before sending, or enable auto-send.')}
              </p>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSendVoice}
                onChange={(e) => setAutoSendVoice(e.target.checked)}
                className="accent-emerald-600 rounded cursor-pointer"
              />
              <span>{t('voice.autoSendToggle', 'Auto-send immediately after speaking')}</span>
            </label>

            {isListening && (
              <div className="w-full max-w-md pt-1">
                <LiveAudioVisualizer
                  audioLevels={audioLevels}
                  recordingSeconds={recordingSeconds}
                  label={t('voice.listeningShort', 'Listening...')}
                  onStop={startListening}
                  compact={true}
                />
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                <div className="flex items-center gap-2">
                  <User className="w-3.5 h-3.5" />
                  <span>{t('voice.transcript', 'Your Spoken Input (Editable):')}</span>
                  {detectedInputLang && transcript.trim() && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-[10px]">
                      {getLocalizedLanguageDisplay(detectedInputLang, selectedLanguage)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {transcript && (
                    <button
                      type="button"
                      onClick={() => {
                        setTranscript('');
                        setDetectedInputLang(null);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] text-[11px] font-medium cursor-pointer"
                    >
                      {t('common.clear', 'Clear')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSendVoiceQuery(transcript)}
                    disabled={!transcript.trim() || isLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 rtl:rotate-180" />
                    <span>{t('common.send', 'Send')}</span>
                  </button>
                </div>
              </div>
              <textarea
                rows={2}
                value={transcript}
                onChange={(e) => {
                  const val = e.target.value;
                  setTranscript(val);
                  if (val.trim()) {
                    setDetectedInputLang(detectSpeechLanguage(val, voiceLanguage) as LanguageCode);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (transcript.trim() && !isLoading) handleSendVoiceQuery(transcript);
                  }
                }}
                placeholder={t('voice.transcriptPlaceholder', 'Tap the microphone to transcribe speech, or type/edit your question before sending...')}
                className="w-full p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-emerald-500 resize-y"
                dir={detectTextDir(transcript, isRTL ? 'rtl' : 'ltr')}
              />
            </div>

            {response && (
              <div className="p-5 sm:p-6 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <Bot className="w-4 h-4" />
                  <span>{t('voice.response', 'Assistant Spoken Reply:')}</span>
                </div>

                <AudioControlBar
                  text={response}
                  language={voiceLanguage}
                  alwaysShowPlayer={true}
                  sourceId="voice-assistant-reply"
                />

                <p
                  className="text-sm sm:text-base leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap font-medium"
                  dir={detectTextDir(response, isRTL ? 'rtl' : 'ltr')}
                >
                  {response}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TTS */}
      {activeTab === 'tts' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-6">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {t('voice.ttsTitle', 'Text-to-Speech Voice Synthesizer')}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {t('voice.ttsSubtitle', 'Type or paste text in any language to synthesize natural human speech audio.')}
            </p>
          </div>

          <div className="space-y-2">
            <textarea
              rows={4}
              dir="auto"
              value={ttsInput}
              onChange={(e) => setTtsInput(e.target.value)}
              placeholder={t('voice.ttsPlaceholder', 'Type text in Urdu, English, Punjabi, Sindhi, Pashto, or Balochi here...')}
              className="w-full p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-emerald-500 font-medium"
            />
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{t('translator.charCount', '{count} characters', { count: ttsInput.length })}</span>
              <button type="button" onClick={() => setTtsInput('')} className="hover:text-rose-700 dark:hover:text-rose-400 font-medium cursor-pointer">
                {t('common.clear', 'Clear')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)]">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">{t('voice.ttsSpeed', 'Speech Speed')}</span>
                <Bdi dir="ltr" className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">{speechRate}x</Bdi>
              </div>
              <input
                type="range"
                min="0.5"
                max="2.0"
                step="0.1"
                value={speechRate}
                onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                className="w-full accent-emerald-600 cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">{t('voice.ttsPitch', 'Voice Pitch')}</span>
                <Bdi dir="ltr" className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">{ttsPitch}x</Bdi>
              </div>
              <input
                type="range"
                min="0.5"
                max="1.5"
                step="0.1"
                value={ttsPitch}
                onChange={(e) => setTtsPitch(parseFloat(e.target.value))}
                className="w-full accent-emerald-600 cursor-pointer"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePlayTTS}
                disabled={!ttsInput.trim()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold transition-all cursor-pointer shadow-xs flex items-center gap-2"
              >
                <Play className="w-4 h-4" />
                <span>{t('voice.playAudio', 'Synthesize & Play Audio')}</span>
              </button>
            </div>

            {ttsInput.trim() && (
              <AudioControlBar
                text={ttsInput}
                language={voiceLanguage}
                alwaysShowPlayer={true}
                sourceId="voice-studio-tts"
              />
            )}
          </div>
        </div>
      )}

      {/* TAB 3: STT */}
      {activeTab === 'stt' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-6">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {t('voice.sttTitle', 'Speech-to-Text Audio Transcriber')}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {t('voice.sttSubtitle', 'Speak freely into your microphone and convert your words into editable text.')}
            </p>
          </div>

          <div className="flex flex-col items-center justify-center gap-4 p-8 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)]">
            <button
              type="button"
              onClick={startSTTDictation}
              aria-label={isDictating ? t('voice.stopBtn', 'Stop') : t('voice.clickToSpeak', 'Press to Speak')}
              className={`p-6 rounded-full transition-all cursor-pointer shadow-md flex items-center justify-center ${
                isDictating ? 'bg-rose-600 text-white animate-pulse' : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {isDictating ? <Square className="w-8 h-8 fill-current" /> : <Mic className="w-8 h-8" />}
            </button>

            {isDictating && (
              <div className="w-full max-w-md">
                <LiveAudioVisualizer
                  audioLevels={audioLevels}
                  recordingSeconds={recordingSeconds}
                  label={t('voice.listeningShort', 'Listening...')}
                  onStop={startSTTDictation}
                  compact={true}
                />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('voice.transcribedOutput', 'Transcribed Output Text')}
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(dictatedText);
                    setSttCopied(true);
                    setTimeout(() => setSttCopied(false), 2000);
                  }}
                  disabled={!dictatedText}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>{sttCopied ? t('common.copied', 'Copied!') : t('common.copy', 'Copy')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDictatedText('')}
                  disabled={!dictatedText}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] text-xs font-medium text-rose-700 dark:text-rose-400 disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{t('common.clear', 'Clear')}</span>
                </button>
              </div>
            </div>

            <textarea
              rows={5}
              dir="auto"
              value={dictatedText}
              onChange={(e) => setDictatedText(e.target.value)}
              placeholder={t('voice.sttEmptyPlaceholder', 'Spoken words will appear here in real-time as you speak...')}
              className="w-full p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-emerald-500 font-medium"
            />

            {dictatedText.trim() && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  {t('voice.detectedLanguage', 'Detected Language')}:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {getLocalizedLanguageDisplay(
                      detectSpeechLanguage(dictatedText, voiceLanguage) as LanguageCode,
                      selectedLanguage
                    )}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setTranscript(dictatedText);
                    setActiveTab('assistant');
                    handleSendVoiceQuery(dictatedText);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5 rtl:rotate-180" />
                  <span>{t('voice.sendToVoiceAssistant', 'Send to Voice Assistant')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
