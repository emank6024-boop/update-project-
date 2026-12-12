import React, { useState, useCallback, useRef } from 'react';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  AlertCircle,
  Mic,
  Square,
  Globe2,
  ExternalLink,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { LanguageCode } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { getAuthHeaders } from '../../lib/workspaceService';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';

interface FakeNewsDetectorProps {
  selectedLanguage: LanguageCode;
}

export const FakeNewsDetector: React.FC<FakeNewsDetectorProps> = ({ selectedLanguage }) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const [claim, setClaim] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [imageName, setImageName] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError(t('factCheck.invalidImage', 'Please select a valid image file (PNG, JPG, WebP).'));
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError(t('factCheck.imageTooLarge', 'Screenshot image must be under 10 MB.'));
      e.target.value = '';
      return;
    }
    setImageName(file.name);
    setMimeType(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => setImageBase64(String(reader.result || ''));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleVerify = useCallback(
    async (textToVerify?: string) => {
      const text = (textToVerify !== undefined ? textToVerify : claim).trim();
      if ((!text && !sourceUrl.trim() && !imageBase64) || isLoading) return;

      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/fact-check', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            claim: text || undefined,
            url: sourceUrl.trim() || undefined,
            imageBase64: imageBase64 || undefined,
            mimeType,
            language: selectedLanguage,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || data.error || t('common.error', 'Verification failed.'));
        setResult(data);
        Telemetry.trackEvent('fact_check', {
          feature: 'fake-news-detector',
          language: selectedLanguage,
          summary: `${data.verdict || 'CHECK'}: ${(text || sourceUrl || imageName).slice(0, 70)}`,
        });
      } catch (err: any) {
        setError(err.message || t('common.error', 'Error communicating with verification service.'));
      } finally {
        setIsLoading(false);
      }
    },
    [claim, imageBase64, imageName, isLoading, mimeType, selectedLanguage, sourceUrl, t]
  );

  const {
    isListening,
    isTranscribing,
    error: sttError,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      setClaim(spokenText);
      handleVerify(spokenText);
    },
  });

  const getVerdictBadge = (verdict: string) => {
    switch (verdict) {
      case 'VERIFIED_TRUE':
        return {
          label: result?.verdictTitle || t('factCheck.verdictTrue', 'Verified True'),
          color: 'keep-emerald status-success bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/30',
          icon: <CheckCircle2 className="keep-emerald w-5 h-5 text-emerald-700 dark:text-emerald-400" />,
        };
      case 'FALSE_HOAX':
      case 'MALICIOUS_PHISHING':
        return {
          label:
            result?.verdictTitle ||
            (verdict === 'MALICIOUS_PHISHING'
              ? t('factCheck.verdictScam', 'Malicious / Phishing Scam')
              : t('factCheck.verdictFalse', 'False / Fabricated')),
          color: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
          icon: <XCircle className="w-5 h-5 text-rose-700 dark:text-rose-400" />,
        };
      case 'MISLEADING_MANIPULATED':
      case 'MISLEADING_OUT_OF_CONTEXT':
        return {
          label: result?.verdictTitle || t('factCheck.verdictMisleading', 'Misleading / Out of Context'),
          color: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
          icon: <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400" />,
        };
      default:
        return {
          label: result?.verdictTitle || t('factCheck.verdictUnverified', 'Unverified / Needs Official Check'),
          color: 'bg-slate-500/10 text-[var(--text-primary)] border-[var(--border)]',
          icon: <HelpCircle className="w-5 h-5 text-[var(--text-secondary)]" />,
        };
    }
  };

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('factCheck.title', 'Fact Check & Claim Verification')}
            </h1>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-bold">
              {currentLanguage.nativeName}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {t(
              'factCheck.subtitle',
              'Verification of viral WhatsApp forwards, news links, and circular screenshots in Pakistan'
            )}
          </p>
        </div>
      </div>

      {/* Verification Input with URL & Screenshot Upload */}
      <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            dir="auto"
            value={claim}
            onChange={(e) => setClaim(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleVerify()}
            placeholder={t(
              'factCheck.searchPlaceholder',
              'Paste viral message, WhatsApp forward, or claim to verify...'
            )}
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
            title={t('assistant.listenControl', 'Voice Input')}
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
                <Mic className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>{t('assistant.mic', 'Mic')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleVerify()}
            disabled={(!claim.trim() && !sourceUrl.trim() && !imageBase64) || isLoading}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>{t('factCheck.inquireBtn', 'Verify Claim')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]">
          <input
            type="url"
            dir="ltr"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder={t('factCheck.urlPlaceholder', 'Optional news/social URL to check...')}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleImageSelect}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>{t('factCheck.uploadScreenshot', 'Upload Screenshot / Circular')}</span>
          </button>
        </div>

        {imageBase64 && (
          <div className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text-primary)] truncate">
              <Bdi dir="ltr">{imageName}</Bdi>
            </span>
            <button
              type="button"
              onClick={() => {
                setImageBase64(null);
                setImageName('');
              }}
              className="p-1 rounded-lg hover:bg-rose-500/15 text-rose-700 dark:text-rose-400 cursor-pointer"
              aria-label={t('factCheck.removeScreenshotAria', 'Remove screenshot')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {(error || sttError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error || sttError}</span>
        </div>
      )}

      {/* Result Card */}
      {result && (
        <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
            {(() => {
              const badge = getVerdictBadge(result.verdict);
              return (
                <div className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${badge.color}`}>
                  {badge.icon}
                  <span>{badge.label}</span>
                </div>
              );
            })()}

            {typeof result.confidenceScore === 'number' && (
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('factCheck.confidence', 'Confidence')}: <Bdi dir="ltr">{result.confidenceScore}%</Bdi>
              </span>
            )}
          </div>

          <AudioControlBar
            text={result.explanation || result.analysis || result.summary || ''}
            language={selectedLanguage}
            label={`${currentLanguage.nativeName} — ${t('voice.listenBtn', 'Listen Audio')}`}
          />

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('factCheck.analysisHeading', 'Analysis & Official Findings')}
            </h3>
            <p dir="auto" className="text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
              {result.explanation || result.analysis || result.summary || ''}
            </p>
          </div>

          {Array.isArray(result.redFlags) && result.redFlags.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1.5">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{t('factCheck.redFlagsHeading', 'Observed Red Flags & Manipulation Cues')}</span>
              </p>
              <ul className="list-disc list-inside text-xs text-amber-900 dark:text-amber-200 space-y-1">
                {result.redFlags.map((flag: string, i: number) => (
                  <li key={i} dir="auto">{flag}</li>
                ))}
              </ul>
            </div>
          )}

          {Array.isArray(result.sources) && result.sources.length > 0 && (
            <div className="pt-3 border-t border-[var(--border)] space-y-2">
              <p className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>{t('factCheck.sourcesHeading', 'Corroborating Web Sources')}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {result.sources.map((src: any, idx: number) => (
                  <a
                    key={idx}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border)] text-xs font-semibold text-emerald-800 dark:text-emerald-300"
                  >
                    <span className="truncate max-w-[220px]">
                      <Bdi dir="ltr">{src.title || src.domain}</Bdi>
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {result.officialSource && (
            <p className="text-[11px] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">
                {t('factCheck.authorityHeading', 'Recommended Authority to Verify:')}
              </span>{' '}
              <Bdi dir="auto">{result.officialSource}</Bdi>
            </p>
          )}
        </div>
      )}

      {/* How it works info cards */}
      <div className="p-6 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
          {t('factCheck.howItWorks', 'How PakLingo Verifies Information')}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-[var(--text-secondary)]">
          <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
            <span className="font-bold block text-emerald-700 dark:text-emerald-400 mb-1">1.</span>
            {t('factCheck.step1', 'Cross-references official government gazettes, news wires, and state regulators.')}
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
            <span className="font-bold block text-emerald-700 dark:text-emerald-400 mb-1">2.</span>
            {t('factCheck.step2', 'Detects manipulated quotes, altered dates, and fabricated notifications.')}
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
            <span className="font-bold block text-emerald-700 dark:text-emerald-400 mb-1">3.</span>
            {t('factCheck.step3', 'Provides a clear verdict, corroborating sources, and context in your language.')}
          </div>
        </div>
      </div>
    </div>
  );
};
