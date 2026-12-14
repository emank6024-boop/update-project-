import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Maximize2,
  Download,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  Heart,
  Sparkles,
  BookOpen,
  CloudCheck,
} from 'lucide-react';
import { LanguageCode } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { apiFetch, parseApiJsonOrThrow } from '../lib/apiClient';
import { workspaceService } from '../lib/workspaceService';
import { saveAssetToFirestore } from '../lib/firestoreService';
import {
  buildDiagramKey,
  clearLocalDiagramRecord,
  copyImageToClipboard,
  downloadImageFile,
  isLegacyBrokenExternalUrl,
  loadPersistedDiagram,
  persistDiagramToCloud,
  resolveDiagramDisplayUrl,
} from '../lib/diagramStorageService';
import {
  dedupeClientPromise,
  useAbortableRequest,
  isAbortError,
} from '../utils/useOptimizedSearch';

export interface SmartVisualCardProps {
  title?: string;
  prompt: string;
  subject?: string;
  topic?: string;
  category?: 'farmer' | 'student' | 'teacher' | 'medical' | 'government' | 'legal' | 'heritage' | 'general';
  language?: LanguageCode;
  initialAspectRatio?: '4:3' | '1:1' | '16:9' | '3:4';
  autoGenerate?: boolean;
  onAskAiAboutImage?: (prompt: string, title?: string) => void;
  onImageGenerated?: (url: string) => void;
  initialImageUrl?: string | null;
  className?: string;
  compact?: boolean;
}

