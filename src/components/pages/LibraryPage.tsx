import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Library,
  Search,
  Upload,
  FileText,
  Image as ImageIcon,
  Bookmark,
  BookOpen,
  MessageSquare,
  GraduationCap,
  Trash2,
  Pencil,
  Check,
  X,
  Download,
  Eye,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { PageId } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  workspaceService,
  WorkspaceLibraryItem,
  WorkspaceImageItem,
  WorkspaceNote,
  WorkspaceStudyPlan,
  FacultyResource,
} from '../../lib/workspaceService';
import {
  loadLocalChatConversations,
  deleteLocalChatConversation,
  renameLocalChatConversation,
  saveAssetToFirestore,
  getSavedAssetsFromFirestore,
  deleteSavedAssetFromFirestore,
} from '../../lib/firestoreService';
import { extractImageUrlFromSavedAsset } from '../../lib/diagramStorageService';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { Bdi } from '../../utils/bidi';
import { useDebouncedValue } from '../../utils/useOptimizedSearch';

interface LibraryPageProps {
  onOpenConversation?: (conversationId: string) => void;
  onSelectPage?: (page: PageId) => void;
  onWorkspaceMutated?: () => void;
}

type LibraryFilterTab =
  | 'all'
  | 'documents'
  | 'images'
  | 'responses'
  | 'notes'
  | 'conversations'
  | 'materials';

