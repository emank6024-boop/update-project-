import React, { useEffect, useState } from 'react';
import {
  Globe2,
  MessageSquare,
  FileText,
  ShieldCheck,
  Bot,
  Languages,
  Building2,
  HeartPulse,
  Sprout,
  ArrowRight,
  Clock,
  BookOpen,
} from 'lucide-react';
import { PageId } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { SUPPORTED_LANGUAGES } from '../../data/languages';
import { loadAllFeaturesHistory, FeatureHistoryItem } from '../../lib/firestoreService';
import { workspaceService, WorkspaceState } from '../../lib/workspaceService';
import { Bdi } from '../../utils/bidi';

interface DashboardProps {
  onSelectPage: (page: PageId) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onSelectPage }) => {
  const { user } = useAuth();
  const { t, currentLanguage, isRTL } = useLanguage();

  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>({
    notes: [],
    studyPlans: [],
    quizResults: [],
    conversations: [],
  });
  const [localHistory, setLocalHistory] = useState<FeatureHistoryItem[]>([]);

  useEffect(() => {
    let active = true;
    setLocalHistory(loadAllFeaturesHistory(user?.id));
    workspaceService
      .getWorkspaceState(user?.id)
      .then((state) => {
        if (active) setWorkspaceState(state);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id]);

  const userName = user?.name || (user?.isDemo ? t('sidebar.demoUser', 'Demo User') : t('sidebar.roleCitizen', 'Citizen'));

  // Compute real deduplicated metrics
  const mergedMap = new Map<string, { id: string; title: string; subtitle: string; module: string; timestamp: number }>();

  for (const item of localHistory) {
    mergedMap.set(item.id, {
      id: item.id,
      title: item.title || item.query || t('history.savedSession', 'Saved Session'),
      subtitle: item.subtitle || item.module,
      module: item.module || 'chat',
      timestamp: Date.parse(item.createdAt || '') || 0,
    });
  }

  for (const conv of workspaceState.conversations) {
    if (!mergedMap.has(conv.id)) {
      mergedMap.set(conv.id, {
        id: conv.id,
        title: conv.title || t('history.savedConversation', 'Saved Conversation'),
        subtitle: conv.subtitle || conv.module,
        module: conv.module || 'chat',
        timestamp: Date.parse(conv.updatedAt || conv.createdAt) || Date.now(),
      });
    }
  }

  const allActivities = Array.from(mergedMap.values()).sort((a, b) => b.timestamp - a.timestamp);
  const chatConversationsCount = allActivities.filter(
    (a) => a.module === 'chat' || a.module === 'multimodal-chat'
  ).length;
  const savedStudyArtifactsCount = workspaceState.notes.length + workspaceState.studyPlans.length;
  const completedQuizzesCount = workspaceState.quizResults.length;

  const quickServices = [
    {
      id: 'chat' as PageId,
      transKey: 'module.chat.title',
      descKey: 'module.chat.desc',
      icon: Bot,
      color: 'bg-emerald-500/10 text-emerald-600',
    },
    {
      id: 'translate' as PageId,
      transKey: 'module.translate.title',
      descKey: 'module.translate.desc',
      icon: Languages,
      color: 'bg-blue-500/10 text-blue-600',
    },
    {
      id: 'documents' as PageId,
      transKey: 'module.documents.title',
      descKey: 'module.documents.desc',
      icon: FileText,
      color: 'bg-purple-500/10 text-purple-600',
    },
    {
      id: 'government' as PageId,
      transKey: 'module.government.title',
      descKey: 'module.government.desc',
      icon: Building2,
      color: 'bg-amber-500/10 text-amber-600',
    },
    {
      id: 'medical' as PageId,
      transKey: 'module.medical.title',
      descKey: 'module.medical.desc',
      icon: HeartPulse,
      color: 'bg-rose-500/10 text-rose-600',
    },
    {
      id: 'farmer' as PageId,
      transKey: 'module.farmer.title',
      descKey: 'module.farmer.desc',
      icon: Sprout,
      color: 'bg-teal-500/10 text-teal-600',
    },
  ];

  const resolvePageForModule = (mod: string): PageId => {
    if (mod === 'teacher' || mod === 'student' || mod === 'farmer' || mod === 'medical' || mod === 'legal' || mod === 'government') {
      return mod;
    }
    return 'chat';
  };

  return (
    <div className="w-full space-y-8 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* 1. WELCOME HEADER */}
      <div className="p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold text-2xl shadow-md shrink-0">
            {userName.charAt(0).toUpperCase()}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)]">
                {t('dashboard.welcomeUser', 'Welcome, {name}', { name: userName })}
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {user?.isDemo
                    ? t('dashboard.demoBadge', 'Demo Account')
                    : t('dashboard.verified', 'Verified Citizen')}
                </span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {t('dashboard.subtitle', 'Overview of your interactions, preferred languages, and quick service shortcuts')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] shrink-0 self-stretch sm:self-auto">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Globe2 className="w-4 h-4" />
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] text-[var(--text-secondary)] font-semibold uppercase tracking-wider">
              {t('dashboard.activeLanguage', 'Active Language')}
            </span>
            <span className="text-xs font-bold text-[var(--text-primary)]">
              {currentLanguage.nativeName} (<Bdi dir="ltr">{currentLanguage.name}</Bdi>)
            </span>
          </div>
        </div>
      </div>

      {/* 2. REAL COMPUTED STATS ROW */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
          <span className="text-xs text-[var(--text-secondary)] font-medium">
            {t('dashboard.totalChats', 'Conversations')}
          </span>
          <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
            <Bdi dir="ltr">{chatConversationsCount}</Bdi>
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
          <span className="text-xs text-[var(--text-secondary)] font-medium">
            {t('history.notesPlans', 'Notes & Study Plans')}
          </span>
          <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
            <Bdi dir="ltr">{savedStudyArtifactsCount}</Bdi>
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
          <span className="text-xs text-[var(--text-secondary)] font-medium">
            {t('dashboard.savedQueries', 'Saved Inquiries')}
          </span>
          <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
            <Bdi dir="ltr">{allActivities.length}</Bdi>
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-1">
          <span className="text-xs text-[var(--text-secondary)] font-medium">
            {t('history.languagesQuizzes', 'Languages / Quizzes')}
          </span>
          <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
            <Bdi dir="ltr">{SUPPORTED_LANGUAGES.length} / {completedQuizzesCount}</Bdi>
          </div>
        </div>
      </div>

      {/* 3. QUICK ACCESS SERVICES */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            {t('dashboard.quickAccess', 'Quick Access Services')}
          </h2>
          <button
            onClick={() => onSelectPage('history')}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            {t('nav.history', 'History')}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {quickServices.map((service) => {
            const Icon = service.icon;
            const title = t(service.transKey, service.id);
            const desc = t(service.descKey, '');

            return (
              <div
                key={service.id}
                onClick={() => onSelectPage(service.id)}
                className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-emerald-500/50 hover:shadow-md transition-all duration-200 cursor-pointer flex flex-col justify-between space-y-3 group"
              >
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${service.color}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-emerald-600 transition-colors">
                      {title}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{desc}</p>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <ArrowRight
                    className="w-4 h-4 transition-transform rtl:rotate-180 group-hover:translate-x-1 rtl:group-hover:-translate-x-1"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. REAL RECENT ACTIVITY PREVIEW */}
      <div className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>{t('dashboard.recentActivity', 'Recent Activity')}</span>
          </h2>
          <button
            onClick={() => onSelectPage('history')}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            {t('nav.history', 'History')}
          </button>
        </div>

        {allActivities.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <BookOpen className="w-8 h-8 text-[var(--text-secondary)] mx-auto opacity-60" />
            <p className="text-xs text-[var(--text-secondary)]">
              {t(
                'dashboard.noActivityDesc',
                'Start asking questions, translating documents, or exploring civic guides to see your history here.'
              )}
            </p>
            <button
              type="button"
              onClick={() => onSelectPage('chat')}
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              {t('module.chat.action', 'Open Assistant')}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] text-xs">
            {allActivities.slice(0, 5).map((act) => (
              <div
                key={act.id}
                onClick={() => onSelectPage(resolvePageForModule(act.module))}
                className="py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--surface-secondary)] px-2 rounded-xl transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <MessageSquare className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--text-primary)] block truncate" dir="auto">
                      {act.title}
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)] block truncate" dir="auto">
                      <Bdi dir="ltr">{act.module.toUpperCase()}</Bdi> • {act.subtitle}
                    </span>
                  </div>
                </div>
                <span className="text-[11px] text-[var(--text-secondary)] shrink-0">
                  {act.timestamp ? <Bdi dir="ltr">{new Date(act.timestamp).toLocaleDateString()}</Bdi> : t('history.recent', 'Recent')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
