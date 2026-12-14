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
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { getAuthHeaders } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';
import { MediaAttachmentZone, UploadedMediaItem } from '../MediaAttachmentZone';
import {
  useAbortableRequest,
  isAbortError,
  getCachedSearchResult,
  setCachedSearchResult,
  buildSearchCacheKey,
} from '../../utils/useOptimizedSearch';

interface FakeNewsDetectorProps {
  selectedLanguage: LanguageCode;
}

export const FakeNewsDetector: React.FC<FakeNewsDetectorProps> = ({ selectedLanguage }) => {
  const { user } = useAuth();
  const { isRTL, t, currentLanguage } = useLanguage();
  const [claim, setClaim] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [uploadedItems, setUploadedItems] = useState<UploadedMediaItem[]>([]);
  const activeUpload = uploadedItems[0] || null;
  const imageBase64 = activeUpload?.dataBase64 || null;
  const mimeType = activeUpload?.mimeType || 'image/jpeg';
  const imageName = activeUpload?.name || '';
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const { nextSignal } = useAbortableRequest();

  const handleVerify = useCallback(
    async (textToVerify?: string) => {
      const text = (textToVerify !== undefined ? textToVerify : claim).trim();
      if (!text && !sourceUrl.trim() && !imageBase64) return;

      setError(null);
      const canCache = !imageBase64;
      const cacheKey = canCache
        ? buildSearchCacheKey({ claim: text, url: sourceUrl.trim(), language: selectedLanguage })
        : '';

      if (canCache && cacheKey) {
        const cached = getCachedSearchResult<any>('fact_check', cacheKey, user?.id);
        if (cached) {
          setResult(cached);
          return;
        }
      }

      const { signal, isCurrent } = nextSignal();
      setIsLoading(true);
      try {
        const res = await apiFetch('/api/fact-check', {
          method: 'POST',
          headers: getAuthHeaders(),
          signal,
          body: JSON.stringify({
            claim: text || undefined,
            url: sourceUrl.trim() || undefined,
            imageBase64: imageBase64 || undefined,
            mimeType,
            language: selectedLanguage,
          }),
        });

        const data = await parseApiJsonOrThrow(
          res,
          '/api/fact-check',
          t('common.error', 'Verification failed.')
        );
        if (!isCurrent()) return;

        if (canCache && cacheKey) {
          setCachedSearchResult('fact_check', cacheKey, data, 180_000, user?.id);
        }
        setResult(data);
        Telemetry.trackEvent('fact_check', {
          feature: 'fake-news-detector',
          language: selectedLanguage,
          summary: `${data.verdict || 'CHECK'}: ${(text || sourceUrl || imageName).slice(0, 70)}`,
        });
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setError(err.message || t('common.error', 'Error communicating with verification service.'));
      } finally {
        if (isCurrent()) {
          setIsLoading(false);
        }
      }
    },
    [claim, imageBase64, imageName, mimeType, nextSignal, selectedLanguage, sourceUrl, t, user?.id]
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
          <div className="relative flex-1 min-w-[200px]">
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
              aria-label={t('factCheck.searchPlaceholder', 'Claim or message to verify')}
              className="w-full ps-4 pe-9 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
            />
            {claim && (
              <button
                type="button"
                onClick={() => setClaim('')}
                aria-label={t('common.clear', 'Clear claim')}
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
            disabled={!claim.trim() && !sourceUrl.trim() && !imageBase64}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>{t('factCheck.inquireBtn', 'Verify Claim')}</span>
          </button>
        </div>

        <div className="space-y-3 pt-2 border-t border-[var(--border)]">
          <div className="relative">
            <input
              type="url"
              dir="ltr"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleVerify()}
              placeholder={t('factCheck.urlPlaceholder', 'Optional news/social URL to check...')}
              aria-label={t('factCheck.urlPlaceholder', 'Optional source URL')}
              className="w-full ps-3 pe-8 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
            />
            {sourceUrl && (
              <button
                type="button"
                onClick={() => setSourceUrl('')}
                aria-label={t('common.clear', 'Clear URL')}
                className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <MediaAttachmentZone
            mode="image"
            items={uploadedItems}
            onAddItems={(items) => setUploadedItems(items.slice(0, 1))}
            onRemoveItem={() => setUploadedItems([])}
            multiple={false}
            compact={true}
            title={t('factCheck.uploadScreenshot', 'Upload Screenshot / Circular')}
            hint={t('media.hintImage10MB', 'Supports JPG, PNG, WebP up to 10 MB')}
            error={null}
            onError={setError}
          />
        </div>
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
