/**
 * PakLingo AI - Administrative Usage & Feature Analytics
 * Detailed analytics on searched topics, feature distribution, daily request timeline, and latency.
 */

import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  Search,
  RefreshCw,
  AlertCircle,
  Zap,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { AnalyticsData } from '../types';
import { useLanguage } from '../../context/LanguageContext';
import { Bdi } from '../../utils/bidi';

export const AdminAnalytics: React.FC = () => {
  const { t } = useLanguage();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [timeframe, setTimeframe] = useState<'day' | 'week' | 'month' | 'all'>('week');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getAnalytics(timeframe);
      setData(res);
    } catch (err: any) {
      setError(err.message || t('admin.errorLoadAnalytics', 'Failed to load analytics.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [timeframe]);

  if (isLoading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <RefreshCw className="w-8 h-8 text-[var(--accent)] animate-spin" />
        <p className="text-xs text-[var(--text-secondary)] font-medium">
          {t('admin.loadingAnalytics', 'Computing analytics aggregates...')}
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-3">
        <AlertCircle className="w-5 h-5 shrink-0" />
        <span dir="auto">{error || t('admin.analyticsUnavailable', 'Analytics not available.')}</span>
      </div>
    );
  }

  const { mostSearchedTopics, featureUsageStats, activityTimeline, summary } = data;

  const getTimeframeLabel = (tf: 'day' | 'week' | 'month' | 'all') => {
    if (tf === 'day') return t('admin.tfDay', '24 Hours');
    if (tf === 'week') return t('admin.tfWeek', '7 Days');
    if (tf === 'month') return t('admin.tfMonth', '30 Days');
    return t('admin.tfAll', 'All Time');
  };

  return (
    <div id="admin-analytics-page" className="space-y-6">
      {/* Header & Timeframe Picker */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[var(--accent)]" />
            <span>{t('admin.analyticsHeading', 'Usage & Feature Analytics')}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {t('admin.analyticsSub', 'System throughput, frequent search categories, feature engagement, and latency indicators')}
          </p>
        </div>

        {/* Timeframe Selector */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold">
            {(['day', 'week', 'month', 'all'] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {getTimeframeLabel(tf)}
              </button>
            ))}
          </div>

          <button
            onClick={loadAnalytics}
            disabled={isLoading}
            className="p-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
            title={t('admin.refresh', 'Refresh')}
            aria-label={t('admin.refresh', 'Refresh')}
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Summary Stat Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
            {t('admin.totalQueries', 'Total Queries')}
          </div>
          <div className="text-2xl font-black text-[var(--text-primary)] mt-1">
            <Bdi dir="ltr">{summary.totalQueries.toLocaleString()}</Bdi>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">
            {t('admin.acrossAllModels', 'Across all models')}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
            {t('admin.avgLatency', 'Avg Latency')}
          </div>
          <div className="text-2xl font-black text-[var(--accent)] mt-1">
            <Bdi dir="ltr">{summary.averageResponseTimeMs} ms</Bdi>
          </div>
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-1">
            {t('admin.optimalTier', 'Optimal response tier')}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
            {t('admin.cacheHitRate', 'Cache Hit Rate')}
          </div>
          <div className="text-2xl font-black text-[var(--text-primary)] mt-1">
            <Bdi dir="ltr">{summary.cacheHitRate}</Bdi>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">
            {t('admin.lruServerCache', 'LRU server cache')}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
            {t('admin.apiSuccessRate', 'API Success Rate')}
          </div>
          <div className="text-2xl font-black text-emerald-700 dark:text-emerald-400 mt-1">
            <Bdi dir="ltr">{summary.successRate || 'N/A'}</Bdi>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">
            {t('admin.liveServerMetric', 'Live server response metric')}
          </div>
        </div>
      </div>

      {/* Activity Timeline Chart */}
      <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.dailyVelocity', 'Daily Activity Velocity')}
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {t('admin.dailyVelocitySub', 'Citizen query volume over the selected timeframe')}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1 text-[var(--text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" />
              <span>{t('admin.aiQueriesLegend', 'AI Queries')}</span>
            </span>
            <span className="flex items-center gap-1 text-[var(--text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              <span>{t('admin.activeUsers', 'Active Users')}</span>
            </span>
          </div>
        </div>

        {/* Scalable Bar Visualizer */}
        {activityTimeline.length === 0 ? (
          <div className="h-32 flex items-center justify-center text-xs text-[var(--text-secondary)] border-t border-[var(--border)]">
            {t('admin.noTimelineData', 'No timeline activity recorded for this timeframe yet.')}
          </div>
        ) : (
          <div className="h-44 flex items-end justify-between gap-2 pt-4 px-2 border-b border-[var(--border)]">
            {activityTimeline.map((item, idx) => {
              const maxReq = Math.max(...activityTimeline.map((d) => d.requests), 1);
              const heightPercent = Math.max(12, Math.round((item.requests / maxReq) * 100));

              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-2 group h-full justify-end">
                  <div className="text-[10px] text-[var(--text-secondary)] font-mono opacity-0 group-hover:opacity-100 transition-opacity">
                    <Bdi dir="ltr">{item.requests}</Bdi>
                  </div>
                  <div className="w-full max-w-[36px] bg-[var(--surface-secondary)] rounded-t-lg overflow-hidden flex flex-col justify-end h-full">
                    <div
                      className="w-full bg-[var(--button-primary-bg)] rounded-t-lg transition-all duration-300 group-hover:brightness-110"
                      style={{ height: `${heightPercent}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-[var(--text-secondary)] font-medium truncate w-full text-center">
                    <Bdi dir="ltr">{item.date}</Bdi>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Two Column Breakdown: Top Search Topics & Feature Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Most Searched Topics */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[var(--border)]">
            <Search className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.frequentQueries', 'Frequent Citizen Queries')}
            </h3>
          </div>

          <div className="space-y-3">
            {mostSearchedTopics.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
                {t('admin.noTopicQueries', 'No topic queries recorded for this timeframe yet.')}
              </p>
            ) : (
              mostSearchedTopics.map((topic, i) => (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div dir="auto" className="font-semibold text-[var(--text-primary)] truncate">{topic.topic}</div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      {t('admin.colModule', 'Category')}: {topic.category}
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div className="font-bold text-[var(--text-primary)] font-mono">
                      <Bdi dir="ltr">{topic.count}</Bdi> {t('admin.searchesUnit', 'searches')}
                    </div>
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                      {t('admin.highCivicRelevance', 'High civic relevance')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Feature Usage Trends */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[var(--border)]">
            <Zap className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.moduleBreakdown', 'Module Breakdown & Trajectory')}
            </h3>
          </div>

          <div className="space-y-3">
            {featureUsageStats.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
                {t('admin.noModuleInteractions', 'No module interactions recorded for this timeframe yet.')}
              </p>
            ) : (
              featureUsageStats.map((feat, i) => (
                <div key={i} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span dir="auto" className="font-semibold text-[var(--text-primary)]">{feat.feature}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[var(--text-secondary)] font-mono">
                        <Bdi dir="ltr">{feat.count}</Bdi> {t('admin.callsUnit', 'calls')} (<Bdi dir="ltr">{feat.percentage}%</Bdi>)
                      </span>
                      {feat.trend && (
                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 font-mono">
                          <Bdi dir="ltr">{feat.trend}</Bdi>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
                      style={{ width: `${feat.percentage}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
