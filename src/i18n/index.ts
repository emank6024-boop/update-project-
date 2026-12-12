/**
 * PakLingo AI - Central Internationalization (i18n) Engine
 *
 * Powered by i18next + react-i18next with flat-key namespace lookup,
 * {param} & {{param}} interpolation, pluralization, missing-key warnings,
 * and RTL/BCP-47 script helpers across all 11 supported languages.
 */

import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { LanguageCode } from '../types';
import { TranslationDictionary } from './types';
import { enTranslations } from './locales/en';
import { urTranslations } from './locales/ur';
import { sdTranslations } from './locales/sd';
import { balTranslations } from './locales/bal';
import { paTranslations } from './locales/pa';
import { psTranslations } from './locales/ps';
import { romanUrTranslations } from './locales/roman_ur';
import { skrTranslations } from './locales/skr';
import { hndTranslations } from './locales/hnd';
import { ksTranslations } from './locales/ks';
import { brhTranslations } from './locales/brh';

export const LOCALES: Record<string, TranslationDictionary> = {
  en: enTranslations,
  ur: urTranslations,
  sd: sdTranslations,
  bal: balTranslations,
  pa: paTranslations,
  ps: psTranslations,
  skr: skrTranslations,
  hnd: hndTranslations,
  ks: ksTranslations,
  brh: brhTranslations,
  roman_ur: romanUrTranslations,
  roman: romanUrTranslations,
};

// Languages using Right-To-Left Arabic / Perso-Arabic scripts in Pakistan
export const RTL_LANGUAGES: LanguageCode[] = [
  'ur',
  'sd',
  'bal',
  'pa',
  'ps',
  'skr',
  'hnd',
  'ks',
  'brh',
];

export function isLanguageRTL(lang: LanguageCode): boolean {
  return RTL_LANGUAGES.includes(lang);
}

// BCP-47 Speech Recognition and Synthesis Codes
export const LANGUAGE_BCP47_MAP: Record<string, string> = {
  ur: 'ur-PK',
  en: 'en-US',
  pa: 'pa-PK',
  sd: 'sd-PK',
  ps: 'ps-PK',
  bal: 'bal-PK',
  skr: 'ur-PK',
  hnd: 'ur-PK',
  ks: 'ur-PK',
  brh: 'ur-PK',
  roman_ur: 'ur-PK',
  roman: 'ur-PK',
};

export function getLanguageBCP47(lang: string): string {
  return LANGUAGE_BCP47_MAP[lang] || 'ur-PK';
}

const i18nResources = Object.fromEntries(
  Object.entries(LOCALES).map(([code, dict]) => [code, { translation: dict }])
);

const initialLang =
  typeof window !== 'undefined'
    ? (() => {
        try {
          const saved = localStorage.getItem('paklingo_selected_language');
          if (saved === 'roman') return 'roman_ur';
          if (saved && LOCALES[saved]) return saved;
        } catch {
          // ignore
        }
        return 'ur';
      })()
    : 'ur';

if (!i18next.isInitialized) {
  i18next.use(initReactI18next).init({
    resources: i18nResources,
    lng: initialLang,
    fallbackLng: ['ur', 'en'],
    keySeparator: false,
    nsSeparator: false,
    returnNull: false,
    returnEmptyString: false,
    interpolation: {
      escapeValue: false,
      prefix: '{',
      suffix: '}',
    },
    react: {
      useSuspense: false,
    },
  });
}

export const i18n = i18next;

// Warn once per missing key in development to avoid console flooding
const warnedMissingKeys = new Set<string>();

function interpolateParams(
  rawText: string,
  params?: Record<string, string | number>
): string {
  if (!params || typeof rawText !== 'string') return rawText;
  let result = rawText;
  for (const [pKey, pVal] of Object.entries(params)) {
    const valStr = String(pVal);
    result = result
      .replace(new RegExp(`\\{\\{${pKey}\\}\\}`, 'g'), valStr)
      .replace(new RegExp(`\\{${pKey}\\}`, 'g'), valStr);
  }
  return result;
}

/**
 * Translate a key into the given language with optional fallback text and parameter interpolation.
 * Supports both `{key}` and `{{key}}` placeholders, optional plural forms (`key_one`/`key_other` when `count` is provided),
 * and calling either `(key, lang, 'Fallback', { count })` or `(key, lang, { count })`.
 */
export function translate(
  key: string,
  lang: LanguageCode,
  fallbackOrParams?: string | Record<string, string | number>,
  params?: Record<string, string | number>
): string {
  const fallback = typeof fallbackOrParams === 'string' ? fallbackOrParams : undefined;
  const resolvedParams =
    typeof fallbackOrParams === 'object' && fallbackOrParams !== null
      ? fallbackOrParams
      : params;

  const normalizedLang = lang === 'roman' ? 'roman_ur' : lang;
  const dictionary = LOCALES[normalizedLang] || LOCALES['ur'];

  let lookupKey = key;
  if (
    resolvedParams &&
    typeof resolvedParams.count === 'number'
  ) {
    const pluralKey = resolvedParams.count === 1 ? `${key}_one` : `${key}_other`;
    if (
      dictionary?.[pluralKey] ||
      LOCALES['ur']?.[pluralKey] ||
      LOCALES['en']?.[pluralKey]
    ) {
      lookupKey = pluralKey;
    }
  }

  let text = dictionary?.[lookupKey];

  // Fallback chain: requested lang -> ur -> en -> explicit fallback -> key
  if (!text) {
    if (normalizedLang !== 'ur' && LOCALES['ur']?.[lookupKey]) {
      text = LOCALES['ur'][lookupKey];
    } else if (LOCALES['en']?.[lookupKey]) {
      text = LOCALES['en'][lookupKey];
    } else if (fallback !== undefined) {
      text = fallback;
    } else {
      text = key;

      if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
        const warnToken = `${normalizedLang}:${key}`;
        if (!warnedMissingKeys.has(warnToken)) {
          warnedMissingKeys.add(warnToken);
          console.warn(
            `[PakLingo i18n] Missing translation key "${key}" for language "${normalizedLang}".`
          );
        }
      }
    }
  }

  return interpolateParams(text, resolvedParams);
}

/**
 * Audit helper to verify key completeness across all supported locales during testing.
 */
export function auditMissingKeys(): Record<string, string[]> {
  const baselineKeys = Object.keys(enTranslations);
  const report: Record<string, string[]> = {};

  for (const [code, dict] of Object.entries(LOCALES)) {
    if (code === 'roman') continue;
    const missing = baselineKeys.filter((k) => !dict[k]);
    if (missing.length > 0) {
      report[code] = missing;
    }
  }

  return report;
}
