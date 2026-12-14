import React, { useState, useMemo } from 'react';
import {
  Plus,
  Image as ImageIcon,
  Library,
  Bot,
  GraduationCap,
  HeartPulse,
  Scale,
  Sprout,
  Building2,
  ShieldCheck,
  Languages,
  Mic,
  HandHelping,
  FileText,
  BookOpen,
  Presentation,
  Newspaper,
  Wrench,
  Clock,
  Settings as SettingsIcon,
  Shield,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  X,
  Search,
  MessageSquare,
  Pencil,
  Trash2,
  Check,
  Lock,
  LogIn,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import { ChatConversation, PageId } from '../types';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { PakLingoLogo } from './PakLingoLogo';
import { useDebouncedValue } from '../utils/useOptimizedSearch';

export interface WorkspaceSidebarProps {
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isCollapsedDesktop: boolean;
  onToggleCollapseDesktop: () => void;
  currentPage: PageId;
  onSelectPage: (page: PageId) => void;
  onNewChat: () => void;
  conversations: ChatConversation[];
  activeConversationId?: string;
  onSelectConversation: (convId: string) => void;
  onRenameConversation: (convId: string, newTitle: string) => void;
  onDeleteConversation: (convId: string) => void;
  onOpenAuthModal: () => void;
}

interface SidebarNavItem {
  id: PageId;
  labelKey: string;
  defaultLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  matchIds?: PageId[];
  restrictedLock?: boolean;
}

type DateBucketKey = 'today' | 'yesterday' | 'previous7Days' | 'older';

function getDateBucket(isoDate?: string): DateBucketKey {
  if (!isoDate) return 'older';
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) return 'older';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOf7DaysAgo = startOfToday - 7 * 24 * 60 * 60 * 1000;

  if (timestamp >= startOfToday) return 'today';
  if (timestamp >= startOfYesterday) return 'yesterday';
  if (timestamp >= startOf7DaysAgo) return 'previous7Days';
  return 'older';
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  isMobileOpen,
  onCloseMobile,
  isCollapsedDesktop,
  onToggleCollapseDesktop,
  currentPage,
  onSelectPage,
  onNewChat,
  conversations,
  activeConversationId,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onOpenAuthModal,
}) => {
  const { user, isAuthenticated, logout } = useAuth();
  const { isRTL, t } = useLanguage();

  const [openGroups, setOpenGroups] = useState<{
    aiModules: boolean;
    languageComm: boolean;
    docsLearning: boolean;
    management: boolean;
  }>({
    aiModules: true,
    languageComm: true,
    docsLearning: false,
    management: true,
  });

  const [historySearch, setHistorySearch] = useState('');
  const debouncedHistorySearch = useDebouncedValue(historySearch, 220);
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const canAccessFaculty = user?.role === 'faculty' || user?.role === 'admin';
  const isAdminUser = user?.role === 'admin';

  const getRoleLabel = (role?: string) => {
    switch (role) {
      case 'faculty':
        return t('sidebar.roleFaculty', 'Faculty');
      case 'admin':
        return t('sidebar.roleAdmin', 'Admin');
      case 'user':
      case 'citizen':
        return t('sidebar.roleCitizen', 'Citizen');
      default:
        return t('sidebar.roleStudent', 'Student');
    }
  };

  const toggleGroup = (key: keyof typeof openGroups) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const aiModuleItems: SidebarNavItem[] = [
    {
      id: 'chat',
      labelKey: 'sidebar.generalAssistant',
      defaultLabel: 'General AI Assistant',
      icon: Bot,
      matchIds: ['chat', 'ai-assistant'],
    },
    {
      id: 'teacher',
      labelKey: 'sidebar.aiTeacher',
      defaultLabel: 'AI Teacher',
      icon: GraduationCap,
    },
    {
      id: 'medical',
      labelKey: 'sidebar.medicalAssistant',
      defaultLabel: 'Medical Assistant',
      icon: HeartPulse,
    },
    {
      id: 'legal',
      labelKey: 'sidebar.legalAssistant',
      defaultLabel: 'Legal Assistant',
      icon: Scale,
    },
    {
      id: 'farmer',
      labelKey: 'sidebar.farmerAssistant',
      defaultLabel: 'Farmer Assistant',
      icon: Sprout,
    },
    {
      id: 'government',
      labelKey: 'sidebar.governmentAssistant',
      defaultLabel: 'Government Assistant',
      icon: Building2,
    },
    {
      id: 'fake-news',
      labelKey: 'sidebar.fakeNewsDetector',
      defaultLabel: 'Fake News Detector',
      icon: ShieldCheck,
    },
  ];

  const languageCommItems: SidebarNavItem[] = [
    {
      id: 'translate',
      labelKey: 'sidebar.liveTranslator',
      defaultLabel: 'Live Translator',
      icon: Languages,
      matchIds: ['translate', 'translator'],
    },
    {
      id: 'voice-assistant',
      labelKey: 'sidebar.voiceAssistant',
      defaultLabel: 'Voice Assistant',
      icon: Mic,
      matchIds: ['voice-assistant', 'voice', 'tts-stt'],
    },
    {
      id: 'sign-language',
      labelKey: 'sidebar.signLanguage',
      defaultLabel: 'Sign Language Assistant',
      icon: HandHelping,
    },
  ];

  const docsLearningItems: SidebarNavItem[] = [
    {
      id: 'documents',
      labelKey: 'sidebar.ocrDocuments',
      defaultLabel: 'OCR & Document Intelligence',
      icon: FileText,
      matchIds: ['documents', 'ocr-documents', 'ocr'],
    },
    {
      id: 'student',
      labelKey: 'sidebar.studentDashboard',
      defaultLabel: 'Student Dashboard',
      icon: BookOpen,
      matchIds: ['student', 'student-dashboard'],
    },
    {
      id: 'faculty',
      labelKey: 'sidebar.facultyDashboard',
      defaultLabel: 'Faculty Dashboard',
      icon: Presentation,
      matchIds: ['faculty', 'faculty-dashboard'],
      restrictedLock: !canAccessFaculty,
    },
    {
      id: 'blog',
      labelKey: 'sidebar.blogResources',
      defaultLabel: 'Blog & Learning Resources',
      icon: Newspaper,
    },
    {
      id: 'tools',
      labelKey: 'sidebar.tools',
      defaultLabel: 'Tools',
      icon: Wrench,
    },
  ];

  const managementItems: SidebarNavItem[] = [
    {
      id: 'history',
      labelKey: 'sidebar.history',
      defaultLabel: 'History',
      icon: Clock,
      matchIds: ['history', 'dashboard'],
    },
    {
      id: 'settings',
      labelKey: 'sidebar.settings',
      defaultLabel: 'Settings',
      icon: SettingsIcon,
    },
  ];

  const isNavItemActive = (item: SidebarNavItem): boolean => {
    if (item.matchIds) {
      return item.matchIds.includes(currentPage);
    }
    return currentPage === item.id;
  };

  const filteredConversations = useMemo(() => {
    const q = (historySearch.trim() ? debouncedHistorySearch : '').trim().toLowerCase();
    const sorted = [...conversations].sort(
      (a, b) =>
        (Date.parse(b.updatedAt || b.createdAt || '') || 0) -
        (Date.parse(a.updatedAt || a.createdAt || '') || 0)
    );
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        (c.title || '').toLowerCase().includes(q) ||
        (c.subtitle || '').toLowerCase().includes(q)
    );
  }, [conversations, historySearch, debouncedHistorySearch]);

  const groupedConversations = useMemo(() => {
    const groups: Record<DateBucketKey, ChatConversation[]> = {
      today: [],
      yesterday: [],
      previous7Days: [],
      older: [],
    };
    for (const conv of filteredConversations) {
      const bucket = getDateBucket(conv.updatedAt || conv.createdAt);
      groups[bucket].push(conv);
    }
    return groups;
  }, [filteredConversations]);

  const handleNavClick = (page: PageId) => {
    onSelectPage(page);
    onCloseMobile();
  };

  const handleNewChatClick = () => {
    onNewChat();
    onCloseMobile();
  };

  const startRename = (conv: ChatConversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingConvId(conv.id);
    setEditingTitle(conv.title || '');
  };

  const submitRename = (convId: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameConversation(convId, trimmed);
    }
    setEditingConvId(null);
    setEditingTitle('');
  };

  const renderNavItem = (item: SidebarNavItem) => {
    const Icon = item.icon;
    const active = isNavItemActive(item);
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNavClick(item.id)}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer text-start ${
          active
            ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] font-medium'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`w-4 h-4 shrink-0 ${
              active ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
            }`}
          />
          <span className="truncate">{t(item.labelKey, item.defaultLabel)}</span>
        </span>
        {item.restrictedLock && (
          <Lock
            className="w-3 h-3 shrink-0 text-[var(--text-muted)]"
            aria-label={t('auth.facultyRoleNote', 'Faculty or Admin role required')}
          />
        )}
      </button>
    );
  };

  const renderBucket = (key: DateBucketKey, label: string, items: ChatConversation[]) => {
    if (items.length === 0) return null;
    return (
      <div key={key} className="space-y-0.5">
        <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {label}
        </div>
        {items.map((conv) => {
          const isSelected =
            (currentPage === 'chat' || currentPage === 'ai-assistant') &&
            activeConversationId === conv.id;
          const isEditing = editingConvId === conv.id;
          const isConfirmingDelete = confirmDeleteId === conv.id;

          if (isEditing) {
            return (
              <div
                key={conv.id}
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--surface)] border border-[var(--accent)]"
              >
                <input
                  type="text"
                  dir="auto"
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitRename(conv.id);
                    } else if (e.key === 'Escape') {
                      setEditingConvId(null);
                      setEditingTitle('');
                    }
                  }}
                  autoFocus
                  aria-label={t('sidebar.renameConversation', 'Rename conversation')}
                  className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] px-1.5 py-1 rounded border-0 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => submitRename(conv.id)}
                  className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--accent-text)] cursor-pointer"
                  title={t('common.save', 'Save')}
                  aria-label={t('common.save', 'Save')}
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingConvId(null);
                    setEditingTitle('');
                  }}
                  className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-muted)] cursor-pointer"
                  title={t('sidebar.cancelAction', 'Cancel')}
                  aria-label={t('sidebar.cancelAction', 'Cancel')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          }

          return (
            <div
              key={conv.id}
              role="button"
              tabIndex={0}
              onClick={() => {
                onSelectConversation(conv.id);
                onCloseMobile();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectConversation(conv.id);
                  onCloseMobile();
                }
              }}
              className={`group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] font-semibold border border-[var(--border)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <MessageSquare
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isSelected ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
                  }`}
                />
                <span dir="auto" className="truncate">{conv.title || t('assistant.newChat', 'New Conversation')}</span>
              </div>

              {isConfirmingDelete ? (
                <div
                  className="flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      onDeleteConversation(conv.id);
                    }}
                    className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700 cursor-pointer"
                  >
                    {t('common.delete', 'Delete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-1.5 py-0.5 rounded bg-[var(--surface-secondary)] text-[var(--text-secondary)] text-[10px] font-medium hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    {t('sidebar.cancelAction', 'Cancel')}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-0.5 opacity-80 lg:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                  <button
                    type="button"
                    onClick={(e) => startRename(conv, e)}
                    title={t('common.edit', 'Rename')}
                    aria-label={`${t('common.edit', 'Rename')} ${conv.title}`}
                    className="p-1 rounded hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteId(conv.id);
                    }}
                    title={t('common.delete', 'Delete')}
                    aria-label={`${t('common.delete', 'Delete')} ${conv.title}`}
                    className="p-1 rounded hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-2xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label={t('sidebar.aiModules', 'Workspace Navigation Sidebar')}
        dir={isRTL ? 'rtl' : 'ltr'}
        className={`fixed lg:static inset-y-0 start-0 z-50 lg:z-20 flex flex-col h-dvh shrink-0 bg-[#f8fafc] dark:bg-[#0b1526] border-e border-[var(--border)] transition-all duration-200 overflow-hidden ${
          isMobileOpen
            ? 'translate-x-0 w-[268px]'
            : '-translate-x-full rtl:translate-x-full lg:translate-x-0 rtl:lg:translate-x-0'
        } ${isCollapsedDesktop ? 'lg:w-0 lg:border-e-0' : 'lg:w-[260px]'}`}
      >
        {/* Top Brand + Collapse Control */}
        <div className="h-13 px-3 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleNewChatClick}
            className="flex items-center min-w-0 cursor-pointer text-start"
            aria-label={t('assistant.newChat', 'New Chat')}
          >
            <PakLingoLogo size="sm" showTagline={false} />
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleCollapseDesktop}
              title={t('topbar.closeSidebar', 'Collapse sidebar')}
              aria-label={t('topbar.closeSidebar', 'Collapse sidebar')}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4 rtl:rotate-180" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              title={t('common.close', 'Close')}
              aria-label={t('topbar.closeSidebar', 'Close navigation menu')}
              className="lg:hidden p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Navigation: + New Chat, Images, Library */}
        <div className="p-2.5 space-y-1 border-b border-[var(--border)] shrink-0">
          <button
            id="sidebar-new-chat-btn"
            type="button"
            onClick={handleNewChatClick}
            className="w-full px-3 py-2 rounded-lg bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] text-[var(--button-primary-text)] text-xs font-semibold flex items-center gap-2 shadow-2xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t('assistant.newChat', 'New Chat')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('images')}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer text-start ${
              currentPage === 'images'
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] font-medium'
            }`}
          >
            <ImageIcon
              className={`w-4 h-4 shrink-0 ${
                currentPage === 'images' ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
              }`}
            />
            <span className="truncate">{t('sidebar.images', 'Images')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('library')}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer text-start ${
              currentPage === 'library'
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] font-medium'
            }`}
          >
            <Library
              className={`w-4 h-4 shrink-0 ${
                currentPage === 'library' ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
              }`}
            />
            <span className="truncate">{t('sidebar.library', 'Library')}</span>
          </button>
        </div>

        {/* Scrollable Navigation Groups + Recent History */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-2.5 py-2.5 space-y-3">
          {/* Group 1: AI Modules */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('aiModules')}
              className="w-full px-2 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>{t('sidebar.aiModules', 'AI Modules')}</span>
              {openGroups.aiModules ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
              )}
            </button>
            {openGroups.aiModules && (
              <div className="mt-1 space-y-0.5">{aiModuleItems.map(renderNavItem)}</div>
            )}
          </div>

          {/* Group 2: Language & Communication */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('languageComm')}
              className="w-full px-2 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>{t('sidebar.languageComm', 'Language & Communication')}</span>
              {openGroups.languageComm ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
              )}
            </button>
            {openGroups.languageComm && (
              <div className="mt-1 space-y-0.5">{languageCommItems.map(renderNavItem)}</div>
            )}
          </div>

          {/* Group 3: Document & Learning Tools */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('docsLearning')}
              className="w-full px-2 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>{t('sidebar.docsLearning', 'Document & Learning Tools')}</span>
              {openGroups.docsLearning ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
              )}
            </button>
            {openGroups.docsLearning && (
              <div className="mt-1 space-y-0.5">{docsLearningItems.map(renderNavItem)}</div>
            )}
          </div>

          {/* Group 4: Management */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('management')}
              className="w-full px-2 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>{t('sidebar.management', 'Management')}</span>
              {openGroups.management ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
              )}
            </button>
            {openGroups.management && (
              <div className="mt-1 space-y-0.5">
                {managementItems.map(renderNavItem)}
                {isAdminUser && (
                  <a
                    href="/admin"
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] transition-colors"
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t('sidebar.adminPanel', 'Admin Panel')}</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Recent Conversations History */}
          <div className="pt-2 border-t border-[var(--border)] space-y-2">
            <div className="px-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>{t('sidebar.recentChats', 'Recent Chats')}</span>
              <span className="tabular-nums">{conversations.length}</span>
            </div>

            <div className="relative px-0.5">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                dir="auto"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={t('sidebar.searchChats', 'Search chats...')}
                aria-label={t('sidebar.searchChats', 'Search recent conversations')}
                className="w-full ps-8 pe-7 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)]"
              />
              {historySearch && (
                <button
                  type="button"
                  onClick={() => setHistorySearch('')}
                  aria-label={t('common.clear', 'Clear search')}
                  className="absolute end-2 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {filteredConversations.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
                {historySearch
                  ? t('sidebar.noSearchResults', 'No matching conversations')
                  : t('sidebar.noRecentChats', 'No recent conversations')}
              </div>
            ) : (
              <div className="space-y-1">
                {renderBucket('today', t('sidebar.today', 'Today'), groupedConversations.today)}
                {renderBucket(
                  'yesterday',
                  t('sidebar.yesterday', 'Yesterday'),
                  groupedConversations.yesterday
                )}
                {renderBucket(
                  'previous7Days',
                  t('sidebar.previous7Days', 'Previous 7 Days'),
                  groupedConversations.previous7Days
                )}
                {renderBucket('older', t('sidebar.older', 'Older'), groupedConversations.older)}
              </div>
            )}
          </div>
        </div>

        {/* Bottom User Profile & Account Footer */}
        <div className="p-2.5 border-t border-[var(--border)] bg-[var(--surface)]/70 shrink-0">
          {isAuthenticated && user ? (
            <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg">
              <button
                type="button"
                onClick={() => handleNavClick('settings')}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-start hover:opacity-85 transition-opacity cursor-pointer"
                title={`${user.name} (${user.email})`}
              >
                <div className="w-8 h-8 rounded-full bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] flex items-center justify-center text-xs font-bold shrink-0">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {user.name}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {getRoleLabel(user.role)}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={logout}
                title={t('nav.logout', 'Sign Out')}
                aria-label={t('nav.logout', 'Sign Out')}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4 rtl:rotate-180" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                onOpenAuthModal();
                onCloseMobile();
              }}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <UserIcon className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                <span className="truncate">{t('nav.signIn', 'Sign In / Create Account')}</span>
              </span>
              <LogIn className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 rtl:rotate-180" />
            </button>
          )}
        </div>
      </aside>
    </>
  );
};
