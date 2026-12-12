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
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { SmartVisualCard } from '../SmartVisualCard';
import { getAuthHeaders } from '../../lib/workspaceService';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';

interface MedicalAssistantProps {
  selectedLanguage: LanguageCode;
}

type MedicalTab = 'ask' | 'symptoms' | 'report' | 'medicine' | 'preventive';

export const MedicalAssistant: React.FC<MedicalAssistantProps> = ({ selectedLanguage }) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const [activeTab, setActiveTab] = useState<MedicalTab>('ask');
  const [query, setQuery] = useState('');
  const [reportType, setReportType] = useState('CBC / Blood Report');
  const [uploadedFileData, setUploadedFileData] = useState<string | null>(null);
  const [uploadedMimeType, setUploadedMimeType] = useState<string>('image/jpeg');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const tabs: Array<{ id: MedicalTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'ask', label: t('medical.tabAsk', 'Health Q&A'), icon: HeartPulse },
    { id: 'symptoms', label: t('medical.tabSymptoms', 'Symptom Triage'), icon: Stethoscope },
    { id: 'report', label: t('medical.tabReport', 'Lab / Rx Explainer'), icon: FileText },
    { id: 'medicine', label: t('medical.tabMedicine', 'Medicine Guide'), icon: Pill },
    { id: 'preventive', label: t('medical.tabPreventive', 'Preventive Care'), icon: ShieldCheck },
  ];

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowedTypes.includes(file.type) && !file.type.startsWith('image/')) {
      setError(t('medical.invalidFile', 'Please upload a clear PNG, JPG, WebP image or PDF report.'));
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError(t('medical.fileTooLarge', 'File size must be under 10 MB.'));
      e.target.value = '';
      return;
    }

    setUploadedFileName(file.name);
    setUploadedMimeType(file.type || 'image/jpeg');

    const reader = new FileReader();
    reader.onload = () => {
      setUploadedFileData(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = useCallback(
    async (textOverride?: string) => {
      const q = (textOverride !== undefined ? textOverride : query).trim();
      if (isLoading) return;

      if (activeTab === 'report') {
        if (!q && !uploadedFileData) {
          setError(t('medical.needReportInput', 'Please paste report/prescription text or upload an image/PDF.'));
          return;
        }
      } else if (activeTab !== 'preventive' && !q) {
        return;
      }

      setIsLoading(true);
      setError(null);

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

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(body),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.message || data.error || t('common.error', 'Medical inquiry failed.'));
        }
        setResult(data);
        Telemetry.trackEvent('medical_query', {
          feature: 'medical-assistant',
          language: selectedLanguage,
          summary: `${activeTab}: ${(q || uploadedFileName || 'Preventive').slice(0, 80)}`,
        });
      } catch (err: any) {
        setError(err.message || t('common.error', 'Error consulting health guide.'));
      } finally {
        setIsLoading(false);
      }
    },
    [activeTab, isLoading, query, reportType, selectedLanguage, t, uploadedFileData, uploadedFileName, uploadedMimeType]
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
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent-text)] font-bold">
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
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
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

            <div className="flex items-center gap-2">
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
                <span>{t('medical.uploadReport', 'Upload Report Image / PDF')}</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'report' && uploadedFileData && (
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
              aria-label={t('medical.removeReportAria', 'Remove uploaded report')}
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
            placeholder={placeholders[activeTab]}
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
            disabled={
              isLoading ||
              (activeTab === 'report'
                ? !query.trim() && !uploadedFileData
                : activeTab !== 'preventive' && !query.trim())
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
