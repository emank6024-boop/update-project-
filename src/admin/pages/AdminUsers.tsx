import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  Eye,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { AppUserRecord, Pagination } from '../types';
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

interface AdminUsersProps {
  onSelectUserDetail: (userId: string) => void;
}

export const AdminUsers: React.FC<AdminUsersProps> = ({ onSelectUserDetail }) => {
  const { t } = useLanguage();
  const [users, setUsers] = useState<AppUserRecord[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 280);
  const [immediateQuery, setImmediateQuery] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const { nextSignal } = useAbortableRequest();

  const effectiveSearch = (immediateQuery ?? debouncedSearch).trim();

  const loadUsers = useCallback(async (forceRefresh = false) => {
    const cacheKey = buildSearchCacheKey({
      search: effectiveSearch,
      status: statusFilter,
      page: pagination.page,
      limit: pagination.limit,
    });
    if (!forceRefresh) {
      const cached = getCachedSearchResult<{ users: AppUserRecord[]; pagination: Pagination }>(
        'admin-users',
        cacheKey,
        'admin'
      );
      if (cached) {
        setUsers(cached.users);
        setPagination(cached.pagination);
        setIsLoading(false);
        return;
      }
    }

    const { signal, isCurrent } = nextSignal();
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getUsers({
        page: pagination.page,
        limit: pagination.limit,
        search: effectiveSearch || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
        signal,
      });
      if (!isCurrent()) return;
      setUsers(res.users);
      setPagination(res.pagination);
      setCachedSearchResult('admin-users', cacheKey, res, 25_000, 'admin');
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setError(err.message || t('admin.errorFetchUsers', 'Failed to fetch user directory.'));
    } finally {
      if (isCurrent()) {
        setIsLoading(false);
      }
    }
  }, [pagination.page, pagination.limit, effectiveSearch, statusFilter, nextSignal, t]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleToggleStatus = async (user: AppUserRecord) => {
    setError(null);
    try {
      const nextStatus = user.status === 'active' ? 'deactivated' : 'active';
      const res = await AdminAPI.setUserStatus(user.id, nextStatus);
      setActionBanner(res.message);
      setTimeout(() => setActionBanner(null), 3000);
      loadUsers();
    } catch (err: any) {
      setError(err.message || t('admin.errorUpdateStatus', 'Failed to update user status.'));
    }
  };

  const handleRoleChange = async (user: AppUserRecord, nextRole: 'student' | 'faculty' | 'admin') => {
    setError(null);
    setUpdatingRoleId(user.id);
    try {
      const res = await AdminAPI.setUserRole(user.id, nextRole);
      setActionBanner(res.message);
      setTimeout(() => setActionBanner(null), 3000);
      loadUsers();
    } catch (err: any) {
      setError(err.message || t('admin.errorUpdateRole', 'Failed to update user role.'));
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const visibleUsers =
    providerFilter === 'all'
      ? users
      : users.filter((u) => u.provider === providerFilter);

  const rangeStart = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const rangeEnd = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            {t('admin.userDirectory', 'User Directory')}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {t('admin.userDirectorySub', 'Manage registered citizens, role access, and account statuses')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => loadUsers(true)}
            className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('admin.refresh', 'Refresh')}</span>
          </button>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs flex flex-col md:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute start-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
          <input
            type="text"
            dir="auto"
            placeholder={t('admin.searchUsersPlaceholder', 'Search by citizen name or email address...')}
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
            className="w-full ps-9 pe-16 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden focus:border-[var(--accent)]"
          />
          <div className="absolute end-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            {isLoading && visibleUsers.length > 0 && (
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
        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPagination((p) => (p.page === 1 ? p : { ...p, page: 1 }));
            }}
            aria-label={t('admin.colStatus', 'Status')}
            className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] cursor-pointer"
          >
            <option value="all">{t('admin.allStatuses', 'All Statuses')}</option>
            <option value="active">{t('admin.statusActive', 'Active')}</option>
            <option value="deactivated">{t('admin.statusDeactivated', 'Deactivated')}</option>
          </select>

          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            aria-label={t('admin.colProvider', 'Auth Provider')}
            className="px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] cursor-pointer"
          >
            <option value="all">{t('admin.allProviders', 'All Providers')}</option>
            <option value="google">{t('admin.providerGoogle', 'Google')}</option>
            <option value="email">{t('admin.providerEmail', 'Email')}</option>
            <option value="guest">{t('admin.providerGuest', 'Demo / Guest')}</option>
          </select>
        </div>
      </div>

      {/* Banners */}
      {actionBanner && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span dir="auto">{actionBanner}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error}</span>
        </div>
      )}

      {/* Users Table */}
      <div className="overflow-hidden rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-[var(--text-secondary)] font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">{t('admin.colUser', 'Citizen User')}</th>
                <th className="py-3 px-4">{t('admin.colRole', 'Role')}</th>
                <th className="py-3 px-4">{t('admin.colProvider', 'Auth Provider')}</th>
                <th className="py-3 px-4">{t('admin.colLanguage', 'Language')}</th>
                <th className="py-3 px-4">{t('admin.colStatus', 'Status')}</th>
                <th className="py-3 px-4">{t('admin.colActivity', 'AI Activity')}</th>
                <th className="py-3 px-4">{t('admin.colLastActive', 'Last Active')}</th>
                <th className="py-3 px-4 text-end">{t('admin.colActions', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {isLoading && visibleUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[var(--text-secondary)]">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[var(--accent)]" />
                    <span>{t('admin.loadingUsers', 'Loading users...')}</span>
                  </td>
                </tr>
              ) : visibleUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[var(--text-secondary)]">
                    {t('admin.noUsersMatch', 'No users found matching current filters.')}
                  </td>
                </tr>
              ) : (
                visibleUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-[var(--surface-secondary)] transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center font-bold text-xs uppercase shrink-0">
                          {u.name ? u.name.charAt(0) : 'U'}
                        </div>
                        <div className="min-w-0">
                          <p dir="auto" className="font-semibold text-[var(--text-primary)]">{u.name}</p>
                          <p className="text-[11px] text-[var(--text-secondary)] font-mono">
                            <Bdi dir="ltr">{u.email}</Bdi>
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role || 'student'}
                        disabled={updatingRoleId === u.id}
                        onChange={(e) =>
                          handleRoleChange(u, e.target.value as 'student' | 'faculty' | 'admin')
                        }
                        aria-label={`${t('admin.colRole', 'Role')}: ${u.name}`}
                        className="px-2 py-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                      >
                        <option value="student">{t('admin.roleStudent', 'Student')}</option>
                        <option value="faculty">{t('admin.roleFaculty', 'Faculty')}</option>
                        <option value="admin">{t('admin.roleAdmin', 'Admin')}</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <span className="capitalize px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] font-medium text-[var(--text-primary)]">
                        <Bdi dir="ltr">{u.provider}</Bdi>
                      </span>
                    </td>
                    <td className="py-3 px-4 uppercase font-mono text-[11px] text-[var(--text-primary)]">
                      <Bdi dir="ltr">{u.preferredLanguage}</Bdi>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          u.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'bg-rose-500/10 text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {u.status === 'active' ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> {t('admin.statusActive', 'Active')}
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3 h-3" /> {t('admin.statusDeactivated', 'Deactivated')}
                          </>
                        )}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-[var(--text-primary)]">
                        <Bdi dir="ltr">{u.stats?.aiRequestsCount || 0}</Bdi>
                      </span>{' '}
                      <span className="text-[var(--text-secondary)]">{t('admin.requestsUnit', 'requests')}</span>
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)]">
                      <Bdi dir="ltr">{new Date(u.lastActiveAt).toLocaleDateString()}</Bdi>
                    </td>
                    <td className="py-3 px-4 text-end">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => onSelectUserDetail(u.id)}
                          className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface)] text-[var(--text-primary)] transition-colors cursor-pointer"
                          title={t('admin.viewDetails', 'View Details')}
                          aria-label={t('admin.viewDetails', 'View Details')}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleToggleStatus(u)}
                          className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                            u.status === 'active'
                              ? 'border-rose-500/30 text-rose-700 dark:text-rose-400 hover:bg-rose-500/10'
                              : 'border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
                          }`}
                          title={
                            u.status === 'active'
                              ? t('admin.suspendUser', 'Deactivate')
                              : t('admin.activateUser', 'Reactivate')
                          }
                          aria-label={
                            u.status === 'active'
                              ? t('admin.suspendUser', 'Deactivate')
                              : t('admin.activateUser', 'Reactivate')
                          }
                        >
                          {u.status === 'active' ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="py-3 px-4 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <span>
            {t('admin.showingRange', 'Showing {start} to {end} of {total} items', {
              start: rangeStart,
              end: rangeEnd,
              total: pagination.total,
            })}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              disabled={pagination.page <= 1}
              onClick={() => setPagination((p) => ({ ...p, page: p.page - 1 }))}
              aria-label={t('admin.previousPage', 'Previous')}
              className="p-1.5 rounded-lg border border-[var(--border)] disabled:opacity-30 hover:bg-[var(--surface-secondary)] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
            <span className="px-2 font-medium text-[var(--text-primary)]">
              {t('admin.pageOf', 'Page {page} of {total}', {
                page: pagination.page,
                total: pagination.totalPages,
              })}
            </span>
            <button
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPagination((p) => ({ ...p, page: p.page + 1 }))}
              aria-label={t('admin.nextPage', 'Next')}
              className="p-1.5 rounded-lg border border-[var(--border)] disabled:opacity-30 hover:bg-[var(--surface-secondary)] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
