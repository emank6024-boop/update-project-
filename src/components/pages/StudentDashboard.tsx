import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  BookOpen,
  Sparkles,
  CheckCircle2,
  XCircle,
  ArrowRight,
  FileQuestion,
  Loader2,
  RefreshCw,
  Library,
  Lightbulb,
  Copy,
  Check,
  Mic,
  Square,
  History as HistoryIcon,
  Trash2,
  Search,
  X,
  ChevronDown,
  AlertCircle,
  BookmarkPlus,
  CalendarDays,
  Plus,
  StickyNote,
  Award,
  CheckSquare,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { PageId, LanguageCode } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { SmartVisualCard } from '../SmartVisualCard';
import { MathFormula } from '../MathFormula';
import { EducationalYouTubeSection } from '../EducationalYouTubeSection';
import {
  buildDiagramKey,
  loadPersistedDiagram,
  persistDiagramToCloud,
} from '../../lib/diagramStorageService';
import {
  saveFeatureHistoryItem,
  loadFeatureHistory,
  loadAllFeaturesHistory,
  deleteFeatureHistoryItem,
  saveLearningProgressToFirestore,
  FeatureHistoryItem,
} from '../../lib/firestoreService';
import { apiFetch, parseApiJsonOrThrow, readSafeErrorFromResponse } from '../../lib/apiClient';
import {
  getAuthHeaders,
  workspaceService,
  WorkspaceState,
  WorkspaceStudyPlan,
} from '../../lib/workspaceService';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';
import { useDebouncedValue, useAbortableRequest, isAbortError } from '../../utils/useOptimizedSearch';

interface StudentDashboardProps {
  onSelectPage: (page: PageId) => void;
  selectedLanguage: LanguageCode;
}

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

function extractFormulasFromNotes(text: string): string[] {
  if (!text) return [];
  const formulas: string[] = [];
  const blockMatches = text.match(/\$\$([\s\S]+?)\$\$/g);
  if (blockMatches) {
    for (const m of blockMatches) {
      const clean = m.replace(/^\$\$|\$\$$/g, '').trim();
      if (clean && !formulas.includes(clean)) formulas.push(clean);
    }
  }
  const inlineMatches = text.match(/\$([^$\n]+?)\$/g);
  if (inlineMatches) {
    for (const m of inlineMatches) {
      const clean = m.replace(/^\$|\$$/g, '').trim();
      if (clean && clean.length > 2 && !formulas.includes(clean)) formulas.push(clean);
    }
  }
  return formulas.slice(0, 8);
}