interface UnifiedLibraryEntry {
  key: string;
  id: string;
  sourceKind: 'libraryItem' | 'image' | 'note' | 'conversation' | 'studyPlan' | 'facultyResource';
  filterBucket: Exclude<LibraryFilterTab, 'all'>;
  title: string;
  subtitle: string;
  content?: string;
  dataUrl?: string;
  mimeType?: string;
  language?: string;
  updatedAt: string;
  canRename: boolean;
  canDelete: boolean;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({
  onOpenConversation,
  onWorkspaceMutated,
}) => {
  const { user } = useAuth();
  const { isRTL, t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [entries, setEntries] = useState<UnifiedLibraryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [immediateSearch, setImmediateSearch] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search, 250);
  const [activeTab, setActiveTab] = useState<LibraryFilterTab>('all');

  const [viewingEntry, setViewingEntry] = useState<UnifiedLibraryEntry | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const loadLibrary = useCallback(async () => {
    setIsLoading(true);
    try {
      const state = await workspaceService.getWorkspaceState(user?.id);
      const localChats = loadLocalChatConversations(user?.id);

      const list: UnifiedLibraryEntry[] = [];

      // 1. Uploaded Documents, PDFs, Saved Images, Saved AI Responses (workspace + Firestore)
      const seenLibIds = new Set<string>();
      const mergedLibItems: WorkspaceLibraryItem[] = [...((state.libraryItems || []) as WorkspaceLibraryItem[])];
      mergedLibItems.forEach((it) => seenLibIds.add(it.id));
      if (user?.id) {
        try {
          const remoteAssets = await getSavedAssetsFromFirestore(user.id);
          for (const asset of remoteAssets) {
            if (asset.content && asset.content.includes('"__paklingoDiagram":true')) {
              continue;
            }
            if (!seenLibIds.has(asset.id)) {
              seenLibIds.add(asset.id);
              mergedLibItems.push({
                id: asset.id,
                title: asset.title,
                itemType: asset.itemType as WorkspaceLibraryItem['itemType'],
                subject: asset.subject,
                language: asset.language,
                content: asset.content,
                dataUrl: extractImageUrlFromSavedAsset(asset),
                mimeType: asset.mimeType,
                size: asset.size,
                createdAt: asset.createdAt || new Date().toISOString(),
                updatedAt: asset.updatedAt || asset.createdAt || new Date().toISOString(),
              });
            }
          }
        } catch {
          // ignore remote asset read fallback
        }
      }

      for (const item of mergedLibItems) {
        let bucket: UnifiedLibraryEntry['filterBucket'] = 'documents';
        let typeLabel = t('library.typeDocument', 'Document');
        if (item.itemType === 'image') {
          bucket = 'images';
          typeLabel = t('library.typeImage', 'Saved Image');
        } else if (item.itemType === 'ai-response') {
          bucket = 'responses';
          typeLabel = t('library.typeResponse', 'Saved Response');
        } else if (item.itemType === 'note') {
          bucket = 'notes';
          typeLabel = t('library.typeNote', 'Note');
        } else if (item.itemType === 'learning-material') {
          bucket = 'materials';
          typeLabel = t('library.typeMaterial', 'Faculty Material');
        }

        list.push({
          key: `lib_${item.id}`,
          id: item.id,
          sourceKind: 'libraryItem',
          filterBucket: bucket,
          title: item.title,
          subtitle: item.subject ? `${typeLabel} • ${item.subject}` : typeLabel,
          content: item.content,
          dataUrl: item.dataUrl,
          mimeType: item.mimeType,
          language: item.language,
          updatedAt: item.updatedAt || item.createdAt,
          canRename: true,
          canDelete: true,
        });
      }

      // 2. Saved Workspace Images (deduped by dataUrl/imageUrl if already in libraryItems)
      const existingDataUrls = new Set(
        list.map((e) => e.dataUrl).filter(Boolean) as string[]
      );
      for (const img of (state.images || []) as WorkspaceImageItem[]) {
        if (existingDataUrls.has(img.imageUrl)) continue;
        list.push({
          key: `img_${img.id}`,
          id: img.id,
          sourceKind: 'image',
          filterBucket: 'images',
          title: img.title || img.prompt,
          subtitle: img.sourceName
            ? `${t('library.typeImage', 'Image')} • ${img.sourceName}`
            : t('library.typeImage', 'Saved Image'),
          content: img.prompt,
          dataUrl: img.imageUrl,
          mimeType: 'image/png',
          updatedAt: img.createdAt,
          canRename: false,
          canDelete: true,
        });
      }

      // 3. Study Notes
      for (const note of (state.notes || []) as WorkspaceNote[]) {
        list.push({
          key: `note_${note.id}`,
          id: note.id,
          sourceKind: 'note',
          filterBucket: 'notes',
          title: note.title,
          subtitle: note.subject
            ? `${t('library.typeNote', 'Note')} • ${note.subject}`
            : t('library.typeNote', 'Note'),
          content: note.content,
          language: note.language,
          updatedAt: note.updatedAt || note.createdAt,
          canRename: false,
          canDelete: true,
        });
      }

      // 4. Conversations (merged server + local)
      const convMap = new Map<string, { id: string; title: string; subtitle: string; content: string; language?: string; updatedAt: string }>();
      for (const conv of localChats) {
        const lastBot = [...(conv.messages || [])].reverse().find((m) => m.sender === 'assistant');
        const transcript = (conv.messages || [])
          .filter((m) => m.id !== 'welcome' && !m.id.startsWith('welcome_'))
          .map((m) => `**${m.sender === 'user' ? 'User' : 'PakLingo AI'}:**\n${m.text}`)
          .join('\n\n---\n\n');
        convMap.set(conv.id, {
          id: conv.id,
          title: conv.title || t('library.typeConversation', 'Conversation'),
          subtitle: conv.subtitle || lastBot?.text?.slice(0, 90) || t('history.savedConversation', 'Saved Conversation'),
          content: transcript,
          language: conv.language,
          updatedAt: conv.updatedAt || conv.createdAt,
        });
      }
      for (const conv of state.conversations || []) {
        if (convMap.has(conv.id)) continue;
        const transcript = Array.isArray(conv.messages)
          ? conv.messages
              .filter((m: any) => m.id !== 'welcome' && !String(m.id || '').startsWith('welcome_'))
              .map((m: any) => `**${m.sender === 'user' ? 'User' : 'PakLingo AI'}:**\n${m.text}`)
              .join('\n\n---\n\n')
          : conv.resultText || '';
        convMap.set(conv.id, {
          id: conv.id,
          title: conv.title || t('library.typeConversation', 'Conversation'),
          subtitle: conv.subtitle || t('history.savedConversation', 'Saved Conversation'),
          content: transcript,
          language: conv.language,
          updatedAt: conv.updatedAt || conv.createdAt,
        });
      }
      for (const conv of convMap.values()) {
        list.push({
          key: `conv_${conv.id}`,
          id: conv.id,
          sourceKind: 'conversation',
          filterBucket: 'conversations',
          title: conv.title,
          subtitle: `${t('library.typeConversation', 'Conversation')} • ${conv.subtitle}`,
          content: conv.content,
          language: conv.language,
          updatedAt: conv.updatedAt,
          canRename: true,
          canDelete: true,
        });
      }

      // 5. Learning Materials (Study Plans & Faculty Resources)
      for (const plan of (state.studyPlans || []) as WorkspaceStudyPlan[]) {
        const taskList = (plan.tasks || [])
          .map((tk) => `- [${tk.done ? 'x' : ' '}] ${tk.text}`)
          .join('\n');
        list.push({
          key: `plan_${plan.id}`,
          id: plan.id,
          sourceKind: 'studyPlan',
          filterBucket: 'materials',
          title: plan.title,
          subtitle: `${t('library.typeStudyPlan', 'Study Plan')} • ${plan.subject} (${plan.grade})`,
          content: taskList,
          updatedAt: plan.updatedAt || plan.createdAt,
          canRename: false,
          canDelete: true,
        });
      }

      for (const resItem of (state.facultyResources || []) as FacultyResource[]) {
        list.push({
          key: `fac_${resItem.id}`,
          id: resItem.id,
          sourceKind: 'facultyResource',
          filterBucket: 'materials',
          title: resItem.title,
          subtitle: `${t('library.typeMaterial', 'Faculty Material')} • ${resItem.subject} (${resItem.grade})`,
          content: resItem.content,
          language: resItem.language,
          updatedAt: resItem.createdAt,
          canRename: false,
          canDelete: user?.role === 'faculty' || user?.role === 'admin',
        });
      }

      list.sort(
        (a, b) => (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0)
      );
      setEntries(list);
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Unable to load Library items.'));
    } finally {
      setIsLoading(false);
    }
  }, [user?.id, user?.role, t]);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    if (file.size > 10 * 1024 * 1024) {
      setError(t('library.sizeLimit', 'File exceeds the 10 MB upload limit.'));
      return;
    }

    const isImage = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isText =
      file.type.startsWith('text/') || /\.(txt|md|csv|json|log)$/i.test(file.name);

    if (!isImage && !isPdf && !isText) {
      setError(t('library.unsupportedFormat', 'Supported formats: JPG, PNG, WebP, GIF, PDF, TXT, MD, CSV.'));
      return;
    }

    setIsUploading(true);
    try {
      if (isText) {
        const textContent = await file.text();
        const saved = await workspaceService.saveLibraryItem(
          {
            title: file.name,
            itemType: 'document',
            mimeType: file.type || 'text/plain',
            size: file.size,
            content: textContent,
          },
          user?.id
        );
        if (user?.id && saved?.id) {
          saveAssetToFirestore(user.id, {
            id: saved.id,
            title: file.name,
            itemType: 'document',
            mimeType: file.type || 'text/plain',
            size: file.size,
            content: textContent,
          }).catch(() => {});
        }
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const saved = await workspaceService.saveLibraryItem(
          {
            title: file.name,
            itemType: isImage ? 'image' : 'pdf',
            mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
            size: file.size,
            dataUrl,
          },
          user?.id
        );
        if (user?.id && saved?.id) {
          saveAssetToFirestore(user.id, {
            id: saved.id,
            title: file.name,
            itemType: isImage ? 'image' : 'pdf',
            mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
            size: file.size,
          }).catch(() => {});
        }
      }
      await loadLibrary();
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Failed to upload file to Library.'));
    } finally {
      setIsUploading(false);
    }
  };

