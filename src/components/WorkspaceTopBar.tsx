import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  PanelLeftOpen,
  Plus,
  Globe2,
  ChevronDown,
  Check,
  Sun,
  Moon,
  LogIn,
} from 'lucide-react';
import { LanguageCode, PageId } from '../types';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../data/languages';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { PakLingoMark } from './PakLingoLogo';

export interface WorkspaceTopBarProps {
  currentPage: PageId;
  activeChatTitle?: string;
  isSidebarCollapsedDesktop: boolean;
  onToggleSidebarDesktop: () => void;
  onOpenSidebarMobile: () => void;
  onNewChat: () => void;
  selectedLanguage: LanguageCode;
  onSelectLanguage: (lang: LanguageCode) => void;
  onOpenAuthModal: () => void;
}

const PAGE_TITLES: Record<PageId, { key: string; defaultLabel: string }> = {
  home: { key: 'assistant.newChat', defaultLabel: 'PakLingo AI' },
  chat: { key: 'sidebar.generalAssistant', defaultLabel: 'General AI Assistant' },
  'ai-assistant': { key: 'sidebar.generalAssistant', defaultLabel: 'General AI Assistant' },
  images: { key: 'sidebar.images', defaultLabel: 'Images' },
  library: { key: 'sidebar.library', defaultLabel: 'Library' },
  teacher: { key: 'sidebar.aiTeacher', defaultLabel: 'AI Teacher' },
  medical: { key: 'sidebar.medicalAssistant', defaultLabel: 'Medical Assistant' },
  legal: { key: 'sidebar.legalAssistant', defaultLabel: 'Legal Assistant' },
  farmer: { key: 'sidebar.farmerAssistant', defaultLabel: 'Farmer Assistant' },
  government: { key: 'sidebar.governmentAssistant', defaultLabel: 'Government Assistant' },
  'fake-news': { key: 'sidebar.fakeNewsDetector', defaultLabel: 'Fake News Detector' },
  translate: { key: 'sidebar.liveTranslator', defaultLabel: 'Live Translator' },
  translator: { key: 'sidebar.liveTranslator', defaultLabel: 'Live Translator' },
  'voice-assistant': { key: 'sidebar.voiceAssistant', defaultLabel: 'Voice Assistant' },
  voice: { key: 'sidebar.voiceAssistant', defaultLabel: 'Voice Assistant' },
  'tts-stt': { key: 'sidebar.voiceAssistant', defaultLabel: 'Voice Assistant' },
  'sign-language': { key: 'sidebar.signLanguage', defaultLabel: 'Sign Language Assistant' },
  documents: { key: 'sidebar.ocrDocuments', defaultLabel: 'OCR & Document Intelligence' },
  'ocr-documents': { key: 'sidebar.ocrDocuments', defaultLabel: 'OCR & Document Intelligence' },
  ocr: { key: 'sidebar.ocrDocuments', defaultLabel: 'OCR & Document Intelligence' },
  student: { key: 'sidebar.studentDashboard', defaultLabel: 'Student Dashboard' },
  'student-dashboard': { key: 'sidebar.studentDashboard', defaultLabel: 'Student Dashboard' },
  faculty: { key: 'sidebar.facultyDashboard', defaultLabel: 'Faculty Dashboard' },
  'faculty-dashboard': { key: 'sidebar.facultyDashboard', defaultLabel: 'Faculty Dashboard' },
  blog: { key: 'sidebar.blogResources', defaultLabel: 'Blog & Learning Resources' },
  tools: { key: 'sidebar.tools', defaultLabel: 'Tools' },
  history: { key: 'sidebar.history', defaultLabel: 'History' },
  dashboard: { key: 'sidebar.history', defaultLabel: 'History' },
  settings: { key: 'sidebar.settings', defaultLabel: 'Settings' },
};