import { getCurriculumTopics, getLocalizedSubjectLabel } from '../../data/curriculumTopics';
import { getLocalizedLanguageDisplay } from '../../data/languages';

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  onSelectPage,
  selectedLanguage,
}) => {
  const { isRTL, t, currentLanguage } = useLanguage();
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<'study' | 'quiz' | 'notes' | 'plans' | 'resources'>('study');
  const [subject, setSubject] = useState('Chemistry');
  const [gradeLevel, setGradeLevel] = useState('Class 10 (Matric / SSC Part 2)');
  const [studyTopic, setStudyTopic] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [studyError, setStudyError] = useState<string | null>(null);
  const [generatedNotes, setGeneratedNotes] = useState<string | null>(null);
  const [currentFormulas, setCurrentFormulas] = useState<string[]>([]);
  const [activeLessonImage, setActiveLessonImage] = useState<string | null>(null);
  const [generationKey, setGenerationKey] = useState<string>(() => Date.now().toString());
  const [copied, setCopied] = useState(false);
  const [noteSavedNotice, setNoteSavedNotice] = useState<string | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceState>({
    notes: [],
    studyPlans: [],
    quizResults: [],
    conversations: [],
  });

  const refreshWorkspace = useCallback(async () => {
    try {
      const state = await workspaceService.getWorkspaceState(user?.id);
      setWorkspace(state);
    } catch {
      // ignore
    }
  }, [user?.id]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  const [studentHistory, setStudentHistory] = useState<FeatureHistoryItem[]>(() =>
    loadFeatureHistory('student', user?.id)
  );

  useEffect(() => {
    setStudentHistory(loadFeatureHistory('student', user?.id));
  }, [user?.id]);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem('paklingo_active_query_student');
      if (stored) {
        const item = JSON.parse(stored) as FeatureHistoryItem;
        if (item.subject) setSubject(item.subject);
        if (item.query || item.topic) setStudyTopic(item.query || item.topic || '');
        if (item.resultText) setGeneratedNotes(item.resultText);
        if (item.formulas) setCurrentFormulas(item.formulas);
        if (item.imageUrl) setActiveLessonImage(item.imageUrl);
        setGenerationKey(Date.now().toString());
        sessionStorage.removeItem('paklingo_active_query_student');
      }
    } catch {
      // ignore
    }
  }, []);

  const [quizzes, setQuizzes] = useState<QuizQuestion[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [quizSavedId, setQuizSavedId] = useState<string | null>(null);
  const [quizSessionKey, setQuizSessionKey] = useState<string>('');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteSubject, setNoteSubject] = useState('General');
  const [noteContent, setNoteContent] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | undefined>(undefined);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [isSavingNote, setIsSavingNote] = useState(false);

  const [planTitle, setPlanTitle] = useState('');
  const [planSubject, setPlanSubject] = useState('Mathematics');
  const [planTasksInput, setPlanTasksInput] = useState('');
  const [planTargetDate, setPlanTargetDate] = useState('');
  const [isCreatingPlan, setIsCreatingPlan] = useState(false);
  const [aiPlanText, setAiPlanText] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const debouncedHistorySearch = useDebouncedValue(historySearch, 240);
  const effectiveHistorySearch = historySearch.trim() ? debouncedHistorySearch : '';
  const [historyFilter, setHistoryFilter] = useState<'all' | 'student' | 'teacher' | 'chat'>('all');
  const [allHistoryItems, setAllHistoryItems] = useState<FeatureHistoryItem[]>([]);
  const historyRef = useRef<HTMLDivElement>(null);
  const studyReq = useAbortableRequest();
  const quizReq = useAbortableRequest();

  useEffect(() => {
    const items = loadAllFeaturesHistory(user?.id);
    setAllHistoryItems(items);
  }, [isHistoryOpen, user?.id, workspace.conversations.length]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (historyRef.current && !historyRef.current.contains(event.target as Node)) {
        setIsHistoryOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsHistoryOpen(false);
    };
    if (isHistoryOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isHistoryOpen]);

  const filteredHistory = allHistoryItems.filter((item) => {
    if (historyFilter !== 'all') {
      if (historyFilter === 'student' && item.module !== 'student') return false;
      if (historyFilter === 'teacher' && item.module !== 'teacher') return false;
      if (historyFilter === 'chat' && item.module !== 'chat') return false;
    }
    if (!effectiveHistorySearch.trim()) return true;
    const q = effectiveHistorySearch.trim().toLowerCase();
    return (
      (item.title && item.title.toLowerCase().includes(q)) ||
      (item.query && item.query.toLowerCase().includes(q)) ||
      (item.topic && item.topic.toLowerCase().includes(q)) ||
      (item.subject && item.subject.toLowerCase().includes(q))
    );
  });

  const subjectsList = [
    { id: 'math', value: 'Mathematics', name: t('teacher.math', 'Mathematics') },
    { id: 'physics', value: 'Physics', name: t('teacher.physics', 'Physics') },
    { id: 'chemistry', value: 'Chemistry', name: t('teacher.chemistry', 'Chemistry') },
    { id: 'biology', value: 'Biology', name: t('teacher.biology', 'Biology') },
    { id: 'cs', value: 'Computer Science', name: t('teacher.computer', 'Computer Science') },
    { id: 'pakstudies', value: 'Pakistan Studies', name: t('student.pakStudies', 'Pakistan Studies') },
    { id: 'urdu', value: 'Urdu Adab', name: t('student.urduLiterature', 'Urdu Grammar & Literature') },
  ];

  const quickTopics = getCurriculumTopics(subject === 'Urdu Adab' ? 'Urdu' : subject, selectedLanguage);

  const handleSubjectChange = (newSubject: string) => {
    studyReq.abortCurrent();
    quizReq.abortCurrent();
    setIsGenerating(false);
    setQuizLoading(false);
    setSubject(newSubject);
    setStudyTopic('');
    setGeneratedNotes(null);
    setCurrentFormulas([]);
    setActiveLessonImage(null);
    setStudyError(null);
    setNoteSavedNotice(null);
    setGenerationKey(Date.now().toString());
  };

  const handleReopenLesson = (item: FeatureHistoryItem) => {
    if (item.subject) setSubject(item.subject);
    if (item.query || item.topic) setStudyTopic(item.query || item.topic || '');
    setGeneratedNotes(item.resultText || '');
    setCurrentFormulas(item.formulas || []);
    setActiveLessonImage(item.imageUrl || null);
    setStudyError(null);
    setGenerationKey(Date.now().toString());
    setActiveTab('study');
    setIsHistoryOpen(false);
  };

  const handleOpenAnyHistoryItem = (item: FeatureHistoryItem) => {
    setIsHistoryOpen(false);
    if (item.module === 'student') {
      handleReopenLesson(item);
    } else {
      try {
        sessionStorage.setItem(`paklingo_active_query_${item.module}`, JSON.stringify(item));
      } catch {
        // ignore
      }
      onSelectPage(item.module as any);
    }
  };

  const handleDeleteHistoryItem = (item: FeatureHistoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    deleteFeatureHistoryItem(item.module, item.id, user?.id);
    setAllHistoryItems((prev) => prev.filter((p) => p.id !== item.id));
    if (item.module === 'student') {
      setStudentHistory((prev) => prev.filter((p) => p.id !== item.id));
    }
  };

  const handleGenerateStudyGuide = async (overrideTopic?: string) => {
    const targetTopic = (overrideTopic !== undefined ? overrideTopic : studyTopic).trim();
    if (!targetTopic) return;

    const { signal, isCurrent } = studyReq.nextSignal();
    setGeneratedNotes(null);
    setCurrentFormulas([]);
    setActiveLessonImage(null);
    setStudyError(null);
    setNoteSavedNotice(null);
    setIsGenerating(true);
    setGenerationKey(Date.now().toString());

    try {
      const res = await apiFetch('/api/teacher/ask', {
        method: 'POST',
        headers: getAuthHeaders(),
        signal,
        body: JSON.stringify({
          question: `Provide a structured lesson summary, key concepts, formulas/definitions, and 3 practice review questions for: ${targetTopic}`,
          query: targetTopic,
          language: selectedLanguage,
          subject,
          grade: gradeLevel,
          stream: true,
        }),
      });

      if (!res.ok) {
        throw await readSafeErrorFromResponse(
          res,
          t('common.error', `Could not generate study notes right now (HTTP ${res.status}).`),
          '/api/teacher/ask'
        );
      }

      let savedText = '';
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';

        const processEvents = (events: string[]) => {
          for (const evt of events) {
            const lines = evt
              .split('\n')
              .map((l) => l.trim())
              .filter((l) => l.startsWith('data:'));
            for (const line of lines) {
              const jsonStr = line.replace(/^data:\s*/, '').trim();
              if (!jsonStr || jsonStr === '[DONE]') continue;
              let parsed: any;
              try {
                parsed = JSON.parse(jsonStr);
              } catch {
                continue;
              }
              if (parsed.error || parsed.errorCode) throw new Error(parsed.message || parsed.error);
              if (parsed.chunk) {
                fullText += parsed.chunk;
                setGeneratedNotes(fullText);
              }
              if (parsed.done && parsed.answer) {
                fullText = parsed.answer;
                setGeneratedNotes(fullText);
              }
            }
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            break;
          }
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';
          processEvents(events);
        }

        if (buffer.trim()) {
          processEvents(buffer.replace(/\r\n/g, '\n').split('\n\n'));
        }
        savedText = fullText;
      } else {
        const data = await parseApiJsonOrThrow(res, '/api/teacher/ask');
        savedText = data.explanation || data.reply || data.answer || '';
        setGeneratedNotes(savedText);
      }

      if (!savedText) {
        throw new Error(t('common.error', 'Study notes generation returned empty content. Please retry.'));
      }

      const extractedFormulas = extractFormulasFromNotes(savedText);
      setCurrentFormulas(extractedFormulas);

      let lessonImgUrl: string | undefined = undefined;
      if (!isCurrent()) return;
      try {
        const diagramKey = buildDiagramKey({
          topic: targetTopic,
          subject,
          category: 'student',
          aspectRatio: '4:3',
          language: selectedLanguage === 'ur' ? 'ur' : 'en',
        });
        const cachedDiagram = await loadPersistedDiagram({
          userId: user?.id,
          diagramKey,
        });
        if (cachedDiagram?.imageUrl && isCurrent()) {
          lessonImgUrl = cachedDiagram.imageUrl;
          setActiveLessonImage(cachedDiagram.imageUrl);
        } else {
          const imgRes = await apiFetch('/api/image/generate', {
            method: 'POST',
            headers: getAuthHeaders(),
            signal,
            body: JSON.stringify({
              prompt: `Educational concept diagram and study illustration for ${targetTopic} in ${subject}`,
              title: `${subject} — ${targetTopic}`,
              subject,
              category: 'student',
              language: selectedLanguage === 'ur' ? 'ur' : 'en',
              aspectRatio: '4:3',
            }),
          });
          if (imgRes.ok && isCurrent()) {
            const imgData = await parseApiJsonOrThrow(imgRes, '/api/image/generate');
            if (imgData.imageUrl && isCurrent()) {
              lessonImgUrl = imgData.imageUrl;
              setActiveLessonImage(imgData.imageUrl);
              persistDiagramToCloud({
                userId: user?.id,
                diagramKey,
                topic: targetTopic,
                title: `${subject} — ${targetTopic}`,
                subject,
                category: 'student',
                aspectRatio: '4:3',
                language: selectedLanguage === 'ur' ? 'ur' : 'en',
                imageUrl: imgData.imageUrl,
                provider: imgData.provider,
                sourceName: imgData.sourceName,
              })
                .then((persisted) => {
                  if (isCurrent() && persisted?.imageUrl) {
                    setActiveLessonImage(persisted.imageUrl);
                  }
                })
                .catch(() => {});
            }
          }
        }
      } catch {
        // SmartVisualCard will recover automatically if pre-fetch was skipped
      }
      if (!isCurrent()) return;

      const saved = saveFeatureHistoryItem(
        'student',
        {
          title: `${subject} — ${targetTopic}`,
          subtitle: `${gradeLevel} • ${currentLanguage.nativeName}`,
          query: targetTopic,
          subject,
          topic: targetTopic,
          resultText: savedText,
          formulas: extractedFormulas,
          imageUrl: lessonImgUrl,
          language: selectedLanguage,
        },
        user?.id
      );
      setStudentHistory((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)].slice(0, 30));
      const topicProgressId = `${subject}_${targetTopic}`
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .slice(0, 80);
      workspaceService
        .saveLearningProgress(
          {
            topicId: topicProgressId,
            subject,
            grade: gradeLevel,
            status: 'in_progress',
            progressPercent: 60,
          },
          user?.id
        )
        .catch(() => {});
      if (user?.id) {
        saveLearningProgressToFirestore(user.id, {
          topicId: topicProgressId,
          subject,
          grade: gradeLevel,
          status: 'in_progress',
          progressPercent: 60,
        }).catch(() => {});
      }
      Telemetry.trackEvent('student_study_guide', {
        feature: 'student_dashboard',
        language: selectedLanguage,
        summary: `${subject}: ${targetTopic}`.slice(0, 80),
      });
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setStudyError(err.message || t('common.error', 'Unable to generate study notes right now. Please try again.'));
    } finally {
      if (isCurrent()) setIsGenerating(false);
    }
  };

  const handleSaveGeneratedToNotes = async () => {
    if (!generatedNotes) return;
    try {
      await workspaceService.saveNote(
        {
          title: studyTopic || `${subject} Study Notes`,
          content: generatedNotes,
          subject,
          language: selectedLanguage,
        },
        user?.id
      );
      setNoteSavedNotice(t('student.savedToNotesNotice', 'Saved to My Notes'));
      await refreshWorkspace();
    } catch (err: any) {
      setStudyError(err.message || t('common.error', 'Could not save note.'));
    }
  };

  const handleGenerateQuiz = async () => {
    const { signal, isCurrent } = quizReq.nextSignal();
    setQuizLoading(true);
    setQuizError(null);
    setSelectedAnswers({});
    setQuizSavedId(null);

    try {
      const res = await apiFetch('/api/teacher/quiz', {
        method: 'POST',
        headers: getAuthHeaders(),
        signal,
        body: JSON.stringify({
          topic: studyTopic.trim() || subject,
          language: selectedLanguage,
          subject,
          grade: gradeLevel,
          numQuestions: 4,
        }),
      });

      const data = await parseApiJsonOrThrow(
        res,
        '/api/teacher/quiz',
        t('common.error', 'Quiz generation failed.')
      );
      if (!isCurrent()) return;

      const list: QuizQuestion[] = Array.isArray(data.quizzes)
        ? data.quizzes
        : data.question
        ? [{ id: 'q1', question: data.question, options: data.options || [], correctIndex: data.correctIndex ?? 0, explanation: data.explanation || '' }]
        : [];
      if (list.length === 0) throw new Error(t('common.error', 'No quiz questions returned. Please try again.'));

      setQuizzes(list);
      setQuizSessionKey(`${Date.now()}`);
    } catch (err: any) {
      if (isAbortError(err) || !isCurrent()) return;
      setQuizError(err.message || t('common.error', 'Unable to generate practice quiz right now.'));
    } finally {
      if (isCurrent()) setQuizLoading(false);
    }
  };

  const correctQuizCount = Object.entries(selectedAnswers).filter(
    ([qIdx, ansIdx]) => quizzes[Number(qIdx)]?.correctIndex === ansIdx
  ).length;

  useEffect(() => {
    if (
      activeTab === 'quiz' &&
      quizzes.length > 0 &&
      quizSessionKey &&
      !quizSavedId &&
      Object.keys(selectedAnswers).length === quizzes.length
    ) {
      let active = true;
      workspaceService
        .saveQuizResult(
          {
            subject,
            topic: studyTopic.trim() || subject,
            grade: gradeLevel,
            score: correctQuizCount,
            totalQuestions: quizzes.length,
            language: selectedLanguage,
          },
          user?.id
        )
        .then((saved) => {
          if (active) {
            setQuizSavedId(saved.id);
            refreshWorkspace();
          }
          const quizPct = quizzes.length > 0 ? Math.round((correctQuizCount / quizzes.length) * 100) : 0;
          const quizProgressId = `${subject}_${studyTopic.trim() || subject}_quiz`
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, '_')
            .slice(0, 80);
          workspaceService
            .saveLearningProgress(
              {
                topicId: quizProgressId,
                subject,
                grade: gradeLevel,
                status: quizPct >= 70 ? 'completed' : 'in_progress',
                progressPercent: Math.max(25, quizPct),
                lastScore: quizPct,
              },
              user?.id
            )
            .catch(() => {});
          if (user?.id) {
            saveLearningProgressToFirestore(user.id, {
              topicId: quizProgressId,
              subject,
              grade: gradeLevel,
              status: quizPct >= 70 ? 'completed' : 'in_progress',
              progressPercent: Math.max(25, quizPct),
              lastScore: quizPct,
            }).catch(() => {});
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
  }, [
    activeTab,
    correctQuizCount,
    gradeLevel,
    quizSavedId,
    quizSessionKey,
    quizzes.length,
    refreshWorkspace,
    selectedAnswers,
    selectedLanguage,
    studyTopic,
    subject,
    user?.id,
  ]);

  const handleSaveManualNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim() || isSavingNote) return;
    setIsSavingNote(true);
    setNoteError(null);
    try {
      await workspaceService.saveNote(
        {
          id: editingNoteId,
          title: noteTitle.trim(),
          content: noteContent.trim(),
          subject: noteSubject,
          language: selectedLanguage,
        },
        user?.id
      );
      setNoteTitle('');
      setNoteContent('');
      setEditingNoteId(undefined);
      await refreshWorkspace();
    } catch (err: any) {
      setNoteError(err.message || t('common.error', 'Failed to save note.'));
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleDeleteNote = async (id: string) => {
    await workspaceService.deleteNote(id, user?.id);
    await refreshWorkspace();
  };

  const handleCreateStudyPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planTitle.trim() || isCreatingPlan) return;
    setIsCreatingPlan(true);
    setPlanError(null);
    try {
      const taskLines = planTasksInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const localizedPlanSubj = getLocalizedSubjectLabel(planSubject, selectedLanguage);
      const tasks = (
        taskLines.length > 0
          ? taskLines
          : [
              `${localizedPlanSubj} — ${t('student.tabStudy', 'Topic Explainer & Notes')}`,
              t('student.newQuestion', 'Practice Quiz'),
            ]
      ).map(
        (text, i) => ({
          id: `t_${Date.now()}_${i}`,
          text,
          done: false,
        })
      );

      await workspaceService.saveStudyPlan(
        {
          title: planTitle.trim(),
          subject: planSubject,
          grade: gradeLevel,
          targetDate: planTargetDate || undefined,
          tasks,
        },
        user?.id
      );
      setPlanTitle('');
      setPlanTasksInput('');
      setPlanTargetDate('');
      await refreshWorkspace();
    } catch (err: any) {
      setPlanError(err.message || t('common.error', 'Failed to create study plan.'));
    } finally {
      setIsCreatingPlan(false);
    }
  };

  const handleGenerateAiStudyPlan = async () => {
    setIsCreatingPlan(true);
    setPlanError(null);
    setAiPlanText(null);
    try {
      const res = await apiFetch('/api/teacher/study-plan', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          subject: planSubject,
          grade: gradeLevel,
          availableTime: '2 hours daily',
          target: planTitle.trim() || `${planSubject} Board Exam Readiness`,
          language: selectedLanguage,
          stream: false,
        }),
      });
      const data = await parseApiJsonOrThrow(
        res,
        '/api/teacher/study-plan',
        t('common.error', 'Could not generate study plan.')
      );
      const text = data.plan || data.answer || '';
      setAiPlanText(text);
    } catch (err: any) {
      setPlanError(err.message || t('common.error', 'Failed to generate AI study plan.'));
    } finally {
      setIsCreatingPlan(false);
    }
  };

  const handleTogglePlanTask = async (plan: WorkspaceStudyPlan, taskId: string) => {
    const updatedTasks = plan.tasks.map((task) =>
      task.id === taskId ? { ...task, done: !task.done } : task
    );
    await workspaceService.saveStudyPlan(
      {
        id: plan.id,
        title: plan.title,
        subject: plan.subject,
        grade: plan.grade,
        targetDate: plan.targetDate,
        tasks: updatedTasks,
      },
      user?.id
    );
    await refreshWorkspace();
  };

  const handleDeleteStudyPlan = async (id: string) => {
    await workspaceService.deleteStudyPlan(id, user?.id);
    await refreshWorkspace();
  };

  const {
    isListening,
    isTranscribing,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      setStudyTopic(spokenText);
      handleGenerateStudyGuide(spokenText);
    },
  });

  const handleCopy = () => {
    if (!generatedNotes) return;
    navigator.clipboard.writeText(generatedNotes);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const totalQuizzes = workspace.quizResults.length;
  const averageQuizPct =
    totalQuizzes > 0
      ? Math.round(
          (workspace.quizResults.reduce(
            (acc, q) => acc + (q.totalQuestions > 0 ? q.score / q.totalQuestions : 0),
            0
          ) /
            totalQuizzes) *
            100
        )
      : 0;
  const completedTasksCount = workspace.studyPlans.reduce(
    (acc, p) => acc + p.tasks.filter((tk) => tk.done).length,
    0
  );
  const totalTasksCount = workspace.studyPlans.reduce((acc, p) => acc + p.tasks.length, 0);

  return (
    <div className="w-full space-y-6 py-2" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* REAL STUDENT STATS STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <StickyNote className="w-5 h-5" />
          </div>
          <div>
            <Bdi dir="ltr" className="text-lg font-extrabold text-[var(--text-primary)] block">
              {workspace.notes.length}
            </Bdi>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t('student.savedNotesStat', 'Saved Study Notes')}
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </div>
          <div>
            <Bdi dir="ltr" className="text-lg font-extrabold text-[var(--text-primary)] block">
              {completedTasksCount}/{totalTasksCount}
            </Bdi>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t('student.planTasksStat', 'Study Plan Tasks')} ({t('student.plansCount', '{count} Plans', { count: workspace.studyPlans.length })})
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-700 dark:text-purple-400 flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <Bdi dir="ltr" className="text-lg font-extrabold text-[var(--text-primary)] block">
              {totalQuizzes > 0 ? `${averageQuizPct}%` : '—'}
            </Bdi>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t('student.avgQuizStat', 'Avg Quiz Score')} ({t('student.completedCount', '{count} Completed', { count: totalQuizzes })})
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <Bdi dir="ltr" className="text-lg font-extrabold text-[var(--text-primary)] block">
              {studentHistory.length}
            </Bdi>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t('student.savedLessonsStat', 'Saved Lessons')}
            </span>
          </div>
        </div>
      </div>

      {/* TABS NAVIGATION & HISTORY POPUP */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2 relative">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'study' as const, label: t('student.tabStudy', 'Topic Explainer & Notes'), icon: BookOpen },
            { id: 'quiz' as const, label: t('student.tabQuiz', 'Practice Quiz'), icon: FileQuestion },
            { id: 'notes' as const, label: `${t('student.tabNotes', 'My Study Notes')} (${workspace.notes.length})`, icon: StickyNote },
            { id: 'plans' as const, label: `${t('student.tabPlans', 'Study Planner')} (${workspace.studyPlans.length})`, icon: CalendarDays },
            { id: 'resources' as const, label: t('student.tabResources', 'Board Curricula & Guides'), icon: Library },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setIsHistoryOpen(false);
                  if (tab.id === 'quiz' && quizzes.length === 0) handleGenerateQuiz();
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === tab.id
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}

          <div className="relative" ref={historyRef}>
            <button
              type="button"
              onClick={() => setIsHistoryOpen((prev) => !prev)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                isHistoryOpen
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border)]'
              }`}
            >
              <HistoryIcon className="w-3.5 h-3.5" />
              <span>{t('nav.history', 'History')}</span>
              {allHistoryItems.length > 0 && (
                <Bdi dir="ltr" className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                  {allHistoryItems.length}
                </Bdi>
              )}
              <ChevronDown className={`w-3 h-3 transition-transform ${isHistoryOpen ? 'rotate-180' : ''}`} />
            </button>

            {isHistoryOpen && (
              <div
                className="absolute top-full mt-2 z-50 w-[92vw] sm:w-[480px] max-w-[95vw] start-0 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl p-4 flex flex-col gap-3 max-h-[75vh] overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {t('student.historyTitle', 'Learning History')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsHistoryOpen(false)}
                    aria-label={t('common.close', 'Close')}
                    className="p-1 text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    dir="auto"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder={t('student.searchLessonsPlaceholder', 'Search saved lessons...')}
                    className="w-full ps-9 pe-8 py-2 text-xs rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
                  />
                  {historySearch && (
                    <button
                      type="button"
                      onClick={() => setHistorySearch('')}
                      aria-label={t('common.clear', 'Clear search')}
                      className="absolute end-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-[11px]">
                  {[
                    { id: 'all', label: t('student.filterAll', 'All') },
                    { id: 'student', label: t('student.filterStudent', 'Student') },
                    { id: 'teacher', label: t('student.filterTeacher', 'Teacher') },
                    { id: 'chat', label: t('student.filterChats', 'Chats') },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setHistoryFilter(f.id as any)}
                      className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                        historyFilter === f.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--surface-secondary)] text-[var(--text-primary)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="overflow-y-auto space-y-2 max-h-[45vh]">
                  {filteredHistory.length === 0 ? (
                    <div className="text-center py-6 space-y-2">
                      <p className="text-xs text-[var(--text-secondary)]">
                        {t('student.noSavedItems', 'No saved items found.')}
                      </p>
                      {(historySearch || historyFilter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setHistorySearch('');
                            setHistoryFilter('all');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 cursor-pointer"
                        >
                          {t('common.resetFilters', 'Reset filters')}
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredHistory.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => handleOpenAnyHistoryItem(item)}
                        className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] hover:border-emerald-500 cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-[var(--text-primary)] block truncate" dir="auto">
                            {item.topic || item.query || item.title}
                          </span>
                          <span className="text-[10px] text-[var(--text-secondary)] block truncate">
                            {item.subject || item.module}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteHistoryItem(item, e)}
                          aria-label={t('common.delete', 'Delete')}
                          className="p-1 text-[var(--text-secondary)] hover:text-rose-700 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TAB 1: TOPIC EXPLAINER */}
      {activeTab === 'study' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>{t('student.studyConfig', 'Study Topic Configuration')}</span>
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('student.selectSubject', 'Subject')}
              </label>
              <select
                value={subject}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium"
              >
                {subjectsList.map((s) => (
                  <option key={s.id} value={s.value}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('student.selectGrade', 'Grade / Board Level')}
              </label>
              <select
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] font-medium"
              >
                <option value="Middle School (Grades 6-8)">{t('teacher.gradeMiddle', 'Middle School (Class 6–8)')}</option>
                <option value="Class 9 (SSC Part 1)">{t('teacher.grade9', 'Class 9 (Matric Part 1)')}</option>
                <option value="Class 10 (Matric / SSC Part 2)">{t('teacher.grade10', 'Class 10 (Matric Part 2)')}</option>
                <option value="Class 11 (FSc / ICS / FA Part 1)">{t('teacher.grade11', 'Class 11 (FSc Part 1)')}</option>
                <option value="Class 12 (FSc / ICS / FA Part 2)">{t('teacher.grade12', 'Class 12 (FSc Part 2)')}</option>
                <option value="University Undergraduate">{t('teacher.gradeUni', 'University / O & A Levels')}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('student.topicPlaceholder', 'Topic or Chapter Name')}
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    dir="auto"
                    value={studyTopic}
                    onChange={(e) => setStudyTopic(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleGenerateStudyGuide()}
                    placeholder={t('student.topicPlaceholderExample', "e.g., Photosynthesis, Newton's Laws")}
                    className="w-full ps-3 pe-8 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
                  />
                  {studyTopic && (
                    <button
                      type="button"
                      onClick={() => setStudyTopic('')}
                      aria-label={t('common.clear', 'Clear search')}
                      className="absolute end-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={toggleListening}
                  disabled={isTranscribing}
                  aria-label={t('assistant.listenControl', 'Voice Input')}
                  className={`px-3 py-2.5 rounded-xl text-xs font-semibold border cursor-pointer shrink-0 ${
                    isListening
                      ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                  }`}
                >
                  {isListening ? (
                    <Square className="w-3.5 h-3.5 fill-current" />
                  ) : isTranscribing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleGenerateStudyGuide()}
              disabled={isGenerating || !studyTopic.trim()}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('student.generating', 'Generating Notes...')}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('student.generateGuideBtn', 'Generate Study Guide')}</span>
                </>
              )}
            </button>

            <div className="pt-3 border-t border-[var(--border)] space-y-2">
              <span className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider block">
                {t('student.quickTopicsTitle', 'Quick Lesson Topics')}:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {quickTopics.map((qt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setStudyTopic(qt);
                      handleGenerateStudyGuide(qt);
                    }}
                    dir="auto"
                    className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer text-start"
                  >
                    {qt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 p-6 sm:p-7 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
              <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                {t('student.studyNotesHeading', 'Generated Study Guide & Formulas')} ({getLocalizedLanguageDisplay(selectedLanguage, selectedLanguage)})
              </h3>
              {generatedNotes && (
                <div className="flex flex-wrap items-center gap-2">
                  <AudioControlBar text={generatedNotes} language={selectedLanguage} label={t('voice.play', 'Listen')} />
                  <button
                    type="button"
                    onClick={handleSaveGeneratedToNotes}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    <span>{noteSavedNotice || t('student.saveToNotes', 'Save to Notes')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? t('common.copied', 'Copied!') : t('common.copy', 'Copy')}</span>
                  </button>
                </div>
              )}
            </div>

            {studyError && (
              <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span dir="auto">{studyError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleGenerateStudyGuide()}
                  className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                >
                  {t('common.retry', 'Retry')}
                </button>
              </div>
            )}

            {isGenerating && !generatedNotes ? (
              <div className="py-20 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-emerald-700 dark:text-emerald-400 mx-auto" />
                <p className="text-xs text-[var(--text-secondary)]">
                  {t('student.preparingBreakdown', 'Preparing curriculum breakdown for')} <strong dir="auto">{studyTopic}</strong>...
                </p>
              </div>
            ) : generatedNotes ? (
              <div className="space-y-4">
                {currentFormulas.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 space-y-2">
                    <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider block">
                      {t('student.keyFormulas', 'Key Formulas')}:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {currentFormulas.map((f, i) => (
                        <MathFormula key={i} formula={f} showCopy={true} />
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col lg:flex-row gap-6 items-start" dir={isRTL ? 'rtl' : 'ltr'}>
                  <div className="flex-1 min-w-0 p-5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)]">
                    <FormattedMarkdown content={generatedNotes} isRTL={isRTL} />
                  </div>
                  <div className="w-full lg:w-72 xl:w-80 shrink-0 lg:sticky lg:top-4 order-first lg:order-last">
                    <SmartVisualCard
                      key={`${subject}_${studyTopic}_${generationKey}`}
                      title={`${subject} — ${studyTopic}`}
                      topic={studyTopic}
                      subject={subject}
                      prompt={`Educational concept diagram and study illustration for ${studyTopic} in ${subject}`}
                      category="student"
                      language={selectedLanguage}
                      initialAspectRatio="4:3"
                      initialImageUrl={activeLessonImage || undefined}
                      onImageGenerated={(url) => setActiveLessonImage(url)}
                      autoGenerate={true}
                      compact={true}
                    />
                  </div>
                </div>

                <EducationalYouTubeSection topic={studyTopic} subject={subject} />
              </div>
            ) : (
              <div className="py-16 text-center space-y-3">
                <BookOpen className="w-10 h-10 text-[var(--text-secondary)] mx-auto opacity-50" />
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-md mx-auto">
                  {t('student.emptyPrompt', 'Enter a topic on the left to receive customized study notes and concept breakdowns in your preferred language.')}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PRACTICE QUIZ */}
      {activeTab === 'quiz' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                {t('student.quizTitle', 'Instant Subject Practice Quiz')}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                {subjectsList.find((s) => s.value === subject)?.name || getLocalizedSubjectLabel(subject, selectedLanguage)} • {gradeLevel} • {getLocalizedLanguageDisplay(selectedLanguage, selectedLanguage)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {quizzes.length > 0 && (
                <span className="px-3 py-1 rounded-xl bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
                  {t('teacher.quizScore', 'Score: {score} / {total}', {
                    score: correctQuizCount,
                    total: quizzes.length,
                  })}
                </span>
              )}
              {quizSavedId && (
                <span className="px-2.5 py-1 rounded-xl bg-blue-500/10 text-blue-700 dark:text-blue-400 text-[11px] font-bold">
                  {t('student.scoreSaved', 'Score Saved')}
                </span>
              )}
              <button
                type="button"
                onClick={handleGenerateQuiz}
                disabled={quizLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${quizLoading ? 'animate-spin' : ''}`} />
                <span>{t('student.newQuestion', 'Next Question')}</span>
              </button>
            </div>
          </div>

          {quizError && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span dir="auto">{quizError}</span>
              </div>
              <button
                type="button"
                onClick={handleGenerateQuiz}
                className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
              >
                {t('common.retry', 'Retry')}
              </button>
            </div>
          )}

          {quizLoading ? (
            <div className="py-12 text-center space-y-2">
              <Loader2 className="w-8 h-8 animate-spin text-emerald-700 dark:text-emerald-400 mx-auto" />
              <p className="text-xs text-[var(--text-secondary)]">
                {t('student.loadingQuiz', 'Formulating exam question in your language...')}
              </p>
            </div>
          ) : quizzes.length > 0 ? (
            <div className="space-y-5">
              {quizzes.map((qItem, qIdx) => {
                const chosen = selectedAnswers[qIdx];
                const isAnswered = chosen !== undefined;
                return (
                  <div key={qItem.id || qIdx} className="p-5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-[var(--text-primary)]" dir="auto">
                        <Bdi dir="ltr">{qIdx + 1}.</Bdi> {qItem.question}
                      </p>
                      <AudioControlBar text={`${qItem.question}. ${qItem.options.join(', ')}`} language={selectedLanguage} compact />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {qItem.options.map((opt, optIdx) => {
                        const isCorrectOpt = optIdx === qItem.correctIndex;
                        const isSelectedOpt = chosen === optIdx;
                        let optClass = 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-primary)]';
                        if (isAnswered) {
                          if (isCorrectOpt) optClass = 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold';
                          else if (isSelectedOpt) optClass = 'bg-rose-500/15 border-rose-500 text-rose-800 dark:text-rose-300';
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => setSelectedAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                            className={`p-3.5 rounded-xl border text-xs sm:text-sm text-start flex items-center justify-between cursor-pointer ${optClass}`}
                          >
                            <span dir="auto">{opt}</span>
                            {isAnswered && isCorrectOpt && <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />}
                            {isAnswered && isSelectedOpt && !isCorrectOpt && <XCircle className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                    {isAnswered && qItem.explanation && (
                      <p className="text-xs text-[var(--text-primary)] p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)]" dir="auto">
                        {qItem.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {workspace.quizResults.length > 0 && (
            <div className="pt-4 border-t border-[var(--border)] space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                {t('student.recentQuizzes', 'Recent Quizzes')}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {workspace.quizResults.slice(0, 6).map((qr) => (
                  <div key={qr.id} className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex items-center justify-between text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-[var(--text-primary)] block truncate" dir="auto">{qr.topic}</span>
                      <span className="text-[10px] text-[var(--text-secondary)]">{qr.subject}</span>
                    </div>
                    <Bdi dir="ltr" className="font-extrabold text-emerald-700 dark:text-emerald-400 shrink-0">
                      {qr.score}/{qr.totalQuestions}
                    </Bdi>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PERSONAL NOTES CRUD */}
      {activeTab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveManualNote} className="lg:col-span-4 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {editingNoteId ? t('student.editNote', 'Edit Study Note') : t('student.createNote', 'Create Study Note')}
            </h3>
            {noteError && (
              <div className="p-3 rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-400 text-xs">{noteError}</div>
            )}
            <input
              type="text"
              dir="auto"
              required
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder={t('student.noteTitlePlaceholder', "Note title (e.g., Newton's Second Law)")}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
            />
            <select
              value={noteSubject}
              onChange={(e) => setNoteSubject(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
            >
              <option value="General">{t('student.subjectGeneral', 'General')}</option>
              {subjectsList.map((s) => (
                <option key={s.id} value={s.value}>
                  {s.name}
                </option>
              ))}
            </select>
            <textarea
              required
              rows={6}
              dir="auto"
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder={t('student.noteContentPlaceholder', 'Write your revision notes, formulas, or key definitions...')}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={isSavingNote}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                {isSavingNote
                  ? t('faculty.saving', 'Saving...')
                  : editingNoteId
                  ? t('student.updateNoteBtn', 'Update Note')
                  : t('student.saveNoteBtn', 'Save Note')}
              </button>
              {editingNoteId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNoteId(undefined);
                    setNoteTitle('');
                    setNoteContent('');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {workspace.notes.length === 0 ? (
              <div className="p-12 rounded-3xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-2">
                <StickyNote className="w-8 h-8 text-[var(--text-secondary)] mx-auto opacity-50" />
                <p className="text-xs text-[var(--text-secondary)]">
                  {t('student.noNotesYet', 'No personal notes yet. Create one or click Save to Notes from any generated lesson.')}
                </p>
              </div>
            ) : (
              workspace.notes.map((n) => (
                <div key={n.id} className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        {n.subject}
                      </span>
                      <h4 className="text-sm font-bold text-[var(--text-primary)]" dir="auto">{n.title}</h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <AudioControlBar text={n.content} language={selectedLanguage} compact />
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(n.id);
                          setNoteTitle(n.title);
                          setNoteSubject(n.subject);
                          setNoteContent(n.content);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                      >
                        {t('common.edit', 'Edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.id)}
                        aria-label={t('common.delete', 'Delete')}
                        className="p-1.5 rounded-lg text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] text-xs">
                    <FormattedMarkdown content={n.content} isRTL={isRTL} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: STUDY PLANS MANAGER */}
      {activeTab === 'plans' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateStudyPlan} className="lg:col-span-4 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('student.planBuilderTitle', 'Study Plan Builder')}
            </h3>
            {planError && <div className="p-3 rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-400 text-xs">{planError}</div>}
            <input
              type="text"
              dir="auto"
              required
              value={planTitle}
              onChange={(e) => setPlanTitle(e.target.value)}
              placeholder={t('student.planTitlePlaceholder', 'Plan Title (e.g., Physics Ch 12–14 Revision)')}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
            />
            <select
              value={planSubject}
              onChange={(e) => setPlanSubject(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
            >
              {subjectsList.map((s) => (
                <option key={s.id} value={s.value}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              dir="ltr"
              value={planTargetDate}
              onChange={(e) => setPlanTargetDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
            />
            <textarea
              rows={4}
              dir="auto"
              value={planTasksInput}
              onChange={(e) => setPlanTasksInput(e.target.value)}
              placeholder={t('student.planTasksPlaceholder', 'Tasks (one per line)...')}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
            />
            <div className="space-y-2">
              <button
                type="submit"
                disabled={isCreatingPlan}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('student.savePlanBtn', 'Save Study Plan Checklist')}</span>
              </button>
              <button
                type="button"
                onClick={handleGenerateAiStudyPlan}
                disabled={isCreatingPlan}
                className="w-full py-2.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>{t('student.genAiPlanBtn', 'Generate AI Schedule')} ({subjectsList.find((s) => s.value === planSubject)?.name || planSubject})</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {aiPlanText && (
              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {t('student.aiScheduleTitle', 'AI-Generated Study Schedule')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAiPlanText(null)}
                    className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {t('common.close', 'Close')}
                  </button>
                </div>
                <FormattedMarkdown content={aiPlanText} isRTL={isRTL} />
              </div>
            )}

            {workspace.studyPlans.length === 0 ? (
              <div className="p-12 rounded-3xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-2">
                <CheckSquare className="w-8 h-8 text-[var(--text-secondary)] mx-auto opacity-50" />
                <p className="text-xs text-[var(--text-secondary)]">
                  {t('student.noPlansYet', 'No active study plans yet. Create a checklist to track your board exam progress.')}
                </p>
              </div>
            ) : (
              workspace.studyPlans.map((plan) => {
                const doneCount = plan.tasks.filter((tk) => tk.done).length;
                const pct = plan.tasks.length > 0 ? Math.round((doneCount / plan.tasks.length) * 100) : 0;
                return (
                  <div key={plan.id} className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                          {plan.subject} {plan.targetDate ? (
                            <>
                              • {t('student.planTargetLabel', 'Target')}: <Bdi dir="ltr">{plan.targetDate}</Bdi>
                            </>
                          ) : ''}
                        </span>
                        <h4 className="text-sm font-bold text-[var(--text-primary)]" dir="auto">{plan.title}</h4>
                      </div>
                      <div className="flex items-center gap-2">
                        <Bdi dir="ltr" className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{pct}%</Bdi>
                        <button
                          type="button"
                          onClick={() => handleDeleteStudyPlan(plan.id)}
                          aria-label={t('common.delete', 'Delete')}
                          className="p-1.5 rounded-lg text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="w-full h-2 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
                      <div className="h-full bg-emerald-600 transition-all" style={{ width: `${pct}%` }} />
                    </div>

                    <div className="space-y-1.5">
                      {plan.tasks.map((task) => (
                        <label
                          key={task.id}
                          className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-[var(--surface-secondary)] cursor-pointer text-xs"
                        >
                          <input
                            type="checkbox"
                            checked={task.done}
                            onChange={() => handleTogglePlanTask(plan, task.id)}
                            className="accent-emerald-600 w-4 h-4"
                          />
                          <span dir="auto" className={task.done ? 'line-through text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'}>
                            {task.text}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 5: BOARD CURRICULA & GUIDES */}
      {activeTab === 'resources' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <h4 className="text-sm font-bold text-[var(--text-primary)]">
              {t('student.boardFbiseTitle', 'Federal Board (FBISE)')}
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {t('student.boardFbiseDesc', 'Curriculum guides, student learning outcome (SLO) model papers, and bilingual past examinations.')}
            </p>
            <button
              type="button"
              onClick={() => onSelectPage('teacher')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{t('student.askAboutBoard', 'Consult AI Tutor')}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>

          <div className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <h4 className="text-sm font-bold text-[var(--text-primary)]">
              {t('student.boardPunjabTitle', 'Punjab Boards (BISE)')}
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {t('student.boardPunjabDesc', 'Lahore, Rawalpindi, Faisalabad, and Multan boards textbooks with Punjabi & Urdu lesson support.')}
            </p>
            <button
              type="button"
              onClick={() => onSelectPage('teacher')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{t('student.askAboutBoard', 'Consult AI Tutor')}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>

          <div className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <h4 className="text-sm font-bold text-[var(--text-primary)]">
              {t('student.boardRegionalTitle', 'Sindh, KPK & Balochistan Boards')}
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {t('student.boardRegionalDesc', 'Karachi, Hyderabad, Sukkur, Peshawar, Swat, and Quetta boards syllabus coverage with regional audio lessons.')}
            </p>
            <button
              type="button"
              onClick={() => onSelectPage('teacher')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{t('student.askAboutBoard', 'Consult AI Tutor')}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