  const handleRenameSubmit = async (entry: UnifiedLibraryEntry) => {
    const trimmed = editingTitle.trim();
    setEditingKey(null);
    setEditingTitle('');
    if (!trimmed || trimmed === entry.title) return;

    try {
      if (entry.sourceKind === 'libraryItem') {
        await workspaceService.renameLibraryItem(entry.id, trimmed, user?.id);
      } else if (entry.sourceKind === 'conversation') {
        renameLocalChatConversation(entry.id, trimmed, user?.id);
        await workspaceService.renameConversation(entry.id, trimmed, user?.id);
        onWorkspaceMutated?.();
      }
      setEntries((prev) =>
        prev.map((item) => (item.key === entry.key ? { ...item, title: trimmed } : item))
      );
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Failed to rename item.'));
    }
  };

  const handleDeleteEntry = async (entry: UnifiedLibraryEntry) => {
    setConfirmDeleteKey(null);
    if (viewingEntry?.key === entry.key) setViewingEntry(null);

    setEntries((prev) => prev.filter((item) => item.key !== entry.key));
    try {
      if (entry.sourceKind === 'libraryItem') {
        await workspaceService.deleteLibraryItem(entry.id, user?.id);
        if (user?.id) {
          deleteSavedAssetFromFirestore(user.id, entry.id).catch(() => {});
        }
      } else if (entry.sourceKind === 'image') {
        await workspaceService.deleteImageItem(entry.id, user?.id);
        if (user?.id) {
          deleteSavedAssetFromFirestore(user.id, entry.id).catch(() => {});
        }
      } else if (entry.sourceKind === 'note') {
        await workspaceService.deleteNote(entry.id, user?.id);
      } else if (entry.sourceKind === 'conversation') {
        deleteLocalChatConversation(entry.id, user?.id);
        await workspaceService.deleteConversation(entry.id, user?.id);
        onWorkspaceMutated?.();
      } else if (entry.sourceKind === 'studyPlan') {
        await workspaceService.deleteStudyPlan(entry.id, user?.id);
      } else if (entry.sourceKind === 'facultyResource') {
        await workspaceService.deleteFacultyResource(entry.id);
      }
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Failed to delete item.'));
      loadLibrary();
    }
  };

