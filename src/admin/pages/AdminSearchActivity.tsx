/**
 * PakLingo AI - Administrative Global Search & Activity Audit Log
 * Global multi-entity search, live activity stream, and immutable administrator audit trail.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Activity,
  Users,
  MessageSquare,
  Languages,
  FileText,
  RefreshCw,
  AlertCircle,
  X,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { AdminAuditLog, AppUserRecord, ConversationRecord, TranslationRecord, DocumentRecord } from '../types';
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

interface AdminSearchActivityProps {
  initialQuery?: string;
  onSelectUserDetail?: (userId: string) => void;
  onSelectConversation?: (convId: string) => void;
}

export const AdminSearchActivity: React.FC<AdminSearchActivityProps> = ({
  initialQuery = '',
  onSelectUserDetail,
  onSelectConversation,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'search' | 'audit'>('search');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const debouncedQuery = useDebouncedValue(searchQuery, 280);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<{
    query: string;
    users: AppUserRecord[];
    conversations: ConversationRecord[];
    translations: TranslationRecord[];
    documents: DocumentRecord[];
    activities: any[];
    totalMatches: number;
  } | null>(null);

  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { nextSignal, abortCurrent } = useAbortableRequest();

  const handleRunSearch = useCallback(async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) {
      abortCurrent();
      setSearchResults(null);
      setIsSearching(false);
      return;
    }

    const cacheKey = buildSearchCacheKey(trimmed);
    const cached = getCachedSearchResult<typeof searchResults>('admin-global-search', cacheKey, 'admin');
    if (cached) {
      setSearchResults(cached);
      setIsSearching(false);
      return;
    }

    const { signal, isCurrent } = nextSignal();
    setIsSearching(true);
    setError(null);
    try {
      const res = await AdminAPI.globalSearch(trimmed, signal);
      if (!isCurrent()) return;
      setSearchResults(res);
      setCachedSearchResult('admin-global-search', cacheKey, res, 30_000, 'admin');
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setError(err.message || t('admin.errorSearchFailed', 'Search execution failed.'));
    } finally {
      if (isCurrent()) {
        setIsSearching(false);
      }
    }
  }, [abortCurrent, nextSignal, t]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleRunSearch(searchQuery);
  };

  const loadAuditLogs = async () => {
    setIsLoadingAudit(true);
    try {
      const logs = await AdminAPI.getAuditLogs(60);
      setAuditLogs(logs);
    } catch (err: any) {
      setError(err.message || t('admin.errorLoadAudit', 'Failed to load audit trail.'));
    } finally {
      setIsLoadingAudit(false);
    }
  };

  useEffect(() => {
    if (initialQuery) {
      setSearchQuery(initialQuery);
      handleRunSearch(initialQuery);
    }
  }, [initialQuery, handleRunSearch]);

  useEffect(() => {
    if (activeTab === 'search' && debouncedQuery.trim()) {
      handleRunSearch(debouncedQuery);
    }
  }, [debouncedQuery, activeTab, handleRunSearch]);

  useEffect(() => {
    if (activeTab === 'audit') {
      loadAuditLogs();
    }
  }, [activeTab]);

  return (
    <div id="admin-search-activity-page" className="space-y-6">
      {/* Page Title & Mode Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Activity className="w-6 h-6 text-[var(--accent)]" />
            <span>{t('admin.searchLogsHeading', 'Search & Audit Activity')}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('admin.searchLogsSub', 'Deep multi-entity administrative search, telemetry records, and security audit trail')}
          </p>
        </div>

        {/* Tab Toggle Buttons */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
          <button
            onClick={() => setActiveTab('search')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'search'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t('admin.globalSearchTab', 'Global Search')}
          </button>
          <button
            onClick={() => setActiveTab('audit')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t('admin.auditTrailTab', 'Admin Audit Trail')}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error}</span>
        </div>
      )}

      {/* Mode 1: Global Administrative Search */}
      {activeTab === 'search' && (
        <div className="space-y-6">
          <form onSubmit={handleFormSubmit} className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
            <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
              {t('admin.crossEntitySearch', 'Cross-Entity Search')}
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute start-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
                <input
                  type="text"
                  dir="auto"
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (!val.trim()) {
                      abortCurrent();
                      setSearchResults(null);
                    }
                  }}
                  placeholder={t('admin.crossEntityPlaceholder', 'Enter user name, email, keyword, NADRA, crop, FIR, medical term...')}
                  className="w-full ps-10 pe-16 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <div className="absolute end-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {isSearching && (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                  )}
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        abortCurrent();
                        setSearchQuery('');
                        setSearchResults(null);
                        setError(null);
                      }}
                      aria-label={t('common.clearSearch', 'Clear search')}
                      className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              <button
                type="submit"
                disabled={!searchQuery.trim()}
                className="px-5 py-2.5 rounded-xl font-semibold text-xs bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] hover:opacity-95 transition-all cursor-pointer shadow-xs disabled:opacity-50 shrink-0"
              >
                {isSearching ? t('admin.searching', 'Searching...') : t('admin.executeSearch', 'Execute Search')}
              </button>
            </div>
            <div className="flex flex-wrap gap-2 mt-3 text-[11px] text-[var(--text-secondary)]">
              <span>{t('admin.quickTestsLabel', 'Quick tests')}:</span>
              <button
                type="button"
                onClick={() => { setSearchQuery('NADRA'); handleRunSearch('NADRA'); }}
                className="hover:text-[var(--accent)] underline cursor-pointer"
              >
                <Bdi dir="ltr">NADRA</Bdi>
              </button>
              <button
                type="button"
                onClick={() => { setSearchQuery('wheat'); handleRunSearch('wheat'); }}
                className="hover:text-[var(--accent)] underline cursor-pointer"
              >
                {t('farmer.wheat', 'wheat')}
              </button>
              <button
                type="button"
                onClick={() => { setSearchQuery('Urdu'); handleRunSearch('Urdu'); }}
                className="hover:text-[var(--accent)] underline cursor-pointer"
              >
                {t('teacher.urdu', 'Urdu')}
              </button>
            </div>
          </form>

          {/* Search Results Display */}
          {searchResults && (
            <div className="space-y-5">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] font-medium">
                <span>
                  {t('admin.foundMatchesFor', 'Found {count} matches for "{query}"', {
                    count: searchResults.totalMatches,
                    query: searchResults.query,
                  })}
                </span>
                {isSearching && (
                  <span className="inline-flex items-center gap-1.5 text-[var(--accent)]">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('admin.searching', 'Updating...')}</span>
                  </span>
                )}
              </div>

              {/* Matching Users */}
              {searchResults.users.length > 0 && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[var(--border)] text-xs font-bold text-[var(--text-primary)]">
                    <Users className="w-4 h-4 text-[var(--accent)]" />
                    <span>
                      {t('admin.matchingUsers', 'Matching Users')} (<Bdi dir="ltr">{searchResults.users.length}</Bdi>)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {searchResults.users.map((u) => (
                      <div
                        key={u.id}
                        onClick={() => onSelectUserDetail && onSelectUserDetail(u.id)}
                        className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] hover:border-[var(--accent)] transition-colors cursor-pointer text-xs space-y-1"
                      >
                        <div dir="auto" className="font-bold text-[var(--text-primary)]">{u.name}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          <Bdi dir="ltr">{u.email}</Bdi>
                        </div>
                        <div className="text-[10px] text-[var(--text-secondary)] font-mono">
                          ID: <Bdi dir="ltr">{u.id}</Bdi>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Matching Conversations */}
              {searchResults.conversations.length > 0 && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[var(--border)] text-xs font-bold text-[var(--text-primary)]">
                    <MessageSquare className="w-4 h-4 text-[var(--accent)]" />
                    <span>
                      {t('admin.matchingConversations', 'Matching Conversations')} (<Bdi dir="ltr">{searchResults.conversations.length}</Bdi>)
                    </span>
                  </div>
                  <div className="space-y-2">
                    {searchResults.conversations.map((c) => (
                      <div
                        key={c.id}
                        onClick={() => onSelectConversation && onSelectConversation(c.id)}
                        className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] hover:border-[var(--accent)] transition-colors cursor-pointer text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div dir="auto" className="font-semibold text-[var(--text-primary)]">{c.title}</div>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] shrink-0">
                            {c.category}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] mt-1">
                          <span dir="auto">{c.userName}</span> • <Bdi dir="ltr">{c.messageCount}</Bdi> {t('admin.msgsUnit', 'msgs')} •{' '}
                          {t('admin.colLanguage', 'Language')}: <Bdi dir="ltr">{c.language.toUpperCase()}</Bdi>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Matching Translations */}
              {searchResults.translations.length > 0 && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[var(--border)] text-xs font-bold text-[var(--text-primary)]">
                    <Languages className="w-4 h-4 text-[var(--accent)]" />
                    <span>
                      {t('admin.matchingTranslations', 'Matching Translations')} (<Bdi dir="ltr">{searchResults.translations.length}</Bdi>)
                    </span>
                  </div>
                  <div className="space-y-2">
                    {searchResults.translations.map((tr) => (
                      <div key={tr.id} className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                          <span className="font-semibold uppercase text-[var(--text-primary)]">
                            <Bdi dir="ltr">{tr.sourceLang} → {tr.targetLang}</Bdi>
                          </span>
                          <span dir="auto">{tr.userName}</span>
                        </div>
                        <p dir="auto" className="italic text-[var(--text-secondary)]">"{tr.sourceTextSnippet}"</p>
                        <p dir="auto" className="font-medium text-[var(--text-primary)]">"{tr.translatedSnippet}"</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Matching Documents */}
              {searchResults.documents.length > 0 && (
                <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[var(--border)] text-xs font-bold text-[var(--text-primary)]">
                    <FileText className="w-4 h-4 text-[var(--accent)]" />
                    <span>
                      {t('admin.matchingDocuments', 'Matching Document Records')} (<Bdi dir="ltr">{searchResults.documents.length}</Bdi>)
                    </span>
                  </div>
                  <div className="space-y-2">
                    {searchResults.documents.map((doc) => (
                      <div key={doc.id} className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--text-primary)]">
                            <Bdi dir="ltr">{doc.fileName}</Bdi>
                          </span>
                          <span className="text-[10px] text-[var(--text-secondary)]">{doc.processingStatus}</span>
                        </div>
                        <p dir="auto" className="text-[var(--text-secondary)]">{doc.summary}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {searchResults.totalMatches === 0 && (
                <div className="p-8 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-center text-xs text-[var(--text-secondary)]">
                  {t('admin.noSearchMatches', 'No matching records found for your query. Try different keywords.')}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Admin Audit Trail */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t('admin.securityAuditTitle', 'Security Audit Trail')}
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t('admin.securityAuditSub', 'Immutable record of administrative actions, policy adjustments, and data exports')}
              </p>
            </div>
            <button
              onClick={loadAuditLogs}
              disabled={isLoadingAudit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold hover:opacity-95 transition-all cursor-pointer shadow-xs disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAudit ? 'animate-spin' : ''}`} />
              <span>{t('admin.refresh', 'Refresh')}</span>
            </button>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)]/50 text-[var(--text-secondary)]">
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colDate', 'Timestamp')}</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colAdminOfficer', 'Admin Officer')}</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colActionType', 'Action Type')}</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colTarget', 'Target')}</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colDetails', 'Details')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[var(--text-secondary)]">
                        {isLoadingAudit
                          ? t('admin.loadingAudit', 'Loading audit trail...')
                          : t('admin.noAuditEntries', 'No audit log entries recorded.')}
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[var(--surface-secondary)]/30 transition-colors">
                        <td className="py-2.5 px-3.5 text-[var(--text-secondary)] whitespace-nowrap">
                          <Bdi dir="ltr">
                            {new Date(log.timestamp).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </Bdi>
                        </td>
                        <td className="py-2.5 px-3.5 font-semibold text-[var(--text-primary)] font-mono">
                          <Bdi dir="ltr">{log.adminEmail}</Bdi>
                        </td>
                        <td className="py-2.5 px-3.5">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--accent)]">
                            <Bdi dir="ltr">{log.action}</Bdi>
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 text-[var(--text-secondary)]">
                          <Bdi dir="ltr">
                            {log.targetType} {log.targetId ? `(${log.targetId})` : ''}
                          </Bdi>
                        </td>
                        <td dir="auto" className="py-2.5 px-3.5 text-[var(--text-primary)] max-w-sm truncate" title={log.details}>
                          {log.details}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
