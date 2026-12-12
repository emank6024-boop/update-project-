import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { I18nextProvider } from 'react-i18next';
import { LanguageCode, SupportedLanguage } from '../types';
import { getLanguageByCode, normalizeLanguageCode } from '../data/languages';
import { translate, isLanguageRTL, getLanguageBCP47, i18n } from '../i18n';
import { useOptionalAuth } from './AuthContext';

interface LanguageContextType {
  selectedLanguage: LanguageCode;
  setSelectedLanguage: (lang: LanguageCode) => void;
  isRTL: boolean;
  dir: 'rtl' | 'ltr';
  bcp47: string;
  currentLanguage: SupportedLanguage;
  t: (key: string, fallback?: string, params?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LANGUAGE_STORAGE_KEY = 'paklingo_selected_language';

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const auth = useOptionalAuth();
  const lastSyncedUserIdRef = useRef<string | null>(null);

  const [selectedLanguage, setSelectedLanguageState] = useState<LanguageCode>(() => {
    if (typeof window === 'undefined') return 'ur';
    try {
      const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (stored) {
        return normalizeLanguageCode(stored);
      }
    } catch {
      // ignore
    }
    return 'ur';
  });

  // Sync account-level language preference on login / account switch
  useEffect(() => {
    const authUser = auth?.user;
    if (!authUser) {
      lastSyncedUserIdRef.current = null;
      return;
    }

    if (lastSyncedUserIdRef.current === authUser.id) return;
    lastSyncedUserIdRef.current = authUser.id;

    if (authUser.preferredLanguage) {
      const normalized = normalizeLanguageCode(authUser.preferredLanguage);
      setSelectedLanguageState(normalized);
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
      } catch {
        // ignore
      }
      if (i18n.language !== normalized) {
        i18n.changeLanguage(normalized).catch(() => {});
      }
    }
  }, [auth?.user]);

  // Cross-tab synchronization via storage event
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LANGUAGE_STORAGE_KEY && e.newValue) {
        const normalized = normalizeLanguageCode(e.newValue);
        setSelectedLanguageState(normalized);
        if (i18n.language !== normalized) {
          i18n.changeLanguage(normalized).catch(() => {});
        }
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setSelectedLanguage = useCallback(
    (lang: LanguageCode) => {
      const normalized = normalizeLanguageCode(lang);
      setSelectedLanguageState(normalized);
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
      } catch {
        // ignore
      }
      if (i18n.language !== normalized) {
        i18n.changeLanguage(normalized).catch(() => {});
      }
      if (auth?.isAuthenticated && auth.updateLanguagePreference) {
        auth.updateLanguagePreference(normalized).catch(() => {});
      }
    },
    [auth]
  );

  const isRTL = useMemo(() => isLanguageRTL(selectedLanguage), [selectedLanguage]);
  const dir: 'rtl' | 'ltr' = isRTL ? 'rtl' : 'ltr';
  const bcp47 = useMemo(() => getLanguageBCP47(selectedLanguage), [selectedLanguage]);
  const currentLanguage = useMemo(() => getLanguageByCode(selectedLanguage), [selectedLanguage]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = selectedLanguage;
      document.documentElement.dir = dir;
      document.documentElement.setAttribute('data-language', selectedLanguage);
    }
    if (i18n.language !== selectedLanguage) {
      i18n.changeLanguage(selectedLanguage).catch(() => {});
    }
  }, [selectedLanguage, dir]);

  const t = useCallback(
    (key: string, fallback?: string, params?: Record<string, string | number>): string => {
      return translate(key, selectedLanguage, fallback, params);
    },
    [selectedLanguage]
  );

  const value = useMemo(
    () => ({
      selectedLanguage,
      setSelectedLanguage,
      isRTL,
      dir,
      bcp47,
      currentLanguage,
      t,
    }),
    [selectedLanguage, setSelectedLanguage, isRTL, dir, bcp47, currentLanguage, t]
  );

  return (
    <I18nextProvider i18n={i18n}>
      <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
    </I18nextProvider>
  );
};

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