export const WorkspaceTopBar: React.FC<WorkspaceTopBarProps> = ({
  currentPage,
  activeChatTitle,
  isSidebarCollapsedDesktop,
  onToggleSidebarDesktop,
  onOpenSidebarMobile,
  onNewChat,
  selectedLanguage,
  onSelectLanguage,
  onOpenAuthModal,
}) => {
  const { isRTL, t, setSelectedLanguage: setGlobalLanguage } = useLanguage();
  const { isDark, toggleTheme } = useTheme();
  const { user, isAuthenticated } = useAuth();

  const [isLangOpen, setIsLangOpen] = useState(false);
  const langDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (langDropdownRef.current && !langDropdownRef.current.contains(e.target as Node)) {
        setIsLangOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsLangOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const activeLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === selectedLanguage) || SUPPORTED_LANGUAGES[0];

  const pageMeta = PAGE_TITLES[currentPage] || PAGE_TITLES.chat;
  const isChatView = currentPage === 'chat' || currentPage === 'ai-assistant';
  const headingText =
    isChatView && activeChatTitle
      ? activeChatTitle
      : t(pageMeta.key, pageMeta.defaultLabel);

  const handleLanguageSelect = (code: LanguageCode) => {
    onSelectLanguage(code);
    setGlobalLanguage(code);
    setIsLangOpen(false);
  };

  return (
    <header
      id="workspace-topbar"
      dir={isRTL ? 'rtl' : 'ltr'}
      className="h-13 shrink-0 w-full border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md px-3 sm:px-4 flex items-center justify-between gap-2 z-20"
    >
      {/* Left/Start: Sidebar Toggle + Active Module / Chat Title + Quick New Chat */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenSidebarMobile}
          aria-label={t('topbar.openSidebar', 'Open navigation menu')}
          title={t('topbar.openSidebar', 'Open navigation menu')}
          className="lg:hidden p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] cursor-pointer shrink-0"
        >
          <Menu className="w-4 h-4" />
        </button>

        {isSidebarCollapsedDesktop && (
          <button
            type="button"
            onClick={onToggleSidebarDesktop}
            title={t('topbar.openSidebar', 'Expand sidebar')}
            aria-label={t('topbar.openSidebar', 'Expand sidebar')}
            className="hidden lg:inline-flex p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <PanelLeftOpen className="w-4 h-4 rtl:rotate-180" />
          </button>
        )}

        <div className={`flex items-center gap-2 min-w-0 ${isSidebarCollapsedDesktop ? '' : 'lg:hidden'}`}>
          <PakLingoMark size="xs" />
        </div>

        <h1 dir="auto" className="text-sm font-semibold text-[var(--text-primary)] truncate">
          {headingText}
        </h1>

        {(!isChatView || activeChatTitle) && (
          <button
            type="button"
            onClick={onNewChat}
            title={t('topbar.newChat', 'Start New Chat')}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>{t('assistant.newChat', 'New Chat')}</span>
          </button>
        )}
      </div>

      {/* Right/End: Language Selector + Light/Dark Toggle + Sign In (if guest) */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <div ref={langDropdownRef} className="relative">
          <button
            type="button"
            id="main-language-selector-button"
            onClick={() => setIsLangOpen((prev) => !prev)}
            aria-label={t('nav.selectLanguage', 'Select interface language')}
            className="h-8 flex items-center gap-1.5 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-xs text-[var(--text-primary)] transition-colors cursor-pointer max-w-[140px] sm:max-w-none"
          >
            <Globe2 className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
            <span className="font-semibold truncate">{getLocalizedLanguageDisplay(activeLang.code, selectedLanguage)}</span>
            <ChevronDown
              className={`w-3 h-3 text-[var(--text-muted)] shrink-0 transition-transform ${
                isLangOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isLangOpen && (
            <div className="absolute end-0 mt-2 w-68 max-w-[calc(100vw-1.5rem)] rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-xl py-1 z-50 max-h-88 overflow-y-auto">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border)]">
                {t('nav.selectLanguage', 'Interface & AI Language')}
              </div>
              {SUPPORTED_LANGUAGES.map((lang) => {
                const isSelected = selectedLanguage === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => handleLanguageSelect(lang.code)}
                    className={`w-full px-3 py-2 text-start flex items-center justify-between text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent-subtle)] font-semibold'
                        : 'text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span>{lang.flag || '🇵🇰'}</span>
                      <div className="min-w-0">
                        <div dir="auto" className="font-semibold text-[var(--text-primary)] truncate">
                          {getLocalizedLanguageDisplay(lang.code, selectedLanguage)}
                        </div>
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? t('topbar.lightModeTooltip', 'Switch to Light Mode') : t('topbar.darkModeTooltip', 'Switch to Dark Mode')}
          title={isDark ? t('topbar.lightModeTooltip', 'Switch to Light Mode') : t('topbar.darkModeTooltip', 'Switch to Dark Mode')}
          className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          {isDark ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-[var(--accent-text)]" />
          )}
        </button>

        {!isAuthenticated && !user && (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="h-8 px-2.5 rounded-lg bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] text-[var(--button-primary-text)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
            <span className="hidden sm:inline">{t('nav.signIn', 'Sign In')}</span>
          </button>
        )}
      </div>
    </header>
  );
};
