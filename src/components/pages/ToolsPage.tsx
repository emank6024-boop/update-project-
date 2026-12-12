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
} from 'lucide-react';
import { PageId } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface ToolsPageProps {
  onSelectPage: (page: PageId) => void;
}

interface ToolConfig {
  id: PageId;
  key: string;
  category: string;
  icon: React.ComponentType<{ className?: string }>;
  facultyOnly?: boolean;
}

const TOOLS_CONFIG: ToolConfig[] = [
  { id: 'chat', key: 'chat', category: 'Core AI', icon: Bot },
  { id: 'translate', key: 'translate', category: 'Languages', icon: Languages },
  { id: 'documents', key: 'documents', category: 'Vision & OCR', icon: FileText },
  { id: 'government', key: 'government', category: 'Civic Portals', icon: Building2 },
  { id: 'fake-news', key: 'factCheck', category: 'Verification', icon: ShieldCheck },
  { id: 'farmer', key: 'farmer', category: 'Agriculture', icon: Sprout },
  { id: 'medical', key: 'medical', category: 'Healthcare', icon: HeartPulse },
  { id: 'legal', key: 'legal', category: 'Legal Rights', icon: Scale },
  { id: 'teacher', key: 'teacher', category: 'Education', icon: GraduationCap },
  { id: 'student', key: 'student', category: 'Education', icon: BookOpen },
  { id: 'faculty', key: 'faculty', category: 'Education', icon: Presentation, facultyOnly: true },
  { id: 'sign-language', key: 'signLanguage', category: 'Accessibility', icon: HandHelping },
  { id: 'voice-assistant', key: 'voice', category: 'Audio', icon: Mic },
  { id: 'blog', key: 'blog', category: 'Knowledge', icon: BookOpen },
];

export const ToolsPage: React.FC<ToolsPageProps> = ({ onSelectPage }) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  const isFacultyOrAdmin = user?.role === 'faculty' || user?.role === 'admin';
  const availableTools = TOOLS_CONFIG.filter((tool) => !tool.facultyOnly || isFacultyOrAdmin);

  const categories = ['All', ...Array.from(new Set(availableTools.map((tool) => tool.category)))];

  const getToolMeta = (tool: ToolConfig) => {
    if (tool.id === 'blog') {
      return {
        title: t('nav.blog', 'Blog & Knowledge Base'),
        desc: t('blog.subtitle', 'In-depth articles and civic guides'),
        badge: t('common.official', 'Insights'),
        action: t('blog.readFull', 'Explore'),
      };
    }
    if (tool.id === 'student') {
      return {
        title: t('nav.studentPortal', 'Student Dashboard'),
        desc: 'Personalized study notes, study plan checklists, practice quizzes, and board curricula.',
        badge: 'Student Portal',
        action: 'Open Student Portal',
      };
    }
    if (tool.id === 'faculty') {
      return {
        title: t('nav.facultyPortal', 'Faculty Authoring Studio'),
        desc: 'Role-protected authoring workspace for lesson plans, rubrics, lecture scripts, and exam banks.',
        badge: 'Faculty Studio',
        action: 'Open Faculty Studio',
      };
    }
    return {
      title: t(`module.${tool.key}.title`, tool.key),
      desc: t(`module.${tool.key}.desc`, ''),
      badge: t(`module.${tool.key}.badge`, tool.category),
      action: t(`module.${tool.key}.action`, 'Open'),
    };
  };

  const filteredTools = availableTools.filter((tool) => {
    const matchesCat = selectedCategory === 'All' || tool.category === selectedCategory;
    if (!matchesCat) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const meta = getToolMeta(tool);
    return (
      meta.title.toLowerCase().includes(q) ||
      meta.desc.toLowerCase().includes(q) ||
      tool.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="w-full space-y-8 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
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
          <Search className={`w-4 h-4 absolute top-3 text-[var(--text-muted)] ${isRTL ? 'right-3.5' : 'left-3.5'}`} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter modules by name or topic..."
            className={`w-full py-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-2xl text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden ${
              isRTL ? 'pr-10 pl-4' : 'pl-10 pr-4'
            }`}
          />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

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
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Icon className="w-6 h-6" />
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface-secondary)] border border-[var(--border)] text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                    {meta.badge}
                  </span>
                </div>

                <h3 className="text-lg font-bold text-[var(--text-primary)] group-hover:text-emerald-600 transition-colors">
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
                  <ArrowRight
                    className={`w-3.5 h-3.5 transition-transform group-hover/btn:translate-x-1 ${
                      isRTL ? 'rotate-180 group-hover/btn:-translate-x-1' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
