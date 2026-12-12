import React, { useRef, useState } from 'react';
import {
  Upload,
  Image as ImageIcon,
  FileText,
  X,
  Eye,
  Camera,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { Bdi } from '../utils/bidi';
import {
  UploadValidationMode,
  validateMediaFile,
  readFileWithProgress,
  createCompressedThumbnailDataUrl,
  formatFileSize,
} from '../utils/mediaUpload';

export interface UploadedMediaItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  isImage: boolean;
  isPdf: boolean;
  isText: boolean;
  dataBase64?: string;
  previewUrl?: string;
  textContent?: string;
}

interface MediaAttachmentZoneProps {
  mode: UploadValidationMode;
  items: UploadedMediaItem[];
  onAddItems: (newItems: UploadedMediaItem[]) => void;
  onRemoveItem: (id: string) => void;
  multiple?: boolean;
  maxItems?: number;
  title?: string;
  hint?: string;
  compact?: boolean;
  allowCamera?: boolean;
  onOpenCamera?: () => void;
  error?: string | null;
  onError?: (msg: string | null) => void;
}

export const MediaAttachmentZone: React.FC<MediaAttachmentZoneProps> = ({
  mode,
  items,
  onAddItems,
  onRemoveItem,
  multiple = false,
  maxItems = 5,
  title,
  hint,
  compact = false,
  allowCamera = false,
  onOpenCamera,
  error,
  onError,
}) => {
  const { t, isRTL } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);

  const acceptString =
    mode === 'image'
      ? 'image/jpeg,image/png,image/webp,image/gif'
      : mode === 'image-or-pdf'
      ? 'image/jpeg,image/png,image/webp,image/gif,application/pdf'
      : '.pdf,.txt,.md,.csv,.json,application/pdf,text/plain,text/csv,image/jpeg,image/png,image/webp,image/gif';

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    onError?.(null);

    const files = Array.from(fileList).slice(0, multiple ? Math.max(1, maxItems - items.length) : 1);
    const created: UploadedMediaItem[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const validation = validateMediaFile(file, mode, t);
        if ('error' in validation) {
          onError?.(validation.error);
          continue;
        }

        if (validation.isText) {
          const textContent = await readFileWithProgress(file, 'text', (pct) => setProgressPct(pct));
          created.push({
            id: `media_${Date.now()}_${i}`,
            name: file.name,
            mimeType: validation.normalizedMime,
            size: file.size,
            isImage: false,
            isPdf: false,
            isText: true,
            textContent,
          });
        } else {
          const dataUrl = await readFileWithProgress(file, 'dataUrl', (pct) => setProgressPct(pct));
          const previewUrl = validation.isImage
            ? await createCompressedThumbnailDataUrl(dataUrl)
            : undefined;
          created.push({
            id: `media_${Date.now()}_${i}`,
            name: file.name,
            mimeType: validation.normalizedMime,
            size: file.size,
            isImage: validation.isImage,
            isPdf: validation.isPdf,
            isText: false,
            dataBase64: dataUrl,
            previewUrl,
          });
        }
      }

      if (created.length > 0) {
        onAddItems(created);
      }
    } catch (err: any) {
      onError?.(err?.message || t('common.error', 'Could not process the selected file.'));
    } finally {
      setTimeout(() => setProgressPct(null), 350);
    }
  };

  return (
    <div className="space-y-2.5" dir={isRTL ? 'rtl' : 'ltr'}>
      <input
        ref={inputRef}
        type="file"
        accept={acceptString}
        multiple={multiple}
        onChange={(e) => {
          processFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      {allowCamera && !onOpenCamera && (
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            processFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      )}

      {/* Drag & Drop Zone */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
          processFiles(e.dataTransfer.files);
        }}
        className={`rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center ${
          compact ? 'p-3.5' : 'p-5 sm:p-6'
        } ${
          isDragging
            ? 'border-[var(--accent)] bg-[var(--accent-subtle)] scale-[1.01]'
            : 'border-[var(--border-strong)] bg-[var(--surface-secondary)]/50 hover:border-[var(--accent)]'
        }`}
      >
        <div className="flex flex-col items-center justify-center gap-2">
          <div
            className={`${
              compact ? 'w-9 h-9' : 'w-12 h-12'
            } rounded-xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center`}
          >
            {mode === 'image' ? (
              <ImageIcon className={compact ? 'w-4 h-4' : 'w-6 h-6'} />
            ) : (
              <Upload className={compact ? 'w-4 h-4' : 'w-6 h-6'} />
            )}
          </div>
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-[var(--text-primary)]">
              {isDragging
                ? t('media.dropActive', 'Drop file here to attach')
                : title || t('media.dragOrClick', 'Drag and drop file here, or click to select')}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {hint ||
                (mode === 'image'
                  ? t('media.hintImage10MB', 'Supports JPG, PNG, WebP up to 10 MB')
                  : t('media.hintDoc10MB', 'Supports JPG, PNG, WebP, PDF up to 10 MB'))}
            </p>
          </div>

          {allowCamera && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onOpenCamera) {
                    onOpenCamera();
                  } else {
                    cameraRef.current?.click();
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{t('farmer.takePhoto', 'Take Photo')}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  inputRef.current?.click();
                }}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{t('farmer.chooseFile', 'Choose File')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Upload Progress Indicator */}
      {progressPct !== null && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
            <span>{t('media.readingFile', 'Preparing file...')}</span>
            <Bdi dir="ltr">{progressPct}%</Bdi>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Upload Error Alert */}
      {error && (
        <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error}</span>
        </div>
      )}

      {/* Selected Attachment Previews */}
      {items.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="relative flex items-center gap-2.5 p-2 pe-7 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] max-w-full"
            >
              {item.isImage && (item.previewUrl || item.dataBase64) ? (
                <button
                  type="button"
                  onClick={() =>
                    setLightbox({
                      url: (item.dataBase64 || item.previewUrl) as string,
                      name: item.name,
                    })
                  }
                  className="relative w-12 h-12 rounded-lg overflow-hidden border border-[var(--border)] shrink-0 cursor-pointer group"
                  title={t('media.previewImage', 'Preview image')}
                >
                  <img
                    src={item.previewUrl || item.dataBase64}
                    alt={item.name}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                    <Eye className="w-3.5 h-3.5" />
                  </span>
                </button>
              ) : (
                <div className="w-10 h-10 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <p className="text-xs font-semibold text-[var(--text-primary)] truncate max-w-[180px]" dir="ltr">
                    {item.name}
                  </p>
                </div>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  <Bdi dir="ltr">{formatFileSize(item.size)}</Bdi>
                </p>
              </div>

              <button
                type="button"
                onClick={() => onRemoveItem(item.id)}
                className="absolute top-1.5 end-1.5 p-1 rounded-full hover:bg-rose-600 hover:text-white text-[var(--text-secondary)] cursor-pointer transition-colors"
                aria-label={t('assistant.removeAttachment', 'Remove attachment')}
                title={t('assistant.removeAttachment', 'Remove attachment')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Image Preview Modal */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="relative max-w-3xl max-h-[85vh] bg-[var(--surface)] p-3 rounded-2xl border border-[var(--border)] shadow-2xl flex flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2">
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate" dir="ltr">
                {lightbox.name}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="p-1 rounded-lg hover:bg-[var(--surface-secondary)] text-[var(--text-secondary)] cursor-pointer"
                aria-label={t('common.close', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightbox.url}
              alt={lightbox.name}
              className="max-h-[75vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
};
