import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  GraduationCap,
  Search,
  RefreshCw,
  BookOpen,
  Calculator,
  Atom,
  TestTubes,
  Code2,
  Landmark,
  Languages,
  Sparkles,
  AlertCircle,
  Volume2,
  Copy,
  Check,
  HelpCircle,
  Layers,
  CheckCircle2,
  XCircle,
  Maximize2,
  Minimize2,
  ArrowRight,
  RotateCcw,
  Mic,
  Square,
  CalendarDays,
  FileText,
  BookmarkCheck,
  X,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { LanguageCode } from '../../types';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../../data/languages';
import { getCurriculumTopics } from '../../data/curriculumTopics';
import { useLanguage } from '../../context/LanguageContext';
import { useVoiceSettings, detectSpeechLanguage } from '../../context/VoiceSettingsContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { SmartVisualCard } from '../SmartVisualCard';
import { EducationalYouTubeSection } from '../EducationalYouTubeSection';
import { useAuth } from '../../context/AuthContext';
import {
  saveFeatureHistoryItem,
  saveLearningProgressToFirestore,
  FeatureHistoryItem,
} from '../../lib/firestoreService';
import { getAuthHeaders, workspaceService } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow, readSafeErrorFromResponse } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { Bdi, detectTextDir } from '../../utils/bidi';
import { MediaAttachmentZone, UploadedMediaItem } from '../MediaAttachmentZone';
import { LiveAudioVisualizer } from '../LiveAudioVisualizer';
import { useAbortableRequest, isAbortError } from '../../utils/useOptimizedSearch';

interface AITeacherProps {
  selectedLanguage: LanguageCode;
}

type TeacherMode = 'lesson' | 'solver' | 'quiz' | 'flashcards' | 'study-plan' | 'summarize';
type DifficultyLevel = 'Beginner' | 'Intermediate' | 'Advanced';

