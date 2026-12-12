import React from 'react';
import { Square, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { Bdi } from '../utils/bidi';

interface LiveAudioVisualizerProps {
  audioLevels?: number[];
  recordingSeconds: number;
  label?: string;
  interimText?: string;
  onStop?: () => void;
  onCancel?: () => void;
  compact?: boolean;
}

const DEFAULT_BARS = [0.22, 0.35, 0.5, 0.3, 0.65, 0.45, 0.72, 0.4, 0.6, 0.32, 0.52, 0.28];

export const LiveAudioVisualizer: React.FC<LiveAudioVisualizerProps> = ({
  audioLevels,
  recordingSeconds,
  label,
  interimText,
  onStop,
  onCancel,
  compact = false,
}) => {
  const { t, isRTL } = useLanguage();
  const bars = audioLevels && audioLevels.length > 0 ? audioLevels : DEFAULT_BARS;

  const mins = Math.floor(Math.max(0, recordingSeconds) / 60);
  const secs = Math.max(0, recordingSeconds) % 60;
  const formattedTime = `${mins}:${String(secs).padStart(2, '0')}`;

  return (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      className={`rounded-2xl bg-rose-500/10 border border-rose-500/30 ${
        compact ? 'px-3 py-2' : 'px-4 py-3'
      } flex flex-wrap items-center justify-between gap-3 w-full`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping shrink-0" />

        {/* Live Audio Waveform Bars */}
        <div
          className="flex items-center gap-0.5 h-6 shrink-0"
          aria-hidden="true"
        >
          {bars.map((lvl, idx) => {
            const clamped = Math.max(0.14, Math.min(1, lvl));
            return (
              <span
                key={idx}
                className="w-1 rounded-full bg-rose-600 dark:bg-rose-400 transition-all duration-75"
                style={{ height: `${Math.round(clamped * 22)}px` }}
              />
            );
          })}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
            <span className="truncate">
              {label || t('voice.listeningShort', 'Listening...')}
            </span>
            <Bdi dir="ltr" className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-rose-500/15 tabular-nums shrink-0">
              {formattedTime}
            </Bdi>
          </div>
          {interimText ? (
            <p className="text-[11px] text-[var(--text-primary)] truncate mt-0.5" dir="auto">
              &ldquo;{interimText}&rdquo;
            </p>
          ) : (
            <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
              {t('voice.speakNow', 'Speak clearly in your chosen language...')}
            </p>
          )}
        </div>
      </div>

      {(onStop || onCancel) && (
        <div className="flex items-center gap-1.5 shrink-0">
          {onStop && (
            <button
              type="button"
              onClick={onStop}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>{t('voice.stopBtn', 'Stop')}</span>
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="p-1 rounded-lg border border-rose-500/30 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 cursor-pointer"
              aria-label={t('common.cancel', 'Cancel')}
              title={t('common.cancel', 'Cancel')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
