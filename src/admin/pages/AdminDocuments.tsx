/**
 * PakLingo AI - Administrative Document Intelligence Records
 * Audit of OCR document analyses, government forms, utility bills, and medical reports.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileCheck,
  X,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { DocumentRecord, Pagination } from '../types';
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

interface AdminDocumentsProps {
  onSelectUserDetail?: (userId: string) => void;
}

export const AdminDocuments: React.FC<AdminDocumentsProps> = ({ onSelectUserDetail }) => {
  const { t } = useLanguage();
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 280);
  const [immediateQuery, setImmediateQuery] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [featureFilter, setFeatureFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const { nextSignal } = useAbortableRequest();

  const effectiveSearch = (immediateQuery ?? debouncedSearch).trim();

  const loadDocuments = useCallback(async (forceRefresh = false) => {
    const cacheKey = buildSearchCacheKey({
      search: effectiveSearch,
      status: statusFilter,
      feature: featureFilter,
      page: pagination.page,
      limit: pagination.limit,
    });
    if (!forceRefresh) {
      const cached = getCachedSearchResult<{ documents: DocumentRecord[]; pagination: Pagination }>(
        'admin-documents',
        cacheKey,
        'admin'
      );
      if (cached) {
        setDocuments(cached.documents);
        setPagination(cached.pagination);
        setIsLoading(false);
        return;
      }
    }

    const { signal, isCurrent } = nextSignal();
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getDocuments({
        search: effectiveSearch || undefined,
        status: statusFilter,
        feature: featureFilter,
        page: pagination.page,
        limit: pagination.limit,
        signal,
      });
      if (!isCurrent()) return;
      setDocuments(res.documents);
      setPagination(res.pagination);
      setCachedSearchResult('admin-documents', cacheKey, res, 25_000, 'admin');
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setError(err.message || t('admin.errorLoadDocuments', 'Failed to load document records.'));
    } finally {
      if (isCurrent()) {
        setIsLoading(false);
      }
    }
  }, [effectiveSearch, statusFilter, featureFilter, pagination.page, pagination.limit, nextSignal, t]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  return (
    <div id="admin-documents-page" className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <FileText className="w-6 h-6 text-[var(--accent)]" />
            <span>{t('admin.documentsHeading', 'Processed Documents & OCR')}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('admin.documentsSub', 'Oversight of citizen bill explanations, legal affidavits, and diagnostic OCR files')}
          </p>
        </div>

        <button
          onClick={() => loadDocuments(true)}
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

      {/* Filters */}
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
            placeholder={t('admin.searchDocumentsPlaceholder', 'Search filename, summary, user...')}
            className="w-full ps-9 pe-14 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
          />
          <div className="absolute end-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {isLoading && documents.length > 0 && (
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
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            aria-label={t('admin.colStatus', 'Status')}
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
          >
            <option value="all">{t('admin.allDocStatuses', 'All Processing Statuses')}</option>
            <option value="completed">{t('admin.docStatusCompleted', 'Completed Successfully')}</option>
            <option value="processing">{t('admin.docStatusProcessing', 'Processing In-Progress')}</option>
            <option value="failed">{t('admin.docStatusFailed', 'Failed / Unrecognized')}</option>
          </select>
        </div>

        <div>
          <select
            value={featureFilter}
            onChange={(e) => {
              setFeatureFilter(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            aria-label={t('admin.colModule', 'Module')}
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
          >
            <option value="all">{t('admin.allDocModules', 'All Document Modules')}</option>
            <option value="OCR Document Intelligence">{t('nav.ocr', 'Document OCR')}</option>
            <option value="Government Assistant">{t('nav.government', 'Government')}</option>
            <option value="Medical Assistant">{t('nav.medical', 'Medical')}</option>
            <option value="Legal Assistant">{t('nav.legal', 'Legal')}</option>
          </select>
        </div>
      </div>

      {/* Documents Table */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-secondary)]/50 text-[var(--text-secondary)]">
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colFileName', 'Document Name')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colUser', 'User')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colModule', 'Module')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colStatus', 'Status')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colExtractedOverview', 'Extracted Overview')}</th>
                <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">{t('admin.colDate', 'Timestamp')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {documents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[var(--text-secondary)]">
                    {isLoading
                      ? t('admin.loadingDocuments', 'Loading document records...')
                      : t('admin.noDocsMatch', 'No document records match the criteria.')}
                  </td>
                </tr>
              ) : (
                documents.map((doc) => {
                  const isDone = doc.processingStatus === 'completed';
                  return (
                    <tr key={doc.id} className="hover:bg-[var(--surface-secondary)]/40 transition-colors">
                      <td className="py-3 px-3.5">
                        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                          <FileCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <span className="truncate max-w-[200px]" title={doc.fileName}>
                            <Bdi dir="ltr">{doc.fileName}</Bdi>
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--text-secondary)] font-mono">
                          <Bdi dir="ltr">{doc.fileSize} • {doc.mimeType}</Bdi>
                        </div>
                      </td>

                      <td className="py-3 px-3.5">
                        {onSelectUserDetail ? (
                          <button
                            onClick={() => onSelectUserDetail(doc.userId)}
                            className="text-start hover:underline cursor-pointer"
                          >
                            <div dir="auto" className="font-semibold text-[var(--text-primary)]">{doc.userName}</div>
                            <div className="text-[11px] text-[var(--text-secondary)]">
                              <Bdi dir="ltr">{doc.userEmail}</Bdi>
                            </div>
                          </button>
                        ) : (
                          <div>
                            <div dir="auto" className="font-semibold text-[var(--text-primary)]">{doc.userName}</div>
                            <div className="text-[11px] text-[var(--text-secondary)]">
                              <Bdi dir="ltr">{doc.userEmail}</Bdi>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3.5">
                        <span dir="auto" className="px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] text-[var(--text-primary)] font-medium">
                          {doc.feature}
                        </span>
                      </td>

                      <td className="py-3 px-3.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isDone
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                              : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {isDone ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                          <span>{doc.processingStatus}</span>
                        </span>
                      </td>

                      <td dir="auto" className="py-3 px-3.5 max-w-sm truncate text-[var(--text-secondary)]" title={doc.summary}>
                        {doc.summary}
                      </td>

                      <td className="py-3 px-3.5 text-[var(--text-secondary)] whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <Bdi dir="ltr">{new Date(doc.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</Bdi>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="p-4 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <div>
            {t('admin.showingCountOfTotal', 'Showing {count} of {total} items', {
              count: documents.length,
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
