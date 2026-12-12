import React, { useState } from 'react';
import {
  FileText,
  Upload,
  RefreshCw,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  FileCheck,
  Mic,
  Square,
  Download,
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

interface OCRDocumentIntelligenceProps {
  selectedLanguage: LanguageCode;
}

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOC_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];

export const OCRDocumentIntelligence: React.FC<OCRDocumentIntelligenceProps> = ({ selectedLanguage }) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [fileMimeType, setFileMimeType] = useState<string>('image/jpeg');
  const [fileName, setFileName] = useState<string>('');
  const [fileSizeLabel, setFileSizeLabel] = useState<string>('');
  const [documentText, setDocumentText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [resultTab, setResultTab] = useState<'summary' | 'extracted' | 'translated'>('summary');
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'all' | 'extracted' | 'translated' | null>(null);

  const {
    isListening,
    isTranscribing,
    error: sttError,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      setDocumentText((prev) => (prev ? `${prev} ${spokenText}` : spokenText));
    },
  });

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_DOC_TYPES.includes(file.type)) {
      setError(t('ocr.invalidFile', 'Unsupported file format. Please upload a JPG, PNG, WebP, or PDF file.'));
      e.target.value = '';
      return;
    }
    if (file.size > MAX_DOC_BYTES) {
      setError(t('ocr.fileTooLarge', 'File exceeds the 10 MB size limit. Please upload a smaller image or PDF.'));
      e.target.value = '';
      return;
    }

    setError(null);
    setFileName(file.name);
    setFileMimeType(file.type);
    setFileSizeLabel(`${Math.max(1, Math.round(file.size / 1024))} KB`);
    const reader = new FileReader();
    reader.onload = () => {
      setImageBase64(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const clearFile = () => {
    setImageBase64(null);
    setFileName('');
    setFileSizeLabel('');
  };

  const handleAnalyze = async () => {
    if ((!imageBase64 && !documentText.trim()) || isLoading) return;

    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/documents/process', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          imageBase64,
          mimeType: imageBase64 ? fileMimeType : undefined,
          documentText: documentText.trim(),
          targetLanguage: selectedLanguage,
          task: 'all',
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || data.error || t('common.error', 'Failed to analyze document.'));
      }

      setResult(data);
      setResultTab('summary');
      Telemetry.trackDocument({
        fileName: fileName || t('ocr.pastedDoc', 'Pasted Text Document'),
        fileSize: fileSizeLabel || `${documentText.length} chars`,
        mimeType: imageBase64 ? fileMimeType : 'text/plain',
        processingStatus: 'completed',
        feature: 'ocr_document_intelligence',
        language: selectedLanguage,
        summary: data.documentType || 'Processed Document',
      });
    } catch (err: any) {
      setError(err.message || t('common.error', 'Error occurred during document OCR analysis.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = (text: string, key: 'all' | 'extracted' | 'translated') => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleDownloadResult = () => {
    if (!result) return;
    const keyFieldsLines = Array.isArray(result.keyFields)
      ? result.keyFields.map((kf: any) => `- ${kf.label}: ${kf.value}`).join('\n')
      : '';
    const report = [
      `Document Type: ${result.documentType || 'Document'}`,
      `Target Language: ${currentLanguage.nativeName} (${currentLanguage.name})`,
      '',
      '=== SUMMARY ===',
      result.summary || result.translatedSummary || '',
      '',
      ...(keyFieldsLines ? ['=== KEY FIELDS ===', keyFieldsLines, ''] : []),
      '=== EXTRACTED TEXT ===',
      result.extractedText || '',
      '',
      `=== TRANSLATION (${currentLanguage.name}) ===`,
      result.translatedText || '',
    ].join('\n');

    const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(fileName || 'document_analysis').replace(/\.[^.]+$/, '')}_paklingo.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center border border-[var(--accent-border)]">
          <FileText className="w-6 h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('ocr.title', 'Document OCR & Form Intelligence')}
            </h1>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent-text)] font-bold">
              {currentLanguage.nativeName}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {t(
              'ocr.subtitle',
              'Upload or scan images and PDFs (CNIC, utility bills, notices, forms) for OCR extraction, explanation, and translation'
            )}
          </p>
        </div>
      </div>

      {/* Upload Dropzone */}
      <div className="p-8 rounded-3xl bg-[var(--surface)] border-2 border-dashed border-[var(--border)] hover:border-[var(--accent)] transition-all text-center flex flex-col items-center justify-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center">
          <Upload className="w-8 h-8" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-bold text-[var(--accent-text)] hover:underline cursor-pointer block">
            <span>{t('ocr.uploadBox', 'Select an image or PDF document to upload')}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          <p className="text-xs text-[var(--text-secondary)]">
            {t('ocr.supports', 'Supports JPG, PNG, WebP, PDF up to 10 MB')}
          </p>
        </div>

        {fileName && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--accent-subtle)] text-[var(--accent-text)] text-xs font-semibold">
            <FileCheck className="w-4 h-4 shrink-0" />
            <span>
              <Bdi dir="ltr">
                {fileName} {fileSizeLabel ? `(${fileSizeLabel})` : ''}
              </Bdi>
            </span>
            <button
              type="button"
              onClick={clearFile}
              className="hover:text-rose-600 cursor-pointer"
              title={t('ocr.removeFile', 'Remove file')}
              aria-label={t('ocr.removeFile', 'Remove file')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Text Input Alternate */}
      <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3">
        <textarea
          dir="auto"
          value={documentText}
          onChange={(e) => setDocumentText(e.target.value)}
          placeholder={t(
            'ocr.pastePlaceholder',
            'Or paste extracted document text, utility bill details, or form fields here...'
          )}
          rows={3}
          className="w-full bg-transparent border-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden resize-none font-medium"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={toggleListening}
            disabled={isTranscribing}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
              isListening
                ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                : 'bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border-[var(--border)]'
            }`}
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
            onClick={handleAnalyze}
            disabled={(!imageBase64 && !documentText.trim()) || isLoading}
            className="px-5 py-2.5 rounded-xl bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] text-[var(--button-primary-text)] disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>
              {isLoading ? t('ocr.extracting', 'Extracting & translating document...') : t('ocr.scanBtn', 'Extract & Analyze Document')}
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

      {/* Structured OCR Result Card */}
      {result && (
        <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent-text)]">
              <CheckCircle2 className="w-4 h-4" />
              <span>{result.documentType || t('ocr.extractionComplete', 'Document Analysis Complete')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadResult}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('ocr.downloadTxt', 'Download .txt')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopy(result.extractedText || result.summary || '', 'extracted')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                {copiedKey === 'extracted' ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'extracted' ? t('common.copied', 'Copied!') : t('ocr.copyExtracted', 'Copy Extracted Text')}</span>
              </button>
            </div>
          </div>

          <AudioControlBar
            text={result.summary || result.translatedSummary || result.extractedText || ''}
            language={selectedLanguage}
            label={`${currentLanguage.nativeName} — ${t('ocr.audioSummary', 'Audio Summary')}`}
          />

          {/* Key Fields Table */}
          {Array.isArray(result.keyFields) && result.keyFields.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {result.keyFields.map((kf: any, idx: number) => (
                <div key={idx} className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)] block">
                    {kf.label}
                  </span>
                  <span dir="auto" className="text-xs font-semibold text-[var(--text-primary)] break-words">
                    {kf.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Output View Tabs */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {[
              { id: 'summary' as const, label: t('ocr.tabSummary', 'Explanation & Summary') },
              { id: 'extracted' as const, label: t('ocr.tabExtracted', 'Extracted OCR Text') },
              {
                id: 'translated' as const,
                label: t('ocr.tabTranslation', 'Translation ({lang})').replace('{lang}', currentLanguage.nativeName),
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setResultTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  resultTab === tab.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[var(--surface-secondary)] text-[var(--text-secondary)] border border-[var(--border)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {resultTab === 'summary' && (
            <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <FormattedMarkdown
                content={result.summary || result.translatedSummary || result.result || t('ocr.noSummary', 'No summary returned.')}
                isRTL={isRTL}
              />
            </div>
          )}

          {resultTab === 'extracted' && (
            <div className="space-y-2">
              <pre dir="auto" className="text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap font-mono bg-[var(--surface-secondary)] p-4 rounded-xl border border-[var(--border)] overflow-x-auto">
                {result.extractedText || t('ocr.noRawText', 'No raw text extracted.')}
              </pre>
            </div>
          )}

          {resultTab === 'translated' && (
            <div className="space-y-2">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleCopy(result.translatedText || result.translatedSummary || '', 'translated')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  {copiedKey === 'translated' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'translated' ? t('common.copied', 'Copied!') : t('ocr.copyTranslation', 'Copy Translation')}</span>
                </button>
              </div>
              <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
                <FormattedMarkdown
                  content={result.translatedText || result.translatedSummary || result.summary || t('ocr.noTranslation', 'No translation returned.')}
                  isRTL={isRTL}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
