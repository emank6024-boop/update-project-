import React, { useState, useCallback, useRef } from 'react';
import {
  Scale,
  Search,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  Mic,
  Square,
  FileText,
  Home,
  Gavel,
  ShieldCheck,
  BookOpen,
  Upload,
  X,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { LanguageCode } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { getAuthHeaders } from '../../lib/workspaceService';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';

interface LegalAssistantProps {
  selectedLanguage: LanguageCode;
}

type LegalTab = 'ask' | 'document' | 'property' | 'notice' | 'rights' | 'terms';

export const LegalAssistant: React.FC<LegalAssistantProps> = ({ selectedLanguage }) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const [activeTab, setActiveTab] = useState<LegalTab>('ask');
  const [docSubMode, setDocSubMode] = useState<'document' | 'contract'>('document');
  const [province, setProvince] = useState('Punjab');
  const [query, setQuery] = useState('');
  const [uploadedFileData, setUploadedFileData] = useState<string | null>(null);
  const [uploadedMimeType, setUploadedMimeType] = useState<string>('image/jpeg');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const tabs: Array<{ id: LegalTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'ask', label: t('legal.tabAsk', 'Legal Q&A'), icon: Scale },
    { id: 'document', label: t('legal.tabDoc', 'Document / Contract'), icon: FileText },
    { id: 'property', label: t('legal.tabProperty', 'Property & Land'), icon: Home },
    { id: 'notice', label: t('legal.tabNotice', 'Court Notice'), icon: Gavel },
    { id: 'rights', label: t('legal.tabRights', 'Citizen Rights'), icon: ShieldCheck },
    { id: 'terms', label: t('legal.tabTerms', 'Legal Glossary'), icon: BookOpen },
  ];

  const topicsByTab: Record<LegalTab, Array<{ label: string; query: string }>> = {
    ask: [
      { label: t('legal.tenancy', 'Tenancy & Rent Agreements'), query: t('legal.tenancy', 'Tenancy & Rent Agreements') },
      { label: t('legal.labor', 'Labor & Employment Rights'), query: t('legal.labor', 'Labor & Employment Rights') },
      { label: t('legal.inheritance', 'Inheritance & Succession Laws'), query: t('legal.inheritance', 'Inheritance & Succession Laws') },
      { label: t('legal.consumer', 'Consumer Protection Courts'), query: t('legal.consumer', 'Consumer Protection Courts') },
    ],
    document: [
      {
        label: t('legal.topicRent', 'Residential Rent Agreement Clauses'),
        query: 'Explain security deposit, 1-year tenancy renewal, and eviction notice clauses in a Punjab rent agreement',
      },
      {
        label: t('legal.topicEmployment', 'Employment Offer / Bond Review'),
        query: 'Explain non-compete, probation period, and termination notice clauses in a private sector employment contract',
      },
      {
        label: t('legal.topicSaleDeed', 'Sale Agreement (Iqrar Nama)'),
        query: 'Explain token money (Bayana), forfeiture, and timeline clauses in a property sale agreement',
      },
    ],
    property: [
      {
        label: t('legal.topicFard', 'Fard Malkiat & Intiqal Verification'),
        query: 'How to understand Fard Malkiat, Khasra/Khewat numbers, and Intiqal steps at Arazi Record Center',
      },
      {
        label: t('legal.topicWirasat', 'Inheritance Mutation (Wirasat)'),
        query: 'Procedure and documents needed for property transfer after death (Intiqal-e-Wirasat) in Pakistan',
      },
    ],
    notice: [
      {
        label: t('legal.topicSummons', 'Civil Summons / Talbi Notice'),
        query: 'What does a Civil Court summons with ex-parte warning mean and what immediate steps should be taken?',
      },
      {
        label: t('legal.topicShowCause', 'Show Cause / Legal Notice'),
        query: 'How to understand and respond to a formal Section 138 or civil legal notice sent through an advocate',
      },
    ],
    rights: [
      {
        label: t('legal.topicArrest', 'Police Arrest Safeguards (24h Rule)'),
        query: 'Citizen rights under CrPC Sections 54 and 61 and Constitution Article 10 during arrest or police stop',
      },
      {
        label: t('legal.topicWomenRights', 'Women Inheritance Rights (498-A PPC)'),
        query: 'Legal protections under Enforcement of Women Property Rights Act 2020 and PPC Section 498-A',
      },
      {
        label: t('legal.topicPeca', 'PECA Cyber Crime Complaint'),
        query: 'Citizen protections against online harassment or fraud under PECA 2016 and FIA helpline 1991',
      },
    ],
    terms: [
      {
        label: t('legal.topicStayOrder', 'Stay Order (Hukam-e-Imtinaai)'),
        query: 'Stay Order / Interim Injunction (Order 39 Rule 1 & 2 CPC)',
      },
      {
        label: t('legal.topicRegistry', 'Bay-Nama / Registry'),
        query: 'Bay-Nama / Registered Sale Deed under Registration Act 1908',
      },
      {
        label: t('legal.topicBail', 'Pre-Arrest Bail (Zamanat)'),
        query: 'Pre-Arrest Bail (Section 498 CrPC)',
      },
    ],
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowedTypes.includes(file.type) && !file.type.startsWith('image/')) {
      setError(t('legal.invalidFile', 'Please upload a clear PNG, JPG, WebP image or PDF document.'));
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError(t('legal.fileTooLarge', 'File size must be under 10 MB.'));
      e.target.value = '';
      return;
    }

    setUploadedFileName(file.name);
    setUploadedMimeType(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => setUploadedFileData(String(reader.result || ''));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const supportsFileUpload = activeTab === 'document' || activeTab === 'notice';

  const handleSubmit = useCallback(
    async (textOverride?: string) => {
      const q = (textOverride !== undefined ? textOverride : query).trim();
      if (isLoading) return;
      if (supportsFileUpload) {
        if (!q && !uploadedFileData) {
          setError(t('legal.needDocOrText', 'Please paste document/notice text or upload an image/PDF.'));
          return;
        }
      } else if (!q) {
        return;
      }

      setIsLoading(true);
      setError(null);
      try {
        let endpoint = '/api/legal/ask';
        let body: Record<string, any> = { language: selectedLanguage };

        if (activeTab === 'ask') {
          endpoint = '/api/legal/ask';
          body = { query: q, question: q, province, language: selectedLanguage };
        } else if (activeTab === 'document') {
          if (docSubMode === 'contract') {
            endpoint = '/api/legal/contract';
            body = {
              contractText: q || undefined,
              imageBase64: uploadedFileData || undefined,
              mimeType: uploadedMimeType,
              language: selectedLanguage,
            };
          } else {
            endpoint = '/api/legal/explain-document';
            body = {
              documentText: q || undefined,
              imageBase64: uploadedFileData || undefined,
              mimeType: uploadedMimeType,
              language: selectedLanguage,
            };
          }
        } else if (activeTab === 'property') {
          endpoint = '/api/legal/property';
          body = { query: q, province, language: selectedLanguage };
        } else if (activeTab === 'notice') {
          endpoint = '/api/legal/court-notice';
          body = {
            noticeText: q || undefined,
            imageBase64: uploadedFileData || undefined,
            mimeType: uploadedMimeType,
            language: selectedLanguage,
          };
        } else if (activeTab === 'rights') {
          endpoint = '/api/legal/rights';
          body = { topic: q, category: q, language: selectedLanguage };
        } else if (activeTab === 'terms') {
          endpoint = '/api/legal/terms';
          body = { term: q, language: selectedLanguage };
        }

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(body),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.message || data.error || t('common.error', 'Legal query failed.'));
        }
        setResult(data);
        Telemetry.trackEvent('legal_query', {
          feature: 'legal-assistant',
          language: selectedLanguage,
          summary: `${activeTab}: ${(q || uploadedFileName).slice(0, 80)}`,
        });
      } catch (err: any) {
        setError(err.message || t('common.error', 'Error consulting legal awareness engine.'));
      } finally {
        setIsLoading(false);
      }
    },
    [activeTab, docSubMode, isLoading, province, query, selectedLanguage, supportsFileUpload, t, uploadedFileData, uploadedFileName, uploadedMimeType]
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
      if (!supportsFileUpload) {
        handleSubmit(spokenText);
      }
    },
  });

  const outputText =
    result?.legalResponse ||
    result?.explanation ||
    result?.contractExplanation ||
    result?.propertyGuidance ||
    result?.noticeExplanation ||
    result?.rightsInfo ||
    result?.definition ||
    result?.guidance ||
    result?.answer ||
    result?.text ||
    '';

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center border border-[var(--accent-border)]">
          <Scale className="w-6 h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('legal.title', 'Legal Rights & Citizen Awareness')}
            </h1>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent-text)] font-bold">
              {currentLanguage.nativeName}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {t(
              'legal.subtitle',
              'Clear explanations of Pakistani laws, tenant rights, labor protections, inheritance, and consumer disputes'
            )}
          </p>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((tabItem) => {
          const IconComp = tabItem.icon;
          const active = activeTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => {
                setActiveTab(tabItem.id);
                setError(null);
                setResult(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                active
                  ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] border-transparent shadow-xs'
                  : 'bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
              }`}
            >
              <IconComp className="w-3.5 h-3.5" />
              <span>{tabItem.label}</span>
            </button>
          );
        })}
      </div>

      {/* Suggested Topics Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {topicsByTab[activeTab].map((tItem, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => {
              setQuery(tItem.query);
              handleSubmit(tItem.query);
            }}
            className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium transition-all cursor-pointer shadow-2xs"
          >
            {tItem.label}
          </button>
        ))}
      </div>

      {/* Search / Document Upload Card */}
      <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3">
        {(activeTab === 'ask' || activeTab === 'property' || supportsFileUpload) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
            <div className="flex flex-wrap items-center gap-2">
              {(activeTab === 'ask' || activeTab === 'property') && (
                <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] font-semibold">
                  <span>{t('legal.jurisdiction', 'Jurisdiction:')}</span>
                  <select
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)]"
                  >
                    <option value="Punjab">{t('farmer.provPunjab', 'Punjab')}</option>
                    <option value="Sindh">{t('farmer.provSindh', 'Sindh')}</option>
                    <option value="Khyber Pakhtunkhwa">{t('farmer.provKP', 'Khyber Pakhtunkhwa')}</option>
                    <option value="Balochistan">{t('farmer.provBalochistan', 'Balochistan')}</option>
                    <option value="Islamabad (ICT)">{t('legal.provICT', 'Islamabad (ICT)')}</option>
                    <option value="All Pakistan">{t('legal.provAll', 'All Pakistan')}</option>
                  </select>
                </label>
              )}

              {activeTab === 'document' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDocSubMode('document')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border ${
                      docSubMode === 'document'
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-border)]'
                        : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                    }`}
                  >
                    {t('legal.docSubGeneral', 'General Legal Document')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocSubMode('contract')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border ${
                      docSubMode === 'contract'
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-border)]'
                        : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                    }`}
                  >
                    {t('legal.docSubContract', 'Contract / Agreement Clauses')}
                  </button>
                </div>
              )}
            </div>

            {supportsFileUpload && (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>{t('legal.uploadFile', 'Upload Image / PDF')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {supportsFileUpload && uploadedFileData && (
          <div className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
              <Bdi dir="ltr" className="font-semibold text-[var(--text-primary)] truncate">{uploadedFileName}</Bdi>
            </div>
            <button
              type="button"
              onClick={() => {
                setUploadedFileData(null);
                setUploadedFileName('');
              }}
              className="p-1 rounded-lg hover:bg-rose-500/15 text-rose-700 dark:text-rose-400 cursor-pointer"
              aria-label={t('legal.removeDocAria', 'Remove uploaded document')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
            placeholder={
              supportsFileUpload
                ? t('legal.docSearchPlaceholder', 'Paste clause/notice text or add notes alongside your uploaded image/PDF...')
                : t('legal.searchPlaceholder', 'Ask about residential tenancy, labor notice periods, inheritance distribution, or consumer court...')
            }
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
                <Mic className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{t('assistant.mic', 'Mic')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={isLoading || (supportsFileUpload ? !query.trim() && !uploadedFileData : !query.trim())}
            className="px-5 py-2.5 rounded-xl bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] text-[var(--button-primary-text)] disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>{t('legal.inquireBtn', 'Check Legal Information')}</span>
          </button>
        </div>
      </div>

      {(error || sttError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error || sttError}</span>
        </div>
      )}

      {/* Result Card */}
      {result && outputText && (
        <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-4">
          <AudioControlBar
            text={outputText}
            language={selectedLanguage}
            label={`${currentLanguage.nativeName} — ${t('voice.listenBtn', 'Listen Audio')}`}
          />
          <FormattedMarkdown content={outputText} isRTL={isRTL} />

          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t(
                'legal.disclaimer',
                'Notice: Informational guide only. Not formal legal counsel or advocate-client representation. For court litigation, consult a licensed legal advocate.'
              )}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
