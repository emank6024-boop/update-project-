/**
 * PakLingo AI - Administrative Pakistani Language Analytics
 * Live distribution across all 11 supported Pakistani and international languages.
 */

import React, { useState, useEffect } from 'react';
import { Globe, Languages, RefreshCw, AlertCircle, BarChart2 } from 'lucide-react';
import { AdminAPI } from '../api';
import { AnalyticsData } from '../types';
import { SUPPORTED_LANGUAGES } from '../../data/languages';

export const AdminLanguages: React.FC = () => {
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
      setError(err.message || 'Failed to load language metrics.');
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
        <p className="text-xs text-[var(--text-secondary)] font-medium">Computing language distribution...</p>
      </div>
    );
  }

  const liveLangStats = data?.languageUsageStats || [];
  const totalRequests = liveLangStats.reduce((sum, item) => sum + (item.requestCount || 0), 0);

  return (
    <div id="admin-languages-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Globe className="w-6 h-6 text-[var(--accent)]" />
            <span>Pakistani Language Analytics</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Live telemetry across all {SUPPORTED_LANGUAGES.length} supported Pakistani and official languages
          </p>
        </div>

        <button
          onClick={loadLanguages}
          disabled={isLoading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-xs font-semibold hover:opacity-95 transition-all cursor-pointer shadow-xs disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Language Share Cards Grid */}
      {liveLangStats.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-2">
          <Languages className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <div className="text-sm font-bold text-[var(--text-primary)]">No Language Telemetry Recorded Yet</div>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            Live request shares will populate here automatically as authenticated users run queries, translations, and document scans across the platform.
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
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-secondary)] border border-[var(--border)] uppercase font-semibold text-[var(--text-muted)]">
                    {lang.code}
                  </span>
                </div>
                <div className="text-xl font-bold text-[var(--accent)] mt-0.5">{lang.native}</div>
              </div>

              <div className="mt-4 pt-3 border-t border-[var(--border)] space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)]">Share of Total</span>
                  <span className="font-bold text-[var(--text-primary)] font-mono">{lang.share}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--button-primary-bg)]"
                    style={{ width: `${lang.share}%` }}
                  />
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {lang.requestCount.toLocaleString()} recorded requests
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Supported Language Matrix (Real Configuration & Live Counts) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-[var(--border)]">
            <div className="flex items-center gap-2">
              <Languages className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Supported Platform Languages ({SUPPORTED_LANGUAGES.length})
              </h3>
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {totalRequests.toLocaleString()} total tracked
            </span>
          </div>

          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {SUPPORTED_LANGUAGES.map((lang) => {
              const stat = liveLangStats.find((s) => s.code === lang.code);
              return (
                <div
                  key={lang.code}
                  className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-base">{lang.flag || '🇵🇰'}</span>
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--text-primary)] truncate">
                        {lang.nativeName} ({lang.name})
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {lang.region} • {lang.script.toUpperCase()}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-[var(--text-primary)]">
                      {(stat?.requestCount || 0).toLocaleString()} requests
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {stat ? `${stat.share}% share` : '0% share'}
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
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Script & Telemetry Architecture</h3>
          </div>

          <div className="space-y-3 text-xs text-[var(--text-secondary)]">
            <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="font-bold text-[var(--text-primary)] mb-1">RTL & LTR Script Coverage</div>
              <p className="leading-relaxed">
                {SUPPORTED_LANGUAGES.filter((l) => l.script === 'rtl').length} RTL languages (Urdu, Punjabi, Sindhi, Pashto, Balochi, Saraiki, Hindko, Kashmiri, Brahui) and {SUPPORTED_LANGUAGES.filter((l) => l.script === 'ltr').length} LTR languages (English, Roman Urdu) are active with full directional UI mirroring.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="font-bold text-[var(--text-primary)] mb-1">Live Telemetry Attribution</div>
              <p className="leading-relaxed">
                Counts shown above reflect strictly persisted server telemetry events from `/api/telemetry/*` rather than static estimates.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
