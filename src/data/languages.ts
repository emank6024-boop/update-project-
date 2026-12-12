import { SupportedLanguage, LanguageCode } from '../types';

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  {
    code: 'ur',
    name: 'Urdu',
    nativeName: 'اردو',
    script: 'rtl',
    region: 'National / All Pakistan',
    coverageStatus: 'complete',
    flag: '🇵🇰',
  },
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    script: 'ltr',
    region: 'Official / Global',
    coverageStatus: 'complete',
    flag: '🌐',
  },
  {
    code: 'roman_ur',
    name: 'Roman Urdu',
    nativeName: 'Roman Urdu',
    script: 'ltr',
    region: 'Digital / Youth',
    coverageStatus: 'complete',
    flag: '📱',
  },
  {
    code: 'pa',
    name: 'Punjabi',
    nativeName: 'پنجابی',
    script: 'rtl',
    region: 'Punjab',
    coverageStatus: 'complete',
    flag: '🌾',
  },
  {
    code: 'sd',
    name: 'Sindhi',
    nativeName: 'سنڌي',
    script: 'rtl',
    region: 'Sindh',
    coverageStatus: 'complete',
    flag: '🏺',
  },
  {
    code: 'ps',
    name: 'Pashto',
    nativeName: 'پښتو',
    script: 'rtl',
    region: 'Khyber Pakhtunkhwa',
    coverageStatus: 'complete',
    flag: '⛰️',
  },
  {
    code: 'bal',
    name: 'Balochi',
    nativeName: 'بلوچی',
    script: 'rtl',
    region: 'Balochistan',
    coverageStatus: 'complete',
    flag: '🏜️',
  },
  {
    code: 'skr',
    name: 'Saraiki',
    nativeName: 'سرائیکی',
    script: 'rtl',
    region: 'South Punjab',
    coverageStatus: 'partial',
    flag: '☀️',
  },
  {
    code: 'hnd',
    name: 'Hindko',
    nativeName: 'ہندکو',
    script: 'rtl',
    region: 'Hazara / Peshawar',
    coverageStatus: 'partial',
    flag: '🌲',
  },
  {
    code: 'ks',
    name: 'Kashmiri',
    nativeName: 'کشمیری',
    script: 'rtl',
    region: 'Azad Kashmir',
    coverageStatus: 'partial',
    flag: '🍁',
  },
  {
    code: 'brh',
    name: 'Brahui',
    nativeName: 'براہوئی',
    script: 'rtl',
    region: 'Balochistan / Kalat',
    coverageStatus: 'partial',
    flag: '🦅',
  },
];

export function normalizeLanguageCode(code?: string): LanguageCode {
  if (!code) return 'ur';
  const clean = code.toLowerCase().trim();
  if (clean === 'roman') return 'roman_ur';
  if (SUPPORTED_LANGUAGES.some((l) => l.code === clean)) {
    return clean as LanguageCode;
  }
  return 'ur';
}

export function getLanguageByCode(code: LanguageCode): SupportedLanguage {
  const normalized = normalizeLanguageCode(code);
  return SUPPORTED_LANGUAGES.find((l) => l.code === normalized) || SUPPORTED_LANGUAGES[0];
}

