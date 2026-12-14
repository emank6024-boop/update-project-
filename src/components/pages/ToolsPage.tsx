import React, { useState } from 'react';
import {
  Bot,
  Languages,
  FileText,
  Building2,
  Sprout,
  HeartPulse,
  Scale,
  GraduationCap,
  ShieldCheck,
  HandHelping,
  Mic,
  ArrowRight,
  Sparkles,
  BookOpen,
  Presentation,
  Search,
  X,
} from 'lucide-react';
import { PageId } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useDebouncedValue } from '../../utils/useOptimizedSearch';

interface ToolsPageProps {
  onSelectPage: (page: PageId) => void;
}

interface ToolConfig {
  id: PageId;
  key: string;
  categoryKey: string;
  categoryFallback: string;
  icon: React.ComponentType<{ className?: string }>;
  facultyOnly?: boolean;
}

const TOOLS_CONFIG: ToolConfig[] = [
  { id: 'chat', key: 'chat', categoryKey: 'tools.catCore', categoryFallback: 'Core AI', icon: Bot },
  { id: 'translate', key: 'translate', categoryKey: 'tools.catLang', categoryFallback: 'Languages', icon: Languages },
  { id: 'documents', key: 'documents', categoryKey: 'tools.catVision', categoryFallback: 'Vision & OCR', icon: FileText },
  { id: 'government', key: 'government', categoryKey: 'tools.catCivic', categoryFallback: 'Civic Portals', icon: Building2 },
  { id: 'fake-news', key: 'factCheck', categoryKey: 'tools.catVerify', categoryFallback: 'Verification', icon: ShieldCheck },
  { id: 'farmer', key: 'farmer', categoryKey: 'tools.catAgri', categoryFallback: 'Agriculture', icon: Sprout },
  { id: 'medical', key: 'medical', categoryKey: 'tools.catHealth', categoryFallback: 'Healthcare', icon: HeartPulse },
  { id: 'legal', key: 'legal', categoryKey: 'tools.catLegal', categoryFallback: 'Legal Rights', icon: Scale },
  { id: 'teacher', key: 'teacher', categoryKey: 'tools.catEdu', categoryFallback: 'Education', icon: GraduationCap },
  { id: 'student', key: 'student', categoryKey: 'tools.catEdu', categoryFallback: 'Education', icon: BookOpen },
  { id: 'faculty', key: 'faculty', categoryKey: 'tools.catEdu', categoryFallback: 'Education', icon: Presentation, facultyOnly: true },
  { id: 'sign-language', key: 'signLanguage', categoryKey: 'tools.catAccess', categoryFallback: 'Accessibility', icon: HandHelping },
  { id: 'voice-assistant', key: 'voice', categoryKey: 'tools.catAudio', categoryFallback: 'Audio', icon: Mic },
  { id: 'blog', key: 'blog', categoryKey: 'tools.catKnowledge', categoryFallback: 'Knowledge', icon: BookOpen },
];

