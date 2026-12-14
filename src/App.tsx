/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  PageId,
  LanguageCode,
  AccessibilitySettings,
  ChatAttachment,
  ChatConversation,
} from './types';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { WorkspaceTopBar } from './components/WorkspaceTopBar';
import { AIAssistant } from './components/pages/AIAssistant';
import { ImagesPage } from './components/pages/ImagesPage';
import { LibraryPage } from './components/pages/LibraryPage';
import { GovernmentAssistant } from './components/pages/GovernmentAssistant';
import { AITeacher } from './components/pages/AITeacher';
import { MedicalAssistant } from './components/pages/MedicalAssistant';
import { FarmerAssistant } from './components/pages/FarmerAssistant';
import { LegalAssistant } from './components/pages/LegalAssistant';
import { FakeNewsDetector } from './components/pages/FakeNewsDetector';
import { OCRDocumentIntelligence } from './components/pages/OCRDocumentIntelligence';
import { LiveTranslator } from './components/pages/LiveTranslator';
import { SignLanguageAssistant } from './components/pages/SignLanguageAssistant';
import { VoiceAssistant } from './components/pages/VoiceAssistant';
import { Settings } from './components/pages/Settings';
import { HistoryPage } from './components/pages/HistoryPage';
import { BlogPage } from './components/pages/BlogPage';
import { ToolsPage } from './components/pages/ToolsPage';
import { StudentDashboard } from './components/pages/StudentDashboard';
import { FacultyDashboard } from './components/pages/FacultyDashboard';
import { VoiceSettingsProvider, useVoiceSettings } from './context/VoiceSettingsContext';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { VoiceSettingsModal } from './components/VoiceSettingsModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginScreen } from './components/auth/LoginScreen';
import { AdminApp } from './admin/AdminApp';
import { PakLingoLogo } from './components/PakLingoLogo';
import { Bdi } from './utils/bidi';
import {
  loadLocalChatConversations,
  saveLocalChatConversation,
  renameLocalChatConversation,
  deleteLocalChatConversation,
  getUserConversations,
  deleteUserConversation,
  buildConversationFromFirestoreDoc,
} from './lib/firestoreService';
import { workspaceService } from './lib/workspaceService';
import { motion, AnimatePresence } from 'motion/react';
import { Mail, X, RefreshCw, Lock, LogIn } from 'lucide-react';

function getPageFromUrl(): PageId {
  if (typeof window === 'undefined') return 'chat';
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  const map: Record<string, PageId> = {
    '': 'chat',
    'home': 'chat',
    'chat': 'chat',
    'ai-assistant': 'chat',
    'images': 'images',
    'library': 'library',
    'translate': 'translate',
    'translator': 'translate',
    'voice': 'voice-assistant',
    'voice-assistant': 'voice-assistant',
    'tts-stt': 'tts-stt',
    'documents': 'documents',
    'ocr': 'documents',
    'ocr-documents': 'documents',
    'medical': 'medical',
    'legal': 'legal',
    'student': 'student',
    'student-dashboard': 'student',
    'faculty': 'faculty',
    'faculty-dashboard': 'faculty',
    'teacher': 'teacher',
    'blog': 'blog',
    'settings': 'settings',
    'profile': 'settings',
    'government': 'government',
    'farmer': 'farmer',
    'fake-news': 'fake-news',
    'sign-language': 'sign-language',
    'history': 'history',
    'dashboard': 'history',
    'tools': 'tools',
    'features': 'tools',
    'all-features': 'tools',
  };
  return map[hash] || 'chat';
}

