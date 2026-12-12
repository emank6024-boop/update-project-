import React, { useState, useEffect, useCallback } from 'react';
import {
  GraduationCap,
  BookOpen,
  Sparkles,
  FileSpreadsheet,
  ArrowRight,
  ClipboardList,
  Layers,
  Loader2,
  Copy,
  Presentation,
  Check,
  Mic,
  Square,
  RefreshCw,
  AlertCircle,
  BookmarkPlus,
  BookmarkCheck,
  Trash2,
  Download,
  FileText,
  Lock,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { PageId, LanguageCode } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../../data/languages';
import { getLocalizedSubjectLabel } from '../../data/curriculumTopics';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { FacultyResource, getAuthHeaders, workspaceService } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';

interface FacultyDashboardProps {
  onSelectPage: (page: PageId) => void;
  selectedLanguage: LanguageCode;
}

type FacultyToolType = 'lesson-plan' | 'rubric' | 'question-bank' | 'lecture-outline' | 'assignment';

export const FacultyDashboard: React.FC<FacultyDashboardProps> = ({
  onSelectPage,
  selectedLanguage,
}) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const { user } = useAuth();

  const isAuthorizedFaculty = user?.role === 'faculty' || user?.role === 'admin';

  const [toolType, setToolType] = useState<FacultyToolType>('lesson-plan');
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('Physics');
  const [targetClass, setTargetClass] = useState('Class 10 (Matric Part 2)');
  const [difficulty, setDifficulty] = useState<'Beginner' | 'Intermediate' | 'Advanced'>('Intermediate');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [instructions, setInstructions] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedTitle, setGeneratedTitle] = useState<string>('');
  const [generatedOutput, setGeneratedOutput] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [savedResources, setSavedResources] = useState<FacultyResource[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const loadFacultyLibrary = useCallback(async () => {
    if (!isAuthorizedFaculty) return;
    setIsLoadingLibrary(true);
    try {
      const resources = await workspaceService.getFacultyResources();
      setSavedResources(resources);
    } catch {
      // ignore initial auth transition errors
    } finally {
      setIsLoadingLibrary(false);
    }
  }, [isAuthorizedFaculty]);

  useEffect(() => {
    loadFacultyLibrary();
  }, [loadFacultyLibrary]);

  const {
    isListening,
    isTranscribing,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      setTopic(spokenText);
    },
  });

  if (!isAuthorizedFaculty) {
    return (
      <div className="w-full py-12 flex items-center justify-center" dir={isRTL ? 'rtl' : 'ltr'}>
        <div className="max-w-md w-full p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
            {t('faculty.restrictedTitle', 'Faculty Authoring Studio Restricted')}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {t(
              'faculty.restrictedDesc',
              'Curriculum authoring, exam question bank generation, and grading rubrics are restricted to verified Faculty and Admin accounts.'
            )}
          </p>
          <button
            type="button"
            onClick={() => onSelectPage('student')}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
          >
            {t('faculty.returnStudentBtn', 'Return to Student Portal')}
          </button>
        </div>
      </div>
    );
  }

  const facultyName = user?.name || t('sidebar.roleFaculty', 'Faculty');

  const uniqueSubjectsCount = new Set(savedResources.map((r) => r.subject)).size;
  const lessonPlansCount = savedResources.filter((r) => r.toolType === 'lesson-plan').length;
  const assessmentsCount = savedResources.filter(
    (r) => r.toolType === 'question-bank' || r.toolType === 'rubric' || r.toolType === 'assignment'
  ).length;

  const facultyStats = [
    {
      label: t('faculty.savedLibrary', 'Saved Faculty Library'),
      value: `${savedResources.length}`,
      icon: BookOpen,
      color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    },
    {
      label: t('faculty.lessonPlans', 'Curriculum Plans'),
      value: `${lessonPlansCount}`,
      icon: Layers,
      color: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
    },
    {
      label: t('faculty.questionBank', 'Exam Questions'),
      value: `${assessmentsCount}`,
      icon: ClipboardList,
      color: 'bg-purple-500/10 text-purple-700 dark:text-purple-400',
    },
    {
      label: t('faculty.languagesSupported', 'Classroom Languages'),
      value: `${SUPPORTED_LANGUAGES.length} ${t('faculty.supportedLabel', 'Supported')}${
        uniqueSubjectsCount ? ` • ${uniqueSubjectsCount} ${t('faculty.subjectsLabel', 'Subjects')}` : ''
      }`,
      icon: Presentation,
      color: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
    },
  ];

  const handleGenerate = async () => {
    if (!topic.trim() || isGenerating) return;
    setIsGenerating(true);
    setError(null);
    setSaveFeedback(null);
    setGeneratedOutput(null);

    try {
      const res = await apiFetch('/api/teacher/faculty-generate', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          toolType,
          subject,
          grade: targetClass,
          topic: topic.trim(),
          difficulty,
          instructions: instructions.trim(),
          count: questionCount,
          language: selectedLanguage,
        }),
      });

      const data = await parseApiJsonOrThrow(
        res,
        '/api/teacher/faculty-generate',
        t('common.error', 'Faculty resource generation failed.')
      );

      setGeneratedTitle(data.title || `${subject}: ${topic.trim()}`);
      setGeneratedOutput(data.content || '');
      Telemetry.trackEvent('faculty_resource_generated', {
        feature: 'faculty_dashboard',
        language: selectedLanguage,
        summary: `${toolType}: ${subject} — ${topic.trim()}`.slice(0, 80),
      });
    } catch (err: any) {
      setError(err.message || t('common.error', 'Could not generate curriculum resource right now.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveToLibrary = async () => {
    if (!generatedOutput || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      const resource = await workspaceService.saveFacultyResource({
        title: generatedTitle || `${subject}: ${topic.trim() || toolType}`,
        toolType,
        subject,
        grade: targetClass,
        language: selectedLanguage,
        content: generatedOutput,
      });
      setSavedResources((prev) => [resource, ...prev.filter((r) => r.id !== resource.id)]);
      setSaveFeedback(t('faculty.savedFeedback', 'Saved to Faculty Library'));
    } catch (err: any) {
      setError(err.message || t('common.error', 'Failed to save faculty resource.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteResource = async (id: string) => {
    try {
      await workspaceService.deleteFacultyResource(id);
      setSavedResources((prev) => prev.filter((r) => r.id !== id));
    } catch (err: any) {
      setError(err.message || t('common.error', 'Failed to delete saved resource.'));
    }
  };

  const handleCopy = () => {
    if (!generatedOutput) return;
    navigator.clipboard.writeText(generatedOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadMarkdown = () => {
    if (!generatedOutput) return;
    const blob = new Blob([generatedOutput], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(generatedTitle || subject).replace(/[^a-z0-9-_]+/gi, '_').toLowerCase()}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const toolTabs: Array<{ id: FacultyToolType; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'lesson-plan', label: t('faculty.tabLessonPlan', 'Lesson Plan Generator'), icon: Layers },
    { id: 'rubric', label: t('faculty.tabRubric', 'Rubric & Assessment Maker'), icon: FileSpreadsheet },
    { id: 'question-bank', label: t('faculty.tabQuestionBank', 'Board Exam Question Bank'), icon: ClipboardList },
    { id: 'lecture-outline', label: t('faculty.tabLecture', 'Lecture Outline'), icon: Presentation },
    { id: 'assignment', label: t('faculty.tabAssignment', 'Assignment Sheet'), icon: FileText },
  ];

  const activeToolLabel = toolTabs.find((x) => x.id === toolType)?.label || '';

  return (
    <div className="w-full space-y-6 py-2" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* 1. HEADER */}
      <div className="p-6 sm:p-7 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-bold text-2xl shadow-md shrink-0">
            <Presentation className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)]">
                {t('faculty.welcome', 'Teacher & Faculty')}
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 text-[10px] font-bold">
                <Sparkles className="w-3 h-3" />
                <span>
                  {facultyName} • {getLocalizedLanguageDisplay(selectedLanguage, selectedLanguage)}
                </span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {t(
                'faculty.subtitle',
                'Curriculum authoring, lesson plan generation, and assessment tools for educators'
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onSelectPage('student')}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--border)] border border-[var(--border)] text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-all cursor-pointer shrink-0"
        >
          <GraduationCap className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <span>{t('faculty.switchStudent', 'View Student Portal')}</span>
          <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
        </button>
      </div>

      {/* 2. REAL COMPUTED STATS ROW */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {facultyStats.map((item, idx) => {
          const Icon = item.icon;
          return (
            <div
              key={idx}
              className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-2xs flex items-center gap-3.5"
            >
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="text-lg sm:text-xl font-bold text-[var(--text-primary)] block truncate">
                  {item.value}
                </span>
                <span className="text-xs text-[var(--text-secondary)] font-medium block truncate">
                  {item.label}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. TOOL TABS */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-2">
        {toolTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setToolType(tab.id);
                setError(null);
                setSaveFeedback(null);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 ${
                toolType === tab.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span dir="auto">{error}</span>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
          >
            {t('common.retry', 'Retry')}
          </button>
        </div>
      )}

      {/* 4. CONTENT GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-5">
          <div className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('faculty.configureTool', 'Configure {tool}', { tool: activeToolLabel })}
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('faculty.subject', 'Academic Subject')}
              </label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium focus:outline-none focus:border-indigo-500"
              >
                <option value="Physics">{t('teacher.physics', 'Physics')}</option>
                <option value="Mathematics">{t('teacher.math', 'Mathematics')}</option>
                <option value="Chemistry">{t('teacher.chemistry', 'Chemistry')}</option>
                <option value="Biology">{t('teacher.biology', 'Biology')}</option>
                <option value="Computer Science">{t('teacher.computer', 'Computer Science')}</option>
                <option value="Pakistan Studies">{t('student.pakStudies', 'Pakistan Studies')}</option>
                <option value="English Language">{t('teacher.english', 'English')}</option>
                <option value="Urdu Adab">{t('teacher.urdu', 'Urdu')}</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t('faculty.classLevel', 'Target Class / Board')}
                </label>
                <select
                  value={targetClass}
                  onChange={(e) => setTargetClass(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium"
                >
                  <option value="Class 9 (Matric Part 1)">{t('teacher.grade9', 'Class 9 (Matric Part 1)')}</option>
                  <option value="Class 10 (Matric Part 2)">{t('teacher.grade10', 'Class 10 (Matric Part 2)')}</option>
                  <option value="Class 11 (FSc / ICS Part 1)">{t('teacher.grade11', 'Class 11 (FSc Part 1)')}</option>
                  <option value="Class 12 (FSc / ICS Part 2)">{t('teacher.grade12', 'Class 12 (FSc Part 2)')}</option>
                  <option value="University Undergraduate">{t('teacher.gradeUni', 'University / O & A Levels')}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t('faculty.difficultyLabel', 'Difficulty Level')}
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as any)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium"
                >
                  <option value="Beginner">{t('teacher.diffEasy', 'Foundational')}</option>
                  <option value="Intermediate">{t('teacher.diffMedium', 'Board Standard')}</option>
                  <option value="Advanced">{t('teacher.diffHard', 'Challenge / Conceptual')}</option>
                </select>
              </div>
            </div>

            {toolType === 'question-bank' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t('faculty.mcqCountLabel', 'MCQs Count')}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  min={2}
                  max={20}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Math.max(2, Math.min(20, Number(e.target.value) || 5)))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('faculty.topic', 'Curriculum Topic / SLO Objective')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  dir="auto"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleGenerate()}
                  placeholder={t('faculty.topicPlaceholder', 'e.g., Electromagnetic Induction, Cell Division, Quadratic Formula')}
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] font-medium focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={toggleListening}
                  disabled={isTranscribing}
                  aria-label={t('assistant.listenControl', 'Voice Input')}
                  className={`px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer border shrink-0 ${
                    isListening
                      ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                      : 'bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border-[var(--border)]'
                  }`}
                >
                  {isListening ? (
                    <Square className="w-3.5 h-3.5 fill-current" />
                  ) : isTranscribing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('faculty.notesLabel', 'Instructor Notes / Classroom Requirements (Optional)')}
              </label>
              <textarea
                rows={2}
                dir="auto"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder={t('faculty.notesPlaceholder', 'e.g., Include lab activity, FBISE SLO tags, or Urdu key terms...')}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] resize-none"
              />
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating || !topic.trim()}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('faculty.authoring', 'Authoring curriculum material...')}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('faculty.generateBtn', 'Generate Material')}</span>
                </>
              )}
            </button>
          </div>

          {/* Saved Faculty Library */}
          <div className="p-5 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                {t('faculty.savedLibrary', 'Saved Faculty Library')} (<Bdi dir="ltr">{savedResources.length}</Bdi>)
              </h3>
              <button
                type="button"
                onClick={loadFacultyLibrary}
                disabled={isLoadingLibrary}
                className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingLibrary ? 'animate-spin' : ''}`} />
                <span>{t('faculty.refreshBtn', 'Refresh')}</span>
              </button>
            </div>

            {savedResources.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] py-4 text-center">
                {t('faculty.emptyLibrary', 'Generated materials you save will appear here for reuse and export.')}
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pe-1">
                {savedResources.map((res) => (
                  <div
                    key={res.id}
                    className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setGeneratedTitle(res.title);
                        setGeneratedOutput(res.content);
                        setSubject(res.subject);
                        setTargetClass(res.grade);
                        setSaveFeedback(t('faculty.loadedFeedback', 'Loaded from Faculty Library'));
                      }}
                      className="flex-1 min-w-0 text-start cursor-pointer"
                    >
                      <span className="text-xs font-bold text-[var(--text-primary)] block truncate" dir="auto">
                        {res.title}
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)] block">
                        {res.toolType} • {res.subject} • {res.grade}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteResource(res.id)}
                      className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      title={t('faculty.deleteResource', 'Delete resource')}
                      aria-label={t('faculty.deleteResource', 'Delete resource')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Output Column */}
        <div className="lg:col-span-8 p-6 sm:p-7 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)]" dir="auto">
                {generatedTitle || t('faculty.outputHeading', 'Curriculum Output & Teaching Resource')} (
                {getLocalizedLanguageDisplay(selectedLanguage, selectedLanguage)})
              </h3>
              {saveFeedback && (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 mt-0.5">
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  <span>{saveFeedback}</span>
                </span>
              )}
            </div>
            {generatedOutput && (
              <div className="flex flex-wrap items-center gap-2">
                <AudioControlBar text={generatedOutput} language={selectedLanguage} label={t('voice.play', 'Listen')} />
                <button
                  type="button"
                  onClick={handleSaveToLibrary}
                  disabled={isSaving}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>{isSaving ? t('faculty.saving', 'Saving...') : t('visual.save', 'Save')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('faculty.exportMd', 'Export .md')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? t('common.copied', 'Copied!') : t('common.copy', 'Copy')}</span>
                </button>
              </div>
            )}
          </div>

          {isGenerating ? (
            <div className="py-20 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-700 dark:text-indigo-400 mx-auto" />
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('faculty.authoring', 'Authoring curriculum material...')} ({activeToolLabel} • {getLocalizedSubjectLabel(subject, selectedLanguage)})
              </p>
            </div>
          ) : generatedOutput ? (
            <div className="p-5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)]">
              <FormattedMarkdown content={generatedOutput} isRTL={isRTL} />
            </div>
          ) : (
            <div className="py-20 text-center space-y-3">
              <Presentation className="w-10 h-10 text-[var(--text-secondary)] mx-auto opacity-50" />
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-md mx-auto">
                {t(
                  'faculty.emptyPrompt',
                  'Select a subject and enter your classroom chapter to produce lesson plans, rubrics, and SLO questions in Urdu and English.'
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