export const ToolsPage: React.FC<ToolsPageProps> = ({ onSelectPage }) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [immediateQuery, setImmediateQuery] = useState<string | null>(null);
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 200);
  const [selectedCategory, setSelectedCategory] = useState('all');

  const isFacultyOrAdmin = user?.role === 'faculty' || user?.role === 'admin';
  const availableTools = TOOLS_CONFIG.filter((tool) => !tool.facultyOnly || isFacultyOrAdmin);

  const categoryKeys = ['all', ...Array.from(new Set(availableTools.map((tool) => tool.categoryKey)))];

  const getCategoryLabel = (catKey: string) => {
    if (catKey === 'all') return t('tools.catAll', 'All');
    const match = availableTools.find((tool) => tool.categoryKey === catKey);
    return t(catKey, match?.categoryFallback || catKey);
  };

  const getToolMeta = (tool: ToolConfig) => {
    if (tool.id === 'blog') {
      return {
        title: t('nav.blog', 'Blog & Knowledge Base'),
        desc: t('blog.subtitle', 'In-depth articles and civic guides'),
        badge: t('common.official', 'Official'),
        action: t('blog.readFull', 'Read Full Article'),
      };
    }
    if (tool.id === 'student') {
      return {
        title: t('nav.studentPortal', 'Student Dashboard'),
        desc: t('tools.studentDesc', 'Personalized study notes, study plan checklists, practice quizzes, and board curricula.'),
        badge: t('tools.studentBadge', 'Student Portal'),
        action: t('tools.studentAction', 'Open Student Portal'),
      };
    }
    if (tool.id === 'faculty') {
      return {
        title: t('nav.facultyPortal', 'Faculty Authoring Studio'),
        desc: t('tools.facultyDesc', 'Role-protected authoring workspace for lesson plans, rubrics, lecture scripts, and exam banks.'),
        badge: t('tools.facultyBadge', 'Faculty Studio'),
        action: t('tools.facultyAction', 'Open Faculty Studio'),
      };
    }
    return {
      title: t(`module.${tool.key}.title`, tool.key),
      desc: t(`module.${tool.key}.desc`, ''),
      badge: t(`module.${tool.key}.badge`, getCategoryLabel(tool.categoryKey)),
      action: t(`module.${tool.key}.action`, t('modules.openModule', 'Open Module')),
    };
  };

  const effectiveQuery = (immediateQuery ?? (searchQuery.trim() ? debouncedSearchQuery : '')).trim();

  const filteredTools = availableTools.filter((tool) => {
    const matchesCat = selectedCategory === 'all' || tool.categoryKey === selectedCategory;
    if (!matchesCat) return false;
    if (!effectiveQuery) return true;
    const q = effectiveQuery.toLowerCase();
    const meta = getToolMeta(tool);
    return (
      meta.title.toLowerCase().includes(q) ||
      meta.desc.toLowerCase().includes(q) ||
      getCategoryLabel(tool.categoryKey).toLowerCase().includes(q)
    );
  });

  return (
    <div className="w-full space-y-8 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{currentLanguage.nativeName}</span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]">
          {t('modules.heading', 'Comprehensive Civic & Intelligence Modules')}
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
          {t(
            'modules.subheading',
            'Explore dedicated domain assistants engineered for Pakistan’s citizens, farmers, students, and professionals.'
          )}
        </p>
      </div>

      {/* Filter & Search Bar */}
      <div className="space-y-3">
        <div className="relative max-w-md mx-auto">
          <Search className="w-4 h-4 absolute top-3 start-3.5 text-[var(--text-secondary)] pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setImmediateQuery(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setImmediateQuery(searchQuery);
              }
            }}
            placeholder={t('tools.filterPlaceholder', 'Filter modules by name or topic...')}
            aria-label={t('tools.filterPlaceholder', 'Filter modules by name or topic')}
            className="w-full py-2.5 ps-10 pe-9 bg-[var(--surface)] border border-[var(--border)] rounded-2xl text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden focus:ring-2 focus:ring-emerald-600"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setImmediateQuery(null);
              }}
              aria-label={t('common.clear', 'Clear search')}
              className="absolute end-3 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {categoryKeys.map((catKey) => (
            <button
              key={catKey}
              type="button"
              onClick={() => setSelectedCategory(catKey)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                selectedCategory === catKey
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {getCategoryLabel(catKey)}
            </button>
          ))}
        </div>
      </div>

      {filteredTools.length === 0 ? (
        <div className="p-12 text-center rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-2.5">
          <Search className="w-8 h-8 text-[var(--text-secondary)] mx-auto opacity-60" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {t('tools.noResults', 'No matching modules found')}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {t('tools.noResultsHint', 'Try a different keyword or reset the category filter.')}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setImmediateQuery(null);
              setSelectedCategory('all');
            }}
            className="mt-1 px-4 py-2 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            {t('common.clear', 'Reset Filters')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTools.map((tool) => {
            const Icon = tool.icon;
            const meta = getToolMeta(tool);

            return (
              <div
                key={tool.id}
                className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] hover:border-emerald-500/50 hover:shadow-lg transition-all duration-200 flex flex-col justify-between space-y-4 group"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Icon className="w-6 h-6" />
                    </div>
                    <span className="px-2.5 py-0.5 rounded-md bg-[var(--surface-secondary)] border border-[var(--border)] text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                      {meta.badge}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-[var(--text-primary)] group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                    {meta.title}
                  </h3>

                  <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">{meta.desc}</p>
                </div>

                <div className="pt-3 border-t border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => onSelectPage(tool.id)}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white text-xs font-semibold transition-all cursor-pointer group/btn"
                  >
                    <span>{meta.action}</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform rtl:rotate-180 group-hover/btn:translate-x-1 rtl:group-hover/btn:-translate-x-1" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