function AppContent() {
  const { user, isAuthenticated, isLoading: isAuthLoading, resendVerification } = useAuth();
  const { selectedLanguage, setSelectedLanguage, t } = useLanguage();
  const { stopSpeaking } = useVoiceSettings();

  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [dismissVerifyBanner, setDismissVerifyBanner] = useState(false);

  const [currentPage, setCurrentPage] = useState<PageId>(getPageFromUrl);
  const [initialAssistantPrompt, setInitialAssistantPrompt] = useState<string | undefined>(undefined);
  const [initialAssistantAttachments, setInitialAssistantAttachments] = useState<ChatAttachment[] | undefined>(undefined);
  const [initialConversationId, setInitialConversationId] = useState<string | undefined>(undefined);
  const [newChatTrigger, setNewChatTrigger] = useState(0);
  const [activeSidebarConv, setActiveSidebarConv] = useState<{ id: string; title?: string } | null>(null);

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('paklingo_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [sidebarConversations, setSidebarConversations] = useState<ChatConversation[]>(() =>
    loadLocalChatConversations(user?.id)
  );

  const mainScrollRef = useRef<HTMLDivElement>(null);

  const refreshConversations = useCallback(async () => {
    const localList = loadLocalChatConversations(user?.id);
    const mergedMap = new Map<string, ChatConversation>();
    localList.forEach((c) => mergedMap.set(c.id, c));

    try {
      const wsState = await workspaceService.getWorkspaceState(user?.id);
      const wsChats = (wsState.conversations || []).filter(
        (c) =>
          !c.module ||
          c.module === 'chat' ||
          c.module === 'ai-assistant' ||
          c.module === 'assistant'
      );
      wsChats.forEach((wc) => {
        if (!mergedMap.has(wc.id)) {
          const built = buildConversationFromFirestoreDoc({
            id: wc.id,
            userId: user?.id || 'guest',
            title: wc.title,
            category: wc.module || 'AI Assistant',
            language: wc.language || 'ur',
            subtitle: wc.subtitle || '',
            createdAt: wc.updatedAt || wc.createdAt,
          });
          if (Array.isArray(wc.messages) && wc.messages.length > 0) {
            built.messages = wc.messages;
          }
          built.updatedAt = wc.updatedAt || wc.createdAt;
          mergedMap.set(wc.id, built);
          saveLocalChatConversation(built, user?.id);
        }
      });
    } catch {
      // fallback to local list
    }

    if (user?.id) {
      try {
        const docs = await getUserConversations(user.id);
        docs.forEach((docItem) => {
          const convId = docItem.id;
          if (!convId) return;
          if (!docItem.module || docItem.module === 'assistant' || docItem.module === 'chat') {
            if (!mergedMap.has(convId)) {
              const built = buildConversationFromFirestoreDoc(docItem);
              mergedMap.set(convId, built);
              saveLocalChatConversation(built, user.id);
            }
          }
        });
      } catch {
        // Firestore optional
      }
    }

    const sorted = Array.from(mergedMap.values()).sort(
      (a, b) =>
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
    setSidebarConversations(sorted);
  }, [user?.id]);

  useEffect(() => {
    refreshConversations();
  }, [refreshConversations]);

  useEffect(() => {
    const handleUrlChange = () => {
      setCurrentPage(getPageFromUrl());
    };
    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  // Open auth modal only automatically for email-verification or password-reset tokens
  const [intendedPage, setIntendedPage] = useState<PageId | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    const search = window.location.search;
    const pathname = window.location.pathname;
    return (
      search.includes('token=') ||
      search.includes('verifyToken=') ||
      pathname.includes('verify-email') ||
      pathname.includes('reset-password')
    );
  });

  const handleSelectPage = useCallback((targetPage: PageId) => {
    const normalized: PageId = targetPage === 'home' ? 'chat' : targetPage;
    setCurrentPage(normalized);
    setIsMobileSidebarOpen(false);
    if (typeof window !== 'undefined') {
      const hash = normalized === 'chat' ? '#chat' : `#${normalized}`;
      if (window.location.hash !== hash) {
        window.history.pushState(null, '', hash);
      }
    }
  }, []);

  const handleNewChat = useCallback(() => {
    setInitialAssistantPrompt(undefined);
    setInitialAssistantAttachments(undefined);
    setInitialConversationId(undefined);
    setActiveSidebarConv(null);
    setNewChatTrigger((prev) => prev + 1);
    setCurrentPage('chat');
    setIsMobileSidebarOpen(false);
    if (typeof window !== 'undefined') {
      if (window.location.hash !== '#chat') {
        window.history.pushState(null, '', '#chat');
      }
    }
  }, []);

  const handleSelectConversationFromSidebar = useCallback(
    (convId: string) => {
      const matched = sidebarConversations.find((c) => c.id === convId);
      setInitialAssistantPrompt(undefined);
      setInitialAssistantAttachments(undefined);
      setInitialConversationId(convId);
      setActiveSidebarConv(matched ? { id: matched.id, title: matched.title } : { id: convId });
      setCurrentPage('chat');
      setIsMobileSidebarOpen(false);
      if (typeof window !== 'undefined') {
        if (window.location.hash !== '#chat') {
          window.history.pushState(null, '', '#chat');
        }
      }
    },
    [sidebarConversations]
  );

  const handleRenameConversation = useCallback(
    async (convId: string, newTitle: string) => {
      const trimmed = newTitle.trim();
      if (!trimmed) return;
      renameLocalChatConversation(convId, trimmed, user?.id);
      await workspaceService.renameConversation(convId, trimmed, user?.id);
      if (activeSidebarConv?.id === convId) {
        setActiveSidebarConv({ id: convId, title: trimmed });
      }
      await refreshConversations();
    },
    [user?.id, activeSidebarConv?.id, refreshConversations]
  );

  const handleDeleteConversation = useCallback(
    async (convId: string) => {
      deleteLocalChatConversation(convId, user?.id);
      await workspaceService.deleteConversation(convId, user?.id);
      if (user?.id) {
        deleteUserConversation(convId).catch(() => {});
      }
      if (activeSidebarConv?.id === convId) {
        handleNewChat();
      }
      await refreshConversations();
    },
    [user?.id, activeSidebarConv?.id, handleNewChat, refreshConversations]
  );

  const handleToggleCollapseDesktop = useCallback(() => {
    setIsDesktopSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('paklingo_sidebar_collapsed', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleLoginSuccess = () => {
    setIsAuthModalOpen(false);
    try {
      sessionStorage.removeItem('paklingo_guest_mode');
    } catch {
      // ignore
    }
    if (intendedPage) {
      setCurrentPage(intendedPage);
      setIntendedPage(null);
    }
  };

  const handleCloseAuthModal = () => {
    try {
      sessionStorage.setItem('paklingo_guest_mode', 'true');
    } catch {
      // ignore
    }
    setIsAuthModalOpen(false);
    setIntendedPage(null);
  };

  // Keyboard accessibility: dismiss auth modal on Escape
  useEffect(() => {
    if (!isAuthModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthModalOpen]);

  const ACCESSIBILITY_STORAGE_KEY = 'paklingo_accessibility_v1';
  const [accessibility, setAccessibility] = useState<AccessibilitySettings>(() => {
    const defaults: AccessibilitySettings = {
      highContrast: false,
      simpleMode: false,
      fontSize: 'md',
      screenReaderMode: false,
      reducedMotion: false,
      voiceFeedback: true,
      speechRate: 1.0,
      theme: 'dark',
    };
    if (typeof window === 'undefined') return defaults;
    try {
      const raw = localStorage.getItem(ACCESSIBILITY_STORAGE_KEY);
      if (raw) {
        return { ...defaults, ...JSON.parse(raw) };
      }
    } catch {
      // ignore storage errors
    }
    return defaults;
  });

  const handleUpdateAccessibility = (settings: Partial<AccessibilitySettings>) => {
    setAccessibility((prev) => {
      const next = { ...prev, ...settings };
      try {
        localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-font-size', accessibility.fontSize);
    root.setAttribute('data-language', selectedLanguage);
    root.classList.toggle('high-contrast-mode', accessibility.highContrast);
    root.classList.toggle('reduced-motion-mode', accessibility.reducedMotion);
    root.classList.toggle('screen-reader-mode', accessibility.screenReaderMode);
  }, [
    accessibility.highContrast,
    accessibility.fontSize,
    accessibility.reducedMotion,
    accessibility.screenReaderMode,
    selectedLanguage,
  ]);

  const handleOpenConversation = (conversationId: string) => {
    handleSelectConversationFromSidebar(conversationId);
  };

  // Scroll module container to top and stop any active audio when switching modules or leaving page
  useEffect(() => {
    stopSpeaking();
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentPage, stopSpeaking]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUnload = () => stopSpeaking();
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [stopSpeaking]);

  const fontSizeClass =
    accessibility.fontSize === 'xl'
      ? 'text-lg'
      : accessibility.fontSize === 'lg'
      ? 'text-base'
      : accessibility.fontSize === 'sm'
      ? 'text-xs'
      : 'text-sm';

  const isChatView =
    currentPage === 'chat' || currentPage === 'ai-assistant' || currentPage === 'home';

  if (isAuthLoading) {
    return (
      <div className="h-dvh w-full flex flex-col items-center justify-center bg-[var(--app-bg)] text-[var(--text-primary)] px-6 gap-4">
        <PakLingoLogo
          size="lg"
          showTagline={true}
          taglineText={t('brand.tagline', "AI for Pakistan's Languages")}
        />
        <div className="w-40 h-1 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-emerald-600 animate-shimmer" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`h-dvh w-full max-w-full min-w-0 overflow-hidden flex font-sans transition-colors duration-200 bg-[var(--app-bg)] text-[var(--text-primary)] ${fontSizeClass}`}
    >
      {/* Left Workspace Navigation Sidebar */}
      <WorkspaceSidebar
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        isCollapsedDesktop={isDesktopSidebarCollapsed}
        onToggleCollapseDesktop={handleToggleCollapseDesktop}
        currentPage={currentPage}
        onSelectPage={handleSelectPage}
        onNewChat={handleNewChat}
        conversations={sidebarConversations}
        activeConversationId={activeSidebarConv?.id}
        onSelectConversation={handleSelectConversationFromSidebar}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
      />

      {/* Right Main Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0 h-dvh overflow-hidden bg-[var(--app-bg)]">
        {/* Compact Workspace Top Bar */}
        <WorkspaceTopBar
          currentPage={currentPage}
          activeChatTitle={activeSidebarConv?.title}
          isSidebarCollapsedDesktop={isDesktopSidebarCollapsed}
          onToggleSidebarDesktop={handleToggleCollapseDesktop}
          onOpenSidebarMobile={() => setIsMobileSidebarOpen(true)}
          onNewChat={handleNewChat}
          selectedLanguage={selectedLanguage}
          onSelectLanguage={setSelectedLanguage}
          onOpenAuthModal={() => setIsAuthModalOpen(true)}
        />

        {/* Demo Mode Notice Banner (Compact, non-intrusive) */}
        {user && user.isDemo && (
          <div
            id="demo-mode-active-banner"
            className="shrink-0 bg-[var(--surface-secondary)] border-b border-[var(--border)] px-4 py-1.5 text-xs text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center font-bold text-[10px] uppercase tracking-wider bg-amber-500/15 text-amber-800 dark:text-amber-300 px-2 py-0.5 rounded-md border border-amber-500/30 shrink-0">
                <span>{t('app.demoModeBadge', 'Demo Mode')}</span>
              </span>
              <span className="text-[11px] sm:text-xs text-[var(--text-secondary)] truncate">
                {t('app.signedInAsTesting', 'Signed in as {name} for testing.').replace('{name}', user.name)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="text-[11px] sm:text-xs font-semibold text-[var(--accent-text)] hover:underline underline-offset-2 cursor-pointer shrink-0 inline-flex items-center gap-1"
            >
              <span>{t('app.signInRealAccount', 'Sign in with real account')}</span>
              <span aria-hidden="true" className="rtl:inline ltr:hidden">←</span>
              <span aria-hidden="true" className="ltr:inline rtl:hidden">→</span>
            </button>
          </div>
        )}

        {/* Unverified Email Alert Banner */}
        {user && !user.isDemo && user.provider !== 'google' && !user.emailVerified && !dismissVerifyBanner && user.email && (
          <div
            id="email-verification-banner"
            className="shrink-0 bg-[var(--surface-secondary)] border-b border-[var(--border)] px-4 py-2 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <div className="w-6 h-6 rounded-lg bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] flex items-center justify-center shrink-0">
                <Mail className="w-3.5 h-3.5" />
              </div>
              <div className="flex-1 text-[12px] leading-snug">
                <span className="text-[var(--text-secondary)]">
                  {t('app.emailVerifyRequired', 'Email verification required for {email}. Please check your inbox.').split('{email}')[0]}
                  <Bdi dir="ltr" className="font-semibold text-[var(--text-primary)]">{user.email}</Bdi>
                  {t('app.emailVerifyRequired', 'Email verification required for {email}. Please check your inbox.').split('{email}')[1] || ''}
                </span>
                {verifyNotice && (
                  <span className="ms-2 font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded text-[11px]">
                    {verifyNotice}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                id="resend-verification-btn"
                type="button"
                onClick={async () => {
                  setIsResending(true);
                  const res = await resendVerification(user.email);
                  setIsResending(false);
                  setVerifyNotice(res.message || t('app.verificationResent', 'Verification link resent.'));
                }}
                disabled={isResending}
                className="px-3 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isResending ? 'animate-spin text-[var(--accent)]' : ''}`} />
                <span>{isResending ? t('app.sending', 'Sending...') : t('app.resendLink', 'Resend Link')}</span>
              </button>
              <button
                id="dismiss-verification-btn"
                type="button"
                onClick={() => setDismissVerifyBanner(true)}
                className="p-1 rounded-lg hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title={t('app.dismissBanner', 'Dismiss banner')}
                aria-label={t('app.dismissBanner', 'Dismiss banner')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Dynamic Module / Chat Workspace */}
        <main
          id="main-app-content"
          role="main"
          className="flex-1 min-h-0 w-full flex flex-col overflow-hidden"
        >
          {isChatView ? (
            <AIAssistant
              selectedLanguage={selectedLanguage}
              onSelectLanguage={setSelectedLanguage}
              initialPrompt={initialAssistantPrompt}
              initialAttachments={initialAssistantAttachments}
              initialConversationId={initialConversationId}
              newChatTrigger={newChatTrigger}
              onClearInitialConversation={() => setInitialConversationId(undefined)}
              onClearInitialPrompt={() => {
                setInitialAssistantPrompt(undefined);
                setInitialAssistantAttachments(undefined);
              }}
              onConversationsChanged={refreshConversations}
              onActiveConversationChange={setActiveSidebarConv}
              onSavedToLibrary={refreshConversations}
            />
          ) : (
            <div ref={mainScrollRef} className="flex-1 overflow-y-auto custom-scrollbar">
              <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-5">
                {currentPage === 'images' && (
                  <ImagesPage
                    selectedLanguage={selectedLanguage}
                    onImageSavedToLibrary={refreshConversations}
                  />
                )}

                {currentPage === 'library' && (
                  <LibraryPage
                    onOpenConversation={handleOpenConversation}
                    onSelectPage={handleSelectPage}
                    onWorkspaceMutated={refreshConversations}
                  />
                )}

                {(currentPage === 'translate' || currentPage === 'translator') && (
                  <LiveTranslator selectedLanguage={selectedLanguage} />
                )}

                {currentPage === 'tools' && (
                  <ToolsPage onSelectPage={handleSelectPage} />
                )}

                {(currentPage === 'documents' ||
                  currentPage === 'ocr-documents' ||
                  (currentPage as string) === 'ocr') && (
                  <OCRDocumentIntelligence selectedLanguage={selectedLanguage} />
                )}

                {(currentPage === 'history' || currentPage === 'dashboard') && (
                  <HistoryPage
                    onSelectPage={handleSelectPage}
                    onOpenConversation={handleOpenConversation}
                  />
                )}

                {currentPage === 'blog' && (
                  <BlogPage onSelectPage={handleSelectPage} />
                )}

                {currentPage === 'government' && (
                  <GovernmentAssistant selectedLanguage={selectedLanguage} />
                )}

                {(currentPage === 'student' || currentPage === 'student-dashboard') && (
                  <StudentDashboard
                    onSelectPage={handleSelectPage}
                    selectedLanguage={selectedLanguage}
                  />
                )}

                {(currentPage === 'faculty' || currentPage === 'faculty-dashboard') &&
                  (user?.role === 'faculty' || user?.role === 'admin' ? (
                    <FacultyDashboard
                      onSelectPage={handleSelectPage}
                      selectedLanguage={selectedLanguage}
                    />
                  ) : (
                    <div className="max-w-md mx-auto py-16 px-4 text-center space-y-4">
                      <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/20">
                        <Lock className="w-7 h-7" />
                      </div>
                      <h2 className="text-xl font-bold text-[var(--text-primary)]">
                        {t('auth.loginRequired', 'Faculty Authorization Required')}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {isAuthenticated
                          ? t(
                              'app.facultyRoleMissing',
                              'Your current account does not have Faculty or Administrator privileges. Contact an administrator to upgrade your account role.'
                            )
                          : t(
                              'auth.loginRequiredDesc',
                              'Please sign in with an authorized Faculty or Administrator account to access educator authoring tools.'
                            )}
                      </p>
                      <div className="pt-2 flex flex-wrap justify-center gap-3">
                        {!isAuthenticated && (
                          <button
                            type="button"
                            onClick={() => {
                              setIntendedPage('faculty');
                              setIsAuthModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-all cursor-pointer"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>{t('auth.signInOrCreate', 'Sign In')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleNewChat}
                          className="px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] text-xs font-medium hover:bg-[var(--surface-hover)] transition-all cursor-pointer"
                        >
                          {t('assistant.newChat', 'Return to New Chat')}
                        </button>
                      </div>
                    </div>
                  ))}

                {currentPage === 'teacher' && (
                  <AITeacher selectedLanguage={selectedLanguage} />
                )}

                {currentPage === 'medical' && (
                  <MedicalAssistant selectedLanguage={selectedLanguage} />
                )}

                {currentPage === 'farmer' && (
                  <FarmerAssistant selectedLanguage={selectedLanguage} />
                )}

                {currentPage === 'legal' && (
                  <LegalAssistant selectedLanguage={selectedLanguage} />
                )}

                {currentPage === 'fake-news' && (
                  <FakeNewsDetector selectedLanguage={selectedLanguage} />
                )}

                {currentPage === 'sign-language' && (
                  <SignLanguageAssistant selectedLanguage={selectedLanguage} />
                )}

                {(currentPage === 'voice-assistant' ||
                  currentPage === 'voice' ||
                  currentPage === 'tts-stt') && (
                  <VoiceAssistant
                    selectedLanguage={selectedLanguage}
                    initialMode={currentPage === 'tts-stt' ? 'tts' : 'assistant'}
                  />
                )}

                {currentPage === 'settings' && (
                  <Settings
                    selectedLanguage={selectedLanguage}
                    onLanguageChange={setSelectedLanguage}
                    highContrast={accessibility.highContrast}
                    onToggleHighContrast={() =>
                      handleUpdateAccessibility({ highContrast: !accessibility.highContrast })
                    }
                    simpleMode={accessibility.simpleMode}
                    onToggleSimpleMode={() =>
                      handleUpdateAccessibility({ simpleMode: !accessibility.simpleMode })
                    }
                    accessibility={accessibility}
                    onUpdateAccessibility={handleUpdateAccessibility}
                  />
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Global Voice Settings Modal */}
      <VoiceSettingsModal />

      {/* Auth Modal Overlay: displays LoginScreen when user opts in */}
      <AnimatePresence>
        {isAuthModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 overflow-hidden bg-[var(--background)] selection:bg-[var(--accent)] selection:text-white"
            role="dialog"
            aria-modal="true"
            aria-label={t('app.authDialogLabel', 'Account Authentication')}
          >
            <LoginScreen
              selectedLanguage={selectedLanguage}
              onSelectLanguage={setSelectedLanguage}
              onClose={handleCloseAuthModal}
              onLoginSuccess={handleLoginSuccess}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function isCurrentAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const search = window.location.search.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return (
    path.startsWith('/admin') ||
    search.includes('admin=true') ||
    hash.startsWith('#/admin') ||
    hash.startsWith('#admin')
  );
}

export default function App() {
  const [isAdmin, setIsAdmin] = useState(isCurrentAdminRoute);

  useEffect(() => {
    const handleRouteChange = () => {
      setIsAdmin(isCurrentAdminRoute());
    };

    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, []);

  if (isAdmin) {
    return (
      <ThemeProvider>
        <LanguageProvider>
          <AdminApp />
        </LanguageProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <VoiceSettingsProvider>
        <AuthProvider>
          <LanguageProvider>
            <AppContent />
          </LanguageProvider>
        </AuthProvider>
      </VoiceSettingsProvider>
    </ThemeProvider>
  );
}