export const SmartVisualCard: React.FC<SmartVisualCardProps> = ({
  title,
  prompt,
  subject,
  topic,
  category = 'student',
  language = 'en',
  initialAspectRatio = '4:3',
  autoGenerate = true,
  onImageGenerated,
  initialImageUrl = null,
  className = '',
  compact = false,
}) => {
  const { isRTL, t } = useLanguage();
  const { user } = useAuth();
  const visualReq = useAbortableRequest();

  const sanitizedInitialUrl =
    initialImageUrl && !isLegacyBrokenExternalUrl(initialImageUrl) ? initialImageUrl : null;

  const [aspectRatio] = useState<'4:3' | '1:1' | '16:9' | '3:4'>(initialAspectRatio);
  const [imageUrl, setImageUrl] = useState<string | null>(sanitizedInitialUrl);
  const [sourceName, setSourceName] = useState<string>('PakLingo Educational Diagram');
  const [isFallbackDiagram, setIsFallbackDiagram] = useState(false);
  const [isCloudPersisted, setIsCloudPersisted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'image' | 'url'>('idle');
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  const hasAutoRetriedRef = useRef(false);
  const effectiveTopic = (topic || title || prompt).trim();
  const effectiveSubject = (subject || category || 'Science').trim();
  const targetLang = language === 'ur' ? 'ur' : 'en';

  const diagramKey = buildDiagramKey({
    topic: effectiveTopic,
    subject: effectiveSubject,
    category,
    aspectRatio,
    language: targetLang,
  });

  const fetchEducationalDiagram = useCallback(
    async (ratioOverride?: '4:3' | '1:1' | '16:9' | '3:4', forceRegenerate = false) => {
      const targetRatio = ratioOverride || aspectRatio;
      const cleanPrompt = prompt.trim();
      if (!cleanPrompt) return;

      if (!forceRegenerate) {
        const persisted = await loadPersistedDiagram({
          userId: user?.id,
          diagramKey,
        });
        if (persisted?.imageUrl) {
          setImageUrl(resolveDiagramDisplayUrl(persisted.imageUrl));
          setSourceName(persisted.sourceName || 'PakLingo Saved Diagram');
          setIsCloudPersisted(
            Boolean(persisted.storagePath || persisted.imageUrl.includes('firebasestorage.googleapis.com'))
          );
          setIsFallbackDiagram(persisted.provider === 'curriculum-fallback');
          setError(null);
          onImageGenerated?.(persisted.imageUrl);
          return;
        }
      } else {
        clearLocalDiagramRecord(user?.id, diagramKey);
      }

      const { signal, isCurrent } = visualReq.nextSignal();
      setIsLoading(true);
      setError(null);

      try {
        const result = await dedupeClientPromise(
          'smart_visual',
          `${diagramKey}:${forceRegenerate ? `regen_${Date.now()}` : 'load'}`,
          async () => {
            const res = await apiFetch('/api/image/generate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal,
              body: JSON.stringify({
                prompt: cleanPrompt,
                title: title || effectiveTopic.slice(0, 90),
                subject: effectiveSubject,
                category,
                aspectRatio: targetRatio,
                language: targetLang,
                forceRegenerate,
              }),
            });

            const data = await parseApiJsonOrThrow(
              res,
              '/api/image/generate',
              t('visual.diagramFailed', 'Could not generate educational diagram for this topic.')
            );
            if (!data.imageUrl) {
              throw new Error(
                t('visual.diagramFailed', 'Could not generate educational diagram for this topic.')
              );
            }

            return {
              imageUrl: String(data.imageUrl),
              sourceName: String(data.sourceName || 'PakLingo Diagram Engine'),
              provider: String(data.provider || 'curriculum-diagram'),
              isFallback: Boolean(data.isFallback),
              title: String(data.title || title || effectiveTopic),
            };
          },
          user?.id
        );

        if (!isCurrent()) return;

        const displayUrl = resolveDiagramDisplayUrl(result.imageUrl);
        setImageUrl(displayUrl);
        setSourceName(result.sourceName);
        setIsFallbackDiagram(result.isFallback);
        setError(null);
        onImageGenerated?.(displayUrl);

        // Persist asynchronously to Firebase Storage + Firestore + localStorage
        persistDiagramToCloud({
          userId: user?.id,
          diagramKey,
          topic: effectiveTopic,
          title: result.title,
          subject: effectiveSubject,
          category,
          aspectRatio: targetRatio,
          language: targetLang,
          imageUrl: result.imageUrl,
          provider: result.provider,
          sourceName: result.sourceName,
        })
          .then((persisted) => {
            if (!isCurrent()) return;
            setImageUrl(resolveDiagramDisplayUrl(persisted.imageUrl));
            setIsCloudPersisted(
              Boolean(persisted.storagePath || persisted.imageUrl.includes('firebasestorage.googleapis.com'))
            );
            onImageGenerated?.(persisted.imageUrl);
          })
          .catch(() => {
            // Same-origin persisted asset remains functional even if cloud sync is offline
          });
      } catch (err: any) {
        if (isAbortError(err) || !isCurrent()) return;
        setImageUrl(null);
        setError(
          err?.message ||
            t(
              'visual.diagramFailedExplain',
              'Unable to render the educational diagram right now. Click Retry or Regenerate to create a fresh diagram.'
            )
        );
      } finally {
        if (isCurrent()) setIsLoading(false);
      }
    },
    [
      aspectRatio,
      category,
      diagramKey,
      effectiveSubject,
      effectiveTopic,
      onImageGenerated,
      prompt,
      t,
      targetLang,
      title,
      user?.id,
      visualReq,
    ]
  );

  const prevKeyRef = useRef(diagramKey);
  useEffect(() => {
    if (prevKeyRef.current !== diagramKey) {
      prevKeyRef.current = diagramKey;
      hasAutoRetriedRef.current = false;
      visualReq.abortCurrent();
      setIsLoading(false);
      setImageUrl(sanitizedInitialUrl);
      setIsCloudPersisted(
        Boolean(sanitizedInitialUrl && sanitizedInitialUrl.includes('firebasestorage.googleapis.com'))
      );
      setError(null);
    }
  }, [diagramKey, sanitizedInitialUrl, visualReq]);

  useEffect(() => {
    if (sanitizedInitialUrl && !imageUrl) {
      setImageUrl(sanitizedInitialUrl);
    }
  }, [sanitizedInitialUrl, imageUrl]);

  useEffect(() => {
    if (autoGenerate && !imageUrl && prompt.trim() && !isLoading && !error) {
      fetchEducationalDiagram();
    }
  }, [autoGenerate, fetchEducationalDiagram, imageUrl, prompt, isLoading, error]);

  const handleDownload = async () => {
    if (!imageUrl) return;
    try {
      await downloadImageFile(imageUrl, title || effectiveTopic);
    } catch (e) {
      console.error('Download failed:', e);
    }
  };

  const handleCopyImage = async () => {
    if (!imageUrl) return;
    try {
      const mode = await copyImageToClipboard(imageUrl);
      setCopyFeedback(mode);
      setTimeout(() => setCopyFeedback('idle'), 2200);
    } catch {
      try {
        await navigator.clipboard.writeText(prompt);
        setCopyFeedback('url');
        setTimeout(() => setCopyFeedback('idle'), 2200);
      } catch {}
    }
  };

  const handleSaveToggle = async () => {
    if (!imageUrl || isSaving) return;
    const nextSaved = !isSaved;
    setIsSaved(nextSaved);

    if (!nextSaved) return;
    setIsSaving(true);
    try {
      const persisted = await persistDiagramToCloud({
        userId: user?.id,
        diagramKey,
        topic: effectiveTopic,
        title: title || effectiveTopic,
        subject: effectiveSubject,
        category,
        aspectRatio,
        language: targetLang,
        imageUrl,
        sourceName,
      });

      const finalUrl = persisted.imageUrl || imageUrl;
      setIsCloudPersisted(
        Boolean(persisted.storagePath || finalUrl.includes('firebasestorage.googleapis.com'))
      );

      // Save to user's Library & Images history
      await workspaceService.saveImageItem(
        {
          title: title || effectiveTopic,
          prompt,
          imageUrl: finalUrl,
          sourceName,
          category,
          aspectRatio,
        },
        user?.id
      );

      const libItem = await workspaceService.saveLibraryItem(
        {
          title: title || effectiveTopic,
          itemType: 'image',
          dataUrl: finalUrl,
          mimeType: finalUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
          content: `Topic: ${effectiveTopic}\nSubject: ${effectiveSubject}\n[Diagram URL]: ${finalUrl}`,
          subject: effectiveSubject,
          language: targetLang,
        },
        user?.id
      );

      if (user?.id) {
        await saveAssetToFirestore(user.id, {
          id: libItem?.id || `lib_${diagramKey}`,
          title: title || effectiveTopic,
          itemType: 'image',
          subject: effectiveSubject,
          language: targetLang,
          mimeType: finalUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
          imageUrl: finalUrl,
          storagePath: persisted.storagePath,
          sourceName,
          content: `Topic: ${effectiveTopic}\nSubject: ${effectiveSubject}\n[Diagram URL]: ${finalUrl}`,
        }).catch(async () => {
          // Fallback with base fields if live Firestore rules haven't deployed imageUrl field yet
          await saveAssetToFirestore(user.id!, {
            id: libItem?.id || `lib_${diagramKey}`,
            title: title || effectiveTopic,
            itemType: 'image',
            subject: effectiveSubject,
            language: targetLang,
            mimeType: finalUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
            content: `Topic: ${effectiveTopic}\nSubject: ${effectiveSubject}\n[Diagram URL]: ${finalUrl}`,
          }).catch(() => {});
        });
      }

      try {
        const savedKey = 'paklingo_saved_pins';
        const raw = localStorage.getItem(savedKey) || '[]';
        const pins = JSON.parse(raw);
        pins.unshift({
          id: `pin_${Date.now()}`,
          title: title || effectiveTopic,
          prompt,
          category,
          aspectRatio,
          imageUrl: finalUrl,
          sourceName,
          timestamp: new Date().toISOString(),
        });
        localStorage.setItem(savedKey, JSON.stringify(pins.slice(0, 50)));
      } catch {}
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <div
        className={`w-full rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden shadow-xs hover:shadow-md transition-all duration-300 flex flex-col ${className}`}
        dir={isRTL ? 'rtl' : 'ltr'}
      >
        {/* Header Bar */}
        <div className="px-3 sm:px-4 py-2 sm:py-2.5 bg-[var(--surface-secondary)]/50 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-bold border flex items-center gap-1 shrink-0 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30">
              <BookOpen className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
              <span>{t('visual.diagramTitle', 'Educational Diagram')}</span>
            </span>
            {title && (
              <span
                dir="auto"
                className="text-xs font-bold text-[var(--text-primary)] truncate max-w-[130px] sm:max-w-[200px]"
                title={title}
              >
                {title}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isCloudPersisted && (
              <span
                className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold"
                title={t('visual.cloudSaved', 'Saved to Cloud Storage')}
              >
                <CloudCheck className="w-3 h-3" />
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsLightboxOpen(true)}
              disabled={!imageUrl}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border border-[var(--border)] text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-40"
              title={t('visual.openLarge', 'Enlarge Diagram')}
            >
              <Maximize2 className="w-3 h-3 text-emerald-600" />
              <span>{t('visual.enlarge', 'Enlarge')}</span>
            </button>
          </div>
        </div>

        {/* Visual Body */}
        <div
          className={`relative w-full bg-[var(--surface-secondary)] ${
            compact ? 'h-48 sm:h-56 min-h-[190px]' : 'min-h-[240px]'
          } flex items-center justify-center overflow-hidden group cursor-pointer`}
          onClick={() => {
            if (imageUrl && !isLoading) setIsLightboxOpen(true);
          }}
        >
          {isLoading ? (
            <div className="p-4 sm:p-6 flex flex-col items-center justify-center gap-2 text-center">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/30 animate-pulse">
                <RefreshCw className="w-5 h-5 animate-spin" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  {t('visual.generatingDiagram', 'Preparing Educational Diagram...')}
                </p>
                <p dir="auto" className="text-[10px] text-[var(--text-muted)] max-w-xs">
                  {title || effectiveTopic.slice(0, 60)}
                </p>
              </div>
            </div>
          ) : error ? (
            <div
              className="p-4 flex flex-col items-center justify-center gap-2.5 text-center max-w-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-9 h-9 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <AlertCircle className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 leading-relaxed">
                {error}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fetchEducationalDiagram(undefined, false)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-[var(--border)]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('common.retry', 'Retry')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fetchEducationalDiagram(undefined, true)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('visual.regenerate', 'Regenerate')}</span>
                </button>
              </div>
            </div>
          ) : imageUrl ? (
            <div className="relative w-full h-full flex items-center justify-center bg-white p-1">
              <img
                src={imageUrl}
                alt={title || effectiveTopic}
                onError={() => {
                  clearLocalDiagramRecord(user?.id, diagramKey);
                  if (!hasAutoRetriedRef.current) {
                    hasAutoRetriedRef.current = true;
                    fetchEducationalDiagram(undefined, true);
                    return;
                  }
                  setImageUrl(null);
                  setError(
                    t(
                      'visual.diagramFailedExplain',
                      'The saved diagram could not be loaded. Click Regenerate to build a fresh diagram.'
                    )
                  );
                }}
                className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-102"
              />

              {/* Click to Enlarge Floating Badge */}
              <div className="absolute bottom-2 end-2 z-10 pointer-events-none">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/75 text-white text-[10px] font-bold shadow-md backdrop-blur-xs group-hover:bg-emerald-600 transition-colors">
                  <Maximize2 className="w-3 h-3" />
                  <span>{t('visual.clickToEnlarge', 'Click to enlarge')}</span>
                </span>
              </div>

              {/* Hover Overlay */}
              <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-between p-3 pointer-events-none">
                <div className="flex items-center justify-between pointer-events-auto">
                  <span className="text-[10px] px-2.5 py-0.5 rounded-md bg-black/75 text-white font-medium backdrop-blur-xs flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    <span>{isFallbackDiagram ? t('visual.studySchematic', 'Study Schematic') : sourceName}</span>
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSaveToggle();
                    }}
                    disabled={isSaving}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 shadow-xs transition-transform active:scale-95 cursor-pointer backdrop-blur-xs ${
                      isSaved
                        ? 'bg-rose-600 text-white'
                        : 'bg-white text-neutral-900 hover:bg-neutral-100'
                    }`}
                  >
                    <Heart className={`w-3 h-3 ${isSaved ? 'fill-current' : ''}`} />
                    <span>{isSaved ? t('visual.saved', 'Saved') : t('visual.save', 'Save')}</span>
                  </button>
                </div>

                <div className="flex items-center justify-end gap-1.5 pointer-events-auto">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopyImage();
                    }}
                    className="p-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white backdrop-blur-xs transition-colors cursor-pointer"
                    title={t('visual.copyImage', 'Copy Image')}
                  >
                    {copyFeedback !== 'idle' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownload();
                    }}
                    className="p-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white backdrop-blur-xs transition-colors cursor-pointer"
                    title={t('visual.downloadImage', 'Download PNG')}
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 text-center space-y-2" onClick={(e) => e.stopPropagation()}>
              <BookOpen className="w-6 h-6 mx-auto text-emerald-600/60" />
              <button
                type="button"
                onClick={() => fetchEducationalDiagram()}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors shadow-xs cursor-pointer flex items-center gap-1 mx-auto"
              >
                <span>{t('visual.loadDiagram', 'Load Educational Diagram')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-3.5 py-2.5 bg-[var(--surface)] border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
          <p dir="auto" className="text-[11px] text-[var(--text-muted)] truncate max-w-[55%]" title={effectiveTopic}>
            <span className="font-semibold text-[var(--text-secondary)]">{sourceName}:</span> {effectiveTopic}
          </p>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCopyImage}
              disabled={!imageUrl}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-40 text-[10.5px] font-semibold"
              title={
                copyFeedback === 'image'
                  ? t('visual.copiedImage', 'Image copied!')
                  : copyFeedback === 'url'
                    ? t('common.copied', 'Copied!')
                    : t('visual.copyImage', 'Copy Image')
              }
            >
              {copyFeedback !== 'idle' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600">
                    {copyFeedback === 'image' ? t('common.copied', 'Copied') : t('common.copied', 'Copied')}
                  </span>
                </>
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={!imageUrl}
              className="p-1.5 rounded-lg hover:bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-40"
              title={t('visual.downloadImage', 'Download Image')}
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => fetchEducationalDiagram(undefined, true)}
              disabled={isLoading}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-40 text-[10.5px] font-semibold"
              title={t('visual.regenerate', 'Regenerate Diagram')}
            >
              <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{t('visual.regenerate', 'Regenerate')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Lightbox Fullscreen Modal */}
      {isLightboxOpen && imageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-8 animate-in fade-in duration-200"
          onClick={() => setIsLightboxOpen(false)}
        >
          <div
            className="relative max-w-4xl w-full max-h-[90vh] bg-[var(--surface)] border border-[var(--border)] rounded-3xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
            dir={isRTL ? 'rtl' : 'ltr'}
          >
            {/* Modal Header */}
            <div className="p-4 bg-[var(--surface-secondary)] border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2.5 py-1 rounded-md text-xs font-bold border bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30 shrink-0">
                  {t('visual.diagramTitle', 'Educational Diagram')}
                </span>
                <h3 dir="auto" className="text-sm font-bold text-[var(--text-primary)] truncate max-w-sm sm:max-w-md">
                  {title || effectiveTopic}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsLightboxOpen(false)}
                aria-label={t('common.close', 'Close')}
                className="w-8 h-8 rounded-full bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-[var(--text-secondary)] flex items-center justify-center cursor-pointer border border-[var(--border)] transition-colors shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Modal Image */}
            <div className="p-4 flex-1 flex items-center justify-center overflow-auto bg-white">
              <img
                src={imageUrl}
                alt={title || effectiveTopic}
                className="max-h-[65vh] w-auto object-contain rounded-xl shadow-md bg-white"
              />
            </div>

            {/* Modal Details Footer */}
            <div className="p-4 bg-[var(--surface)] border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 max-w-md min-w-0">
                <p dir="auto" className="text-xs font-bold text-[var(--text-primary)] truncate">
                  {title || effectiveTopic}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {sourceName}
                  {isCloudPersisted ? ` • ${t('visual.cloudSaved', 'Saved to Cloud Storage')}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fetchEducationalDiagram(undefined, true)}
                  disabled={isLoading}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-[var(--border)] disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>{t('visual.regenerate', 'Regenerate')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyImage}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-[var(--border)]"
                >
                  {copyFeedback !== 'idle' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copyFeedback !== 'idle'
                      ? t('common.copied', 'Copied!')
                      : t('visual.copyImage', 'Copy Image')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveToggle}
                  disabled={isSaving}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border ${
                    isSaved
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                  <span>{isSaved ? t('visual.saved', 'Saved') : t('visual.save', 'Save')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('visual.downloadImage', 'Download PNG')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
