/**
 * PakLingo AI - Administrative Settings & Governance
 * Control global platform flags, maintenance mode, module enable/disable switches, and AI model policies.
 */

import React, { useState, useEffect } from 'react';
import {
  Settings,
  Save,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Cpu,
  Layers,
  Sliders,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { SystemSettingsConfig } from '../types';
import { useLanguage } from '../../context/LanguageContext';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../../data/languages';

export const AdminSettings: React.FC = () => {
  const { t, selectedLanguage } = useLanguage();
  const [settings, setSettings] = useState<SystemSettingsConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getSettings();
      setSettings(res);
    } catch (err: any) {
      setError(err.message || t('admin.errorLoadSettings', 'Failed to load administrative settings.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setIsSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await AdminAPI.updateSettings(settings);
      setSettings(res.settings);
      setSuccessMessage(t('admin.savedSuccess', 'Admin configuration saved successfully.'));
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      setError(err.message || t('admin.errorPersistSettings', 'Failed to persist settings.'));
    } finally {
      setIsSaving(false);
    }
  };

  const toggleFeature = (key: keyof SystemSettingsConfig['enabledFeatures']) => {
    if (!settings) return;
    setSettings({
      ...settings,
      enabledFeatures: {
        ...settings.enabledFeatures,
        [key]: !settings.enabledFeatures[key],
      },
    });
  };

  if (isLoading && !settings) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <RefreshCw className="w-8 h-8 text-[var(--accent)] animate-spin" />
        <p className="text-xs text-[var(--text-secondary)] font-medium">
          {t('admin.loadingSettings', 'Loading system configurations...')}
        </p>
      </div>
    );
  }

  if (error && !settings) {
    return (
      <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-3">
        <AlertCircle className="w-5 h-5 shrink-0" />
        <span dir="auto">{error}</span>
      </div>
    );
  }

  if (!settings) return null;

  return (
    <div id="admin-settings-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Settings className="w-6 h-6 text-[var(--accent)]" />
            <span>{t('admin.settingsHeading', 'Administrative Governance & Policies')}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('admin.settingsSub', 'Configure system parameters, access policies, AI model allocations, and feature availability')}
          </p>
        </div>

        <button
          onClick={handleSave}
          disabled={isSaving}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold hover:opacity-95 transition-all cursor-pointer shadow-xs disabled:opacity-50"
        >
          {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>{isSaving ? t('admin.applyingChanges', 'Applying Changes...') : t('admin.saveSettings', 'Save Configuration')}</span>
        </button>
      </div>

      {successMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: General Platform Flags */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
            <Sliders className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.generalOperationalTitle', 'General Operational Settings')}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                {t('admin.platformBrandLabel', 'Platform Brand Name')}
              </label>
              <input
                type="text"
                dir="auto"
                value={settings.siteName}
                onChange={(e) => setSettings({ ...settings, siteName: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                {t('admin.defaultFallbackLang', 'Default Fallback Language')}
              </label>
              <select
                value={settings.defaultLanguage}
                onChange={(e) => setSettings({ ...settings, defaultLanguage: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {getLocalizedLanguageDisplay(lang.code, selectedLanguage)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  {t('admin.maintenanceModeLabel', 'Maintenance Mode')}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {t('admin.maintenanceModeDesc', 'Show maintenance splash to standard citizens')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.maintenanceMode}
                onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })}
                className="w-4 h-4 rounded accent-[var(--accent)] cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  {t('admin.allowSignupsLabel', 'Allow Public Citizen Signups')}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {t('admin.allowSignupsDesc', 'Permit new account creations via login portal')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.allowPublicSignups}
                onChange={(e) => setSettings({ ...settings, allowPublicSignups: e.target.checked })}
                className="w-4 h-4 rounded accent-[var(--accent)] cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Feature & Module Toggles */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
            <Layers className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.featureGovernanceTitle', 'Feature Module Governance')}
            </h3>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {t('admin.featureGovernanceDesc', 'Instantly enable or disable individual assistant modules across the public website.')}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(settings.enabledFeatures).map(([key, isEnabled]) => {
              const formattedName = key
                .replace(/([A-Z])/g, ' $1')
                .replace(/^./, (str) => str.toUpperCase());

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleFeature(key as any)}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-colors text-start ${
                    isEnabled
                      ? 'bg-[var(--surface-secondary)] border-[var(--accent)]/50 text-[var(--text-primary)]'
                      : 'bg-[var(--surface-secondary)]/40 border-[var(--border)] text-[var(--text-secondary)] opacity-75'
                  }`}
                >
                  <span dir="ltr" className="text-xs font-semibold capitalize">{formattedName}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      isEnabled
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/30'
                    }`}
                  >
                    {isEnabled ? t('admin.statusEnabled', 'Enabled') : t('admin.statusDisabled', 'Disabled')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 3: AI Model Allocations & Rate Limiting */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
            <Cpu className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.modelRoutingTitle', 'AI Model Routing & Rate Limiting')}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                {t('admin.primaryModelLabel', 'Primary Reasoning Model')}
              </label>
              <select
                dir="ltr"
                value={settings.aiModels.primaryModel}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    aiModels: { ...settings.aiModels, primaryModel: e.target.value },
                  })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
              >
                <option value="gemini-4-hydrogen">gemini-4-hydrogen (Primary Reasoning & Multimodal)</option>
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (High Speed)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                {t('admin.fallbackModelLabel', 'Fallback Model')}
              </label>
              <select
                dir="ltr"
                value={settings.aiModels.fallbackModel}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    aiModels: { ...settings.aiModels, fallbackModel: e.target.value },
                  })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
              >
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                {t('admin.ttsModelLabel', 'Cloud Neural TTS Model')}
              </label>
              <select
                dir="ltr"
                value={settings.aiModels.ttsModel || 'gemini-3.8-flash-lite-tts'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    aiModels: { ...settings.aiModels, ttsModel: e.target.value },
                  })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
              >
                <option value="gemini-3.8-flash-lite-tts">gemini-3.8-flash-lite-tts (Cloud Neural Audio)</option>
                <option value="browser-native">Browser SpeechSynthesis Fallback</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                {t('admin.rateLimitLabel', 'Rate Limit per Citizen (Requests / min)')}
              </label>
              <input
                type="number"
                dir="ltr"
                value={settings.rateLimitPerMinute}
                onChange={(e) => setSettings({ ...settings, rateLimitPerMinute: parseInt(e.target.value, 10) || 60 })}
                min={10}
                max={600}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                {t('admin.retentionWindowLabel', 'Data Retention Window (Days)')}
              </label>
              <input
                type="number"
                dir="ltr"
                value={settings.dataRetentionDays}
                onChange={(e) => setSettings({ ...settings, dataRetentionDays: parseInt(e.target.value, 10) || 90 })}
                min={7}
                max={365}
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>
          </div>
        </div>

        {/* Save Footer Button */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold hover:opacity-95 transition-all cursor-pointer shadow-md disabled:opacity-50"
          >
            {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{t('admin.saveSettings', 'Save Configuration')}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
