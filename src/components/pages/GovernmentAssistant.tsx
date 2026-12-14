import React, { useState, useCallback, useRef } from 'react';
import {
  Building2,
  Search,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  Mic,
  Square,
  ExternalLink,
  FileText,
  Upload,
  X,
  Globe2,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { LanguageCode } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { getAuthHeaders } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { MediaAttachmentZone, UploadedMediaItem } from '../MediaAttachmentZone';
import { Bdi } from '../../utils/bidi';
import {
  useAbortableRequest,
  isAbortError,
  getCachedSearchResult,
  setCachedSearchResult,
  buildSearchCacheKey,
} from '../../utils/useOptimizedSearch';

interface GovernmentAssistantProps {
  selectedLanguage: LanguageCode;
}

export const GovernmentAssistant: React.FC<GovernmentAssistantProps> = ({ selectedLanguage }) => {
  const { user } = useAuth();
  const { isRTL, t, currentLanguage } = useLanguage();
  const [activeTab, setActiveTab] = useState<'query' | 'document'>('query');
  const [docAction, setDocAction] = useState<'explain_fields' | 'translate' | 'summarize'>('explain_fields');
  const [query, setQuery] = useState('');
  const [uploadedItems, setUploadedItems] = useState<UploadedMediaItem[]>([]);
  const activeUpload = uploadedItems[0] || null;
  const uploadedFileData = activeUpload?.dataBase64 || null;
  const uploadedMimeType = activeUpload?.mimeType || 'image/jpeg';
  const uploadedFileName = activeUpload?.name || '';
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const { nextSignal, abortCurrent } = useAbortableRequest();

  const popularServices = [
    {
      label: t('government.nadra', 'NADRA Smart NIC & CRC'),
      query: t('hero.promptNadraQuery', 'NADRA Smart CNIC renewal procedure, fees, and required documents in Pakistan'),
    },
    {
      label: t('government.passport', 'Directorate of Passports'),
      query: 'Pakistani e-Passport and MRP renewal procedure, fees, and documents at DGIP',
    },
    {
      label: t('government.bisp', 'BISP Kafalat 8171'),
      query: t('hero.promptBispQuery', 'How to check BISP 8171 eligibility and Tehsil registration for financial assistance'),
    },
    {
      label: t('government.fbr', 'FBR Iris Tax Returns'),
      query: 'How to register NTN and become an active tax filer on FBR Iris portal',
    },
    {
      label: t('government.serviceLicense', 'DLIMS Driving License'),
      query: 'Learner permit and permanent driving license renewal procedure via DLIMS Punjab',
    },
  ];



  const handleSearch = useCallback(
    async (searchQuery?: string) => {
      const q = (searchQuery !== undefined ? searchQuery : query).trim();

      if (activeTab === 'query' && !q) return;
      if (activeTab === 'document' && !q && !uploadedFileData) {
        setError(t('government.needDocOrText', 'Please upload a form image/PDF or paste form text to explain.'));
        return;
      }

      setError(null);

      // Cache only context-free civic procedure queries (never uploaded/pasted user documents)
      const cacheKey =
        activeTab === 'query'
          ? buildSearchCacheKey({ query: q, language: selectedLanguage })
          : '';
      if (activeTab === 'query') {
        const cached = getCachedSearchResult<any>('government_query', cacheKey, user?.id);
        if (cached) {
          setResult(cached);
          return;
        }
      }

      const { signal, isCurrent } = nextSignal();
      setIsLoading(true);
      try {
        const endpoint = activeTab === 'document' ? '/api/government/document-explain' : '/api/government/query';
        const body =
          activeTab === 'document'
            ? {
                fileBase64: uploadedFileData || undefined,
                mimeType: uploadedMimeType,
                fileName: uploadedFileName || 'government-form',
                text: q,
                action: docAction,
                language: selectedLanguage,
              }
            : {
                query: q,
                language: selectedLanguage,
              };

        const res = await apiFetch(endpoint, {
          method: 'POST',
          headers: getAuthHeaders(),
          signal,
          body: JSON.stringify(body),
        });

        const data = await parseApiJsonOrThrow(
          res,
          endpoint,
          t('common.error', 'Service lookup failed.')
        );
        if (!isCurrent()) return;

        if (activeTab === 'query' && cacheKey) {
          setCachedSearchResult('government_query', cacheKey, data, 180_000, user?.id);
        }
        setResult(data);
        Telemetry.trackEvent('government_query', {
          feature: 'government-assistant',
          language: selectedLanguage,
          summary: `${activeTab}: ${(q || uploadedFileName).slice(0, 80)}`,
        });
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setError(err.message || t('common.error', 'Error fetching civic instructions.'));
      } finally {
        if (isCurrent()) {
          setIsLoading(false);
        }
      }
    },
    [activeTab, docAction, nextSignal, query, selectedLanguage, t, uploadedFileData, uploadedFileName, uploadedMimeType, user?.id]
  );

  const {
    isListening,
    isTranscribing,
    error: sttError,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      setQuery(spokenText);
      if (activeTab === 'query') handleSearch(spokenText);
    },
  });

  const markdownContent =
    result?.explanation || result?.text || result?.steps || result?.guidance || result?.answer || '';

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
          <Building2 className="w-6 h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('government.title', 'Civic & NADRA Procedure Navigator')}
            </h1>
            <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-bold">
              {currentLanguage.nativeName}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {t(
              'government.subtitle',
              'Verified guidance for NADRA, Passports, BISP 8171, FBR, and Pakistani public forms'
            )}
          </p>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            abortCurrent();
            setIsLoading(false);
            setActiveTab('query');
            setResult(null);
            setError(null);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border ${
            activeTab === 'query'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
              : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)]'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span>{t('government.tabProcedures', 'Public Service Procedures')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            abortCurrent();
            setIsLoading(false);
            setActiveTab('document');
            setResult(null);
            setError(null);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border ${
            activeTab === 'document'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
              : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)]'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>{t('government.tabFormExplainer', 'Government Form & Notice Explainer')}</span>
        </button>
      </div>

      {/* Popular Portals Strip */}
      {activeTab === 'query' && (
        <div className="flex flex-wrap items-center gap-2">
          {popularServices.map((srv, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setQuery(srv.query);
                handleSearch(srv.query);
              }}
              className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-secondary)] font-medium transition-all cursor-pointer shadow-2xs"
            >
              {srv.label}
            </button>
          ))}
        </div>
      )}

      {/* Search / Form Explainer Panel */}
      <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3">
        {activeTab === 'document' && (
          <div className="space-y-3 pb-2 border-b border-[var(--border)]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'explain_fields', label: t('government.actionExplain', 'Explain Form Fields') },
                  { id: 'translate', label: t('government.actionTranslate', 'Translate Form') },
                  { id: 'summarize', label: t('government.actionSummarize', 'Summarize Steps') },
                ] as const
              ).map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setDocAction(act.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border ${
                    docAction === act.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-secondary)] border-[var(--border)]'
                  }`}
                >
                  {act.label}
                </button>
              ))}
            </div>

            <MediaAttachmentZone
              mode="image-or-pdf"
              items={uploadedItems}
              onAddItems={(items) => setUploadedItems(items.slice(0, 1))}
              onRemoveItem={() => setUploadedItems([])}
              multiple={false}
              compact={true}
              title={t('government.uploadForm', 'Upload Form Image / PDF')}
              hint={t('media.hintDoc10MB', 'Supports JPG, PNG, WebP, PDF up to 10 MB')}
              error={null}
              onError={setError}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <input
              type="text"
              dir="auto"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder={
                activeTab === 'document'
                  ? t('government.formPlaceholder', 'Paste text from a government form or notice, or upload an image above...')
                  : t(
                      'government.searchPlaceholder',
                      'Search NADRA Smart Card, Passport renewal, BISP 8171, or FBR tax registration...'
                    )
              }
              aria-label={t('government.searchPlaceholder', 'Government procedure search')}
              className="w-full ps-4 pe-9 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('common.clear', 'Clear search')}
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
            onClick={() => handleSearch()}
            disabled={activeTab === 'document' ? !query.trim() && !uploadedFileData : !query.trim()}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>
              {activeTab === 'document'
                ? t('government.explainDocBtn', 'Explain Document')
                : t('government.inquireBtn', 'Find Procedure')}
            </span>
          </button>
        </div>
      </div>

      {(error || sttError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error || sttError}</span>
        </div>
      )}

      {/* Result Card */}
      {result && markdownContent && (
        <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-4">
          <AudioControlBar
            text={markdownContent}
            language={selectedLanguage}
            label={`${currentLanguage.nativeName} — ${t('voice.listenBtn', 'Listen Audio')}`}
          />

          <FormattedMarkdown content={markdownContent} isRTL={isRTL} />

          {/* Verified Official Sources */}
          {Array.isArray(result.sources) && result.sources.length > 0 && (
            <div className="pt-3 border-t border-[var(--border)] space-y-2">
              <p className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>{t('government.officialPortals', 'Official Government Portals & Verified References')}</span>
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
                    {src.dateChecked && (
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        (<Bdi dir="ltr">{src.dateChecked}</Bdi>)
                      </span>
                    )}
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t(
                'government.disclaimer',
                'Official fees and requirements may change. Confirm latest circulars on linked government portals.'
              )}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
