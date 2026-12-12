import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon,
  Palette,
  Globe2,
  Eye,
  Volume2,
  Check,
  Sun,
  Moon,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Pipette,
} from 'lucide-react';
import { LanguageCode, AccessibilitySettings } from '../../types';
import { SUPPORTED_LANGUAGES } from '../../data/languages';
import {
  useTheme,
  ACCENT_PRESETS,
  DEFAULT_ACCENT_HEX,
  DEFAULT_ACCENT_ID,
  isValidHexInput,
  normalizeHex,
} from '../../context/ThemeContext';
import { useVoiceSettings } from '../../context/VoiceSettingsContext';
import { useLanguage } from '../../context/LanguageContext';
import { Bdi } from '../../utils/bidi';

interface SettingsProps {
  selectedLanguage: LanguageCode;
  onLanguageChange: (lang: LanguageCode) => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  simpleMode: boolean;
  onToggleSimpleMode: () => void;
  accessibility?: AccessibilitySettings;
  onUpdateAccessibility?: (settings: Partial<AccessibilitySettings>) => void;
}

export const Settings: React.FC<SettingsProps> = ({
  selectedLanguage,
  onLanguageChange,
  highContrast,
  onToggleHighContrast,
  simpleMode,
  onToggleSimpleMode,
  accessibility,
  onUpdateAccessibility,
}) => {
  const {
    mode,
    setMode,
    isDark,
    accentId,
    accentColor,
    customHex,
    setAccentPreset,
    setCustomAccentColor,
    resetThemeToDefault,
    contrastInfo,
  } = useTheme();
  const { openVoiceModal, settings: voiceSettings, updateSettings: updateVoiceSettings } = useVoiceSettings();
  const { isRTL, t, setSelectedLanguage: setGlobalLanguage } = useLanguage();
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [hexDraft, setHexDraft] = useState(accentColor.toUpperCase());

  const fontSize = accessibility?.fontSize || 'md';
  const reducedMotion = Boolean(accessibility?.reducedMotion);
  const screenReaderMode = Boolean(accessibility?.screenReaderMode);
  const voiceFeedback = accessibility?.voiceFeedback ?? true;
  const speechRate = accessibility?.speechRate ?? voiceSettings.rate ?? 1.0;

  useEffect(() => {
    setHexDraft(accentColor.toUpperCase());
  }, [accentColor]);

  const showConfirmation = (msg: string) => {
    setSaveBanner(msg);
    setTimeout(() => setSaveBanner(null), 2600);
  };

  const handleLangChange = (code: LanguageCode) => {
    onLanguageChange(code);
    setGlobalLanguage(code);
    showConfirmation(t('settings.saveSuccess', 'Settings updated successfully.'));
  };

  const handleHexInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setHexDraft(val);
    if (isValidHexInput(val)) {
      setCustomAccentColor(normalizeHex(val));
    }
  };

  const handleHexInputBlur = () => {
    if (isValidHexInput(hexDraft)) {
      const norm = normalizeHex(hexDraft);
      setCustomAccentColor(norm);
      setHexDraft(norm.toUpperCase());
    } else {
      setHexDraft(accentColor.toUpperCase());
    }
  };

  const handleResetDefault = () => {
    resetThemeToDefault();
    setHexDraft(DEFAULT_ACCENT_HEX.toUpperCase());
    showConfirmation(
      t('settings.themeResetSuccess', 'Restored default PakLingo AI Emerald theme.')
    );
  };

  const isDefaultTheme = mode === 'light' && accentId === DEFAULT_ACCENT_ID;

  return (
    <div
      className="w-full space-y-6 py-4"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center border border-[var(--accent-border)]">
            <SettingsIcon className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('settings.title', 'Accessibility, Language & Theme Settings')}
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {t(
                'settings.subtitle',
                'Personalize your accent color, Light/Dark mode, interface language, and accessibility aids'
              )}
            </p>
          </div>
        </div>

        {/* Reset to Default Theme Button */}
        <button
          type="button"
          id="reset-default-theme-btn"
          onClick={handleResetDefault}
          disabled={isDefaultTheme}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-semibold text-[var(--text-primary)] transition-all cursor-pointer disabled:opacity-50 shadow-2xs"
          aria-label="Reset theme and accent color to PakLingo AI Emerald default"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[var(--accent-text)]" />
          <span>{t('settings.resetDefault', 'Reset to Default (Emerald)')}</span>
        </button>
      </div>

      {/* Semantic Save Notification Banner (Always semantic emerald green) */}
      {saveBanner && (
        <div
          role="status"
          className="keep-emerald status-success p-3 rounded-xl bg-[#10b981]/12 border border-[#10b981]/30 text-[#065f46] dark:text-[#6ee7b7] text-xs flex items-center gap-2 shadow-2xs"
        >
          <CheckCircle2 className="w-4 h-4 text-[#059669] dark:text-[#34d399] shrink-0" />
          <span className="font-semibold">{saveBanner}</span>
        </div>
      )}

      {/* 1. APPEARANCE MODE & CUSTOM THEME COLOR PICKER */}
      <section
        aria-labelledby="theme-color-heading"
        className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
              <Palette className="w-4 h-4 text-[var(--accent-text)]" />
              <h2 id="theme-color-heading">
                {t('settings.themeTitle', 'Theme Mode & Custom Accent Color')}
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {t(
                'settings.themeDesc',
                'Choose Light or Dark mode and any accent color. Text contrast is automatically validated for readability.'
              )}
            </p>
          </div>

          {/* Light / Dark Mode Segmented Switcher */}
          <div
            role="group"
            aria-label="Display Mode"
            className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]"
          >
            <button
              type="button"
              id="settings-light-mode-btn"
              onClick={() => setMode('light')}
              aria-pressed={!isDark}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                !isDark
                  ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>{t('nav.light', 'Light Mode')}</span>
            </button>
            <button
              type="button"
              id="settings-dark-mode-btn"
              onClick={() => setMode('dark')}
              aria-pressed={isDark}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                isDark
                  ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>{t('nav.dark', 'Dark Mode')}</span>
            </button>
          </div>
        </div>

        {/* Preset Accent Color Swatches */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
              {t('settings.presetColors', 'Preset Accent Colors')}
            </label>
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {t('settings.activeAccent', 'Active:')}{' '}
              <strong className="text-[var(--text-primary)]">
                {accentId === 'custom'
                  ? <>{t('settings.customAccentLabel', 'Custom')} (<Bdi dir="ltr">{accentColor.toUpperCase()}</Bdi>)</>
                  : ACCENT_PRESETS.find((p) => p.id === accentId)?.name || 'Emerald Green'}
              </strong>
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label={t('settings.presetColors', 'Preset Accent Colors')}
            className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-4 gap-3 min-w-0"
          >
            {ACCENT_PRESETS.map((preset) => {
              const isSelected = accentId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={`${preset.name} (${preset.hex})`}
                  onClick={() => setAccentPreset(preset.id)}
                  className={`p-3 rounded-xl border text-start transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                    isSelected
                      ? 'border-[var(--accent)] ring-2 ring-[var(--focus-ring)]/25 bg-[var(--accent-subtle)]'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="theme-swatch keep-white w-6 h-6 rounded-full border border-black/15 dark:border-white/20 shrink-0 flex items-center justify-center shadow-2xs"
                      style={{ backgroundColor: preset.hex }}
                    >
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-white drop-shadow-xs" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {preset.name}
                      </div>
                      <Bdi dir="ltr" className="text-[10px] font-mono text-[var(--text-secondary)] uppercase block">
                        {preset.hex}
                      </Bdi>
                    </div>
                  </div>
                  {isSelected && (
                    <span className="text-[10px] font-bold text-[var(--accent-text)] shrink-0">
                      {t('common.active', 'Active')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom HEX Color Picker */}
        <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label
                htmlFor="custom-hex-input"
                className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5"
              >
                <Pipette className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{t('settings.customColorPicker', 'Custom Accent Color Picker (HEX)')}</span>
              </label>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t(
                  'settings.customColorDesc',
                  'Pick any color from the spectrum or enter a 6-digit HEX code. Contrast is automatically protected.'
                )}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Native Color Input Swatch */}
              <label
                htmlFor="native-color-picker"
                className="relative flex items-center justify-center w-10 h-10 rounded-xl border-2 border-[var(--border)] cursor-pointer overflow-hidden shadow-xs shrink-0"
                title={t('settings.customColorPicker', 'Click to open color spectrum picker')}
              >
                <input
                  id="native-color-picker"
                  type="color"
                  value={accentColor}
                  onChange={(e) => {
                    setCustomAccentColor(e.target.value);
                    setHexDraft(e.target.value.toUpperCase());
                  }}
                  aria-label={t('settings.customColorPicker', 'Choose custom accent color')}
                  className="keep-custom absolute -inset-2 w-14 h-14 cursor-pointer border-0 p-0 bg-transparent"
                />
              </label>

              {/* Editable HEX Code Input */}
              <div className="flex items-center gap-1.5">
                <input
                  id="custom-hex-input"
                  type="text"
                  dir="ltr"
                  value={hexDraft}
                  onChange={handleHexInputChange}
                  onBlur={handleHexInputBlur}
                  maxLength={7}
                  placeholder="#059669"
                  aria-label={t('settings.customColorPicker', 'Custom HEX color code')}
                  className="w-28 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-mono font-bold text-[var(--text-primary)] text-start uppercase tracking-wider"
                />
              </div>

              {accentId === 'custom' && (
                <span className="px-2.5 py-1 rounded-lg bg-[var(--accent-subtle)] border border-[var(--accent-border)] text-[var(--accent-text)] text-[10px] font-bold">
                  {t('settings.customActive', 'Custom Active')}
                </span>
              )}
            </div>
          </div>

          {/* Automatic Contrast Protection Status & Live Preview */}
          <div className="pt-3 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
              <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
              <span>
                {t('settings.buttonContrast', 'Button Contrast')}:{' '}
                <Bdi dir="ltr" className="text-[var(--text-primary)] font-bold">
                  {contrastInfo.buttonContrastRatio}:1
                </Bdi>{' '}
                • {t('settings.textContrast', 'Text Accent Contrast')}:{' '}
                <Bdi dir="ltr" className="text-[var(--text-primary)] font-bold">
                  {contrastInfo.textContrastRatio}:1
                </Bdi>{' '}
                (<Bdi dir="ltr">WCAG AA ≥ 4.5:1</Bdi>)
                {contrastInfo.wasAdjusted && (
                  <span className="ms-1.5 text-[var(--accent-text)] font-semibold">
                    • {t('settings.autoOptimized', 'Auto-optimized for legibility')}
                  </span>
                )}
              </span>
            </div>

            {/* Live Mini Preview Strip */}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="px-3 py-1 rounded-lg text-[11px] font-bold shadow-2xs"
                style={{
                  backgroundColor: contrastInfo.buttonBg,
                  color: contrastInfo.buttonText,
                }}
              >
                {t('settings.primaryButton', 'Primary Button')}
              </span>
              <span
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold border"
                style={{
                  backgroundColor: contrastInfo.accentSubtle,
                  color: contrastInfo.textAccent,
                  borderColor: contrastInfo.accentBorder,
                }}
              >
                {t('settings.activeBadge', 'Active Badge')}
              </span>
              <span className="keep-emerald px-2 py-1 rounded-lg bg-[#10b981]/12 text-[#047857] dark:text-[#34d399] text-[10px] font-bold">
                {t('settings.successBadge', 'Success')}
              </span>
              <span className="px-2 py-1 rounded-lg bg-amber-500/12 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                {t('settings.warningBadge', 'Warning')}
              </span>
              <span className="px-2 py-1 rounded-lg bg-rose-500/12 text-rose-700 dark:text-rose-400 text-[10px] font-bold">
                {t('settings.errorBadge', 'Error')}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. LANGUAGE SELECTION */}
      <section
        aria-labelledby="language-settings-heading"
        className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <Globe2 className="w-4 h-4 text-[var(--accent-text)]" />
          <h2 id="language-settings-heading">
            {t('settings.languageTitle', 'System Interface Language')}
          </h2>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {t(
            'settings.languageDesc',
            'Choose your preferred language across all menus, forms, and pages'
          )}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {SUPPORTED_LANGUAGES.map((l) => {
            const isSelected = selectedLanguage === l.code;
            return (
              <button
                key={l.code}
                type="button"
                onClick={() => handleLangChange(l.code)}
                aria-pressed={isSelected}
                className={`p-3 rounded-xl border text-start transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] font-bold shadow-xs'
                    : 'border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-lg">{l.flag}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />}
                </div>
                <div className="text-xs font-bold text-[var(--text-primary)]">{l.nativeName}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{l.name}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. ACCESSIBILITY AIDS */}
      <section
        aria-labelledby="accessibility-settings-heading"
        className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <Eye className="w-4 h-4 text-[var(--accent-text)]" />
          <h2 id="accessibility-settings-heading">
            {t('settings.accessibilityTitle', 'Accessibility Aids')}
          </h2>
        </div>

        <div className="divide-y divide-[var(--border)]">
          {/* High Contrast */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {t('settings.highContrast', 'High Contrast Mode')}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {t(
                  'settings.highContrastDesc',
                  'Enhanced text border separation and vivid color outlines for low-vision users'
                )}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={highContrast}
              aria-label={t('settings.highContrast', 'Toggle High Contrast Mode')}
              onClick={onToggleHighContrast}
              className={`w-11 h-6 rounded-full p-1 transition-colors cursor-pointer ${
                highContrast ? 'bg-[var(--button-primary-bg)]' : 'bg-slate-400 dark:bg-slate-700'
              }`}
            >
              <div
                className={`keep-white bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                  highContrast ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Simple Mode */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {t('settings.simpleMode', 'Simplified Interface Mode')}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {t(
                  'settings.simpleModeDesc',
                  'Hides decorative elements and shows large touch-friendly buttons for elder citizens'
                )}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={simpleMode}
              aria-label={t('settings.simpleMode', 'Toggle Simplified Interface Mode')}
              onClick={onToggleSimpleMode}
              className={`w-11 h-6 rounded-full p-1 transition-colors cursor-pointer ${
                simpleMode ? 'bg-[var(--button-primary-bg)]' : 'bg-slate-400 dark:bg-slate-700'
              }`}
            >
              <div
                className={`keep-white bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                  simpleMode ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Text Size */}
          <div className="py-3 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {t('settings.fontSize', 'Text Size')}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {t('settings.fontSizeDesc', 'Adjust readable typography scale across all pages')}
              </div>
            </div>
            <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] gap-1">
              {([
                { id: 'sm', label: t('settings.sizeLabelSm', 'Small') },
                { id: 'md', label: t('settings.sizeLabelMd', 'Medium') },
                { id: 'lg', label: t('settings.sizeLabelLg', 'Large') },
                { id: 'xl', label: t('settings.sizeLabelXl', 'Extra Large') },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdateAccessibility?.({ fontSize: opt.id });
                    showConfirmation(t('settings.saveSuccess', 'Settings updated successfully.'));
                  }}
                  aria-pressed={fontSize === opt.id}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    fontSize === opt.id
                      ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-2xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Reduced Motion */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {t('settings.reducedMotion', 'Reduced Motion')}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {t(
                  'settings.reducedMotionDesc',
                  'Disables decorative animations and transitions for visual comfort'
                )}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={reducedMotion}
              aria-label={t('settings.reducedMotion', 'Toggle Reduced Motion')}
              onClick={() => {
                onUpdateAccessibility?.({ reducedMotion: !reducedMotion });
                showConfirmation(t('settings.saveSuccess', 'Settings updated successfully.'));
              }}
              className={`w-11 h-6 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                reducedMotion ? 'bg-[var(--button-primary-bg)]' : 'bg-slate-400 dark:bg-slate-700'
              }`}
            >
              <div
                className={`keep-white bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                  reducedMotion ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Screen Reader Mode */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {t('settings.screenReaderMode', 'Screen Reader Focus Mode')}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {t(
                  'settings.screenReaderModeDesc',
                  'Strengthens keyboard focus outlines and assistive landmark clarity'
                )}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={screenReaderMode}
              aria-label={t('settings.screenReaderMode', 'Toggle Screen Reader Focus Mode')}
              onClick={() => {
                onUpdateAccessibility?.({ screenReaderMode: !screenReaderMode });
                showConfirmation(t('settings.saveSuccess', 'Settings updated successfully.'));
              }}
              className={`w-11 h-6 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                screenReaderMode ? 'bg-[var(--button-primary-bg)]' : 'bg-slate-400 dark:bg-slate-700'
              }`}
            >
              <div
                className={`keep-white bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                  screenReaderMode ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Voice Feedback & Speech Rate */}
          <div className="py-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  {t('settings.voiceFeedback', 'Voice Feedback on Interactions')}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {t(
                    'settings.voiceFeedbackDesc',
                    'Audibly narrates confirmations and key responses when supported'
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={voiceFeedback}
                  aria-label={t('settings.voiceFeedback', 'Toggle Voice Feedback')}
                  onClick={() => {
                    onUpdateAccessibility?.({ voiceFeedback: !voiceFeedback });
                    showConfirmation(t('settings.saveSuccess', 'Settings updated successfully.'));
                  }}
                  className={`w-11 h-6 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                    voiceFeedback ? 'bg-[var(--button-primary-bg)]' : 'bg-slate-400 dark:bg-slate-700'
                  }`}
                >
                  <div
                    className={`keep-white bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                      voiceFeedback ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={openVoiceModal}
                  className="px-3.5 py-1.5 rounded-xl border border-[var(--border)] hover:bg-[var(--surface-secondary)] text-xs font-semibold text-[var(--accent-text)] cursor-pointer"
                >
                  {t('nav.voiceSettings', 'Configure Voice')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <label htmlFor="settings-speech-rate" className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{t('settings.speechRate', 'Speech Rate')}: <Bdi dir="ltr">{speechRate.toFixed(1)}x</Bdi></span>
              </label>
              <input
                id="settings-speech-rate"
                type="range"
                min={0.7}
                max={1.5}
                step={0.1}
                value={speechRate}
                onChange={(e) => {
                  const rate = parseFloat(e.target.value);
                  onUpdateAccessibility?.({ speechRate: rate });
                  updateVoiceSettings({ rate });
                }}
                className="w-40 accent-[var(--accent)] cursor-pointer"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
