/**
 * PakLingo AI - Administrative Conversations Viewer
 * Audit conversation transcripts, view message counts, filter by language/category, and search dialogs.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  MessageSquare,
  Search,
  RefreshCw,
  Eye,
  User,
  ChevronLeft,
  ChevronRight,
  X,
  Copy,
  Check,
  AlertCircle,
  Bot,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { ConversationRecord, Pagination } from '../types';
import { SUPPORTED_LANGUAGES } from '../../data/languages';
import { useLanguage } from '../../context/LanguageContext';
import { Bdi } from '../../utils/bidi';
import {
  useDebouncedValue,
  useAbortableRequest,
  isAbortError,
  getCachedSearchResult,
  setCachedSearchResult,
  buildSearchCacheKey,
} from '../../utils/useOptimizedSearch';

interface AdminConversationsProps {
  onSelectUserDetail?: (userId: string) => void;
}

export const AdminConversations: React.FC<AdminConversationsProps> = ({ onSelectUserDetail }) => {
  const { t } = useLanguage();
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 12, total: 0, totalPages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 280);
  const [immediateQuery, setImmediateQuery] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [selectedConv, setSelectedConv] = useState<ConversationRecord | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { nextSignal } = useAbortableRequest();

  const effectiveSearch = (immediateQuery ?? debouncedSearch).trim();

  const loadConversations = useCallback(async (forceRefresh = false) => {
    const cacheKey = buildSearchCacheKey({
      search: effectiveSearch,
      category: categoryFilter,
      language: languageFilter,
      page: pagination.page,
      limit: pagination.limit,
    });
    if (!forceRefresh) {
      const cached = getCachedSearchResult<{ conversations: ConversationRecord[]; pagination: Pagination }>(
        'admin-conversations',
        cacheKey,
        'admin'
      );
      if (cached) {
        setConversations(cached.conversations);
        setPagination(cached.pagination);
        setIsLoading(false);
        return;
      }
    }

    const { signal, isCurrent } = nextSignal();
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getConversations({
        search: effectiveSearch || undefined,
        category: categoryFilter,
        language: languageFilter,
        page: pagination.page,
        limit: pagination.limit,
        signal,
      });
      if (!isCurrent()) return;
      setConversations(res.conversations);
      setPagination(res.pagination);
      setCachedSearchResult('admin-conversations', cacheKey, res, 25_000, 'admin');
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setError(err.message || t('admin.errorLoadConversations', 'Failed to load conversations.'));
    } finally {
      if (isCurrent()) {
        setIsLoading(false);
      }
    }
  }, [effectiveSearch, categoryFilter, languageFilter, pagination.page, pagination.limit, nextSignal, t]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const handleCopyTranscript = () => {
    if (!selectedConv) return;
    const text = selectedConv.messages
      .map((m) => `[${m.sender.toUpperCase()} - ${new Date(m.timestamp).toLocaleTimeString()}]:\n${m.text}\n`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  return (
    <div id="admin-conversations-page" className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-[var(--accent)]" />
            <span>{t('admin.conversationsHeading', 'Conversation Records')}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('admin.conversationsSub', 'Admin oversight of citizen inquiries, civic guidance, and assistant dialogs')}
          </p>
        </div>

        <button
          onClick={() => loadConversations(true)}
          disabled={isLoading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold hover:opacity-95 transition-all cursor-pointer shadow-xs disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{t('admin.refresh', 'Refresh')}</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={search}
            onChange={(e) => {
              setImmediateQuery(null);
              setSearch(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setImmediateQuery(search);
                setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
              }
            }}
            placeholder={t('admin.searchConversationsPlaceholder', 'Search transcript, title, user...')}
            className="w-full ps-9 pe-14 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
          />
          <div className="absolute end-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {isLoading && conversations.length > 0 && (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
            )}
            {search && (
              <button
                type="button"
                onClick={() => {
                  setImmediateQuery('');
                  setSearch('');
                  setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
                }}
                aria-label={t('common.clearSearch', 'Clear search')}
                className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div>
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            aria-label={t('admin.colModule', 'Category')}
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
          >
            <option value="all">{t('admin.allCategories', 'All Service Categories')}</option>
            <option value="Civic Services">{t('nav.government', 'Government')}</option>
            <option value="Agriculture">{t('nav.farmer', 'Farmer')}</option>
            <option value="Legal Guidance">{t('nav.legal', 'Legal')}</option>
            <option value="Education">{t('nav.teacher', 'AI Teacher')}</option>
            <option value="Medical Assistance">{t('nav.medical', 'Medical')}</option>
            <option value="General Query">{t('nav.assistant', 'AI Assistant')}</option>
          </select>
        </div>

        <div>
          <select
            value={languageFilter}
            onChange={(e) => {
              setLanguageFilter(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            aria-label={t('admin.colLanguage', 'Language')}
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
          >
            <option value="all">{t('admin.allLanguages', 'All Languages')}</option>
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.name} ({lang.nativeName})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Conversations Grid & Table */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)]/50 text-[var(--text-secondary)]">
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colTitle', 'Title')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colUser', 'User')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colModule', 'Category')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colLanguage', 'Language')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colMessages', 'Messages')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colDate', 'Timestamp')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider text-end">{t('admin.viewTranscript', 'View Transcript')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {conversations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[var(--text-secondary)]">
                    {isLoading
                      ? t('admin.loadingConversations', 'Loading conversation records...')
                      : t('admin.noConversationsMatch', 'No conversations match the selected filters.')}
                  </td>
                </tr>
              ) : (
                conversations.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--surface-secondary)]/40 transition-colors">
                    <td className="py-3 px-3.5">
                      <div dir="auto" className="font-semibold text-[var(--text-primary)] max-w-xs truncate" title={c.title}>
                        {c.title}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--text-secondary)]">
                        ID: <Bdi dir="ltr">{c.id}</Bdi>
                      </div>
                    </td>

                    <td className="py-3 px-3.5">
                      {onSelectUserDetail ? (
                        <button
                          onClick={() => onSelectUserDetail(c.userId)}
                          className="text-start hover:underline cursor-pointer"
                        >
                          <div dir="auto" className="font-semibold text-[var(--text-primary)]">{c.userName}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            <Bdi dir="ltr">{c.userEmail}</Bdi>
                          </div>
                        </button>
                      ) : (
                        <div>
                          <div dir="auto" className="font-semibold text-[var(--text-primary)]">{c.userName}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            <Bdi dir="ltr">{c.userEmail}</Bdi>
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3.5">
                      <span dir="auto" className="px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] text-[var(--text-primary)] font-medium">
                        {c.category}
                      </span>
                    </td>

                    <td className="py-3 px-3.5">
                      <span className="font-semibold text-[var(--text-primary)] uppercase">
                        <Bdi dir="ltr">{c.language}</Bdi>
                      </span>
                    </td>

                    <td className="py-3 px-3.5">
                      <span className="font-mono text-xs text-[var(--text-primary)]">
                        <Bdi dir="ltr">{c.messageCount}</Bdi> {t('admin.msgsUnit', 'msgs')}
                      </span>
                    </td>

                    <td className="py-3 px-3.5 text-[var(--text-secondary)] whitespace-nowrap">
                      <Bdi dir="ltr">
                        {new Date(c.updatedAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Bdi>
                    </td>

                    <td className="py-3 px-3.5 text-end whitespace-nowrap">
                      <button
                        onClick={() => setSelectedConv(c)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-secondary)]/80 text-[var(--text-primary)] border border-[var(--border)] transition-colors cursor-pointer text-xs font-semibold"
                      >
                        <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />
                        <span>{t('admin.inspectBtn', 'Inspect')}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="p-4 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <div>
            {t('admin.showingCountOfTotal', 'Showing {count} of {total} items', {
              count: conversations.length,
              total: pagination.total,
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setPagination((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
              disabled={pagination.page <= 1 || isLoading}
              aria-label={t('admin.previousPage', 'Previous')}
              className="p-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
            </button>
            <span className="font-medium px-2 text-[var(--text-primary)]">
              {t('admin.pageOf', 'Page {page} of {total}', {
                page: pagination.page,
                total: pagination.totalPages,
              })}
            </span>
            <button
              onClick={() => setPagination((prev) => ({ ...prev, page: Math.min(prev.totalPages, prev.page + 1) }))}
              disabled={pagination.page >= pagination.totalPages || isLoading}
              aria-label={t('admin.nextPage', 'Next')}
              className="p-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </button>
          </div>
        </div>
      </div>

      {/* Full Conversation Transcript Modal */}
      {selectedConv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-3xl max-h-[85vh] bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-secondary)]/50">
              <div className="min-w-0 pe-4">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[10px] uppercase font-bold text-[var(--accent)]">
                    {selectedConv.category}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)] uppercase font-mono">
                    {t('admin.colLanguage', 'Language')}: <Bdi dir="ltr">{selectedConv.language}</Bdi>
                  </span>
                </div>
                <h2 dir="auto" className="text-base font-bold text-[var(--text-primary)] truncate mt-1">
                  {selectedConv.title}
                </h2>
                <div className="text-xs text-[var(--text-secondary)]">
                  {t('admin.colUser', 'User')}:{' '}
                  <span dir="auto" className="font-semibold text-[var(--text-primary)]">{selectedConv.userName}</span>{' '}
                  (<Bdi dir="ltr">{selectedConv.userEmail}</Bdi>)
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={handleCopyTranscript}
                  className="p-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] text-xs text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer transition-colors"
                  title={t('common.copy', 'Copy')}
                >
                  {copiedId ? <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span className="hidden sm:inline">
                    {copiedId ? t('common.copied', 'Copied') : t('common.copy', 'Copy')}
                  </span>
                </button>

                <button
                  onClick={() => setSelectedConv(null)}
                  aria-label={t('common.close', 'Close')}
                  className="p-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-400 text-[var(--text-secondary)] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Transcript Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {selectedConv.messages.map((msg, i) => {
                const isUser = msg.sender === 'user';
                return (
                  <div
                    key={i}
                    className={`flex items-start gap-3 ${isUser ? 'flex-row' : 'flex-row-reverse'}`}
                  >
                    <div
                      className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ${
                        isUser
                          ? 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)]'
                          : 'bg-[var(--accent)]/10 border-[var(--accent)]/30 text-[var(--accent)]'
                      }`}
                    >
                      {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                    </div>

                    <div
                      className={`max-w-[80%] rounded-2xl p-4 text-xs space-y-1.5 ${
                        isUser
                          ? 'bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)]'
                          : 'bg-[var(--surface)] border border-[var(--accent)]/40 text-[var(--text-primary)] shadow-sm'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4 text-[10px] text-[var(--text-secondary)] pb-1 border-b border-[var(--border)]/50">
                        <span dir="auto" className="font-bold uppercase tracking-wider">
                          {isUser ? selectedConv.userName : t('nav.assistant', 'PakLingo Assistant')}
                        </span>
                        <Bdi dir="ltr">
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Bdi>
                      </div>
                      <p dir="auto" className="whitespace-pre-wrap leading-relaxed text-sm">{msg.text}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div className="p-3 border-t border-[var(--border)] bg-[var(--surface-secondary)]/30 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <div>
                {t('admin.colMessages', 'Messages')}:{' '}
                <span className="font-semibold text-[var(--text-primary)]">
                  <Bdi dir="ltr">{selectedConv.messages.length}</Bdi>
                </span>
              </div>
              <button
                onClick={() => setSelectedConv(null)}
                className="px-4 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
              >
                {t('common.close', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
