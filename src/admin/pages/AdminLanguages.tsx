/**
 * PakLingo AI - Administrative Pakistani Language Analytics
 * Live distribution across all 11 supported Pakistani and international languages.
 */

import React, { useState, useEffect } from 'react';
import { Globe, Languages, RefreshCw, AlertCircle, BarChart2 } from 'lucide-react';
import { AdminAPI } from '../api';
import { AnalyticsData } from '../types';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../../data/languages';
import { useLanguage } from '../../context/LanguageContext';
import { Bdi } from '../../utils/bidi';

export const AdminLanguages: React.FC = () => {
  const { t, selectedLanguage } = useLanguage();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLanguages = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getAnalytics('all');
      setData(res);
    } catch (err: any) {
      setError(err.message || t('admin.errorLoadLangMetrics', 'Failed to load language metrics.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLanguages();
  }, []);

  if (isLoading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <RefreshCw className="w-8 h-8 text-[var(--accent)] animate-spin" />
        <p className="text-xs text-[var(--text-secondary)] font-medium">
          {t('admin.loadingLangDistribution', 'Computing language distribution...')}
        </p>
      </div>
    );
  }

  const liveLangStats = data?.languageUsageStats || [];
  const totalRequests = liveLangStats.reduce((sum, item) => sum + (item.requestCount || 0), 0);
  const rtlCount = SUPPORTED_LANGUAGES.filter((l) => l.script === 'rtl').length;
  const ltrCount = SUPPORTED_LANGUAGES.filter((l) => l.script === 'ltr').length;

  return (
    <div id="admin-languages-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Globe className="w-6 h-6 text-[var(--accent)]" />
            <span>{t('admin.languagesHeading', 'Pakistani Language Analytics')}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('admin.languagesSub', 'Live telemetry across all {count} supported Pakistani and official languages', {
              count: SUPPORTED_LANGUAGES.length,
            })}
          </p>
        </div>

        <button
          onClick={loadLanguages}
          disabled={isLoading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold hover:opacity-95 transition-all cursor-pointer shadow-xs disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{t('admin.refresh', 'Refresh')}</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error}</span>
        </div>
      )}

      {/* Live Language Share Cards Grid */}
      {liveLangStats.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-2">
          <Languages className="w-8 h-8 text-[var(--text-secondary)] mx-auto" />
          <div className="text-sm font-bold text-[var(--text-primary)]">
            {t('admin.noLangTelemetryTitle', 'No Language Telemetry Recorded Yet')}
          </div>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            {t(
              'admin.noLangTelemetryDesc',
              'Live request shares will populate here automatically as authenticated users run queries, translations, and document scans across the platform.'
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {liveLangStats.map((lang) => (
            <div
              key={lang.code}
              className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[var(--text-primary)]">{lang.name}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-secondary)] border border-[var(--border)] uppercase font-semibold text-[var(--text-secondary)]">
                    <Bdi dir="ltr">{lang.code}</Bdi>
                  </span>
                </div>
                <div dir="auto" className="text-xl font-bold text-[var(--accent)] mt-0.5">{lang.native}</div>
              </div>

              <div className="mt-4 pt-3 border-t border-[var(--border)] space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">{t('admin.shareOfTotal', 'Share of Total')}</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">
                    <Bdi dir="ltr">{lang.share}%</Bdi>
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--button-primary-bg)]"
                    style={{ width: `${lang.share}%` }}
                  />
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  <Bdi dir="ltr">{lang.requestCount.toLocaleString()}</Bdi> {t('admin.requestsUnit', 'requests')}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Supported Language Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-[var(--border)]">
            <div className="flex items-center gap-2">
              <Languages className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t('admin.supportedLanguagesTitle', 'Supported Platform Languages')} (<Bdi dir="ltr">{SUPPORTED_LANGUAGES.length}</Bdi>)
              </h3>
            </div>
            <span className="text-[11px] font-mono text-[var(--text-secondary)]">
              <Bdi dir="ltr">{totalRequests.toLocaleString()}</Bdi> {t('admin.totalTrackedUnit', 'tracked')}
            </span>
          </div>

          <div className="space-y-2.5 max-h-96 overflow-y-auto pe-1">
            {SUPPORTED_LANGUAGES.map((lang) => {
              const stat = liveLangStats.find((s) => s.code === lang.code);
              return (
                <div
                  key={lang.code}
                  className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-base shrink-0">{lang.flag || '🇵🇰'}</span>
                    <div className="min-w-0">
                      <div dir="auto" className="font-semibold text-[var(--text-primary)] truncate">
                        {getLocalizedLanguageDisplay(lang.code, selectedLanguage)}
                      </div>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        {lang.region} • <Bdi dir="ltr">{lang.script.toUpperCase()}</Bdi>
                      </div>
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div className="font-mono font-bold text-[var(--text-primary)]">
                      <Bdi dir="ltr">{(stat?.requestCount || 0).toLocaleString()}</Bdi> {t('admin.requestsUnit', 'requests')}
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      <Bdi dir="ltr">{stat ? `${stat.share}%` : '0%'}</Bdi>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Script & Accessibility Architecture Summary */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
            <BarChart2 className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.scriptArchTitle', 'Script & Telemetry Architecture')}
            </h3>
          </div>

          <div className="space-y-3 text-xs text-[var(--text-secondary)]">
            <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="font-bold text-[var(--text-primary)] mb-1">
                {t('admin.rtlLtrCoverageTitle', 'RTL & LTR Script Coverage')}
              </div>
              <p className="leading-relaxed">
                {t(
                  'admin.rtlLtrCoverageDesc',
                  '{rtlCount} RTL languages and {ltrCount} LTR languages are active with full directional UI mirroring.',
                  { rtlCount, ltrCount }
                )}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="font-bold text-[var(--text-primary)] mb-1">
                {t('admin.liveTelemetryTitle', 'Live Telemetry Attribution')}
              </div>
              <p className="leading-relaxed">
                {t(
                  'admin.liveTelemetryDesc',
                  'Counts shown above reflect strictly persisted server telemetry events rather than static estimates.'
                )}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
