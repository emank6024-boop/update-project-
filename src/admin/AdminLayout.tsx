/**
 * PakLingo AI - Administrative Layout
 * Professional sidebar, header, global administrative search, and responsive shell.
 */

import React, { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  MessageSquare,
  Activity,
  Languages,
  FileText,
  BarChart3,
  Globe,
  Server,
  Settings,
  LogOut,
  ExternalLink,
  Search,
  Menu,
  X,
  UserCheck,
} from 'lucide-react';
import { AdminPageId } from './types';
import { useAdminAuth } from './context/AdminAuthContext';
import { PakLingoMark } from '../components/PakLingoLogo';
import { useLanguage } from '../context/LanguageContext';
import { SUPPORTED_LANGUAGES } from '../data/languages';
import { LanguageCode } from '../types';

interface AdminLayoutProps {
  currentPage: AdminPageId;
  onSelectPage: (page: AdminPageId) => void;
  onSelectUserDetail?: (userId: string) => void;
  onGlobalSearchSubmit?: (query: string) => void;
  children: React.ReactNode;
}

interface NavItem {
  id: AdminPageId;
  labelKey: string;
  fallbackLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', labelKey: 'admin.dashboard', fallbackLabel: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', labelKey: 'admin.users', fallbackLabel: 'Users', icon: Users },
  { id: 'conversations', labelKey: 'admin.conversations', fallbackLabel: 'Conversations', icon: MessageSquare },
  { id: 'search-activity', labelKey: 'admin.searchActivity', fallbackLabel: 'Search & Activity', icon: Activity },
  { id: 'translations', labelKey: 'admin.translations', fallbackLabel: 'Translations', icon: Languages },
  { id: 'documents', labelKey: 'admin.documents', fallbackLabel: 'Documents', icon: FileText },
  { id: 'analytics', labelKey: 'admin.analytics', fallbackLabel: 'Analytics', icon: BarChart3 },
  { id: 'languages', labelKey: 'admin.languages', fallbackLabel: 'Languages', icon: Globe },
  { id: 'system', labelKey: 'admin.system', fallbackLabel: 'System', icon: Server },
  { id: 'settings', labelKey: 'admin.settings', fallbackLabel: 'Settings', icon: Settings },
];

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  currentPage,
  onSelectPage,
  onGlobalSearchSubmit,
  children,
}) => {
  const { admin, logout } = useAdminAuth();
  const { t, isRTL, selectedLanguage, setSelectedLanguage } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      onSelectPage('search-activity');
      if (onGlobalSearchSubmit) {
        onGlobalSearchSubmit(searchQuery.trim());
      }
    }
  };

  const handleNavClick = (id: AdminPageId) => {
    onSelectPage(id);
    setMobileMenuOpen(false);
  };

  const getHeaderTitle = () => {
    switch (currentPage) {
      case 'overview':
        return t('admin.overviewHeading', 'System Overview');
      case 'users':
        return t('admin.users', 'Users');
      case 'user-detail':
        return t('admin.userDetailHeading', 'User Detail');
      case 'conversations':
        return t('admin.conversations', 'Conversations');
      case 'search-activity':
        return t('admin.searchActivity', 'Search & Activity');
      case 'translations':
        return t('admin.translations', 'Translations');
      case 'documents':
        return t('admin.documents', 'Documents');
      case 'analytics':
        return t('admin.analytics', 'Analytics');
      case 'languages':
        return t('admin.languages', 'Languages');
      case 'system':
        return t('admin.system', 'System');
      case 'settings':
        return t('admin.settings', 'Settings');
      default:
        return t('admin.overviewHeading', 'System Overview');
    }
  };

  const getRoleLabel = () => {
    const raw = String(admin?.role || 'admin');
    if (raw === 'admin' || raw === 'super_admin') return t('admin.roleAdmin', 'Admin');
    if (raw === 'faculty') return t('admin.roleFaculty', 'Faculty');
    if (raw === 'student') return t('admin.roleStudent', 'Student');
    return raw.replace('_', ' ');
  };

  return (
    <div
      id="admin-layout-root"
      dir={isRTL ? 'rtl' : 'ltr'}
      className="min-h-screen flex flex-col md:flex-row bg-[var(--app-bg)] text-[var(--text-primary)]"
    >
      {/* Mobile Header Bar */}
      <div className="md:hidden flex items-center justify-between p-4 bg-[var(--surface)] border-b border-[var(--border)] sticky top-0 z-40">
        <div className="flex items-center gap-2.5">
          <PakLingoMark size="sm" />
          <div>
            <div className="font-bold text-sm tracking-tight text-[var(--text-primary)]">
              {t('admin.brandTitle', 'PakLingo Admin')}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {t('admin.brandSub', 'Operations Console')}
            </div>
          </div>
        </div>

        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label={t('nav.toggleMenu', 'Toggle Navigation Menu')}
          className="p-2 rounded-lg bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border)] cursor-pointer"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Desktop & Mobile Drawer Sidebar */}
      <aside
        id="admin-sidebar"
        className={`fixed md:sticky top-0 start-0 h-screen w-64 bg-[var(--surface)] border-e border-[var(--border)] flex flex-col z-50 transition-transform duration-200 ease-in-out md:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'
        }`}
      >
        {/* Sidebar Brand Header */}
        <div className="p-5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <PakLingoMark size="md" />
            <div>
              <div className="font-bold text-sm text-[var(--text-primary)] tracking-tight">
                {t('admin.brandTitle', 'PakLingo Admin')}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] font-medium">
                {t('admin.brandSub', 'Operations Console')}
              </div>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            aria-label={t('common.close', 'Close')}
            className="md:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Items */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            {t('admin.navHeading', 'Administration')}
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.id || (item.id === 'users' && currentPage === 'user-detail');

            return (
              <button
                key={item.id}
                id={`admin-nav-${item.id}`}
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer text-start ${
                  isActive
                    ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-inherit' : 'text-[var(--text-secondary)]'}`} />
                  <span>{t(item.labelKey, item.fallbackLabel)}</span>
                </div>
                {item.badge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-[var(--surface-secondary)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Sidebar Footer: Authenticated Admin Pill & Sign Out */}
        <div className="p-3 border-t border-[var(--border)] bg-[var(--surface-secondary)]/50">
          <div className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] mb-2">
            <div className="w-8 h-8 rounded-full bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)] font-bold text-xs shrink-0">
              {admin?.name?.charAt(0) || 'A'}
            </div>
            <div className="flex-1 min-w-0">
              <div dir="auto" className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {admin?.name || t('admin.roleAdmin', 'Administrator')}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate flex items-center gap-1">
                <UserCheck className="w-3 h-3 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>{getRoleLabel()}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <a
              href="/"
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)] border border-transparent hover:border-[var(--border)] transition-colors"
              title={t('admin.returnPublic', 'Return to User Public Interface')}
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>{t('admin.publicApp', 'Public App')}</span>
            </a>

            <button
              id="admin-sign-out-btn"
              onClick={() => logout()}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
              title={t('admin.signOut', 'Sign Out')}
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>{t('admin.signOut', 'Sign Out')}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Backdrop overlay for mobile */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 bg-black/50 z-40 md:hidden backdrop-blur-xs"
        />
      )}

      {/* Main Administrative Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        {/* Top Control Bar */}
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
              {getHeaderTitle()}
            </h2>
            <div className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[10px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider shrink-0">
              {t('admin.shieldActive', 'Admin Shield Active')}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Compact Admin Language Selector */}
            <label className="sr-only" htmlFor="admin-lang-select">
              {t('nav.selectLanguage', 'Select Language')}
            </label>
            <select
              id="admin-lang-select"
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value as LanguageCode)}
              aria-label={t('nav.selectLanguage', 'Select Language')}
              className="px-2.5 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeName}
                </option>
              ))}
            </select>

            {/* Quick Search in Top Bar */}
            <form onSubmit={handleSearchSubmit} className="relative w-44 sm:w-56 lg:w-72">
              <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
              <input
                type="text"
                dir="auto"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('admin.quickSearchPlaceholder', 'Quick search users, queries, docs...')}
                className="w-full ps-9 pe-8 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('common.clearSearch', 'Clear search')}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
          </div>
        </header>

        {/* Page Content Container */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
