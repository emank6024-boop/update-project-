import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Image as ImageIcon,
  Search,
  Sparkles,
  Download,
  Trash2,
  Maximize2,
  X,
  RefreshCw,
  AlertCircle,
  BookmarkPlus,
  Check,
  Copy,
} from 'lucide-react';
import { LanguageCode } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { workspaceService, WorkspaceImageItem } from '../../lib/workspaceService';
import { saveAssetToFirestore } from '../../lib/firestoreService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Bdi } from '../../utils/bidi';
import {
  buildDiagramKey,
  copyImageToClipboard,
  downloadImageFile,
  isLegacyBrokenExternalUrl,
  loadPersistedDiagram,
  persistDiagramToCloud,
} from '../../lib/diagramStorageService';
import {
  useDebouncedValue,
  useAbortableRequest,
  isAbortError,
} from '../../utils/useOptimizedSearch';

interface ImagesPageProps {
  selectedLanguage: LanguageCode;
  onImageSavedToLibrary?: () => void;
}

const ASPECT_RATIOS: Array<'4:3' | '1:1' | '16:9' | '3:4'> = ['4:3', '1:1', '16:9', '3:4'];

export const ImagesPage: React.FC<ImagesPageProps> = ({
  selectedLanguage,
  onImageSavedToLibrary,
}) => {
  const { user } = useAuth();
  const { isRTL, t } = useLanguage();

  const imageCategories = [
    { value: 'general', label: t('images.catGeneral', 'General') },
    { value: 'student', label: t('images.catStudent', 'Science & Study Diagrams') },
    { value: 'medical', label: t('images.catMedical', 'Biology & Health') },
    { value: 'farmer', label: t('images.catFarmer', 'Agriculture & Crops') },
    { value: 'heritage', label: t('images.catHeritage', 'History & Heritage') },
  ];

  const [prompt, setPrompt] = useState('');
  const [category, setCategory] = useState('student');
  const [aspectRatio, setAspectRatio] = useState<'4:3' | '1:1' | '16:9' | '3:4'>('4:3');

  const [images, setImages] = useState<WorkspaceImageItem[]>([]);
  const [isLoadingGallery, setIsLoadingGallery] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState('');
  const debouncedHistoryFilter = useDebouncedValue(historyFilter, 250);
  const [lightboxItem, setLightboxItem] = useState<WorkspaceImageItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [savedLibraryIds, setSavedLibraryIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { nextSignal } = useAbortableRequest();

  const loadImages = useCallback(async () => {
    setIsLoadingGallery(true);
    try {
      const state = await workspaceService.getWorkspaceState(user?.id);
      setImages(Array.isArray(state.images) ? state.images : []);
    } catch {
      setImages([]);
    } finally {
      setIsLoadingGallery(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadImages();
  }, [loadImages]);

  const handleGenerateImage = async (
    e?: React.FormEvent,
    overridePrompt?: string,
    forceRegenerate = false
  ) => {
    if (e) e.preventDefault();
    const targetPrompt = (overridePrompt !== undefined ? overridePrompt : prompt).trim();
    if (!targetPrompt) return;

    setError(null);
    const targetLang = selectedLanguage === 'ur' ? 'ur' : 'en';
    const diagramKey = buildDiagramKey({
      topic: targetPrompt,
      subject: category,
      category,
      aspectRatio,
      language: targetLang,
    });

    if (!forceRegenerate) {
      const cached = await loadPersistedDiagram({
        userId: user?.id,
        diagramKey,
      });
      if (cached?.imageUrl) {
        const existing = images.find((item) => item.imageUrl === cached.imageUrl);
        if (existing) {
          setImages((prev) => [existing, ...prev.filter((i) => i.id !== existing.id)]);
          setLightboxItem(existing);
        } else {
          const saved = await workspaceService.saveImageItem(
            {
              title: cached.title || targetPrompt.slice(0, 90),
              prompt: targetPrompt,
              imageUrl: cached.imageUrl,
              sourceName: cached.sourceName,
              category,
              aspectRatio,
            },
            user?.id
          );
          setImages((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
          setLightboxItem(saved);
        }
        if (overridePrompt === undefined) {
          setPrompt('');
        }
        return;
      }
    }

    const { signal, isCurrent } = nextSignal();
    setIsGenerating(true);

    try {
      const res = await apiFetch('/api/image/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          prompt: targetPrompt,
          title: targetPrompt.slice(0, 80),
          subject: category,
          category,
          aspectRatio,
          language: targetLang,
          forceRegenerate,
        }),
      });

      const data = await parseApiJsonOrThrow(
        res,
        '/api/image/generate',
        t('images.notFoundError', 'Could not generate a diagram for this topic.')
      );
      if (!isCurrent()) return;

      if (!data.imageUrl) {
        throw new Error(
          data.message ||
            data.error ||
            t('images.notFoundError', 'Could not generate a diagram for this topic.')
        );
      }

      const persisted = await persistDiagramToCloud({
        userId: user?.id,
        diagramKey,
        topic: targetPrompt,
        title: data.title || targetPrompt.slice(0, 90),
        subject: category,
        category,
        aspectRatio,
        language: targetLang,
        imageUrl: data.imageUrl,
        provider: data.provider,
        sourceName: data.sourceName,
      });
      if (!isCurrent()) return;

      const finalUrl = persisted.imageUrl || data.imageUrl;
      const saved = await workspaceService.saveImageItem(
        {
          title: data.title || targetPrompt.slice(0, 90),
          prompt: targetPrompt,
          imageUrl: finalUrl,
          sourceName: data.sourceName,
          category,
          aspectRatio,
        },
        user?.id
      );
      if (!isCurrent()) return;

      setFailedIds({});
      setImages((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
      if (overridePrompt === undefined) {
        setPrompt('');
      }
      setLightboxItem(saved);
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setError(err?.message || t('images.notFoundError', 'Unable to generate or load a diagram for this prompt.'));
    } finally {
      if (isCurrent()) {
        setIsGenerating(false);
      }
    }
  };

  const handleDeleteImage = async (id: string) => {
    setConfirmDeleteId(null);
    setImages((prev) => prev.filter((item) => item.id !== id));
    if (lightboxItem?.id === id) {
      setLightboxItem(null);
    }
    await workspaceService.deleteImageItem(id, user?.id);
  };

  const handleDownload = async (item: WorkspaceImageItem) => {
    await downloadImageFile(item.imageUrl, item.title || item.prompt || 'paklingo-diagram');
  };

  const handleCopyImage = async (item: WorkspaceImageItem) => {
    try {
      await copyImageToClipboard(item.imageUrl);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 2000);
    } catch {}
  };

  const handleSaveToLibrary = async (item: WorkspaceImageItem) => {
    try {
      const saved = await workspaceService.saveLibraryItem(
        {
          title: item.title || item.prompt,
          itemType: 'image',
          dataUrl: item.imageUrl,
          mimeType: item.imageUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
          content: `Prompt: ${item.prompt}${item.sourceName ? `\nSource: ${item.sourceName}` : ''}\n[Diagram URL]: ${item.imageUrl}`,
          subject: item.category || 'Visual',
          language: selectedLanguage,
        },
        user?.id
      );
      if (user?.id) {
        await saveAssetToFirestore(user.id, {
          id: saved?.id || item.id,
          title: item.title || item.prompt,
          itemType: 'image',
          imageUrl: item.imageUrl,
          sourceName: item.sourceName,
          mimeType: item.imageUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
          content: `Prompt: ${item.prompt}${item.sourceName ? `\nSource: ${item.sourceName}` : ''}\n[Diagram URL]: ${item.imageUrl}`,
          subject: item.category || 'Visual',
          language: selectedLanguage,
        }).catch(async () => {
          await saveAssetToFirestore(user.id!, {
            id: saved?.id || item.id,
            title: item.title || item.prompt,
            itemType: 'image',
            mimeType: item.imageUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
            content: `Prompt: ${item.prompt}${item.sourceName ? `\nSource: ${item.sourceName}` : ''}\n[Diagram URL]: ${item.imageUrl}`,
            subject: item.category || 'Visual',
            language: selectedLanguage,
          }).catch(() => {});
        });
      }
      setSavedLibraryIds((prev) => ({ ...prev, [item.id]: true }));
      onImageSavedToLibrary?.();
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Could not save image to Library.'));
    }
  };

  const filteredImages = useMemo(() => {
    const q = (historyFilter.trim() ? debouncedHistoryFilter : '').trim().toLowerCase();
    if (!q) return images;
    return images.filter(
      (item) =>
        (item.title || '').toLowerCase().includes(q) ||
        (item.prompt || '').toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
    );
  }, [images, historyFilter, debouncedHistoryFilter]);

  const starterTopics = [
    {
      label: t('images.topicCell', 'Plant cell structure labeled diagram'),
      query: 'Plant cell structure labeled diagram',
    },
    {
      label: t('images.topicHeart', 'Human heart circulation anatomy'),
      query: 'Human heart circulation anatomy',
    },
    {
      label: t('images.topicPeriodic', 'Periodic table of elements'),
      query: 'Periodic table of elements',
    },
    {
      label: t('images.topicPhoto', 'Photosynthesis process diagram'),
      query: 'Photosynthesis process diagram',
    },
  ];

  return (
    <div className="space-y-5" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            {t('sidebar.images', 'Images')}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('images.subtitle', 'Find educational diagrams, scientific illustrations, and save visuals to your workspace.')}
          </p>
        </div>
        <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
          {t('images.savedCount', '{count} saved images', { count: images.length })}
        </span>
      </div>

      {/* Prompt & Controls */}
      <form
        onSubmit={(e) => handleGenerateImage(e)}
        className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Sparkles className="w-4 h-4 text-[var(--accent-text)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              dir="auto"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t('images.promptPlaceholder', 'Describe a diagram or visual...')}
              aria-label={t('images.promptPlaceholder', 'Image search or diagram prompt')}
              className="w-full ps-9 pe-8 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-sm text-[var(--text-primary)] placeholder-[var(--input-placeholder)] text-start"
            />
            {prompt && (
              <button
                type="button"
                onClick={() => setPrompt('')}
                aria-label={t('common.clear', 'Clear search')}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={!prompt.trim()}
            className="px-4 py-2.5 rounded-lg bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] text-[var(--button-primary-text)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 shrink-0"
          >
            {isGenerating ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{t('images.searching', 'Searching...')}</span>
              </>
            ) : (
              <>
                <ImageIcon className="w-4 h-4" />
                <span>{t('images.findImage', 'Find Image')}</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label={t('images.catGeneral', 'Image category')}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              {imageCategories.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as any)}
              aria-label={t('images.ratioLabel', 'Ratio', { ratio: aspectRatio })}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              {ASPECT_RATIOS.map((r) => (
                <option key={r} value={r}>
                  {t('images.ratioLabel', 'Ratio {ratio}', { ratio: r })}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {starterTopics.map((topic) => (
              <button
                key={topic.query}
                type="button"
                onClick={() => handleGenerateImage(undefined, topic.query)}
                className="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {topic.label}
              </button>
            ))}
          </div>
        </div>
      </form>

      {/* Error State */}
      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={t('common.close', 'Dismiss error')}
            className="p-1 rounded hover:bg-rose-500/15 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search Filter over Saved Images */}
      {images.length > 0 && (
        <div className="relative max-w-sm">
          <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={historyFilter}
            onChange={(e) => setHistoryFilter(e.target.value)}
            placeholder={t('images.filterPlaceholder', 'Filter saved images by title or prompt...')}
            aria-label={t('images.filterPlaceholder', 'Filter saved images')}
            className="w-full ps-8 pe-7 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-primary)] placeholder-[var(--input-placeholder)] text-start"
          />
          {historyFilter && (
            <button
              type="button"
              onClick={() => setHistoryFilter('')}
              aria-label={t('common.clear', 'Clear filter')}
              className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Gallery Grid */}
      {isLoadingGallery ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-60 rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)] animate-shimmer"
            />
          ))}
        </div>
      ) : filteredImages.length === 0 ? (
        <div className="py-14 px-4 text-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]">
          <ImageIcon className="w-8 h-8 text-[var(--text-secondary)] mx-auto mb-2 opacity-70" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {historyFilter
              ? t('images.emptyFiltered', 'No matching images in your history')
              : t('images.emptyDefault', 'No saved images yet')}
          </p>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-md mx-auto">
            {historyFilter
              ? t('images.emptyFilteredHint', 'Try clearing your search filter or search for a new diagram above.')
              : t('images.emptyDefaultHint', 'Enter a topic above or click a starter suggestion to find and save diagrams here.')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredImages.map((item) => {
            const isFailed = Boolean(failedIds[item.id]) || isLegacyBrokenExternalUrl(item.imageUrl);
            const isConfirming = confirmDeleteId === item.id;
            const isSavedToLib = Boolean(savedLibraryIds[item.id]);
            const isItemCopied = copiedId === item.id;

            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden flex flex-col"
              >
                <div
                  onClick={() => setLightboxItem(item)}
                  className="relative aspect-[4/3] bg-white flex items-center justify-center overflow-hidden cursor-pointer group"
                >
                  {isFailed ? (
                    <div
                      className="p-4 text-center space-y-2 bg-[var(--surface-secondary)] w-full h-full flex flex-col items-center justify-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ImageIcon className="w-6 h-6 text-[var(--text-secondary)] mx-auto opacity-70" />
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {t('images.previewUnavailable', 'Legacy image unavailable — regenerate to refresh')}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleGenerateImage(undefined, item.prompt || item.title, true)}
                        disabled={isGenerating}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{t('visual.regenerate', 'Regenerate')}</span>
                      </button>
                    </div>
                  ) : (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      onError={() =>
                        setFailedIds((prev) => ({ ...prev, [item.id]: true }))
                      }
                      className="w-full h-full object-contain p-2 transition-opacity group-hover:opacity-90"
                    />
                  )}
                  <span className="absolute top-2 end-2 p-1.5 rounded-lg bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                    <Maximize2 className="w-3.5 h-3.5" />
                  </span>
                </div>

                <div className="p-3 flex-1 flex flex-col justify-between gap-2.5 border-t border-[var(--border)]">
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-[var(--text-primary)] line-clamp-2 text-start" dir="auto">
                      {item.title}
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5 text-start" dir="auto">
                      {item.prompt}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleCopyImage(item)}
                        className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        title={isItemCopied ? t('common.copied', 'Copied!') : t('visual.copyImage', 'Copy Image')}
                        aria-label={t('visual.copyImage', 'Copy Image')}
                      >
                        {isItemCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(item)}
                        className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        title={t('images.download', 'Download PNG')}
                        aria-label={t('images.download', 'Download PNG')}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGenerateImage(undefined, item.prompt || item.title, true)}
                        disabled={isGenerating}
                        className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                        title={t('visual.regenerate', 'Regenerate')}
                        aria-label={t('visual.regenerate', 'Regenerate')}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveToLibrary(item)}
                        disabled={isSavedToLib}
                        className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--accent-text)] cursor-pointer disabled:opacity-60"
                        title={isSavedToLib ? t('images.savedToLib', 'Saved to Library') : t('images.saveToLib', 'Save to Library')}
                        aria-label={t('images.saveToLib', 'Save to Library')}
                      >
                        {isSavedToLib ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 keep-emerald" />
                        ) : (
                          <BookmarkPlus className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteImage(item.id)}
                          className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700 cursor-pointer"
                        >
                          {t('common.confirm', 'Confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded bg-[var(--surface-secondary)] text-[var(--text-primary)] text-[10px] font-medium hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          {t('common.cancel', 'Cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        title={t('common.delete', 'Delete image')}
                        aria-label={t('common.delete', 'Delete image')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="relative max-w-4xl w-full max-h-[90vh] rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate" dir="auto">
                  {lightboxItem.title}
                </h3>
                {lightboxItem.sourceName && (
                  <p className="text-[11px] text-[var(--text-secondary)] truncate">
                    {t('images.sourceLabel', 'Source')}: <Bdi dir="ltr">{lightboxItem.sourceName}</Bdi>
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleGenerateImage(undefined, lightboxItem.prompt || lightboxItem.title, true)}
                  disabled={isGenerating}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">{t('visual.regenerate', 'Regenerate')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyImage(lightboxItem)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === lightboxItem.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedId === lightboxItem.id ? t('common.copied', 'Copied!') : t('visual.copyImage', 'Copy')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(lightboxItem)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('images.download', 'Download')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  aria-label={t('common.close', 'Close image lightbox')}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-white p-4 flex items-center justify-center overflow-auto">
              <img
                src={lightboxItem.imageUrl}
                alt={lightboxItem.title}
                className="max-h-[70vh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