const LOCALIZED_LANGUAGE_NAMES: Record<string, Record<string, string>> = {
  en: {
    ur: 'Urdu',
    en: 'English',
    roman_ur: 'Roman Urdu',
    pa: 'Punjabi',
    sd: 'Sindhi',
    ps: 'Pashto',
    bal: 'Balochi',
    skr: 'Saraiki',
    hnd: 'Hindko',
    ks: 'Kashmiri',
    brh: 'Brahui',
  },
  ur: {
    ur: 'اردو',
    en: 'انگریزی',
    roman_ur: 'رومن اردو',
    pa: 'پنجابی',
    sd: 'سندھی',
    ps: 'پشتو',
    bal: 'بلوچی',
    skr: 'سرائیکی',
    hnd: 'ہندکو',
    ks: 'کشمیری',
    brh: 'براہوئی',
  },
  ps: {
    ur: 'اردو',
    en: 'انګلیسي',
    roman_ur: 'رومن اردو',
    pa: 'پنجابي',
    sd: 'سندهي',
    ps: 'پښتو',
    bal: 'بلوڅي',
    skr: 'سرائیکي',
    hnd: 'هندکو',
    ks: 'کشمیري',
    brh: 'براهوي',
  },
  roman_ur: {
    ur: 'Urdu',
    en: 'English',
    roman_ur: 'Roman Urdu',
    pa: 'Punjabi',
    sd: 'Sindhi',
    ps: 'Pashto',
    bal: 'Balochi',
    skr: 'Saraiki',
    hnd: 'Hindko',
    ks: 'Kashmiri',
    brh: 'Brahui',
  },
  pa: {
    ur: 'اردو',
    en: 'انگریزی',
    roman_ur: 'رومن اردو',
    pa: 'پنجابی',
    sd: 'سندھی',
    ps: 'پشتو',
    bal: 'بلوچی',
    skr: 'سرائیکی',
    hnd: 'ہندکو',
    ks: 'کشمیری',
    brh: 'براہوئی',
  },
  sd: {
    ur: 'اردو',
    en: 'انگريزي',
    roman_ur: 'رومن اردو',
    pa: 'پنجابي',
    sd: 'سنڌي',
    ps: 'پشتو',
    bal: 'بلوچي',
    skr: 'سرائيڪي',
    hnd: 'هندڪو',
    ks: 'ڪشميري',
    brh: 'براهوئي',
  },
  bal: {
    ur: 'اُردو',
    en: 'انگریزی',
    roman_ur: 'رومن اُردو',
    pa: 'پنجابی',
    sd: 'سندھی',
    ps: 'پشتو',
    bal: 'بلوچی',
    skr: 'سرائیکی',
    hnd: 'ہندکو',
    ks: 'کشمیری',
    brh: 'براہوئی',
  },
  skr: {
    ur: 'اردو',
    en: 'انگریزی',
    roman_ur: 'رومن اردو',
    pa: 'پنجابی',
    sd: 'سندھی',
    ps: 'پشتو',
    bal: 'بلوچی',
    skr: 'سرائیکی',
    hnd: 'ہندکو',
    ks: 'کشمیری',
    brh: 'براہوئی',
  },
  hnd: {
    ur: 'اردو',
    en: 'انگریزی',
    roman_ur: 'رومن اردو',
    pa: 'پنجابی',
    sd: 'سندھی',
    ps: 'پشتو',
    bal: 'بلوچی',
    skr: 'سرائیکی',
    hnd: 'ہندکو',
    ks: 'کشمیری',
    brh: 'براہوئی',
  },
  ks: {
    ur: 'اردو',
    en: 'انگریزی',
    roman_ur: 'رومن اردو',
    pa: 'پنجابی',
    sd: 'سندھی',
    ps: 'پشتو',
    bal: 'بلوچی',
    skr: 'سرائیکی',
    hnd: 'ہندکو',
    ks: 'کٲشُر',
    brh: 'براہوئی',
  },
  brh: {
    ur: 'اُردو',
    en: 'انگریزی',
    roman_ur: 'رومن اُردو',
    pa: 'پنجابی',
    sd: 'سندھی',
    ps: 'پشتو',
    bal: 'بلوچی',
    skr: 'سرائیکی',
    hnd: 'ہندکو',
    ks: 'کشمیری',
    brh: 'براہوئی',
  },
};

export function getLocalizedLanguageDisplay(targetCode: LanguageCode, uiLang: LanguageCode): string {
  const normTarget = normalizeLanguageCode(targetCode);
  const normUi = normalizeLanguageCode(uiLang);
  const table = LOCALIZED_LANGUAGE_NAMES[normUi] || LOCALIZED_LANGUAGE_NAMES.en;
  if (table && table[normTarget]) {
    return table[normTarget];
  }
  const info = getLanguageByCode(normTarget);
  return normUi === 'en' || normUi === 'roman_ur' ? info.name : info.nativeName;
}

