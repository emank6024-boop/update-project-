import { useState, useRef, useCallback, useEffect } from 'react';
import { LanguageCode } from '../types';
import { getLanguageBCP47 } from '../i18n';
import { useLanguage } from '../context/LanguageContext';
import { getAuthHeaders } from '../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow } from '../lib/apiClient';

interface UseSpeechRecognitionOptions {
  language: LanguageCode;
  onTranscript: (text: string) => void;
  continuous?: boolean;
}

const DEFAULT_LEVELS = new Array(14).fill(0.18);

export function useSpeechRecognition({
  language,
  onTranscript,
  continuous = false,
}: UseSpeechRecognitionOptions) {
  const { t } = useLanguage();
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(DEFAULT_LEVELS);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const pulseIntervalRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const onTranscriptRef = useRef(onTranscript);
  const tRef = useRef(t);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const stopMetersAndTimers = useCallback(() => {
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
    setAudioLevels(DEFAULT_LEVELS);
  }, []);

  const startTimer = useCallback(() => {
    setRecordingSeconds(0);
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
    }
    timerIntervalRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
  }, []);

  const startStreamAnalyzer = useCallback((stream: MediaStream) => {
    try {
      const AudioCtx =
        typeof window !== 'undefined'
          ? window.AudioContext || (window as any).webkitAudioContext
          : null;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      let lastTick = 0;

      const tick = (now: number) => {
        if (now - lastTick >= 60) {
          lastTick = now;
          analyser.getByteFrequencyData(dataArray);
          const nextBars: number[] = [];
          const step = Math.max(1, Math.floor(dataArray.length / 14));
          for (let i = 0; i < 14; i++) {
            const val = dataArray[Math.min(i * step, dataArray.length - 1)] || 0;
            nextBars.push(Math.max(0.16, Math.min(1, val / 180)));
          }
          setAudioLevels(nextBars);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // fallback silently if Web Audio API is restricted
    }
  }, []);

  const startSpeechPulse = useCallback(() => {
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

  const stopListening = useCallback(() => {
    stopMetersAndTimers();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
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
    setIsListening(false);
    setInterimTranscript('');
    setRecordingSeconds(0);
  }, [stopMetersAndTimers]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const startCloudRecording = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError(
        tRef.current(
          'voice.errNoMicBrowser',
          'Microphone access is not supported in this browser environment.'
        )
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      setIsListening(true);
      setError(null);
      startTimer();
      startStreamAnalyzer(stream);

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        stopMetersAndTimers();
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
          mediaStreamRef.current = null;
        }
        setIsListening(false);
        setRecordingSeconds(0);

        const chunks = audioChunksRef.current;
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          setError(
            tRef.current('voice.errNoSpeech', 'No clear speech was detected. Please speak clearly and try again.')
          );
          return;
        }

        setIsTranscribing(true);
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
              language,
            }),
          });
          const data = await parseApiJsonOrThrow(
            res,
            '/api/chat/transcribe',
            tRef.current('voice.errTranscribe', 'Voice transcription service is temporarily unavailable.')
          );
          if (data.transcript?.trim()) {
            onTranscriptRef.current(data.transcript.trim());
            setError(null);
          } else {
            setError(
              tRef.current('voice.errNoSpeech', 'No clear speech was detected. Please speak clearly and try again.')
            );
          }
        } catch (err: any) {
          setError(
            err?.message ||
              tRef.current('voice.errTranscribeFailed', 'Voice transcription failed. Please try again or type your text.')
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start(250);
    } catch (err: any) {
      stopMetersAndTimers();
      setIsListening(false);
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setError(
          tRef.current(
            'voice.errMicDenied',
            'Microphone permission denied. Please allow microphone access in browser settings.'
          )
        );
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        setError(
          tRef.current('voice.errNoMicDevice', 'No working microphone device was detected on your system.')
        );
      } else {
        setError(tRef.current('voice.errMicAccess', 'Unable to access microphone.'));
      }
    }
  }, [language, startStreamAnalyzer, startTimer, stopMetersAndTimers]);

  const startListening = useCallback(async () => {
    setError(null);
    setInterimTranscript('');

    const SpeechRecognition =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    // Regional scripts transcribe most accurately via Gemini Audio STT
    const cloudPreferredLangs: LanguageCode[] = [
      'pa',
      'sd',
      'ps',
      'bal',
      'roman_ur',
      'skr',
      'hnd',
      'ks',
      'brh',
    ];

    if (!SpeechRecognition || cloudPreferredLangs.includes(language)) {
      await startCloudRecording();
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = getLanguageBCP47(language);
      recognition.continuous = continuous;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
        setError(null);
        startTimer();
        startSpeechPulse();
      };

      recognition.onresult = (event: any) => {
        let finalStr = '';
        let interimStr = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcriptPiece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalStr += transcriptPiece + ' ';
          } else {
            interimStr += transcriptPiece;
          }
        }
        setInterimTranscript(interimStr);
        if (interimStr) {
          setAudioLevels(
            Array.from({ length: 14 }, () => Math.max(0.3, Math.min(1, 0.45 + Math.random() * 0.55)))
          );
        }
        if (finalStr.trim()) {
          onTranscriptRef.current(finalStr.trim());
          setInterimTranscript('');
        }
      };

      recognition.onerror = (event: any) => {
        stopMetersAndTimers();
        setIsListening(false);
        setInterimTranscript('');
        if (event?.error === 'language-not-supported' || event?.error === 'service-not-allowed') {
          startCloudRecording();
        } else if (event?.error === 'not-allowed') {
          setError(
            tRef.current(
              'voice.errMicDenied',
              'Microphone permission denied. Please allow microphone access in browser settings.'
            )
          );
        } else if (event?.error === 'audio-capture') {
          setError(
            tRef.current('voice.errNoMicDevice', 'No working microphone device was detected on your system.')
          );
        } else if (event?.error === 'no-speech') {
          setError(
            tRef.current('voice.errNoSpeech', 'No clear speech was detected. Please try speaking again.')
          );
        }
      };

      recognition.onend = () => {
        stopMetersAndTimers();
        setIsListening(false);
        setInterimTranscript('');
        setRecordingSeconds(0);
      };

      recognition.start();
    } catch {
      await startCloudRecording();
    }
  }, [continuous, language, startCloudRecording, startSpeechPulse, startTimer, stopMetersAndTimers]);

  const toggleListening = useCallback(async () => {
    if (isListening) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        return;
      }
      stopListening();
    } else {
      await startListening();
    }
  }, [isListening, startListening, stopListening]);

  const clearError = useCallback(() => setError(null), []);

  return {
    isListening,
    isTranscribing,
    interimTranscript,
    recordingSeconds,
    audioLevels,
    error,
    clearError,
    startListening,
    stopListening,
    toggleListening,
  };
}