interface QuizItem {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface FlashcardItem {
  front: string;
  back: string;
  notes?: string;
  category?: string;
}

const SUBJECTS_CONFIG = [
  {
    id: 'Mathematics',
    transKey: 'teacher.math',
    defaultLabel: 'Mathematics',
    icon: Calculator,
  },
  {
    id: 'Physics',
    transKey: 'teacher.physics',
    defaultLabel: 'Physics',
    icon: Atom,
  },
  {
    id: 'Chemistry',
    transKey: 'teacher.chemistry',
    defaultLabel: 'Chemistry',
    icon: TestTubes,
  },
  {
    id: 'Biology',
    transKey: 'teacher.biology',
    defaultLabel: 'Biology',
    icon: BookOpen,
  },
  {
    id: 'Computer Science',
    transKey: 'teacher.computer',
    defaultLabel: 'Computer Science',
    icon: Code2,
  },
  {
    id: 'Pakistan Studies',
    transKey: 'student.pakStudies',
    defaultLabel: 'Pakistan Studies',
    icon: Landmark,
  },
];

const GRADE_LEVEL_VALUES = [
  { value: 'Middle School (Class 6–8)', key: 'teacher.gradeMiddle', fallback: 'Middle School (Class 6–8)' },
  { value: 'Class 9 (Matric SSC Part 1)', key: 'teacher.grade9', fallback: 'Class 9 (Matric Part 1)' },
  { value: 'Class 10 (Matric SSC Part 2)', key: 'teacher.grade10', fallback: 'Class 10 (Matric Part 2)' },
  { value: 'Class 11 (FSc / ICS / FA Part 1)', key: 'teacher.grade11', fallback: 'Class 11 (FSc Part 1)' },
  { value: 'Class 12 (FSc / ICS / FA Part 2)', key: 'teacher.grade12', fallback: 'Class 12 (FSc Part 2)' },
  { value: 'University / O & A Levels', key: 'teacher.gradeUni', fallback: 'University / O & A Levels' },
];

const DIFFICULTIES: Array<{ value: DifficultyLevel; key: string; fallback: string }> = [
  { value: 'Beginner', key: 'teacher.diffEasy', fallback: 'Foundational' },
  { value: 'Intermediate', key: 'teacher.diffMedium', fallback: 'Board Standard' },
  { value: 'Advanced', key: 'teacher.diffHard', fallback: 'Challenge / Conceptual' },
];

function isRTLText(text: string, fallbackRTL: boolean): boolean {
  if (!text) return fallbackRTL;
  const arabicChars = (text.match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
  const latinChars = (text.match(/[A-Za-z]/g) || []).length;
  if (arabicChars === 0 && latinChars === 0) return fallbackRTL;
  return arabicChars >= latinChars * 0.3;
}

export const AITeacher: React.FC<AITeacherProps> = ({ selectedLanguage }) => {
  const { isRTL, t, currentLanguage, setSelectedLanguage } = useLanguage();
  const { speak, stopSpeaking } = useVoiceSettings();
  const { user } = useAuth();

  const [mode, setMode] = useState<TeacherMode>('lesson');
  const [subject, setSubject] = useState<string>('Mathematics');
  const [grade, setGrade] = useState<string>('Class 10 (Matric SSC Part 2)');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Intermediate');
  const [query, setQuery] = useState<string>('');
  const [availableTime, setAvailableTime] = useState<string>('2 hours daily');
  const [studyTarget, setStudyTarget] = useState<string>('Board Exam Preparation');
  const [summarizeText, setSummarizeText] = useState<string>('');
  const [lessonLang, setLessonLang] = useState<LanguageCode>(selectedLanguage);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  useEffect(() => {
    setLessonLang(selectedLanguage);
  }, [selectedLanguage]);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem('paklingo_active_query_teacher');
      if (stored) {
        const item = JSON.parse(stored) as FeatureHistoryItem;
        if (item.subject) setSubject(item.subject);
        if (item.query || item.topic) {
          setQuery(item.query || item.topic || '');
          setActiveTopicTitle(item.query || item.topic || '');
        }
        if (item.resultText) setLessonText(item.resultText);
        sessionStorage.removeItem('paklingo_active_query_teacher');
      }
    } catch {
      // ignore
    }
  }, []);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [lessonText, setLessonText] = useState<string>('');
  const [activeTopicTitle, setActiveTopicTitle] = useState<string>('');
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [quizSavedId, setQuizSavedId] = useState<string | null>(null);
  const [quizSessionKey, setQuizSessionKey] = useState<string>('');
  const [flashcards, setFlashcards] = useState<FlashcardItem[]>([]);
  const [flippedCards, setFlippedCards] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [attachments, setAttachments] = useState<UploadedMediaItem[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const quizFlashReq = useAbortableRequest();

  const currentSubjectConfig =
    SUBJECTS_CONFIG.find((s) => s.id === subject) || SUBJECTS_CONFIG[0];
  const currentSubjectLabel = t(currentSubjectConfig.transKey, currentSubjectConfig.defaultLabel);
  const currentDiffItem = DIFFICULTIES.find((d) => d.value === difficulty) || DIFFICULTIES[1];
  const currentDiffLabel = t(currentDiffItem.key, currentDiffItem.fallback);
  const currentGradeItem = GRADE_LEVEL_VALUES.find((g) => g.value === grade) || GRADE_LEVEL_VALUES[2];
  const currentGradeLabel = t(currentGradeItem.key, currentGradeItem.fallback);

  const activeLangMeta =
    SUPPORTED_LANGUAGES.find((l) => l.code === lessonLang) || currentLanguage;

  const handleStopGenerating = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    quizFlashReq.abortCurrent();
    setIsLoading(false);
    setIsStreaming(false);
  }, [quizFlashReq]);

  const currentTopics = getCurriculumTopics(subject, lessonLang);

  const handleSubjectSelect = (subId: string) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    quizFlashReq.abortCurrent();
    setIsLoading(false);
    setIsStreaming(false);
    setSubject(subId);
    setLessonText('');
    setActiveTopicTitle('');
    setError(null);
    setAttachmentError(null);
    setAttachments([]);
    setQuery('');
    stopSpeaking();
  };

  const runStreamableRequest = useCallback(
    async (endpoint: string, payload: Record<string, any>, topicLabel: string) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      stopSpeaking();
      setIsLoading(true);
      setIsStreaming(true);
      setError(null);
      setLessonText('');
      setActiveTopicTitle(topicLabel);

      try {
        const res = await apiFetch(endpoint, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ ...payload, stream: true }),
          signal: controller.signal,
        });

        if (!res.ok) {
          throw await readSafeErrorFromResponse(
            res,
            t('common.error', `Lesson generation failed (HTTP ${res.status}).`),
            endpoint
          );
        }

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
                if (parsed.error || parsed.errorCode) {
                  throw new Error(parsed.message || parsed.error);
                }
                if (parsed.chunk) {
                  fullText += parsed.chunk;
                  setLessonText(fullText);
                  setIsLoading(false);
                }
                const resolvedText =
                  parsed.answer || parsed.explanation || parsed.solution || parsed.plan || parsed.summary;
                if (parsed.done && resolvedText) {
                  fullText = resolvedText;
                  setLessonText(fullText);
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

          if (!fullText.trim()) {
            throw new Error(t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.'));
          }

          saveFeatureHistoryItem(
            'teacher',
            {
              title: `${subject} — ${topicLabel}`,
              subtitle: `${grade} • ${activeLangMeta.nativeName}`,
              query: topicLabel,
              subject,
              topic: topicLabel,
              resultText: fullText,
              language: payload.language || lessonLang,
            },
            user?.id
          );
          Telemetry.trackEvent('teacher_content_generated', {
            feature: 'ai_teacher',
            language: payload.language || lessonLang,
            summary: `${subject}: ${topicLabel}`.slice(0, 80),
          });
        } else {
          const data = await parseApiJsonOrThrow(res, endpoint);
          const textResult =
            data.answer ||
            data.explanation ||
            data.solution ||
            data.plan ||
            data.summary ||
            data.text ||
            '';
          if (!textResult.trim()) {
            throw new Error(t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.'));
          }
          setLessonText(textResult);
          if (textResult) {
            saveFeatureHistoryItem(
              'teacher',
              {
                title: `${subject} — ${topicLabel}`,
                subtitle: `${grade} • ${activeLangMeta.nativeName}`,
                query: topicLabel,
                subject,
                topic: topicLabel,
                resultText: textResult,
                language: payload.language || lessonLang,
              },
              user?.id
            );
            Telemetry.trackEvent('teacher_content_generated', {
              feature: 'ai_teacher',
              language: payload.language || lessonLang,
              summary: `${subject}: ${topicLabel}`.slice(0, 80),
            });
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(err.message || t('common.error', 'Error consulting AI Teacher.'));
      } finally {
        setIsLoading(false);
        setIsStreaming(false);
      }
    },
    [activeLangMeta.nativeName, grade, lessonLang, stopSpeaking, subject, t, user?.id]
  );

  const handleRunAction = useCallback(
    async (overrideTopic?: string, overrideLang?: LanguageCode, overrideMode?: TeacherMode) => {
      const targetTopic = (overrideTopic !== undefined ? overrideTopic : query).trim();
      const targetLang = overrideLang || lessonLang;
      const targetMode = overrideMode || mode;
      const hasAttachments = attachments.length > 0;
      const attachmentPayload = attachments.map((att) => ({
        name: att.name,
        mimeType: att.mimeType,
        dataBase64: att.dataBase64,
        textContent: att.textContent,
      }));

      if (
        !targetTopic &&
        !hasAttachments &&
        targetMode !== 'quiz' &&
        targetMode !== 'flashcards' &&
        targetMode !== 'study-plan' &&
        targetMode !== 'summarize'
      ) {
        return;
      }
      const fallbackAttachTitle = hasAttachments
        ? attachments.map((a) => a.name).join(', ')
        : `${currentSubjectLabel} — ${t('teacher.modeLesson', 'Interactive Lesson')}`;
      const effectiveTopic = targetTopic || fallbackAttachTitle;

      if (targetMode === 'lesson') {
        await runStreamableRequest(
          '/api/teacher/ask',
          {
            question: effectiveTopic,
            query: effectiveTopic,
            subject,
            grade,
            difficulty,
            language: targetLang,
            attachments: attachmentPayload,
          },
          effectiveTopic
        );
      } else if (targetMode === 'solver') {
        await runStreamableRequest(
          '/api/teacher/solve',
          {
            problem: effectiveTopic,
            question: effectiveTopic,
            subject,
            grade,
            difficulty,
            language: targetLang,
            attachments: attachmentPayload,
          },
          effectiveTopic
        );
      } else if (targetMode === 'study-plan') {
        await runStreamableRequest(
          '/api/teacher/study-plan',
          {
            subject,
            grade,
            difficulty,
            availableTime: availableTime.trim() || '2 hours daily',
            target: studyTarget.trim() || effectiveTopic,
            language: targetLang,
          },
          `${currentSubjectLabel} — ${t('teacher.modeStudyPlan', 'Study Plan')}`
        );
      } else if (targetMode === 'summarize') {
        const material = (summarizeText.trim() || targetTopic).trim();
        if (!material && !hasAttachments) {
          setError(t('teacher.summarizeRequiredError', 'Please enter or paste chapter notes or attach a document to summarize.'));
          return;
        }
        await runStreamableRequest(
          '/api/teacher/summarize',
          {
            text: material || effectiveTopic,
            topic: effectiveTopic,
            subject,
            grade,
            difficulty,
            language: targetLang,
            attachments: attachmentPayload,
          },
          targetTopic || `${currentSubjectLabel} — ${t('teacher.modeSummary', 'Summarize Notes')}`
        );
      } else if (targetMode === 'quiz') {
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
        const { signal, isCurrent } = quizFlashReq.nextSignal();
        stopSpeaking();
        setIsLoading(true);
        setIsStreaming(false);
        setError(null);
        setSelectedAnswers({});
        setQuizSavedId(null);
        setActiveTopicTitle(effectiveTopic);
        try {
          const res = await apiFetch('/api/teacher/quiz', {
            method: 'POST',
            headers: getAuthHeaders(),
            signal,
            body: JSON.stringify({
              subject,
              grade,
              difficulty,
              topic: effectiveTopic,
              numQuestions: 4,
              language: targetLang,
            }),
          });
          const data = await parseApiJsonOrThrow(
            res,
            '/api/teacher/quiz',
            t('common.error', 'Unable to generate quiz right now.')
          );
          if (!isCurrent()) return;
          setQuizzes(data.quizzes || data.questions || []);
          setQuizSessionKey(`${Date.now()}`);
          Telemetry.trackEvent('teacher_quiz_generated', {
            feature: 'ai_teacher',
            language: targetLang,
            summary: `${subject} Quiz: ${effectiveTopic}`.slice(0, 80),
          });
        } catch (err: any) {
          if (isAbortError(err) || !isCurrent()) return;
          setError(err.message || t('common.error', 'Quiz generation failed.'));
        } finally {
          if (isCurrent()) setIsLoading(false);
        }
      } else if (targetMode === 'flashcards') {
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
        const { signal, isCurrent } = quizFlashReq.nextSignal();
        stopSpeaking();
        setIsLoading(true);
        setIsStreaming(false);
        setError(null);
        setFlippedCards({});
        setActiveTopicTitle(effectiveTopic);
        try {
          const res = await apiFetch('/api/teacher/flashcards', {
            method: 'POST',
            headers: getAuthHeaders(),
            signal,
            body: JSON.stringify({
              subject,
              grade,
              difficulty,
              topic: effectiveTopic,
              numCards: 6,
              language: targetLang,
            }),
          });
          const data = await parseApiJsonOrThrow(
            res,
            '/api/teacher/flashcards',
            t('common.error', 'Unable to generate flashcards right now.')
          );
          if (!isCurrent()) return;
          setFlashcards(data.flashcards || []);
          Telemetry.trackEvent('teacher_flashcards_generated', {
            feature: 'ai_teacher',
            language: targetLang,
            summary: `${subject} Flashcards: ${effectiveTopic}`.slice(0, 80),
          });
        } catch (err: any) {
          if (isAbortError(err) || !isCurrent()) return;
          setError(err.message || t('common.error', 'Flashcards generation failed.'));
        } finally {
          if (isCurrent()) setIsLoading(false);
        }
      }
    },
    [
      attachments,
      availableTime,
      currentSubjectLabel,
      difficulty,
      grade,
      lessonLang,
      mode,
      query,
      quizFlashReq,
      runStreamableRequest,
      stopSpeaking,
      studyTarget,
      subject,
      summarizeText,
      t,
    ]
  );

  const correctQuizCount = Object.entries(selectedAnswers).filter(
    ([qIdx, ansIdx]) => quizzes[Number(qIdx)]?.correctIndex === ansIdx
  ).length;

  useEffect(() => {
    if (
      mode === 'quiz' &&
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
            topic: activeTopicTitle || query || subject,
            grade,
            score: correctQuizCount,
            totalQuestions: quizzes.length,
            language: lessonLang,
          },
          user?.id
        )
        .then((saved) => {
          if (active) setQuizSavedId(saved.id);
          const quizPct = quizzes.length > 0 ? Math.round((correctQuizCount / quizzes.length) * 100) : 0;
          const quizTopicId = `${subject}_${activeTopicTitle || query || subject}_quiz`
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, '_')
            .slice(0, 80);
          workspaceService
            .saveLearningProgress(
              {
                topicId: quizTopicId,
                subject,
                grade,
                status: quizPct >= 70 ? 'completed' : 'in_progress',
                progressPercent: Math.max(25, quizPct),
                lastScore: quizPct,
              },
              user?.id
            )
            .catch(() => {});
          if (user?.id) {
            saveLearningProgressToFirestore(user.id, {
              topicId: quizTopicId,
              subject,
              grade,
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
    activeTopicTitle,
    correctQuizCount,
    grade,
    lessonLang,
    mode,
    query,
    quizSavedId,
    quizSessionKey,
    quizzes.length,
    selectedAnswers,
    subject,
    user?.id,
  ]);

  const handleLanguageSwitch = (newLang: LanguageCode) => {
    setLessonLang(newLang);
    setSelectedLanguage(newLang);
    if (activeTopicTitle || query.trim()) {
      handleRunAction(activeTopicTitle || query.trim(), newLang, mode);
    }
  };

  const {
    isListening,
    isTranscribing,
    interimTranscript,
    recordingSeconds,
    audioLevels,
    error: sttError,
    toggleListening,
  } = useSpeechRecognition({
    language: lessonLang,
    onTranscript: (spokenText) => {
      setQuery(spokenText);
      handleRunAction(spokenText, lessonLang, mode);
    },
  });

  const handleCopy = () => {
    if (!lessonText) return;
    navigator.clipboard.writeText(lessonText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const lessonDirRTL = isRTLText(lessonText, isRTL);
  const isTextOutputMode =
    mode === 'lesson' || mode === 'solver' || mode === 'study-plan' || mode === 'summarize';

  return (
    <div
      className={`w-full max-w-full min-w-0 transition-all ${
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[var(--background)] overflow-y-auto p-4 sm:p-6 lg:p-8'
          : 'space-y-6 py-2'
      }`}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      {/* 1. HEADER & MULTILINGUAL LESSON BAR */}
      <div className="p-4 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center border border-[var(--accent-border)] shrink-0 shadow-2xs">
            <GraduationCap className="w-6 h-6 sm:w-7 sm:h-7" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] break-words">
                {t('teacher.title', 'STEM Educational AI Teacher')}
              </h1>
              <span className="text-xs px-2.5 py-0.5 rounded-md bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--accent-border)] font-bold">
                {activeLangMeta.flag} {getLocalizedLanguageDisplay(lessonLang, selectedLanguage)}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {t(
                'teacher.subtitle',
                'Step-by-step problem solving for Pakistani Matric (9th-10th) and Intermediate (FSc Part 1 & 2) curricula'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          <div className="flex flex-wrap items-center gap-1.5 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-xl px-3 py-1.5 min-w-0 max-w-full">
            <Languages className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] shrink-0">
              {t('teacher.lessonLang', 'Lesson Language')}:
            </span>
            <select
              value={lessonLang}
              onChange={(e) => handleLanguageSwitch(e.target.value as LanguageCode)}
              className="bg-transparent text-xs font-bold text-[var(--text-primary)] focus:outline-hidden cursor-pointer min-w-0 max-w-full"
              aria-label={t('teacher.lessonLang', 'Lesson Language')}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option
                  key={lang.code}
                  value={lang.code}
                  className="bg-[var(--surface)] text-[var(--text-primary)]"
                >
                  {lang.flag} {getLocalizedLanguageDisplay(lang.code, selectedLanguage)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>{t('assistant.exitFullScreen', 'Exit Full Screen')}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>{t('assistant.fullScreen', 'Full Screen')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2. MODE TABS, GRADE & DIFFICULTY */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'lesson' as TeacherMode, label: t('teacher.modeLesson', 'Interactive Lesson'), icon: BookOpen },
            { id: 'solver' as TeacherMode, label: t('teacher.modeSolver', 'Step-by-Step Solver'), icon: Calculator },
            { id: 'quiz' as TeacherMode, label: t('teacher.modeQuiz', 'Practice Quiz'), icon: HelpCircle },
            { id: 'flashcards' as TeacherMode, label: t('teacher.modeFlashcards', 'Audio Flashcards'), icon: Layers },
            { id: 'study-plan' as TeacherMode, label: t('teacher.modeStudyPlan', 'Study Plan'), icon: CalendarDays },
            { id: 'summarize' as TeacherMode, label: t('teacher.modeSummary', 'Summarize Notes'), icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError(null);
                  if (tab.id === 'quiz' || tab.id === 'flashcards') {
                    handleRunAction(activeTopicTitle || query.trim() || subject, lessonLang, tab.id);
                  } else {
                    quizFlashReq.abortCurrent();
                  }
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  mode === tab.id
                    ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-xs'
                    : 'bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
            aria-label={t('teacher.gradeLevel', 'Class / Board')}
            className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] focus:outline-hidden cursor-pointer"
          >
            {GRADE_LEVEL_VALUES.map((g) => (
              <option key={g.value} value={g.value}>
                {t(g.key, g.fallback)}
              </option>
            ))}
          </select>

          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
            aria-label={t('faculty.difficultyLabel', 'Difficulty Level')}
            className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] focus:outline-hidden cursor-pointer"
          >
            {DIFFICULTIES.map((d) => (
              <option key={d.value} value={d.value}>
                {t(d.key, d.fallback)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 3. MAIN WORKSPACE GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start min-w-0">
        {/* LEFT COLUMN */}
        <div className="lg:col-span-4 space-y-5 min-w-0">
          <div className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3.5 min-w-0">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              {t('teacher.subjects', 'Supported Subjects')}
            </h2>
            <div className="grid grid-cols-2 gap-2 min-w-0">
              {SUBJECTS_CONFIG.map((sub) => {
                const Icon = sub.icon;
                const isSelected = subject === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => handleSubjectSelect(sub.id)}
                    className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer text-start min-w-0 ${
                      isSelected
                        ? 'bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] border-[var(--accent)] shadow-xs'
                        : 'bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border-[var(--border)] text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t(sub.transKey, sub.defaultLabel)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3.5 min-w-0">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                {t('teacher.quickLessons', 'Ready-to-Start Lessons')} ({currentSubjectLabel})
              </h2>
              <Sparkles className="w-4 h-4 text-[var(--accent-text)]" />
            </div>
            <div className="space-y-2 min-w-0">
              {currentTopics.map((topicItem, idx) => {
                const isCurrent = activeTopicTitle === topicItem;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setQuery(topicItem);
                      handleRunAction(topicItem, lessonLang, mode === 'summarize' ? 'lesson' : mode);
                    }}
                    disabled={isLoading && isCurrent}
                    className={`w-full p-3 rounded-2xl border text-xs font-medium text-start flex items-center justify-between gap-2 transition-all cursor-pointer min-w-0 ${
                      isCurrent
                        ? 'bg-[var(--accent-subtle)] border-[var(--accent)] text-[var(--accent-text)] font-bold'
                        : 'bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border-[var(--border)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="line-clamp-2 leading-snug min-w-0 break-words" dir="auto">{topicItem}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div className="lg:col-span-8 space-y-5 min-w-0">
          {/* Input Bar */}
          <div className="p-4 sm:p-5 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3 min-w-0">
            {mode === 'study-plan' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    {t('teacher.dailyTimeLabel', 'Daily Available Time')}
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    value={availableTime}
                    onChange={(e) => setAvailableTime(e.target.value)}
                    placeholder={t('teacher.dailyTimePlaceholder', 'e.g., 2 hours daily')}
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    {t('teacher.examTargetLabel', 'Exam / Revision Target')}
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    value={studyTarget}
                    onChange={(e) => setStudyTarget(e.target.value)}
                    placeholder={t('teacher.examTargetPlaceholder', 'e.g., FBISE Annual Exam in 30 days')}
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
                  />
                </div>
              </div>
            )}

            {mode === 'summarize' && (
              <textarea
                rows={4}
                dir="auto"
                value={summarizeText}
                onChange={(e) => setSummarizeText(e.target.value)}
                placeholder={t(
                  'teacher.summarizePlaceholder',
                  'Paste chapter notes, textbook paragraphs, or key points you want summarized into crisp exam revision notes...'
                )}
                className="w-full px-4 py-3 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden focus:border-[var(--accent)]"
              />
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 min-w-0">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  dir="auto"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleRunAction()}
                  placeholder={
                    mode === 'solver'
                      ? t('teacher.searchPlaceholder', 'Enter a Math equation, Physics problem, or Chemistry reaction to solve step-by-step...')
                      : mode === 'study-plan'
                      ? t('teacher.studyPlanTopicPlaceholder', 'Optional focus topics (or leave blank for full subject study plan)...')
                      : mode === 'summarize'
                      ? t('teacher.summarizeTopicPlaceholder', 'Optional title or chapter topic...')
                      : t('teacher.lessonPlaceholder', 'Enter any topic, chapter name, or question to start an interactive lesson...')
                  }
                  className="w-full ps-4 pe-9 py-3 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden focus:border-[var(--accent)]"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label={t('common.clear', 'Clear search')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={toggleListening}
                disabled={isTranscribing}
                className={`px-4 py-3 rounded-2xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border shrink-0 ${
                  isListening
                    ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                    : 'bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border-[var(--border)]'
                }`}
              >
                {isListening ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>{t('voice.stopBtn', 'Stop')}</span>
                  </>
                ) : isTranscribing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('assistant.transcribing', 'Transcribing speech...')}</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 text-[var(--accent-text)]" />
                    <span>{t('assistant.mic', 'Mic')}</span>
                  </>
                )}
              </button>

              {isLoading || isStreaming ? (
                <button
                  type="button"
                  onClick={handleStopGenerating}
                  className="px-5 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-xs cursor-pointer shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{t('voice.stopBtn', 'Stop')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRunAction()}
                  disabled={
                    !query.trim() &&
                    attachments.length === 0 &&
                    mode !== 'quiz' &&
                    mode !== 'flashcards' &&
                    mode !== 'study-plan' &&
                    !(mode === 'summarize' && summarizeText.trim())
                  }
                  className="px-6 py-3 rounded-2xl bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--button-primary-text)] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-xs cursor-pointer shrink-0"
                >
                  <Search className="w-4 h-4" />
                  <span>
                    {mode === 'lesson' && t('teacher.startLessonBtn', 'Start Lesson')}
                    {mode === 'solver' && t('teacher.inquireBtn', 'Solve Step-by-Step')}
                    {mode === 'quiz' && t('teacher.generateQuizBtn', 'Generate Quiz')}
                    {mode === 'flashcards' && t('teacher.generateCardsBtn', 'Generate Flashcards')}
                    {mode === 'study-plan' && t('teacher.createStudyPlanBtn', 'Create Study Plan')}
                    {mode === 'summarize' && t('teacher.summarizeNotesBtn', 'Summarize Notes')}
                  </span>
                </button>
              )}
            </div>

            {isListening && (
              <LiveAudioVisualizer
                audioLevels={audioLevels}
                recordingSeconds={recordingSeconds}
                interimText={interimTranscript}
                label={t('voice.listeningShort', 'Listening...')}
                onStop={toggleListening}
                compact={true}
              />
            )}

            {(mode === 'lesson' || mode === 'solver' || mode === 'summarize') && (
              <MediaAttachmentZone
                mode="image-or-pdf"
                items={attachments}
                onAddItems={(items) => setAttachments((prev) => [...prev, ...items].slice(0, 3))}
                onRemoveItem={(id) => setAttachments((prev) => prev.filter((item) => item.id !== id))}
                multiple={true}
                maxItems={3}
                compact={true}
                title={t('teacher.attachWorksheet', 'Attach Worksheet Image or PDF (Optional)')}
                hint={t('media.hintDoc10MB', 'Supports JPG, PNG, WebP, PDF up to 10 MB')}
                error={attachmentError}
                onError={setAttachmentError}
              />
            )}
          </div>

          {(error || sttError) && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs sm:text-sm font-medium flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span dir="auto">{error || sttError}</span>
              </div>
              <button
                type="button"
                onClick={() => handleRunAction()}
                className="px-3 py-1 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                {t('common.retry', 'Retry')}
              </button>
            </div>
          )}

          {/* TEXT OUTPUT MODES: LESSON, SOLVER, STUDY PLAN, SUMMARIZE */}
          {isTextOutputMode && (
            <>
              {isLoading && !lessonText && (
                <div className="p-10 rounded-3xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-3">
                  <RefreshCw className="w-8 h-8 animate-spin text-[var(--accent-text)] mx-auto" />
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {t('teacher.analyzing', 'Preparing educational explanation...')} ({currentSubjectLabel} • {getLocalizedLanguageDisplay(lessonLang, selectedLanguage)})
                  </p>
                </div>
              )}

              {lessonText ? (
                <div className="p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                        {currentSubjectLabel} • {currentGradeLabel} • {currentDiffLabel}
                      </span>
                      <h2
                        className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]"
                        dir={detectTextDir(activeTopicTitle || query, isRTL ? 'rtl' : 'ltr')}
                      >
                        {activeTopicTitle || query}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <AudioControlBar
                        text={lessonText}
                        language={lessonLang}
                        label={t('teacher.listenLesson', 'Listen to Lesson')}
                      />

                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? t('common.copied', 'Copied!') : t('common.copy', 'Copy')}</span>
                      </button>
                    </div>
                  </div>

                  <div dir={lessonDirRTL ? 'rtl' : 'ltr'} className="flex flex-col lg:flex-row gap-6 items-start">
                    <div
                      className={`flex-1 min-w-0 prose prose-sm sm:prose-base dark:prose-invert max-w-none text-[var(--text-primary)] text-start ${
                        lessonDirRTL ? 'leading-[2.0]' : 'leading-relaxed'
                      }`}
                    >
                      <FormattedMarkdown
                        content={lessonText}
                        isRTL={lessonDirRTL}
                        renderHeadingAction={(headingText) => (
                          <button
                            type="button"
                            onClick={() => {
                              const idx = lessonText.indexOf(headingText);
                              const slice = idx >= 0 ? lessonText.slice(idx, idx + 700) : headingText;
                              const detected = detectSpeechLanguage(slice, lessonLang);
                              speak(slice, detected);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] hover:text-[var(--accent-text)] border border-[var(--border)] text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                            title={t('teacher.listenLesson', 'Listen to Lesson')}
                          >
                            <Volume2 className="w-3 h-3" />
                            <span>{t('voice.play', 'Listen')}</span>
                          </button>
                        )}
                      />
                      {isStreaming && (
                        <span className="inline-block w-2 h-4 ms-1 align-middle bg-[var(--accent)] animate-pulse rounded-xs" />
                      )}
                    </div>

                    {(mode === 'lesson' || mode === 'solver') && (
                      <div className="w-full lg:w-72 xl:w-80 shrink-0 lg:sticky lg:top-4 order-first lg:order-last">
                        <SmartVisualCard
                          key={`${subject}_${activeTopicTitle || query}_${grade}`}
                          title={`${subject} — ${activeTopicTitle || query}`}
                          topic={activeTopicTitle || query}
                          subject={subject}
                          prompt={`Educational diagram and scientific textbook illustration explaining ${activeTopicTitle || query} for ${subject} ${grade} in Pakistan boards`}
                          category="student"
                          language={lessonLang}
                          initialAspectRatio="4:3"
                          autoGenerate={true}
                          compact={true}
                        />
                      </div>
                    )}
                  </div>

                  {(mode === 'lesson' || mode === 'solver') && (
                    <EducationalYouTubeSection topic={activeTopicTitle || query} subject={subject} />
                  )}

                  {!isStreaming && (
                    <div className="pt-4 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                      <AudioControlBar text={lessonText} language={lessonLang} label={t('teacher.listenLesson', 'Listen to Lesson')} />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setMode('quiz');
                            handleRunAction(activeTopicTitle || query || subject, lessonLang, 'quiz');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          <span>{t('teacher.quizCardTitle', 'Test Yourself with a Quiz')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setMode('flashcards');
                            handleRunAction(activeTopicTitle || query || subject, lessonLang, 'flashcards');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          <span>{t('teacher.flashcardCardTitle', 'Create Audio Flashcards')}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                !isLoading && (
                  <div className="p-10 rounded-3xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center mx-auto">
                      <BookOpen className="w-7 h-7" />
                    </div>
                    <div className="space-y-1 max-w-md mx-auto">
                      <h3 className="text-base font-bold text-[var(--text-primary)]">
                        {mode === 'study-plan'
                          ? t('teacher.emptyStudyPlan', 'Generate a Personalized Study Plan')
                          : mode === 'summarize'
                          ? t('teacher.emptySummary', 'Summarize Notes or Chapters')
                          : t('teacher.emptyLessonTitle', 'Select a Lesson Topic or Enter Any Question')}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {t(
                          'teacher.emptyLessonDesc',
                          'Choose a topic from the list or enter your request above to receive step-by-step explanations in {lang}.',
                          { lang: activeLangMeta.nativeName }
                        )}
                      </p>
                    </div>
                  </div>
                )
              )}
            </>
          )}

          {/* QUIZ MODE */}
          {mode === 'quiz' && (
            <div className="p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                    {t('teacher.interactiveQuiz', 'Interactive Board Exam Quiz')} • {currentDiffLabel} • {activeLangMeta.nativeName}
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]" dir="auto">
                    {activeTopicTitle || currentSubjectLabel} ({currentGradeLabel})
                  </h2>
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
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-blue-500/10 text-blue-700 dark:text-blue-400 text-[11px] font-bold">
                      <BookmarkCheck className="w-3.5 h-3.5" />
                      <span>{t('visual.saved', 'Saved')}</span>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRunAction(activeTopicTitle || query || subject, lessonLang, 'quiz')}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                    <span>{t('teacher.newQuestionsBtn', 'New Questions')}</span>
                  </button>
                </div>
              </div>

              {isLoading ? (
                <div className="py-12 text-center space-y-2">
                  <RefreshCw className="w-8 h-8 animate-spin text-[var(--accent-text)] mx-auto" />
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {t('teacher.generatingQuiz', 'Generating practice quiz...')} ({currentSubjectLabel} • {activeLangMeta.nativeName})
                  </p>
                </div>
              ) : quizzes.length > 0 ? (
                <div className="space-y-6">
                  {quizzes.map((qItem, qIdx) => {
                    const userChoice = selectedAnswers[qIdx];
                    const isAnswered = userChoice !== undefined;
                    const isCorrect = userChoice === qItem.correctIndex;
                    const qRTL = isRTLText(qItem.question, isRTL);

                    return (
                      <div
                        key={qItem.id || qIdx}
                        dir={qRTL ? 'rtl' : 'ltr'}
                        className="p-5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] space-y-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-sm sm:text-base font-bold text-[var(--text-primary)] leading-relaxed">
                            <Bdi dir="ltr">{qIdx + 1}.</Bdi> {qItem.question}
                          </p>
                          <AudioControlBar
                            text={`${qItem.question}. ${qItem.options.join(', ')}`}
                            language={lessonLang}
                            label={t('voice.play', 'Listen')}
                            compact
                          />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {qItem.options.map((opt, optIdx) => {
                            const isThisSelected = userChoice === optIdx;
                            const isThisCorrectOption = qItem.correctIndex === optIdx;

                            let btnStyle =
                              'bg-[var(--surface)] hover:bg-[var(--surface-hover)] border-[var(--border)] text-[var(--text-primary)]';
                            if (isAnswered) {
                              if (isThisCorrectOption) {
                                btnStyle =
                                  'bg-emerald-500/15 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold';
                              } else if (isThisSelected && !isThisCorrectOption) {
                                btnStyle = 'bg-rose-500/15 border-rose-500 text-rose-800 dark:text-rose-300';
                              }
                            }

                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() => setSelectedAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                                className={`p-3.5 rounded-xl border text-xs sm:text-sm text-start flex items-center justify-between gap-2 transition-all cursor-pointer ${btnStyle}`}
                              >
                                <span>{opt}</span>
                                {isAnswered && isThisCorrectOption && <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />}
                                {isAnswered && isThisSelected && !isThisCorrectOption && <XCircle className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>

                        {isAnswered && qItem.explanation && (
                          <div
                            className={`p-3.5 rounded-xl border text-xs leading-relaxed flex items-start justify-between gap-3 ${
                              isCorrect
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                                : 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
                            }`}
                          >
                            <div>
                              <strong className="block mb-0.5">
                                {isCorrect
                                  ? t('teacher.correctLabel', 'Correct!')
                                  : t('teacher.explanationLabel', 'Explanation:')}
                              </strong>
                              <span>{qItem.explanation}</span>
                            </div>
                            <AudioControlBar text={qItem.explanation} language={lessonLang} label={t('voice.play', 'Listen')} compact />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}

          {/* FLASHCARDS MODE */}
          {mode === 'flashcards' && (
            <div className="p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                    {t('teacher.interactiveFlashcards', 'Interactive Audio Flashcards')} • {currentDiffLabel} • {activeLangMeta.nativeName}
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]" dir="auto">
                    {activeTopicTitle || currentSubjectLabel} — {t('teacher.clickToFlip', 'Click any card to flip')}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handleRunAction(activeTopicTitle || query || subject, lessonLang, 'flashcards')}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>{t('teacher.refreshCardsBtn', 'Refresh Cards')}</span>
                </button>
              </div>

              {isLoading ? (
                <div className="py-12 text-center space-y-2">
                  <RefreshCw className="w-8 h-8 animate-spin text-[var(--accent-text)] mx-auto" />
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {t('teacher.generatingCards', 'Creating revision flashcards...')} ({activeLangMeta.nativeName})
                  </p>
                </div>
              ) : flashcards.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {flashcards.map((card, idx) => {
                    const isFlipped = Boolean(flippedCards[idx]);
                    const activeCardText = isFlipped ? `${card.back}${card.notes ? `. ${card.notes}` : ''}` : card.front;
                    const cardRTL = isRTLText(activeCardText, isRTL);

                    return (
                      <div
                        key={idx}
                        dir={cardRTL ? 'rtl' : 'ltr'}
                        className="p-5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)] hover:border-[var(--accent)] transition-all flex flex-col justify-between gap-4 min-h-[190px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2.5 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[10px] font-bold text-[var(--text-secondary)]">
                            {t('teacher.cardNumber', 'Card #{num}', { num: idx + 1 })} •{' '}
                            {isFlipped ? t('teacher.cardBack', 'Answer / Back') : t('teacher.cardFront', 'Question / Front')}
                          </span>
                          <AudioControlBar text={activeCardText} language={lessonLang} label={t('voice.play', 'Listen')} compact />
                        </div>

                        <div
                          onClick={() => setFlippedCards((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                          className="flex-1 flex flex-col justify-center cursor-pointer py-2"
                        >
                          <p
                            className={`text-sm sm:text-base ${
                              isFlipped ? 'font-medium text-[var(--text-primary)]' : 'font-extrabold text-[var(--text-primary)]'
                            } leading-relaxed`}
                          >
                            {isFlipped ? card.back : card.front}
                          </p>
                          {isFlipped && card.notes && (
                            <p className="mt-2 text-xs text-[var(--accent-text)] font-medium">{card.notes}</p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setFlippedCards((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                          className="w-full py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-primary)] flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>
                            {isFlipped
                              ? t('teacher.showFrontBtn', 'Show Question (Front)')
                              : t('teacher.flipBackBtn', 'Flip for Answer (Back)')}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
