/**
 * PakLingo AI - Administrative User Detail View
 * Complete profile, telemetry metrics, preferences, conversation logs, and status controls.
 */

import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  UserCheck,
  UserX,
  Mail,
  Calendar,
  Clock,
  MessageSquare,
  FileText,
  Cpu,
  Palette,
  Volume2,
  RefreshCw,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { AdminAPI } from '../api';
import { UserDetailData } from '../types';
import { useLanguage } from '../../context/LanguageContext';
import { Bdi } from '../../utils/bidi';

interface AdminUserDetailProps {
  userId: string;
  onBack: () => void;
  onSelectConversation?: (convId: string) => void;
}

export const AdminUserDetail: React.FC<AdminUserDetailProps> = ({
  userId,
  onBack,
  onSelectConversation,
}) => {
  const { t } = useLanguage();
  const [data, setData] = useState<UserDetailData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'activity' | 'conversations' | 'translations' | 'documents'>('activity');

  const loadUserDetail = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AdminAPI.getUserDetail(userId);
      setData(res);
    } catch (err: any) {
      setError(err.message || t('admin.errorLoadUserDetail', 'Failed to load user details.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadUserDetail();
  }, [userId]);

  const handleToggleStatus = async () => {
    if (!data) return;
    const nextStatus = data.profile.status === 'active' ? 'deactivated' : 'active';
    try {
      await AdminAPI.setUserStatus(data.profile.id, nextStatus);
      setActionSuccess(
        nextStatus === 'active'
          ? t('admin.statusActivatedMsg', 'Account reactivated successfully.')
          : t('admin.statusDeactivatedMsg', 'Account deactivated successfully.')
      );
      setTimeout(() => setActionSuccess(null), 3000);
      loadUserDetail();
    } catch (err: any) {
      setError(err.message || t('admin.errorUpdateStatus', 'Failed to update account status.'));
    }
  };

  if (isLoading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <RefreshCw className="w-8 h-8 text-[var(--accent)] animate-spin" />
        <p className="text-xs text-[var(--text-secondary)]">
          {t('admin.loadingUserProfile', 'Loading user profile & activity...')}
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          <span>{t('admin.backToUsers', 'Back to Users')}</span>
        </button>

        <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span dir="auto">{error || t('admin.userNotFound', 'User not found.')}</span>
        </div>
      </div>
    );
  }

  const { profile, usage, preferences, activity } = data;
  const isActive = profile.status === 'active';

  return (
    <div id="admin-user-detail-page" className="space-y-6">
      {/* Back and Navigation */}
      <div className="flex items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          <span>{t('admin.backToUsers', 'Back to Users')}</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={handleToggleStatus}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer shadow-xs ${
              isActive
                ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/20'
                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
            }`}
          >
            {isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
            <span>
              {isActive
                ? t('admin.deactivateAccount', 'Deactivate Account')
                : t('admin.reactivateAccount', 'Reactivate Account')}
            </span>
          </button>
        </div>
      </div>

      {actionSuccess && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* User Header Profile Card */}
      <div className="p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-center text-xl font-black text-[var(--accent)] shadow-inner shrink-0">
              {profile.name.charAt(0)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 dir="auto" className="text-xl font-bold text-[var(--text-primary)] tracking-tight">{profile.name}</h1>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                    isActive
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                      : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/30'
                  }`}
                >
                  {isActive ? t('admin.statusActive', 'Active') : t('admin.statusDeactivated', 'Deactivated')}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[10px] uppercase font-mono text-[var(--text-secondary)]">
                  <Bdi dir="ltr">{profile.provider}</Bdi>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] mt-1">
                <Mail className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <Bdi dir="ltr">{profile.email}</Bdi>
                <span className="text-[var(--text-secondary)]">•</span>
                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                  ID: <Bdi dir="ltr">{profile.id}</Bdi>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-col sm:items-end gap-2 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>
                {t('admin.colJoined', 'Joined')}: <Bdi dir="ltr">{new Date(profile.createdAt).toLocaleDateString()}</Bdi>
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>
                {t('admin.colLastActive', 'Last Active')}: <Bdi dir="ltr">{new Date(profile.lastActiveAt).toLocaleString()}</Bdi>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Usage Analytics & Preference Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Usage Overview */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[var(--border)]">
            <Cpu className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.activityMetricsTitle', 'Activity & Usage Metrics')}
            </h3>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
            <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-secondary)]">
                {t('admin.conversations', 'Conversations')}
              </div>
              <div className="text-lg font-bold text-[var(--text-primary)]">
                <Bdi dir="ltr">{usage.conversationsCount}</Bdi>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-secondary)]">
                {t('admin.searchesLabel', 'Searches')}
              </div>
              <div className="text-lg font-bold text-[var(--text-primary)]">
                <Bdi dir="ltr">{usage.searchesCount}</Bdi>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-secondary)]">
                {t('admin.translations', 'Translations')}
              </div>
              <div className="text-lg font-bold text-[var(--text-primary)]">
                <Bdi dir="ltr">{usage.translationsCount}</Bdi>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-secondary)]">
                {t('admin.documents', 'Documents')}
              </div>
              <div className="text-lg font-bold text-[var(--text-primary)]">
                <Bdi dir="ltr">{usage.documentsCount}</Bdi>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] col-span-2">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-secondary)]">
                {t('admin.totalAiRequests', 'Total AI Requests')}
              </div>
              <div className="text-lg font-bold text-[var(--accent)]">
                <Bdi dir="ltr">{usage.aiRequestsCount}</Bdi>
              </div>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div>
              <span className="text-[var(--text-secondary)] font-medium">
                {t('admin.featuresEngaged', 'Features Engaged')}:{' '}
              </span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {usage.featuresUsed.map((f, i) => (
                  <span key={i} dir="auto" className="px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] text-[var(--text-primary)]">
                    {f}
                  </span>
                ))}
              </div>
            </div>

            <div className="pt-2">
              <span className="text-[var(--text-secondary)] font-medium">
                {t('admin.languagesUsedLabel', 'Vernacular Languages Used')}:{' '}
              </span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {usage.languagesUsed.map((l, i) => (
                  <span key={i} className="px-2 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] text-[var(--text-primary)] font-semibold">
                    <Bdi dir="ltr">{l}</Bdi>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* User Preferences */}
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
          <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[var(--border)]">
            <Palette className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('admin.userPreferencesTitle', 'User System Preferences')}
            </h3>
          </div>

          <div className="space-y-3.5 text-xs">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <span className="text-[var(--text-secondary)] font-medium">
                {t('admin.prefTheme', 'Active Theme Selection')}
              </span>
              <span className="font-semibold text-[var(--text-primary)] capitalize">
                <Bdi dir="ltr">{preferences.selectedTheme}</Bdi>
              </span>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <span className="text-[var(--text-secondary)] font-medium">
                {t('admin.prefFontScale', 'Font Scale Preference')}
              </span>
              <span className="font-semibold text-[var(--text-primary)] uppercase">
                <Bdi dir="ltr">{preferences.fontSizePreference}</Bdi>
              </span>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <span className="text-[var(--text-secondary)] font-medium">
                {t('admin.prefLanguage', 'Primary Language')}
              </span>
              <span className="font-semibold text-[var(--text-primary)] uppercase">
                <Bdi dir="ltr">{preferences.languagePreference}</Bdi>
              </span>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>{t('admin.prefVoice', 'Voice Persona')}</span>
              </span>
              <span className="font-semibold text-[var(--text-primary)] capitalize">
                <Bdi dir="ltr">{preferences.voicePreference}</Bdi>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Tabbed Activity & Records */}
      <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
        <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3 mb-4 overflow-x-auto">
          <button
            onClick={() => setActiveTab('activity')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'activity'
                ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]'
            }`}
          >
            {t('admin.recentActivity', 'Recent Activity')} (<Bdi dir="ltr">{activity.recentActivities.length}</Bdi>)
          </button>
          <button
            onClick={() => setActiveTab('conversations')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'conversations'
                ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]'
            }`}
          >
            {t('admin.conversations', 'Conversations')} (<Bdi dir="ltr">{activity.recentConversations.length}</Bdi>)
          </button>
          <button
            onClick={() => setActiveTab('translations')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'translations'
                ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]'
            }`}
          >
            {t('admin.translations', 'Translations')} (<Bdi dir="ltr">{activity.recentTranslations.length}</Bdi>)
          </button>
          <button
            onClick={() => setActiveTab('documents')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'documents'
                ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]'
            }`}
          >
            {t('admin.documents', 'Documents')} (<Bdi dir="ltr">{activity.recentDocuments.length}</Bdi>)
          </button>
        </div>

        {/* Tab 1: Activity Log */}
        {activeTab === 'activity' && (
          <div className="space-y-2.5">
            {activity.recentActivities.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
                {t('admin.noStoredActivity', 'No stored activity recorded.')}
              </p>
            ) : (
              activity.recentActivities.map((act) => (
                <div
                  key={act.id}
                  className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span dir="auto" className="font-semibold text-[var(--text-primary)]">{act.feature}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)]">
                        <Bdi dir="ltr">{act.type}</Bdi>
                      </span>
                      {act.language && (
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] uppercase">
                          <Bdi dir="ltr">{act.language}</Bdi>
                        </span>
                      )}
                    </div>
                    <p dir="auto" className="text-[var(--text-secondary)]">{act.summary}</p>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                    <Bdi dir="ltr">{new Date(act.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</Bdi>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 2: Conversations */}
        {activeTab === 'conversations' && (
          <div className="space-y-3">
            {activity.recentConversations.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
                {t('admin.noUserConversations', 'No stored conversations for this user.')}
              </p>
            ) : (
              activity.recentConversations.map((conv) => (
                <div
                  key={conv.id}
                  onClick={() => onSelectConversation && onSelectConversation(conv.id)}
                  className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] hover:border-[var(--accent)]/50 transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="font-semibold text-xs text-[var(--text-primary)] flex items-center gap-2">
                      <MessageSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span dir="auto">{conv.title}</span>
                    </div>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      <Bdi dir="ltr">{conv.messageCount}</Bdi> {t('admin.msgsUnit', 'msgs')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">
                      {conv.category}
                    </span>
                    <span>•</span>
                    <span>
                      {t('admin.colLanguage', 'Language')}: <Bdi dir="ltr">{conv.language.toUpperCase()}</Bdi>
                    </span>
                    <span>•</span>
                    <Bdi dir="ltr">{new Date(conv.updatedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</Bdi>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Translations */}
        {activeTab === 'translations' && (
          <div className="space-y-2.5">
            {activity.recentTranslations.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
                {t('admin.noTranslationRecords', 'No translation records recorded.')}
              </p>
            ) : (
              activity.recentTranslations.map((tr) => (
                <div
                  key={tr.id}
                  className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                      <span className="uppercase px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[10px] inline-flex items-center gap-1">
                        <Bdi dir="ltr">{tr.sourceLang}</Bdi>
                        <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                        <Bdi dir="ltr">{tr.targetLang}</Bdi>
                      </span>
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        <Bdi dir="ltr">{tr.tool}</Bdi>
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      <Bdi dir="ltr">{new Date(tr.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</Bdi>
                    </span>
                  </div>
                  <div dir="auto" className="text-[var(--text-secondary)] italic ps-2 border-s-2 border-[var(--accent)]">
                    "{tr.sourceTextSnippet}"
                  </div>
                  <div dir="auto" className="text-[var(--text-primary)] font-medium ps-2">
                    "{tr.translatedSnippet}"
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 4: Documents */}
        {activeTab === 'documents' && (
          <div className="space-y-2.5">
            {activity.recentDocuments.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
                {t('admin.noDocRecords', 'No document records found.')}
              </p>
            ) : (
              activity.recentDocuments.map((doc) => (
                <div
                  key={doc.id}
                  className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <Bdi dir="ltr">{doc.fileName}</Bdi>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        (<Bdi dir="ltr">{doc.fileSize}</Bdi>)
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        doc.processingStatus === 'completed'
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                          : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {doc.processingStatus}
                    </span>
                  </div>
                  <p dir="auto" className="text-[var(--text-secondary)]">{doc.summary}</p>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
