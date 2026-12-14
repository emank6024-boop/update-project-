import React, { useState, useCallback, useRef } from 'react';
import {
  HeartPulse,
  PhoneCall,
  AlertTriangle,
  Search,
  RefreshCw,
  ShieldAlert,
  AlertCircle,
  Mic,
  Square,
  FileText,
  Pill,
  ShieldCheck,
  Stethoscope,
  Upload,
  X,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { LanguageCode } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { SmartVisualCard } from '../SmartVisualCard';
import { getAuthHeaders } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { MediaAttachmentZone, UploadedMediaItem } from '../MediaAttachmentZone';
import {
  useAbortableRequest,
  isAbortError,
  getCachedSearchResult,
  setCachedSearchResult,
  buildSearchCacheKey,
} from '../../utils/useOptimizedSearch';

interface MedicalAssistantProps {
  selectedLanguage: LanguageCode;
}

type MedicalTab = 'ask' | 'symptoms' | 'report' | 'medicine' | 'preventive';

export const MedicalAssistant: React.FC<MedicalAssistantProps> = ({ selectedLanguage }) => {
  const { user } = useAuth();
  const { isRTL, t, currentLanguage } = useLanguage();
  const [activeTab, setActiveTab] = useState<MedicalTab>('ask');
  const [query, setQuery] = useState('');
  const [reportType, setReportType] = useState('CBC / Blood Report');
  const [uploadedItems, setUploadedItems] = useState<UploadedMediaItem[]>([]);
  const activeUpload = uploadedItems[0] || null;
  const uploadedFileData = activeUpload?.dataBase64 || null;
  const uploadedMimeType = activeUpload?.mimeType || 'image/jpeg';
  const uploadedFileName = activeUpload?.name || '';
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const { nextSignal, abortCurrent } = useAbortableRequest();

  const tabs: Array<{ id: MedicalTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'ask', label: t('medical.tabAsk', 'Health Q&A'), icon: HeartPulse },
    { id: 'symptoms', label: t('medical.tabSymptoms', 'Symptom Triage'), icon: Stethoscope },
    { id: 'report', label: t('medical.tabReport', 'Lab / Rx Explainer'), icon: FileText },
    { id: 'medicine', label: t('medical.tabMedicine', 'Medicine Guide'), icon: Pill },
    { id: 'preventive', label: t('medical.tabPreventive', 'Preventive Care'), icon: ShieldCheck },
  ];

  const handleSubmit = useCallback(
    async (textOverride?: string) => {
      const q = (textOverride !== undefined ? textOverride : query).trim();

      if (activeTab === 'report') {
        if (!q && !uploadedFileData) {
          setError(t('medical.needReportInput', 'Please paste report/prescription text or upload an image/PDF.'));
          return;
        }
      } else if (activeTab !== 'preventive' && !q) {
        return;
      }

      setError(null);

      // Never cache private lab reports, prescriptions, or personal symptoms triage
      const isPublicInfoTab = activeTab === 'ask' || activeTab === 'medicine' || activeTab === 'preventive';
      const cacheKey = isPublicInfoTab
        ? buildSearchCacheKey({ tab: activeTab, q: q || 'default', language: selectedLanguage })
        : '';

      if (isPublicInfoTab && cacheKey) {
        const cached = getCachedSearchResult<any>('medical_public_info', cacheKey, user?.id);
        if (cached) {
          setResult(cached);
          return;
        }
      }

      const { signal, isCurrent } = nextSignal();
      setIsLoading(true);

      try {
        let endpoint = '/api/medical/ask';
        let body: Record<string, any> = { language: selectedLanguage };

        if (activeTab === 'ask') {
          endpoint = '/api/medical/ask';
          body = { question: q, query: q, language: selectedLanguage };
        } else if (activeTab === 'symptoms') {
          endpoint = '/api/medical/symptoms';
          body = { symptoms: q, language: selectedLanguage };
        } else if (activeTab === 'report') {
          const isPrescription = reportType.toLowerCase().includes('prescription');
          endpoint = isPrescription ? '/api/medical/prescription' : '/api/medical/report';
          body = isPrescription
            ? {
                prescriptionText: q || undefined,
                imageBase64: uploadedFileData || undefined,
                mimeType: uploadedMimeType,
                language: selectedLanguage,
              }
            : {
                reportText: q || undefined,
                imageBase64: uploadedFileData || undefined,
                mimeType: uploadedMimeType,
                reportType,
                language: selectedLanguage,
              };
        } else if (activeTab === 'medicine') {
          endpoint = '/api/medical/medicine-info';
          body = { medicineName: q, language: selectedLanguage };
        } else if (activeTab === 'preventive') {
          endpoint = '/api/medical/preventive';
          body = {
            topic: q || 'Seasonal Preventive Healthcare in Pakistan',
            question: q || 'Key preventive practices for families',
            language: selectedLanguage,
          };
        }

        const res = await apiFetch(endpoint, {
          method: 'POST',
          headers: getAuthHeaders(),
          signal,
          body: JSON.stringify(body),
        });

        const data = await parseApiJsonOrThrow(
          res,
          endpoint,
          t('common.error', 'Medical inquiry failed.')
        );
        if (!isCurrent()) return;

        if (isPublicInfoTab && cacheKey) {
          setCachedSearchResult('medical_public_info', cacheKey, data, 180_000, user?.id);
        }
        setResult(data);
        Telemetry.trackEvent('medical_query', {
          feature: 'medical-assistant',
          language: selectedLanguage,
          summary: `${activeTab}: ${(q || uploadedFileName || 'Preventive').slice(0, 80)}`,
        });
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setError(err.message || t('common.error', 'Error consulting health guide.'));
      } finally {
        if (isCurrent()) {
          setIsLoading(false);
        }
      }
    },
    [activeTab, nextSignal, query, reportType, selectedLanguage, t, uploadedFileData, uploadedFileName, uploadedMimeType, user?.id]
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
      if (activeTab !== 'report') {
        handleSubmit(spokenText);
      }
    },
  });

  const responseText =
    result?.answer ||
    result?.triageResult ||
    result?.result ||
    result?.explanation ||
    result?.info ||
    result?.guidance ||
    result?.text ||
    '';

  const isEmergencyDetected =
    responseText.includes('URGENT EMERGENCY ALERT') || responseText.includes('🚨');

  const placeholders: Record<MedicalTab, string> = {
    ask: t('medical.searchPlaceholder', 'Ask about fever, diabetes, blood pressure, or general health care...'),
    symptoms: t('medical.symptomsPlaceholder', 'Describe symptoms clearly (e.g., high fever for 3 days, joint aches, nausea)...'),
    report: t('medical.reportPlaceholder', 'Paste CBC / LFT / HbA1c values or prescription abbreviations, or upload a report below...'),
    medicine: t('medical.medicinePlaceholder', 'Enter medicine or generic name (e.g., Panadol / Paracetamol, Augmentin, Glucophage)...'),
    preventive: t('medical.preventivePlaceholder', 'Topic e.g., Dengue prevention, heatstroke care, EPI vaccinations, smog safety...'),
  };

  const quickChips: Record<MedicalTab, string[]> = {
    ask: [
      t('medical.chipAsk1', 'Dengue fever precautions'),
      t('medical.chipAsk2', 'Heatstroke first aid'),
      t('medical.chipAsk3', 'High blood pressure diet'),
    ],
    symptoms: [
      t('medical.chipSym1', 'High fever with body aches for 2 days'),
      t('medical.chipSym2', 'Dehydration and dizziness'),
      t('medical.chipSym3', 'Sudden persistent cough'),
    ],
    report: [
      t('medical.chipRep1', 'HbA1c 7.4%, Fasting Glucose 148 mg/dL'),
      t('medical.chipRep2', 'Platelets 95,000, WBC 4.2, Hemoglobin 10.5'),
      t('medical.chipRep3', 'Tab Augmentin 625mg BD x 5 days PC'),
    ],
    medicine: [
      t('medical.chipMed1', 'Paracetamol (Panadol)'),
      t('medical.chipMed2', 'Amoxicillin / Clavulanate'),
      t('medical.chipMed3', 'ORS (Oral Rehydration Salts)'),
    ],
    preventive: [
      t('medical.chipPrev1', 'Dengue vector control at home'),
      t('medical.chipPrev2', 'Clean drinking water & typhoid safety'),
      t('medical.chipPrev3', 'Winter smog respiratory protection'),
    ],
  };

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center border border-[var(--accent-border)]">
          <HeartPulse className="w-6 h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('medical.title', 'Health Guidance & First-Aid Triage')}
            </h1>
            <span className="text-[10px] px-2 py-0.5 rounded-md bg-[var(--accent-subtle)] text-[var(--accent-text)] font-bold">
              {currentLanguage.nativeName}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {t(
              'medical.subtitle',
              'Plain-language symptom guidance, first aid instructions, and 24/7 emergency hotline access'
            )}
          </p>
        </div>
      </div>

      {/* Emergency Hotline Bar */}
      <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-bold text-xs">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{t('medical.emergencyNotice', 'In life-threatening medical emergencies, call immediately:')}</span>
        </div>
        <div className="flex items-center gap-4 text-xs font-semibold">
          <a href="tel:1122" className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 hover:underline">
            <PhoneCall className="w-3.5 h-3.5" /> <span>{t('medical.rescue1122', 'Rescue 1122')}</span>
          </a>
          <a href="tel:115" className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 hover:underline">
            <PhoneCall className="w-3.5 h-3.5" /> <span>{t('medical.edhi115', 'Edhi 115')}</span>
          </a>
          <a href="tel:1020" className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 hover:underline">
            <PhoneCall className="w-3.5 h-3.5" /> <span>{t('medical.chhipa1020', 'Chhipa 1020')}</span>
          </a>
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
                abortCurrent();
                setIsLoading(false);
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

      {/* Quick Prompts */}
      <div className="flex flex-wrap items-center gap-2">
        {quickChips[activeTab].map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => {
              setQuery(chip);
              if (activeTab !== 'report' || !uploadedFileData) {
                handleSubmit(chip);
              }
            }}
            className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium transition-all cursor-pointer"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Input Panel */}
      <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3">
        {activeTab === 'report' && (
          <div className="space-y-3 pb-2 border-b border-[var(--border)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t('medical.reportCategory', 'Document Type:')}
                </span>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)]"
                >
                  <option value="CBC / Blood Report">{t('medical.repCBC', 'CBC / Blood Lab Report')}</option>
                  <option value="LFT / Renal / Sugar Report">{t('medical.repLFT', 'LFTs / Kidney / Diabetes Report')}</option>
                  <option value="Ultrasound / Imaging Report">{t('medical.repUltrasound', 'Ultrasound / X-Ray Report')}</option>
                  <option value="Doctor Prescription">{t('medical.repRx', 'Doctor Prescription / Slip')}</option>
                </select>
              </div>
            </div>

            <MediaAttachmentZone
              mode="image-or-pdf"
              items={uploadedItems}
              onAddItems={(items) => setUploadedItems(items.slice(0, 1))}
              onRemoveItem={() => setUploadedItems([])}
              multiple={false}
              compact={true}
              title={t('medical.uploadReport', 'Upload Report Image / PDF')}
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
              onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
              placeholder={placeholders[activeTab]}
              aria-label={placeholders[activeTab]}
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
                <Mic className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{t('assistant.mic', 'Mic')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={
              activeTab === 'report'
                ? !query.trim() && !uploadedFileData
                : activeTab !== 'preventive' && !query.trim()
            }
            className="px-5 py-2.5 rounded-xl bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] text-[var(--button-primary-text)] disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>{t('medical.inquireBtn', 'Inquire Health Guide')}</span>
          </button>
        </div>
      </div>

      {(error || sttError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error || sttError}</span>
        </div>
      )}

      {/* Result Card & Visual Anatomy/Health Guide */}
      {result && responseText && (
        <div className="flex flex-col lg:flex-row gap-6 items-start" dir={isRTL ? 'rtl' : 'ltr'}>
          <div className="flex-1 min-w-0 p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-4">
            {isEmergencyDetected && (
              <div className="p-3.5 rounded-xl bg-rose-600 text-white text-xs font-bold flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{t('medical.emergencyDetectedDesc', 'Emergency warning detected — Seek urgent in-person hospital care or call Rescue 1122 immediately.')}</span>
                </div>
                <a href="tel:1122" className="px-2.5 py-1 rounded-lg bg-white text-rose-700 font-extrabold shrink-0">
                  {t('medical.callNow', 'Call {number}', { number: '1122' })}
                </a>
              </div>
            )}

            <AudioControlBar
              text={responseText}
              language={selectedLanguage}
              label={`${currentLanguage.nativeName} — ${t('voice.listenBtn', 'Listen Audio')}`}
            />
            <FormattedMarkdown content={responseText} isRTL={isRTL} />

            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {t(
                  'medical.disclaimer',
                  'Notice: This information is for public health awareness and first-aid triage only. It is NOT a medical diagnosis or prescription.'
                )}
              </span>
            </div>
          </div>

          <div className="w-full lg:w-72 xl:w-80 shrink-0 lg:sticky lg:top-4 order-first lg:order-last">
            <SmartVisualCard
              title={query || reportType || t('medical.title', 'Health Guidance & First-Aid Triage')}
              prompt={`Medical anatomy and clinical health educational illustration explaining: ${query || reportType}`}
              category="medical"
              language={selectedLanguage}
              initialAspectRatio="4:3"
              autoGenerate={true}
              compact={true}
            />
          </div>
        </div>
      )}
    </div>
  );
};