  const handleDownloadEntry = (entry: UnifiedLibraryEntry) => {
    const safeName = (entry.title || 'paklingo-item')
      .replace(/[^a-z0-9-_.]+/gi, '_')
      .slice(0, 60);

    if (entry.dataUrl) {
      const a = document.createElement('a');
      a.href = entry.dataUrl;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    const blob = new Blob([entry.content || entry.title], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName.endsWith('.txt') || safeName.endsWith('.md') ? safeName : `${safeName}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: LibraryFilterTab; label: string }> = [
    { id: 'all', label: t('library.tabAll', 'All') },
    { id: 'documents', label: t('library.tabDocuments', 'Documents & PDFs') },
    { id: 'images', label: t('library.tabImages', 'Images') },
    { id: 'responses', label: t('library.tabResponses', 'Saved Responses') },
    { id: 'notes', label: t('library.tabNotes', 'Notes') },
    { id: 'conversations', label: t('library.tabConversations', 'Conversations') },
    { id: 'materials', label: t('library.tabMaterials', 'Learning Materials') },
  ];

  const filteredEntries = useMemo(() => {
    const q = (immediateSearch ?? (search.trim() ? debouncedSearch : '')).trim().toLowerCase();
    return entries.filter((entry) => {
      if (activeTab !== 'all' && entry.filterBucket !== activeTab) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        (entry.content || '').toLowerCase().includes(q)
      );
    });
  }, [entries, activeTab, search, debouncedSearch, immediateSearch]);

  const getEntryIcon = (bucket: UnifiedLibraryEntry['filterBucket']) => {
    switch (bucket) {
      case 'images':
        return ImageIcon;
      case 'responses':
        return Bookmark;
      case 'notes':
        return BookOpen;
      case 'conversations':
        return MessageSquare;
      case 'materials':
        return GraduationCap;
      default:
        return FileText;
    }
  };

  return (
    <div className="space-y-5" dir={isRTL ? 'rtl' : 'ltr'}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.gif,application/pdf,text/plain,image/*"
        onChange={handleUploadFile}
        className="hidden"
        aria-label={t('library.uploadDoc', 'Upload document or image to Library')}
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            {t('sidebar.library', 'Library')}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('library.subtitle', 'Your saved documents, PDFs, AI responses, study notes, and conversations.')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="px-3.5 py-2 rounded-lg bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] text-[var(--button-primary-text)] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{isUploading ? t('library.uploading', 'Uploading...') : t('library.uploadDoc', 'Upload Document')}</span>
        </button>
      </div>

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

      {/* Search & Filter Tabs */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[var(--text-secondary)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setImmediateSearch(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setImmediateSearch(search);
              }
            }}
            placeholder={t('library.searchPlaceholder', 'Search library items...')}
            aria-label={t('library.searchPlaceholder', 'Search library items')}
            className="w-full ps-9 pe-8 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-primary)] placeholder-[var(--input-placeholder)] text-start"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setImmediateSearch(null);
              }}
              aria-label={t('common.clear', 'Clear search')}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer border ${
                  active
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-border)] font-semibold'
                    : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Items List */}
      {isLoading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-16 rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)] animate-shimmer"
            />
          ))}
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="py-14 px-4 text-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]">
          <Library className="w-8 h-8 text-[var(--text-secondary)] mx-auto mb-2 opacity-70" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {search || activeTab !== 'all'
              ? t('library.emptyFiltered', 'No matching items found')
              : t('library.emptyDefault', 'Your Library is empty')}
          </p>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-md mx-auto">
            {t('library.emptyHint', 'Upload a document or PDF, save helpful AI responses from chat, or create notes and study plans to keep everything organized here.')}
          </p>
          {(search || activeTab !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setImmediateSearch(null);
                setActiveTab('all');
              }}
              className="mt-3 px-3.5 py-1.5 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              {t('common.clear', 'Clear filters')}
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          {filteredEntries.map((entry) => {
            const Icon = getEntryIcon(entry.filterBucket);
            const isEditing = editingKey === entry.key;
            const isConfirming = confirmDeleteKey === entry.key;

            return (
              <div
                key={entry.key}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--surface-secondary)]/60 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-center shrink-0 text-[var(--accent-text)]">
                    <Icon className="w-4 h-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 max-w-md">
                        <input
                          type="text"
                          dir="auto"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleRenameSubmit(entry);
                            } else if (e.key === 'Escape') {
                              setEditingKey(null);
                              setEditingTitle('');
                            }
                          }}
                          autoFocus
                          className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--accent)] bg-[var(--input-bg)] text-xs text-[var(--text-primary)] text-start"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameSubmit(entry)}
                          className="p-1 rounded bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] cursor-pointer"
                          aria-label={t('common.save', 'Save new title')}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKey(null);
                            setEditingTitle('');
                          }}
                          className="p-1 rounded border border-[var(--border)] text-[var(--text-secondary)] cursor-pointer"
                          aria-label={t('common.cancel', 'Cancel rename')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setViewingEntry(entry)}
                        className="text-start min-w-0 w-full cursor-pointer group"
                      >
                        <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-text)] truncate" dir="auto">
                          {entry.title}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5" dir="auto">
                          {entry.subtitle} •{' '}
                          <Bdi dir="ltr">
                            {entry.updatedAt
                              ? new Date(entry.updatedAt).toLocaleDateString()
                              : t('library.savedLabel', 'Saved')}
                          </Bdi>
                        </p>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewingEntry(entry)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{t('library.open', 'Open')}</span>
                  </button>

                  {entry.sourceKind === 'conversation' && onOpenConversation && (
                    <button
                      type="button"
                      onClick={() => onOpenConversation(entry.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--accent-text)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 rtl:rotate-180" />
                      <span className="hidden sm:inline">{t('library.chatBtn', 'Chat')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDownloadEntry(entry)}
                    title={t('common.download', 'Download')}
                    aria-label={t('common.download', 'Download')}
                    className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>

                  {entry.canRename && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteKey(null);
                        setEditingKey(entry.key);
                        setEditingTitle(entry.title);
                      }}
                      title={t('common.rename', 'Rename')}
                      aria-label={t('common.rename', 'Rename')}
                      className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {entry.canDelete &&
                    (isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(entry)}
                          className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700 cursor-pointer"
                        >
                          {t('common.confirm', 'Confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-2 py-1 rounded bg-[var(--surface-secondary)] text-[var(--text-primary)] text-[10px] font-medium hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          {t('common.cancel', 'Cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(entry.key)}
                        title={t('common.delete', 'Delete')}
                        aria-label={t('common.delete', 'Delete')}
                        className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Viewer Modal */}
      {viewingEntry && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setViewingEntry(null)}
        >
          <div
            className="max-w-3xl w-full max-h-[88vh] rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate" dir="auto">
                  {viewingEntry.title}
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)] truncate" dir="auto">
                  {viewingEntry.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {viewingEntry.sourceKind === 'conversation' && onOpenConversation && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = viewingEntry.id;
                      setViewingEntry(null);
                      onOpenConversation(id);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold cursor-pointer"
                  >
                    {t('library.openInChat', 'Open in Chat')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDownloadEntry(viewingEntry)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('common.download', 'Download')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingEntry(null)}
                  aria-label={t('common.close', 'Close item viewer')}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {viewingEntry.dataUrl &&
                (viewingEntry.filterBucket === 'images' ||
                  viewingEntry.mimeType?.startsWith('image/')) && (
                  <div className="flex justify-center bg-[var(--background)] p-3 rounded-lg border border-[var(--border)]">
                    <img
                      src={viewingEntry.dataUrl}
                      alt={viewingEntry.title}
                      className="max-h-[55vh] w-auto object-contain rounded"
                    />
                  </div>
                )}

              {viewingEntry.dataUrl && viewingEntry.mimeType === 'application/pdf' && (
                <iframe
                  src={viewingEntry.dataUrl}
                  title={viewingEntry.title}
                  className="w-full h-[60vh] rounded-lg border border-[var(--border)]"
                />
              )}

              {viewingEntry.content && (
                <div className="text-sm text-[var(--text-primary)]">
                  <FormattedMarkdown content={viewingEntry.content} isRTL={isRTL} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
