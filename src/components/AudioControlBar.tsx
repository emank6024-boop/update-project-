import React, { useState, useEffect, useId } from 'react';
import {
  Volume2,
  Pause,
  Play,
  Square,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { LanguageCode } from '../types';
import { SUPPORTED_LANGUAGES } from '../data/languages';
import { useVoiceSettings, detectSpeechLanguage } from '../context/VoiceSettingsContext';
import { useLanguage } from '../context/LanguageContext';

interface AudioControlBarProps {
  text: string;
  language?: LanguageCode;
  label?: string;
  compact?: boolean;
  alwaysShowPlayer?: boolean;
  sourceId?: string;
  className?: string;
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AudioControlBar: React.FC<AudioControlBarProps> = ({
  text,
  language,
  label,
  compact = false,
  alwaysShowPlayer = false,
  sourceId,
  className = '',
}) => {
  const { currentLanguage, t } = useLanguage();
  const {
    speak,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
    seekTo,
    isSpeaking,
    isPaused,
    isLoadingAudio,
    activeSourceId,
    currentTime,
    duration,
  } = useVoiceSettings();

  const generatedId = useId();
  const barSourceId = sourceId || `bar:${generatedId}`;

  const [hasOpenedPlayer, setHasOpenedPlayer] = useState(alwaysShowPlayer);
  const [lastKnownDuration, setLastKnownDuration] = useState(0);

  const targetLang = (language || currentLanguage.code || 'ur') as LanguageCode;
  const detectedLangCode = detectSpeechLanguage(text || '', targetLang);
  const langMeta =
    SUPPORTED_LANGUAGES.find((l) => l.code === detectedLangCode) ||
    SUPPORTED_LANGUAGES.find((l) => l.code === targetLang) ||
    currentLanguage;

  const isThisSource = activeSourceId === barSourceId;
  const activePlaying = isThisSource && isSpeaking && !isPaused;
  const activePaused = isThisSource && isPaused;
  const activeLoading = isThisSource && isLoadingAudio;
  const isAnyActiveState = activePlaying || activePaused || activeLoading;

  useEffect(() => {
    if (isThisSource && duration > 0) {
      setLastKnownDuration(duration);
    }
  }, [isThisSource, duration]);

  useEffect(() => {
    if (isThisSource && (isSpeaking || isPaused || isLoadingAudio)) {
      setHasOpenedPlayer(true);
    }
  }, [isThisSource, isSpeaking, isPaused, isLoadingAudio]);

  if (!text || !text.trim()) return null;

  const estimatedTotal =
    lastKnownDuration > 0
      ? lastKnownDuration
      : Math.max(1.5, text.trim().split(/\s+/).filter(Boolean).length / 2.25);

  const displayDuration = isThisSource && duration > 0 ? duration : estimatedTotal;
  const displayTime = isThisSource ? Math.min(displayDuration, currentTime) : 0;
  const displayProgress =
    displayDuration > 0 ? Math.min(100, Math.max(0, (displayTime / displayDuration) * 100)) : 0;

  const handlePlay = async () => {
    setHasOpenedPlayer(true);
    if (activePaused) {
      resumeSpeaking();
      return;
    }
    await speak(text, detectedLangCode, barSourceId);
  };

  const handleReplay = async () => {
    setHasOpenedPlayer(true);
    stopSpeaking();
    await speak(text, detectedLangCode, barSourceId);
  };

  const handleStop = () => {
    // Truly halts playback without collapsing the audio player controls
    stopSpeaking();
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value);
    if (!Number.isFinite(pct) || displayDuration <= 0) return;
    if (isAnyActiveState) {
      seekTo((pct / 100) * displayDuration);
    }
  };

  if (!hasOpenedPlayer && !alwaysShowPlayer) {
    return (
      <div
        className={`inline-flex flex-wrap items-center gap-1.5 min-w-0 max-w-full ${className}`}
        role="group"
        aria-label={label || t('voice.listenBtn', 'Listen Audio')}
      >
        <button
          type="button"
          onClick={handlePlay}
          className={`inline-flex items-center gap-1.5 ${
            compact ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs'
          } rounded-xl bg-[var(--accent-subtle)] hover:bg-[var(--button-primary-bg)] text-[var(--accent-text)] hover:text-[var(--button-primary-text)] border border-[var(--accent-border)] font-semibold transition-all cursor-pointer shadow-2xs`}
          title={`${t('voice.listenBtn', 'Listen Audio')} (${langMeta.nativeName})`}
        >
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label || t('voice.listenBtn', 'Listen Audio')}</span>
          <span className="opacity-90 text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-black/5 dark:bg-white/10">
            {langMeta.nativeName}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`w-full max-w-full rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] ${
        compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'
      } flex flex-wrap items-center gap-2.5 ${className}`}
      role="region"
      aria-label={label || t('voice.audioPlayer', 'Audio Player')}
    >
      {/* Play / Pause / Resume / Stop / Replay Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {activeLoading ? (
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--accent-border)] text-[11px] font-semibold"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{t('voice.preparingAudio', 'Preparing Audio...')}</span>
          </span>
        ) : (
          <>
            {/* Play or Resume */}
            {!activePlaying && (
              <button
                type="button"
                onClick={handlePlay}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                title={activePaused ? t('voice.resumeBtn', 'Resume') : t('voice.play', 'Play')}
                aria-label={activePaused ? t('voice.resumeBtn', 'Resume') : t('voice.play', 'Play')}
              >
                <Play className="w-3.5 h-3.5 shrink-0 rtl:rotate-180 fill-current" />
                <span>{activePaused ? t('voice.resumeBtn', 'Resume') : t('voice.play', 'Play')}</span>
              </button>
            )}

            {/* Pause */}
            {activePlaying && (
              <button
                type="button"
                onClick={pauseSpeaking}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[11px] font-semibold transition-colors cursor-pointer"
                title={t('voice.pauseBtn', 'Pause')}
                aria-label={t('voice.pauseBtn', 'Pause')}
              >
                <Pause className="w-3.5 h-3.5 shrink-0" />
                <span>{t('voice.pauseBtn', 'Pause')}</span>
              </button>
            )}
          </>
        )}

        {/* Dedicated Stop Button — always visible in player bar, halts audio without hiding player */}
        <button
          type="button"
          onClick={handleStop}
          disabled={!isAnyActiveState}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-400 border border-rose-500/30 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title={t('voice.stopBtn', 'Stop')}
          aria-label={t('voice.stopBtn', 'Stop')}
        >
          <Square className="w-3 h-3 fill-current shrink-0" />
          <span>{t('voice.stopBtn', 'Stop')}</span>
        </button>

        {/* Replay Button */}
        <button
          type="button"
          onClick={handleReplay}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border)] text-[11px] font-semibold transition-colors cursor-pointer"
          title={t('voice.replayBtn', 'Replay')}
          aria-label={t('voice.replayBtn', 'Replay')}
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          {!compact && <span>{t('voice.replayBtn', 'Replay')}</span>}
        </button>
      </div>

      {/* Audio Progress Bar & Timestamp */}
      <div className="flex-1 min-w-[130px] flex items-center gap-2" dir="ltr">
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={displayProgress}
          onChange={handleSeek}
          disabled={!isAnyActiveState}
          aria-label={t('voice.audioProgress', 'Audio progress')}
          className="flex-1 h-1.5 rounded-full accent-emerald-600 cursor-pointer disabled:cursor-default"
        />
        <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
          {formatSeconds(displayTime)} / {formatSeconds(displayDuration)}
        </span>
      </div>

      {/* Active Language Tag */}
      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] shrink-0">
        {langMeta.nativeName}
      </span>
    </div>
  );
};
