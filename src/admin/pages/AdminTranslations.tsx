/**
 * PakLingo AI - Administrative Translation Records
 * Oversight of translation pairs, vernacular conversion queries, and translation tool usage.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Languages,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowRight,
  AlertCircle,
  X,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { TranslationRecord, Pagination } from '../types';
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

interface AdminTranslationsProps {
  onSelectUserDetail?: (userId: string) => void;
}

export const AdminTranslations: React.FC<AdminTranslationsProps> = ({ onSelectUserDetail }) => {
  const { t } = useLanguage();
  const [translations, setTranslations] = useState<TranslationRecord[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 280);
  const [immediateQuery, setImmediateQuery] = useState<string | null>(null);
  const [sourceLang, setSourceLang] = useState('all');
  const [targetLang, setTargetLang] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const { nextSignal } = useAbortableRequest();

  const effectiveSearch = (immediateQuery ?? debouncedSearch).trim();

  const loadTranslations = useCallback(async (forceRefresh = false) => {
    const cacheKey = buildSearchCacheKey({
      search: effectiveSearch,
      sourceLang,
      targetLang,
      page: pagination.page,
      limit: pagination.limit,
    });
    if (!forceRefresh) {
      const cached = getCachedSearchResult<{ translations: TranslationRecord[]; pagination: Pagination }>(
        'admin-translations',
        cacheKey,
        'admin'
      );
      if (cached) {
        setTranslations(cached.translations);
        setPagination(cached.pagination);
        setIsLoading(false);
        return;
      }
    }

    const { signal, isCurrent } = nextSignal();
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getTranslations({
        search: effectiveSearch || undefined,
        sourceLang: sourceLang !== 'all' ? sourceLang : undefined,
        targetLang: targetLang !== 'all' ? targetLang : undefined,
        page: pagination.page,
        limit: pagination.limit,
        signal,
      });
      if (!isCurrent()) return;
      setTranslations(res.translations);
      setPagination(res.pagination);
      setCachedSearchResult('admin-translations', cacheKey, res, 25_000, 'admin');
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setError(err.message || t('admin.errorLoadTranslations', 'Failed to load translation records.'));
    } finally {
      if (isCurrent()) {
        setIsLoading(false);
      }
    }
  }, [effectiveSearch, sourceLang, targetLang, pagination.page, pagination.limit, nextSignal, t]);

  useEffect(() => {
    loadTranslations();
  }, [loadTranslations]);

  return (
    <div id="admin-translations-page" className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Languages className="w-6 h-6 text-[var(--accent)]" />
            <span>{t('admin.translationsHeading', 'Translation Records')}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('admin.translationsSub', 'Audit translation history, multi-dialect conversions, and character volume')}
          </p>
        </div>

        <button
          onClick={() => loadTranslations(true)}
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

      {/* Filter and Search */}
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
            placeholder={t('admin.searchTranslationsPlaceholder', 'Search text snippets, users...')}
            className="w-full ps-9 pe-14 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
          />
          <div className="absolute end-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {isLoading && translations.length > 0 && (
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
            value={sourceLang}
            onChange={(e) => {
              setSourceLang(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            aria-label={t('admin.allSourceLanguages', 'All Source Languages')}
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
          >
            <option value="all">{t('admin.allSourceLanguages', 'All Source Languages')}</option>
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.name}>
                {lang.name} ({lang.nativeName})
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            value={targetLang}
            onChange={(e) => {
              setTargetLang(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            aria-label={t('admin.allTargetLanguages', 'All Target Languages')}
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
          >
            <option value="all">{t('admin.allTargetLanguages', 'All Target Languages')}</option>
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.name}>
                {lang.name} ({lang.nativeName})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Translations Table */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)]/50 text-[var(--text-secondary)]">
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colSourceTarget', 'Language Pair')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colUser', 'User')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colToolOrigin', 'Tool Origin')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colSourceSnippet', 'Source Snippet')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colTranslatedSnippet', 'Translated Snippet')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colLength', 'Length')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colDate', 'Time')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {translations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[var(--text-secondary)]">
                    {isLoading
                      ? t('admin.loadingTranslations', 'Loading translation records...')
                      : t('admin.noTranslationsFound', 'No translations found.')}
                  </td>
                </tr>
              ) : (
                translations.map((tr) => (
                  <tr key={tr.id} className="hover:bg-[var(--surface-secondary)]/40 transition-colors">
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] font-bold text-xs text-[var(--text-primary)]">
                        <Bdi dir="ltr">{tr.sourceLang}</Bdi>
                        <ArrowRight className="w-3 h-3 text-[var(--accent)] rtl:rotate-180" />
                        <Bdi dir="ltr">{tr.targetLang}</Bdi>
                      </div>
                    </td>

                    <td className="py-3 px-3.5">
                      {onSelectUserDetail ? (
                        <button
                          onClick={() => onSelectUserDetail(tr.userId)}
                          className="text-start hover:underline cursor-pointer"
                        >
                          <div dir="auto" className="font-semibold text-[var(--text-primary)]">{tr.userName}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            <Bdi dir="ltr">{tr.userEmail}</Bdi>
                          </div>
                        </button>
                      ) : (
                        <div>
                          <div dir="auto" className="font-semibold text-[var(--text-primary)]">{tr.userName}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            <Bdi dir="ltr">{tr.userEmail}</Bdi>
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3.5">
                      <span className="px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] text-[var(--text-secondary)]">
                        <Bdi dir="ltr">{tr.tool}</Bdi>
                      </span>
                    </td>

                    <td dir="auto" className="py-3 px-3.5 max-w-xs truncate text-[var(--text-secondary)]" title={tr.sourceTextSnippet}>
                      "{tr.sourceTextSnippet}"
                    </td>

                    <td dir="auto" className="py-3 px-3.5 max-w-xs truncate font-medium text-[var(--text-primary)]" title={tr.translatedSnippet}>
                      "{tr.translatedSnippet}"
                    </td>

                    <td className="py-3 px-3.5 text-[var(--text-secondary)] font-mono whitespace-nowrap">
                      <Bdi dir="ltr">{tr.charCount}</Bdi> {t('admin.charsUnit', 'chars')}
                    </td>

                    <td className="py-3 px-3.5 text-[var(--text-secondary)] whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <Bdi dir="ltr">{new Date(tr.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</Bdi>
                      </div>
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
              count: translations.length,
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
    </div>
  );
};
