import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Volume2,
  VolumeX,
  Square,
  Copy,
  Check,
  RefreshCw,
  CornerUpRight,
  AlertCircle,
  Mic,
  MicOff,
  Image as ImageIcon,
  Paperclip,
  FileText,
  X,
  Sparkles,
  Globe2,
  Eye,
  Maximize2,
  Minimize2,
  ThumbsUp,
  ThumbsDown,
  BookmarkPlus,
  ArrowUp,
  Pencil,
  Layers,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { LanguageCode, ChatMessage, ChatAttachment, ChatConversation } from '../../types';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../../data/languages';
import { useLanguage } from '../../context/LanguageContext';
import { useVoiceSettings, detectSpeechLanguage } from '../../context/VoiceSettingsContext';
import { useAuth } from '../../context/AuthContext';
import {
  saveUserConversation,
  saveConversationMessageToFirestore,
  saveAssetToFirestore,
  createUniqueConversationId,
  loadLocalChatConversations,
  saveLocalChatConversation,
  getLocalChatConversationById,
  buildConversationFromFirestoreDoc,
  getUserConversations,
} from '../../lib/firestoreService';
import { workspaceService, getAuthHeaders } from '../../lib/workspaceService';
import { apiFetch, parseApiJsonOrThrow, readSafeErrorFromResponse } from '../../lib/apiClient';
import { Telemetry } from '../../lib/telemetry';
import { getLanguageBCP47, isLanguageRTL } from '../../i18n';
import { PakLingoLogo, PakLingoMark } from '../PakLingoLogo';
import { SmartVisualCard } from '../SmartVisualCard';
import { EducationalYouTubeSection } from '../EducationalYouTubeSection';
import { AudioControlBar } from '../AudioControlBar';
import { WorkspaceAnimatedBackground } from '../WorkspaceAnimatedBackground';
import { Bdi } from '../../utils/bidi';
import {
  validateMediaFile,
  readFileWithProgress,
  createCompressedThumbnailDataUrl,
} from '../../utils/mediaUpload';

interface AIAssistantProps {
  selectedLanguage: LanguageCode;
  onSelectLanguage?: (lang: LanguageCode) => void;
  initialPrompt?: string;
  initialAttachments?: ChatAttachment[];
  initialConversationId?: string;
  newChatTrigger?: number;
  onClearInitialConversation?: () => void;
  onClearInitialPrompt?: () => void;
  onConversationsChanged?: () => void;
  onActiveConversationChange?: (conv: { id: string; title?: string } | null) => void;
  onSavedToLibrary?: () => void;
}

interface SpeechLangOption {
  code: LanguageCode;
  label: string;
  nativeLabel: string;
  bcp47: string;
  browserNativeSupport: 'full' | 'partial' | 'cloud-fallback';
  supportNote: string;
}

const SPEECH_LANGUAGE_OPTIONS: SpeechLangOption[] = [
  {
    code: 'ur',
    label: 'Urdu',
    nativeLabel: 'اردو',
    bcp47: 'ur-PK',
    browserNativeSupport: 'full',
    supportNote: 'Supported natively in Chrome/Edge (ur-PK) with AI Cloud STT fallback.',
  },
  {
    code: 'en',
    label: 'English',
    nativeLabel: 'English',
    bcp47: 'en-US',
    browserNativeSupport: 'full',
    supportNote: 'Supported natively by browser Speech Recognition & AI Cloud STT.',
  },
  {
    code: 'roman_ur',
    label: 'Roman Urdu',
    nativeLabel: 'Roman Urdu',
    bcp47: 'ur-PK',
    browserNativeSupport: 'partial',
    supportNote: 'Uses Urdu/English phonetic recognition with AI Cloud STT fallback.',
  },
  {
    code: 'pa',
    label: 'Punjabi',
    nativeLabel: 'پنجابی',
    bcp47: 'pa-PK',
    browserNativeSupport: 'partial',
    supportNote: 'Browser support varies by device; automatically uses AI Cloud Audio Transcription if unsupported.',
  },
  {
    code: 'sd',
    label: 'Sindhi',
    nativeLabel: 'سنڌي',
    bcp47: 'sd-PK',
    browserNativeSupport: 'cloud-fallback',
    supportNote: 'Most browsers lack native Sindhi STT; uses PakLingo AI Cloud Audio Transcription.',
  },
  {
    code: 'ps',
    label: 'Pashto',
    nativeLabel: 'پښتو',
    bcp47: 'ps-AF',
    browserNativeSupport: 'cloud-fallback',
    supportNote: 'Most browsers lack native Pashto STT; uses PakLingo AI Cloud Audio Transcription.',
  },
  {
    code: 'bal',
    label: 'Balochi',
    nativeLabel: 'بلوچی',
    bcp47: 'bal-PK',
    browserNativeSupport: 'cloud-fallback',
    supportNote: 'Standard browsers do not include native Balochi STT; uses PakLingo AI Cloud Audio Transcription.',
  },
  {
    code: 'skr',
    label: 'Saraiki',
    nativeLabel: 'سرائیکی',
    bcp47: 'skr-PK',
    browserNativeSupport: 'cloud-fallback',
    supportNote: 'Uses PakLingo AI Cloud Audio Transcription for Saraiki.',
  },
  {
    code: 'hnd',
    label: 'Hindko',
    nativeLabel: 'ہندکو',
    bcp47: 'hnd-PK',
    browserNativeSupport: 'cloud-fallback',
    supportNote: 'Uses PakLingo AI Cloud Audio Transcription for Hindko.',
  },
  {
    code: 'ks',
    label: 'Kashmiri',
    nativeLabel: 'کشمیری',
    bcp47: 'ks-PK',
    browserNativeSupport: 'cloud-fallback',
    supportNote: 'Uses PakLingo AI Cloud Audio Transcription for Kashmiri.',
  },
  {
    code: 'brh',
    label: 'Brahui',
    nativeLabel: 'براہوئی',
    bcp47: 'brh-PK',
    browserNativeSupport: 'cloud-fallback',
    supportNote: 'Uses PakLingo AI Cloud Audio Transcription for Brahui.',
  },
];

const WELCOME_MESSAGES: Record<string, string> = {
  en: `### 💡 How can I help you today?
Ask directly or select any topic:
* 🏛️ **Civic Services:** NADRA CNIC, BISP 8171, Passports, FBR, Electricity/Gas Bills
* 📚 **Education & Study:** Step-by-step problem solver, concepts, Pakistani board syllabi
* 🌾 **Agriculture:** Crop diseases, pest control, urea/DAP fertilizer schedules
* ⚖️ **Legal Information:** Citizen rights, tenancy, inheritance in Pakistan`,
  ur: `### 💡 آپ کیا دریافت کرنا چاہتے ہیں؟
براہِ راست اپنا سوال لکھیں یا نیچے دیے گئے موضوعات میں سے انتخاب کریں:
* 🏛️ **سرکاری سہولیات:** نادرا شناختی کارڈ، بے نظیر انکم سپورٹ (8171)، پاسپورٹ، بجلی/گیس کا بل
* 📚 **تعلیم اور نصاب:** سائنسی اور حسابی سوالات کے مرحلہ وار حل اور امتحانی رہنمائی
* 🌾 **زراعت و کسان:** فصلوں کی بیماریاں، کیڑے مار ادویات، کھادوں کے اوقات اور منڈی کے بھاؤ
* ⚖️ **قانونی رہنمائی:** بنیادی حقوق، کرایہ داری اور قانونی تقاضے`,
  sd: `### 💡 توهان ڇا پڇڻ چاهيو ٿا؟
پنهنجو سوال سڌو لکو يا هيٺ ڏنل شعبن مان چونڊيو:
* 🏛️ **سرڪاري سهولتون:** نادرا ڪارڊ، بي نظير انڪم سپورٽ (8171)، پاسپورٽ
* 📚 **تعليم ۽ پڙهائي:** درسي سوالن جا حل ۽ امتحاني تياري
* 🌾 **زراعت:** فصلن جون بيماريون، ڀاڻ ۽ زرعي مشورا`,
  pa: `### 💡 تسیں کی پچھنا چاہندے او؟
سدھا سوال پچھو یا ہیٹھاں دتے موضوع چُنو:
* 🏛️ **سرکاری سہولتاں:** نادرا، بے نظیر انکم سپورٹ (8171)، بجلی دا بل
* 📚 **پڑھائی تے نصاب:** سوالاں دا حل تے امتحانی مشورے
* 🌾 **واہی بیجی:** فصلاں دیاں بیماریاں، کھاد تے دوائیاں`,
  bal: `### 💡 شمارا چے لوٹ ایت؟
وتی جست ءَ براہ راست نبشتہ بکن ات:
* 🏛️ **سرکاری کار:** نادرا، بے نظیر انکم سپورٹ (8171)، پاسپورٹ
* 📚 **وانگ ءُ زانگ:** کتابی جست ءُ امتحانی رہنمائی
* 🌾 **کشت ءُ کشاری:** ڈگارانی نادراہی ءُ کھاد`,
  ps: `### 💡 تاسو څه پوښتنه کول غواړئ؟
خپله پوښتنه مستقیم ولیکئ:
* 🏛️ **عامه خدمات:** نادرا تذکره، د بې نظیر پروګرام (8171)، پاسپورټ
* 📚 **زدکړې:** د مضامینو حل او د ازموینې تیاری
* 🌾 **کرنه:** د فصلونو ناروغۍ او د درملو سپارښتنې`,
  skr: `### 💡 تساں کیا پچھݨ چاہندے وے؟
اپݨا سوال سِدھا لکھو یا ہیٹھاں ݙتے موضوعات وچوں چُݨو:
* 🏛️ **سرکاری سہولتاں:** نادرا شناختی کارڈ، بے نظیر انکم سپورٹ (8171)، پاسپورٹ
* 📚 **تعلیم تے نصاب:** سائنسی تے حسابی سوالاں دا حل تے امتحانی تیاری
* 🌾 **زراعت تے کسان:** فصلاں دیاں بیماریاں، کھاد تے زرعی مشورے`,
  hnd: `### 💡 تساں کیہ پوچھنا چاہندے او؟
اپنا سوال سیدھا لکھو یا تھلے دتے موضوعاں چوں چُنو:
* 🏛️ **سرکاری سہولتاں:** نادرا کارڈ، بے نظیر انکم سپورٹ (8171)، پاسپورٹ
* 📚 **تعلیم تے پڑھائی:** کتابی سوالاں دا حل تے امتحانی تیاری
* 🌾 **زراعت:** فصلاں دیاں بیماریاں تے کھاد مشورے`,
  ks: `### 💡 توہہ کیاہ پُچھُن یژھان چھو؟
پنُن سوال سیدھے لیکھو یا بۄنہٕ دِنہٕ آمتؠن موضوعن منز ژٲریو:
* 🏛️ **سرکاری سہولیتھ:** نادرا کارڈ، بے نظیر انکم سپورٹ (8171)، پاسپورٹ
* 📚 **تعلیم تہٕ نصاب:** سوالن ہُند حل تہٕ امتحانی تیاری
* 🌾 **کاشتکاری:** فصلن ہٕنز بیمار تہٕ کھاد مشورے`,
  brh: `### 💡 نی انت سوج کننگ خواہسہ؟
تینا سوج ءِ سیدھا نبشتہ کر یا شیف تروک آ موضوع تیان گچین کر:
* 🏛️ **سرکاری کاریمک:** نادرا کارڈ، بے نظیر انکم سپورٹ (8171)، پاسپورٹ
* 📚 **خواننگ و زاننگ:** کتابی سوج آتا حل و امتحانی رہنمائی
* 🌾 **کشت و کشاری:** فصل آتا نادراہی و کھاد مشورہ`,
  roman_ur: `### 💡 Aap kya daryaft karna chahte hain?
Direct sawal likhein ya topic muntakhib karein:
* 🏛️ **Public Services:** NADRA CNIC, BISP 8171, Passport, Utility bills
* 📚 **Education:** Step-by-step problem solver, concepts, board syllabi
* 🌾 **Agriculture:** Crop diseases, pest control, fertilizers
* ⚖️ **Legal Info:** Citizen rights, tenancy, general guidance`,
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Determine whether a specific message's text is predominantly RTL (Urdu, Sindhi, Pashto, Punjabi, Balochi, Saraiki, Hindko, Kashmiri, Brahui)
 * so that Urdu/regional responses render RTL and English responses render LTR regardless of current UI chrome direction.
 */
function isMessageContentRTL(text: string, fallbackLang: LanguageCode): boolean {
  const sample = text.replace(/```[\s\S]*?```/g, ' ').slice(0, 1000);
  const arabicCount = (sample.match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
  const latinCount = (sample.match(/[A-Za-z]/g) || []).length;
  if (arabicCount >= 4 && arabicCount >= latinCount * 0.2) {
    return true;
  }
  if (latinCount > arabicCount * 3 && latinCount > 6) {
    return false;
  }
  return isLanguageRTL(fallbackLang);
}


export const AIAssistant: React.FC<AIAssistantProps> = ({
  selectedLanguage,
  onSelectLanguage,
  initialPrompt,
  initialAttachments,
  initialConversationId,
  newChatTrigger,
  onClearInitialConversation,
  onClearInitialPrompt,
  onConversationsChanged,
  onActiveConversationChange,
  onSavedToLibrary,
}) => {
  const { isRTL, t } = useLanguage();
  const {
    speak,
    stopSpeaking,
    isSpeaking,
    isPaused,
    isLoadingAudio,
    activeSourceId,
    voiceNotice,
    clearVoiceNotice,
  } = useVoiceSettings();
  const { user } = useAuth();

  const getWelcomeText = useCallback(() => {
    return (
      WELCOME_MESSAGES[selectedLanguage] ||
      WELCOME_MESSAGES['ur'] ||
      WELCOME_MESSAGES['en']
    );
  }, [selectedLanguage]);

  // Unique Conversation ID & Saved Conversations State
  const [activeConversationId, setActiveConversationId] = useState<string>(() =>
    createUniqueConversationId()
  );
  const activeConversationIdRef = useRef<string>(activeConversationId);
  activeConversationIdRef.current = activeConversationId;

  // Nonce & AbortController to cancel in-flight requests and block delayed responses from old chats
  const chatSessionNonceRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [savedConversations, setSavedConversations] = useState<ChatConversation[]>(() =>
    loadLocalChatConversations(user?.id)
  );

  const createWelcomeMessage = useCallback(
    (convId: string): ChatMessage => ({
      id: `welcome_${convId}`,
      sender: 'assistant',
      text: getWelcomeText(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      conversationId: convId,
    }),
    [getWelcomeText]
  );

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: `welcome_${activeConversationId}`,
      sender: 'assistant',
      text:
        WELCOME_MESSAGES[selectedLanguage] ||
        WELCOME_MESSAGES['ur'] ||
        WELCOME_MESSAGES['en'],
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      conversationId: activeConversationId,
    },
  ]);
  const [visibleVisuals, setVisibleVisuals] = useState<Record<string, boolean>>({});

  // Load local + server workspace + Firestore saved conversations when user changes
  useEffect(() => {
    let cancelled = false;
    const localList = loadLocalChatConversations(user?.id);
    setSavedConversations(localList);

    if (user?.id) {
      workspaceService
        .getWorkspaceState(user.id)
        .then((ws) => {
          if (cancelled || !ws.conversations?.length) return;
          const currentLocal = loadLocalChatConversations(user.id);
          const localIds = new Set(currentLocal.map((c) => c.id));
          let added = false;
          for (const conv of ws.conversations) {
            if (conv.id && !localIds.has(conv.id) && Array.isArray(conv.messages)) {
              saveLocalChatConversation(
                {
                  id: conv.id,
                  title: conv.title,
                  subtitle: conv.subtitle || '',
                  language: (conv.language as LanguageCode) || 'ur',
                  category: conv.module || 'AI Assistant',
                  createdAt: conv.createdAt,
                  updatedAt: conv.updatedAt,
                  messages: conv.messages,
                },
                user.id
              );
              added = true;
            }
          }
          if (added) {
            setSavedConversations(loadLocalChatConversations(user.id));
          }
        })
        .catch(() => {});

      getUserConversations(user.id)
        .then((remoteDocs) => {
          if (cancelled) return;
          const currentLocal = loadLocalChatConversations(user.id);
          const localMap = new Map<string, ChatConversation>();
          for (const c of currentLocal) {
            localMap.set(c.id, c);
          }
          let addedAny = false;
          for (const docItem of remoteDocs) {
            if (docItem.id && !localMap.has(docItem.id)) {
              const built = buildConversationFromFirestoreDoc(docItem);
              localMap.set(built.id, built);
              saveLocalChatConversation(built, user.id);
              addedAny = true;
            }
          }
          if (addedAny) {
            setSavedConversations(loadLocalChatConversations(user.id));
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Keep welcome message translated if user switches language before sending any message
  useEffect(() => {
    setMessages((prev) => {
      if (
        prev.length === 1 &&
        (prev[0].id === 'welcome' || prev[0].id.startsWith('welcome_'))
      ) {
        return [createWelcomeMessage(activeConversationIdRef.current)];
      }
      return prev;
    });
  }, [selectedLanguage, createWelcomeMessage]);

  // Helper to persist conversation messages under its unique ID without mixing chats
  const syncConversationToStorage = useCallback(
    (convId: string, convMessages: ChatMessage[], lang: LanguageCode) => {
      const realTurns = convMessages.filter(
        (m) => m.id !== 'welcome' && !m.id.startsWith('welcome_')
      );
      if (realTurns.length === 0) return;

      const firstUserTurn = realTurns.find((m) => m.sender === 'user');
      const lastAssistantTurn = [...realTurns].reverse().find((m) => m.sender === 'assistant');

      const title = (firstUserTurn?.text || realTurns[0].text || 'Conversation')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 68);
      const subtitle = (lastAssistantTurn?.text || '')
        .replace(/[#*>_`~-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 110);

      const nowIso = new Date().toISOString();
      const existing = getLocalChatConversationById(convId, user?.id);

      const convObj: ChatConversation = {
        id: convId,
        title,
        subtitle,
        language: existing?.language || lang,
        category: realTurns.some((m) => m.attachments && m.attachments.length > 0)
          ? 'Multimodal AI Assistant'
          : 'AI Assistant',
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
        messages: convMessages.map((m) => ({ ...m, conversationId: convId })),
      };

      const updatedList = saveLocalChatConversation(convObj, user?.id);
      setSavedConversations(updatedList);
      onConversationsChanged?.();
      onActiveConversationChange?.({ id: convId, title: existing?.title || title });
    },
    [user?.id, onConversationsChanged, onActiveConversationChange]
  );

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [referenceImages, setReferenceImages] = useState<ChatAttachment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackByMsgId, setFeedbackByMsgId] = useState<Record<string, 'up' | 'down' | null>>({});
  const [savedToLibraryIds, setSavedToLibraryIds] = useState<Record<string, boolean>>({});
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [autoReadAloud, setAutoReadAloud] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Voice Recognition & Audio Recording State
  const [speechLang, setSpeechLang] = useState<LanguageCode>(selectedLanguage);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [listeningSeconds, setListeningSeconds] = useState(0);
  const [voiceStatusNote, setVoiceStatusNote] = useState<string | null>(null);
  const [voiceModeUsed, setVoiceModeUsed] = useState<'browser' | 'cloud-recorder' | null>(null);
  const [audioLevels, setAudioLevels] = useState<number[]>(() => new Array(14).fill(0.18));

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const listeningTimerRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const pulseIntervalRef = useRef<number | null>(null);
  const baseInputBeforeSpeechRef = useRef<string>('');
  const cancelRecordingRef = useRef<boolean>(false);
  const autoSendAfterVoiceRef = useRef<boolean>(false);
  const latestTranscriptRef = useRef<string>('');
  const handleSendMessageRef = useRef<(overrideText?: string) => void>(() => {});

  const imageInputRef = useRef<HTMLInputElement>(null);
  const refImageInputRef = useRef<HTMLInputElement>(null);
  const replaceImageInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<{ list: 'attachment' | 'reference'; id: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const initialHandledRef = useRef<string | null>(null);

  const isBusy = isLoading || Boolean(regeneratingId) || Boolean(resendingId);

  // Automatically sync speech recognition language when global language changes
  useEffect(() => {
    const match = SPEECH_LANGUAGE_OPTIONS.find((o) => o.code === selectedLanguage);
    if (match) {
      setSpeechLang(selectedLanguage);
    } else {
      setSpeechLang('ur');
    }
  }, [selectedLanguage]);

  // Clear speakingMessageId when global speech stops completely
  useEffect(() => {
    if (!isSpeaking && !isPaused && !isLoadingAudio) {
      setSpeakingMessageId(null);
    }
  }, [isSpeaking, isPaused, isLoadingAudio]);

  // Scroll to bottom when messages or loading state changes
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, isListening]);

  const stopAudioMeter = useCallback(() => {
    if (levelRafRef.current) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    if (pulseIntervalRef.current) {
      window.clearInterval(pulseIntervalRef.current);
      pulseIntervalRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch {
        // ignore
      }
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    setAudioLevels(new Array(14).fill(0.18));
  }, []);

  // Stop or cancel any active microphone session cleanly
  const stopListeningSession = useCallback((cancel = false) => {
    cancelRecordingRef.current = cancel;
    stopAudioMeter();

    if (listeningTimerRef.current) {
      window.clearInterval(listeningTimerRef.current);
      listeningTimerRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        if (cancel && typeof recognitionRef.current.abort === 'function') {
          recognitionRef.current.abort();
        } else {
          recognitionRef.current.stop();
        }
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    if (cancel) {
      setInput(baseInputBeforeSpeechRef.current.trim());
    }

    setIsListening(false);
    setInterimTranscript('');
    setListeningSeconds(0);
    setVoiceModeUsed(null);
  }, [stopAudioMeter]);

  useEffect(() => {
    return () => {
      stopListeningSession(true);
    };
  }, [stopListeningSession]);

  // Cloud AI Audio Recorder for dialects or browsers without native SpeechRecognition
  const startCloudAudioRecording = useCallback(
    async (langCode: LanguageCode, reasonNote?: string) => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setIsListening(false);
        setError(
          t(
            'voice.micUnsupported',
            'Microphone access is not supported in this browser environment. Please use a modern browser over HTTPS or type your question.'
          )
        );
        return;
      }

      try {
        cancelRecordingRef.current = false;
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];

        // Real-time AnalyserNode waveform metering
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const audioCtx = new AudioCtx();
            audioContextRef.current = audioCtx;
            const source = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 64;
            analyser.smoothingTimeConstant = 0.72;
            source.connect(analyser);
            analyserRef.current = analyser;

            const freqData = new Uint8Array(analyser.frequencyBinCount);
            const sampleLevels = () => {
              if (!analyserRef.current) return;
              analyserRef.current.getByteFrequencyData(freqData);
              const bars: number[] = [];
              const step = Math.max(1, Math.floor(freqData.length / 14));
              for (let i = 0; i < 14; i++) {
                const raw = freqData[Math.min(freqData.length - 1, i * step)] || 0;
                bars.push(Math.max(0.16, Math.min(1, raw / 190)));
              }
              setAudioLevels(bars);
              levelRafRef.current = requestAnimationFrame(sampleLevels);
            };
            levelRafRef.current = requestAnimationFrame(sampleLevels);
          }
        } catch {
          // Graceful fallback to pulse bars if AudioContext is blocked
        }

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        mediaRecorderRef.current = recorder;
        setVoiceModeUsed('cloud-recorder');
        setIsListening(true);
        setListeningSeconds(0);
        if (reasonNote) {
          setVoiceStatusNote(reasonNote);
        }

        listeningTimerRef.current = window.setInterval(() => {
          setListeningSeconds((prev) => prev + 1);
        }, 1000);

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            audioChunksRef.current.push(e.data);
          }
        };

        recorder.onstop = async () => {
          stopAudioMeter();
          if (listeningTimerRef.current) {
            window.clearInterval(listeningTimerRef.current);
            listeningTimerRef.current = null;
          }
          if (mediaStreamRef.current) {
            mediaStreamRef.current.getTracks().forEach((track) => track.stop());
            mediaStreamRef.current = null;
          }
          setIsListening(false);
          setVoiceModeUsed(null);

          if (cancelRecordingRef.current) {
            audioChunksRef.current = [];
            return;
          }

          const chunks = audioChunksRef.current;
          if (!chunks.length) return;

          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 400) return;

          setIsTranscribingAudio(true);
          try {
            const base64Audio = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(String(reader.result || ''));
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });

            const res = await apiFetch('/api/chat/transcribe', {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify({
                audioBase64: base64Audio,
                mimeType: blob.type || 'audio/webm',
                language: langCode,
              }),
            });

            const data = await parseApiJsonOrThrow(
              res,
              '/api/chat/transcribe',
              t('assistant.voiceError', 'Could not transcribe audio.')
            );

            if (data.transcript && data.transcript.trim()) {
              const combinedText = `${baseInputBeforeSpeechRef.current}${data.transcript.trim()}`.trim();
              setInput(combinedText);
              setVoiceStatusNote(null);
              if (autoSendAfterVoiceRef.current) {
                autoSendAfterVoiceRef.current = false;
                setTimeout(() => {
                  handleSendMessageRef.current(combinedText);
                }, 30);
              } else {
                textareaRef.current?.focus();
              }
            } else {
              autoSendAfterVoiceRef.current = false;
              setVoiceStatusNote(
                t(
                  'voice.noSpeechDetected',
                  'No clear speech was detected. Please speak closer to the microphone and try again.'
                )
              );
            }
          } catch (err: any) {
            autoSendAfterVoiceRef.current = false;
            setError(
              err.message ||
                t(
                  'assistant.voiceError',
                  'Audio transcription failed. Please try again or type your message.'
                )
            );
          } finally {
            setIsTranscribingAudio(false);
          }
        };

        recorder.start(250);
      } catch (err: any) {
        stopAudioMeter();
        setIsListening(false);
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          setError(
            t(
              'assistant.micDenied',
              'Microphone permission was denied. Please allow microphone access in your browser settings.'
            )
          );
        } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
          setError(
            t('voice.noMicFound', 'No microphone device was detected on your system.')
          );
        } else {
          setError(
            err?.message || t('assistant.voiceError', 'Unable to access microphone.')
          );
        }
      }
    },
    [t, stopAudioMeter]
  );

  // Start or Stop Voice Recognition
  const toggleListening = useCallback(async () => {
    setError(null);
    setVoiceStatusNote(null);

    if (isListening) {
      cancelRecordingRef.current = false;
      if (
        voiceModeUsed === 'cloud-recorder' &&
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== 'inactive'
      ) {
        mediaRecorderRef.current.stop();
        return;
      }
      stopListeningSession(false);
      return;
    }

    if (isSpeaking) {
      stopSpeaking();
    }

    const langOption =
      SPEECH_LANGUAGE_OPTIONS.find((o) => o.code === speechLang) || SPEECH_LANGUAGE_OPTIONS[0];

    const SpeechRecognition =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    baseInputBeforeSpeechRef.current = input.trim() ? `${input.trim()} ` : '';

    if (!SpeechRecognition || langOption.browserNativeSupport === 'cloud-fallback') {
      const honestNote = !SpeechRecognition
        ? t('voice.cloudFallbackBrowser', 'Your browser does not support native Web Speech API; recording audio for cloud transcription. Press Stop when finished speaking.')
        : `${getLocalizedLanguageDisplay(speechLang, selectedLanguage)} — ${t('voice.cloudFallbackLang', 'Recording audio for cloud transcription. Press Stop when finished speaking.')}`;
      await startCloudAudioRecording(speechLang, honestNote);
      return;
    }

    try {
      cancelRecordingRef.current = false;
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = langOption.bcp47 || getLanguageBCP47(speechLang);
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
        setVoiceModeUsed('browser');
        setInterimTranscript('');
        setListeningSeconds(0);
        if (listeningTimerRef.current) window.clearInterval(listeningTimerRef.current);
        listeningTimerRef.current = window.setInterval(() => {
          setListeningSeconds((prev) => prev + 1);
        }, 1000);
        if (pulseIntervalRef.current) window.clearInterval(pulseIntervalRef.current);
        pulseIntervalRef.current = window.setInterval(() => {
          setAudioLevels((prev) =>
            prev.map((_, idx) => 0.22 + ((Math.sin(Date.now() / 160 + idx * 0.7) + 1) / 2) * 0.65)
          );
        }, 160);
      };

      recognition.onresult = (event: any) => {
        if (cancelRecordingRef.current) return;
        let finalText = '';
        let interimText = '';

        for (let i = 0; i < event.results.length; i++) {
          const transcriptChunk = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalText += transcriptChunk + ' ';
          } else {
            interimText += transcriptChunk;
          }
        }

        const combinedFinal = `${baseInputBeforeSpeechRef.current}${finalText}`.trim();
        if (finalText) {
          latestTranscriptRef.current = combinedFinal;
          setInput(combinedFinal);
        } else if (interimText) {
          latestTranscriptRef.current = `${baseInputBeforeSpeechRef.current}${interimText}`.trim();
        }
        setInterimTranscript(interimText);
      };

      recognition.onerror = (event: any) => {
        const errCode = event?.error;
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          stopListeningSession(false);
          setError(
            t(
              'assistant.micDenied',
              'Microphone permission was denied. Please grant microphone permission in your browser settings to use voice input.'
            )
          );
        } else if (errCode === 'audio-capture') {
          stopListeningSession(false);
          setError(
            t(
              'voice.noMicFound',
              'No working microphone was found. Please check that your microphone is connected and not muted.'
            )
          );
        } else if (errCode === 'language-not-supported') {
          stopListeningSession(false);
          startCloudAudioRecording(
            speechLang,
            `${getLocalizedLanguageDisplay(speechLang, selectedLanguage)} — ${t(
              'voice.cloudFallbackLang',
              'Recording audio for cloud transcription. Press Stop when finished speaking.'
            )}`
          );
        } else if (errCode === 'no-speech') {
          stopListeningSession(false);
          setVoiceStatusNote(
            t(
              'voice.noSpeechDetected',
              'No speech was detected. Click the microphone button when you are ready to speak.'
            )
          );
        } else if (errCode !== 'aborted') {
          stopListeningSession(false);
          setError(t('assistant.voiceError', 'Speech recognition error. You can retry or type your message.'));
        }
      };

      recognition.onend = () => {
        stopAudioMeter();
        if (listeningTimerRef.current) {
          window.clearInterval(listeningTimerRef.current);
          listeningTimerRef.current = null;
        }
        setIsListening(false);
        setInterimTranscript('');
        setVoiceModeUsed(null);
        const textToUse = latestTranscriptRef.current.trim();
        if (autoSendAfterVoiceRef.current && textToUse) {
          autoSendAfterVoiceRef.current = false;
          setInput(textToUse);
          setTimeout(() => {
            handleSendMessageRef.current(textToUse);
          }, 30);
        } else {
          autoSendAfterVoiceRef.current = false;
          textareaRef.current?.focus();
        }
      };

      recognition.start();
    } catch {
      stopListeningSession(false);
      await startCloudAudioRecording(
        speechLang,
        t(
          'voice.cloudFallbackLang',
          'Recording audio for cloud transcription. Press Stop when finished speaking.'
        )
      );
    }
  }, [
    isListening,
    isSpeaking,
    stopSpeaking,
    speechLang,
    selectedLanguage,
    input,
    voiceModeUsed,
    stopAudioMeter,
    stopListeningSession,
    startCloudAudioRecording,
    t,
  ]);

  const processUploadedFiles = useCallback(
    async (
      fileList: FileList | null,
      validationMode: 'image' | 'document',
      target: 'attachment' | 'reference' = 'attachment'
    ) => {
      if (!fileList || fileList.length === 0) return;
      setError(null);

      const currentCount = target === 'reference' ? referenceImages.length : attachments.length;
      const maxCount = target === 'reference' ? 4 : 5;
      if (currentCount >= maxCount) {
        setError(
          target === 'reference'
            ? t('assistant.maxReferenceImages', 'You can keep up to 4 active reference images at once.')
            : t('assistant.maxAttachments', 'You can attach up to 5 files per message.')
        );
        return;
      }

      const newItems: ChatAttachment[] = [];
      const files = Array.from(fileList).slice(0, Math.max(1, maxCount - currentCount));
      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const check = validateMediaFile(file, validationMode, t);
          if (check.ok === false) {
            setError(check.error);
            continue;
          }

          if (check.isText) {
            const textContent = await readFileWithProgress(file, 'text', setUploadProgress);
            if (!textContent.trim()) {
              setError(t('media.emptyFile', 'The selected file is empty.'));
              continue;
            }
            newItems.push({
              id: `file_${Date.now()}_${i}`,
              type: 'file',
              name: file.name,
              mimeType: check.normalizedMime,
              size: file.size,
              textContent,
            });
          } else {
            const dataUrl = await readFileWithProgress(file, 'dataUrl', setUploadProgress);
            if (!dataUrl || !dataUrl.includes(',')) {
              setError(t('media.readError', 'Could not read selected file cleanly.'));
              continue;
            }
            const previewUrl = check.isImage
              ? await createCompressedThumbnailDataUrl(dataUrl)
              : undefined;
            newItems.push({
              id: `${target === 'reference' ? 'ref' : check.isImage ? 'img' : 'file'}_${Date.now()}_${i}`,
              type: check.isImage ? 'image' : 'file',
              name: file.name,
              mimeType: check.normalizedMime,
              size: file.size,
              dataBase64: dataUrl,
              previewUrl,
            });
          }
        }

        if (newItems.length > 0) {
          if (target === 'reference') {
            setReferenceImages((prev) => [...prev, ...newItems].slice(0, 4));
          } else {
            setAttachments((prev) => [...prev, ...newItems].slice(0, 5));
          }
        }
      } catch {
        setError(t('common.error', 'Could not read selected file.'));
      } finally {
        setTimeout(() => setUploadProgress(null), 300);
      }
    },
    [attachments.length, referenceImages.length, t]
  );

  // Image Attachment Handler
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await processUploadedFiles(e.target.files, 'image', 'attachment');
    e.target.value = '';
  };

  // Persistent Reference Image Handler
  const handleReferenceImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await processUploadedFiles(e.target.files, 'image', 'reference');
    e.target.value = '';
  };

  // Replace single image in attachments or referenceImages
  const handleReplaceImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetInfo = replaceTargetRef.current;
    e.target.value = '';
    replaceTargetRef.current = null;
    if (!file || !targetInfo) return;

    const check = validateMediaFile(file, 'image', t);
    if (check.ok === false) {
      setError(check.error);
      return;
    }

    try {
      const dataUrl = await readFileWithProgress(file, 'dataUrl', setUploadProgress);
      if (!dataUrl || !dataUrl.includes(',')) {
        setError(t('media.readError', 'Could not read replacement image cleanly.'));
        return;
      }
      const previewUrl = await createCompressedThumbnailDataUrl(dataUrl);
      const updatedItem: ChatAttachment = {
        id: targetInfo.id,
        type: 'image',
        name: file.name,
        mimeType: check.normalizedMime,
        size: file.size,
        dataBase64: dataUrl,
        previewUrl,
      };
      if (targetInfo.list === 'reference') {
        setReferenceImages((prev) => prev.map((item) => (item.id === targetInfo.id ? updatedItem : item)));
      } else {
        setAttachments((prev) => prev.map((item) => (item.id === targetInfo.id ? updatedItem : item)));
      }
    } catch {
      setError(t('common.error', 'Could not read replacement image.'));
    } finally {
      setTimeout(() => setUploadProgress(null), 250);
    }
  };

  const triggerReplaceImage = (list: 'attachment' | 'reference', id: string) => {
    replaceTargetRef.current = { list, id };
    replaceImageInputRef.current?.click();
  };

  const pinAttachmentAsReference = (att: ChatAttachment) => {
    if (att.type !== 'image' || !att.dataBase64) return;
    setReferenceImages((prev) => {
      if (prev.some((r) => r.id === att.id) || prev.length >= 4) return prev;
      return [...prev, att];
    });
    setAttachments((prev) => prev.filter((a) => a.id !== att.id));
  };

  // Document Attachment Handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await processUploadedFiles(e.target.files, 'document', 'attachment');
    e.target.value = '';
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const removeReferenceImage = (id: string) => {
    setReferenceImages((prev) => prev.filter((a) => a.id !== id));
  };

  // Immediately abort any ongoing AI response stream, voice recording, or audio playback
  const abortOngoingOperations = useCallback(() => {
    chatSessionNonceRef.current += 1;
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {
        // ignore abort errors
      }
      abortControllerRef.current = null;
    }
    stopListeningSession(true);
    stopSpeaking();
    setSpeakingMessageId(null);
    setIsLoading(false);
    setRegeneratingId(null);
    setResendingId(null);
    setIsTranscribingAudio(false);
  }, [stopListeningSession, stopSpeaking]);

  // Cleanup any in-flight stream on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        try {
          abortControllerRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // + New Chat: Creates a completely fresh conversation with a new unique ID without deleting history
  const handleStartNewChat = useCallback(() => {
    abortOngoingOperations();

    const newConvId = createUniqueConversationId();
    activeConversationIdRef.current = newConvId;
    setActiveConversationId(newConvId);

    setMessages([
      {
        id: `welcome_${newConvId}`,
        sender: 'assistant',
        text: getWelcomeText(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        conversationId: newConvId,
      },
    ]);

    setInput('');
    setAttachments([]);
    setReferenceImages([]);
    setError(null);
    setVoiceStatusNote(null);
    setInterimTranscript('');
    setLightboxImage(null);

    if (imageInputRef.current) imageInputRef.current.value = '';
    if (refImageInputRef.current) refImageInputRef.current.value = '';
    if (replaceImageInputRef.current) replaceImageInputRef.current.value = '';
    if (fileInputRef.current) fileInputRef.current.value = '';

    onActiveConversationChange?.(null);

    setTimeout(() => {
      textareaRef.current?.focus();
    }, 40);
  }, [abortOngoingOperations, getWelcomeText, onActiveConversationChange]);

  // Trigger fresh chat whenever external Sidebar/TopBar "+ New Chat" button is clicked
  const prevNewChatTriggerRef = useRef<number | undefined>(newChatTrigger);
  useEffect(() => {
    if (
      newChatTrigger !== undefined &&
      newChatTrigger !== prevNewChatTriggerRef.current
    ) {
      prevNewChatTriggerRef.current = newChatTrigger;
      handleStartNewChat();
    }
  }, [newChatTrigger, handleStartNewChat]);

  // Auto-resize composer textarea cleanly (1 line to ~6 lines)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [input]);

  // Switch to an existing saved conversation by ID without overwriting other conversations
  const handleSelectConversation = useCallback(
    (convId: string) => {
      if (!convId) return;
      const target =
        savedConversations.find((c) => c.id === convId) ||
        getLocalChatConversationById(convId, user?.id);
      if (!target) return;

      abortOngoingOperations();

      activeConversationIdRef.current = target.id;
      setActiveConversationId(target.id);

      const loadedMessages =
        Array.isArray(target.messages) && target.messages.length > 0
          ? target.messages.map((m) => ({ ...m, conversationId: target.id }))
          : [createWelcomeMessage(target.id)];

      setMessages(loadedMessages);
      setInput('');
      setAttachments([]);
      setReferenceImages([]);
      setError(null);
      setVoiceStatusNote(null);
      setInterimTranscript('');
      setLightboxImage(null);

      if (imageInputRef.current) imageInputRef.current.value = '';
      if (refImageInputRef.current) refImageInputRef.current.value = '';
      if (replaceImageInputRef.current) replaceImageInputRef.current.value = '';
      if (fileInputRef.current) fileInputRef.current.value = '';

      onActiveConversationChange?.({ id: target.id, title: target.title });
    },
    [
      savedConversations,
      user?.id,
      abortOngoingOperations,
      createWelcomeMessage,
      onActiveConversationChange,
    ]
  );

  // Open a specific conversation if passed from Sidebar, Library, or HistoryPage
  useEffect(() => {
    if (!initialConversationId) return;
    const target =
      getLocalChatConversationById(initialConversationId, user?.id) ||
      savedConversations.find((c) => c.id === initialConversationId);
    if (target) {
      handleSelectConversation(target.id);
    }
    onClearInitialConversation?.();
  }, [
    initialConversationId,
    user?.id,
    savedConversations,
    handleSelectConversation,
    onClearInitialConversation,
  ]);

  // Send New Message (with Real-Time SSE Streaming & Strict Per-Conversation Context Isolation)
  const handleSendMessage = useCallback(
    async (overrideText?: string, overrideAttachments?: ChatAttachment[]) => {
      if (isListening) {
        stopListeningSession(false);
      }

      const queryText = (overrideText !== undefined ? overrideText : input).trim();
      const activeAttachments =
        overrideAttachments !== undefined ? overrideAttachments : attachments;

      if ((!queryText && activeAttachments.length === 0 && referenceImages.length === 0) || isBusy) return;

      // Never pretend an uploaded image can be analyzed if its base64 payload wasn't loaded cleanly
      const corruptAttachment = [...activeAttachments, ...referenceImages].find(
        (att) => att.type === 'image' && (!att.dataBase64 || !att.dataBase64.includes(','))
      );
      if (corruptAttachment) {
        setError(
          t(
            'media.corruptImageError',
            'Image "{name}" could not be read cleanly. Please replace or re-upload it.',
            { name: corruptAttachment.name }
          )
        );
        return;
      }

      const convId = activeConversationIdRef.current;
      const requestNonce = ++chatSessionNonceRef.current;

      if (abortControllerRef.current) {
        try {
          abortControllerRef.current.abort();
        } catch {
          // ignore
        }
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setError(null);
      setVoiceStatusNote(null);

      const displayQuery =
        queryText ||
        (activeAttachments.some((a) => a.type === 'image') || referenceImages.length > 0
          ? t('assistant.analyzeImagePrompt', 'Please analyze the attached/reference image(s) and explain key details.')
          : t(
              'assistant.analyzeFilePrompt',
              'Please analyze this attached document and summarize key details.'
            ));

      const userMsgId = `usr_${convId}_${Date.now()}`;
      const botMsgId = `bot_${convId}_${Date.now() + 1}`;
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const userMsg: ChatMessage = {
        id: userMsgId,
        sender: 'user',
        text: displayQuery,
        timestamp: nowTime,
        attachments: activeAttachments.length > 0 ? [...activeAttachments] : undefined,
        conversationId: convId,
      };

      // Strictly filter history to ONLY messages belonging to the currently selected conversationId
      const currentConvMessages = messages.filter(
        (m) => !m.conversationId || m.conversationId === convId
      );
      const priorHistory = currentConvMessages
        .filter((m) => m.id !== 'welcome' && !m.id.startsWith('welcome_'))
        .map((m) => ({
          role: m.sender === 'user' ? 'user' : 'model',
          text: m.text,
        }));

      const nextMessagesWithUser = [...currentConvMessages, userMsg];
      setMessages(nextMessagesWithUser);
      syncConversationToStorage(convId, nextMessagesWithUser, selectedLanguage);

      if (overrideText === undefined) setInput('');
      if (overrideAttachments === undefined) setAttachments([]);
      setIsLoading(true);

      try {
        const response = await apiFetch('/api/chat', {
          method: 'POST',
          headers: getAuthHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            conversationId: convId,
            message: displayQuery,
            language: selectedLanguage,
            history: priorHistory,
            stream: true,
            attachments: activeAttachments.map((att) => ({
              id: att.id,
              type: att.type,
              name: att.name,
              mimeType: att.mimeType,
              dataBase64: att.dataBase64,
              textContent: att.textContent,
            })),
            referenceImages: referenceImages.map((refImg) => ({
              id: refImg.id,
              type: refImg.type,
              name: refImg.name,
              mimeType: refImg.mimeType,
              dataBase64: refImg.dataBase64,
            })),
          }),
        });

        if (
          chatSessionNonceRef.current !== requestNonce ||
          activeConversationIdRef.current !== convId
        ) {
          return;
        }

        if (!response.ok) {
          throw await readSafeErrorFromResponse(
            response,
            `Failed to generate AI response (HTTP ${response.status}).`,
            '/api/chat'
          );
        }

        const contentType = response.headers.get('content-type') || '';
        let replyText = '';

        if (contentType.includes('text/event-stream') && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let botBubbleInserted = false;
          let streamPartialError: string | null = null;

          const processSseEvents = (events: string[]) => {
            for (const evt of events) {
              const line = evt.trim();
              if (!line.startsWith('data:')) continue;
              const jsonStr = line.replace(/^data:\s*/, '');
              let parsed: any;
              try {
                parsed = JSON.parse(jsonStr);
              } catch {
                continue;
              }
              if (parsed.chunk) {
                replyText += parsed.chunk;
                if (!botBubbleInserted) {
                  botBubbleInserted = true;
                  const botMsg: ChatMessage = {
                    id: botMsgId,
                    sender: 'assistant',
                    text: replyText,
                    timestamp: new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                    isGrounded: true,
                    replyToUserMsgId: userMsgId,
                    conversationId: convId,
                  };
                  setMessages((prev) => {
                    if (activeConversationIdRef.current !== convId) return prev;
                    return [...prev, botMsg];
                  });
                } else {
                  const currentText = replyText;
                  setMessages((prev) => {
                    if (activeConversationIdRef.current !== convId) return prev;
                    return prev.map((m) =>
                      m.id === botMsgId ? { ...m, text: currentText } : m
                    );
                  });
                }
              }
              if (parsed.done && parsed.reply) {
                replyText = parsed.reply;
                const finalText = replyText;
                if (!botBubbleInserted) {
                  botBubbleInserted = true;
                  setMessages((prev) => {
                    if (activeConversationIdRef.current !== convId) return prev;
                    return [
                      ...prev,
                      {
                        id: botMsgId,
                        sender: 'assistant',
                        text: finalText,
                        timestamp: new Date().toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                        isGrounded: true,
                        replyToUserMsgId: userMsgId,
                        conversationId: convId,
                      },
                    ];
                  });
                } else {
                  setMessages((prev) => {
                    if (activeConversationIdRef.current !== convId) return prev;
                    return prev.map((m) =>
                      m.id === botMsgId ? { ...m, text: finalText } : m
                    );
                  });
                }
              }
              if (parsed.error || parsed.errorCode) {
                const errMsg = parsed.message || parsed.error || 'AI stream error.';
                if (parsed.partial && replyText.trim()) {
                  streamPartialError = errMsg;
                } else {
                  throw new Error(errMsg);
                }
              }
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (
              chatSessionNonceRef.current !== requestNonce ||
              activeConversationIdRef.current !== convId
            ) {
              try {
                await reader.cancel();
              } catch {
                // ignore
              }
              return;
            }
            if (done) {
              if (buffer.trim()) {
                processSseEvents(buffer.replace(/\r\n/g, '\n').split('\n\n'));
                buffer = '';
              }
              break;
            }
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

            const events = buffer.split('\n\n');
            buffer = events.pop() || '';
            processSseEvents(events);
          }

          if (streamPartialError) {
            setError(streamPartialError);
          } else if (!replyText.trim()) {
            throw new Error(
              t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.')
            );
          }
        } else {
          const data = await parseApiJsonOrThrow(response, '/api/chat');
          if (
            chatSessionNonceRef.current !== requestNonce ||
            activeConversationIdRef.current !== convId
          ) {
            return;
          }
          if (!data.reply || !String(data.reply).trim()) {
            throw new Error(
              data.message ||
                data.error ||
                t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.')
            );
          }
          replyText = String(data.reply);
          const botMsg: ChatMessage = {
            id: botMsgId,
            sender: 'assistant',
            text: replyText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isGrounded: true,
            replyToUserMsgId: userMsgId,
            conversationId: convId,
          };
          setMessages((prev) => [...prev, botMsg]);
        }

        if (
          chatSessionNonceRef.current !== requestNonce ||
          activeConversationIdRef.current !== convId
        ) {
          return;
        }

        if (replyText) {
          const finalBotMsg: ChatMessage = {
            id: botMsgId,
            sender: 'assistant',
            text: replyText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isGrounded: true,
            replyToUserMsgId: userMsgId,
            conversationId: convId,
          };
          const completedConversationMessages = [...nextMessagesWithUser, finalBotMsg];
          syncConversationToStorage(convId, completedConversationMessages, selectedLanguage);

          const firstTitle =
            nextMessagesWithUser.find((m) => m.sender === 'user')?.text || displayQuery;
          workspaceService
            .saveConversation(
              {
                id: convId,
                module: activeAttachments.length > 0 ? 'multimodal-chat' : 'chat',
                title: firstTitle.slice(0, 68),
                subtitle: replyText.slice(0, 110),
                query: displayQuery,
                resultText: replyText,
                language: selectedLanguage,
                messages: completedConversationMessages,
              },
              user?.id
            )
            .catch(() => {});
          Telemetry.trackConversation({
            id: convId,
            title: firstTitle.slice(0, 68),
            category: activeAttachments.length > 0 ? 'Multimodal AI Assistant' : 'AI Assistant',
            language: selectedLanguage,
            messages: completedConversationMessages.slice(-6),
          });

          if (autoReadAloud && replyText) {
            setSpeakingMessageId(botMsgId);
            const replyLang = detectSpeechLanguage(replyText, selectedLanguage);
            speak(replyText, replyLang, `chat-msg-${botMsgId}`);
          }
        }

        if (user?.id && replyText) {
          const firstUserTitle =
            nextMessagesWithUser.find((m) => m.sender === 'user')?.text || displayQuery;
          const turnTimestamp = new Date().toISOString();
          saveUserConversation(
            {
              userId: user.id,
              title: firstUserTitle.slice(0, 68),
              subtitle: replyText.slice(0, 110),
              category:
                activeAttachments.length > 0 || referenceImages.length > 0
                  ? 'Multimodal AI Assistant'
                  : 'AI Assistant',
              language: selectedLanguage,
              module: 'assistant',
              targetPage: 'chat',
            },
            convId
          )
            .then((savedId) => {
              if (!savedId) return;
              return Promise.all([
                saveConversationMessageToFirestore(user.id, savedId, {
                  id: userMsgId,
                  sender: 'user',
                  text: displayQuery,
                  language: selectedLanguage,
                  timestamp: turnTimestamp,
                }),
                saveConversationMessageToFirestore(user.id, savedId, {
                  id: botMsgId,
                  sender: 'assistant',
                  text: replyText,
                  language: selectedLanguage,
                  timestamp: turnTimestamp,
                }),
              ]);
            })
            .catch((e) => console.warn('Could not save conversation:', e));
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (
          chatSessionNonceRef.current !== requestNonce ||
          activeConversationIdRef.current !== convId
        ) {
          return;
        }
        setError(err.message || 'An error occurred while contacting PakLingo AI.');
      } finally {
        if (
          chatSessionNonceRef.current === requestNonce &&
          activeConversationIdRef.current === convId
        ) {
          setIsLoading(false);
        }
      }
    },
    [
      isListening,
      stopListeningSession,
      input,
      attachments,
      referenceImages,
      isBusy,
      t,
      messages,
      selectedLanguage,
      autoReadAloud,
      speak,
      user?.id,
      syncConversationToStorage,
    ]
  );

  handleSendMessageRef.current = (overrideText?: string) => {
    handleSendMessage(overrideText);
  };

  // Resend a Previous User Message (submits the selected user message again as a new turn)
  const handleResendUserMessage = async (userMsg: ChatMessage) => {
    if (isBusy) return;
    setError(null);
    setResendingId(userMsg.id);
    try {
      await handleSendMessage(userMsg.text, userMsg.attachments || []);
    } finally {
      setResendingId(null);
    }
  };

  // Regenerate an Assistant Response (streams a fresh answer in-place without duplicating the user message)
  const handleRegenerateResponse = async (assistantMsgId: string) => {
    if (isBusy) return;

    const convId = activeConversationIdRef.current;
    const msgIndex = messages.findIndex((m) => m.id === assistantMsgId);
    if (msgIndex <= 0) return;

    let userMsgIndex = msgIndex - 1;
    while (userMsgIndex >= 0 && messages[userMsgIndex].sender !== 'user') {
      userMsgIndex--;
    }
    if (userMsgIndex < 0) return;

    const targetUserMsg = messages[userMsgIndex];
    const historyBeforeTurn = messages
      .slice(0, userMsgIndex)
      .filter(
        (m) =>
          m.id !== 'welcome' &&
          !m.id.startsWith('welcome_') &&
          (!m.conversationId || m.conversationId === convId)
      )
      .map((m) => ({
        role: m.sender === 'user' ? 'user' : 'model',
        text: m.text,
      }));

    const requestNonce = ++chatSessionNonceRef.current;
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {
        // ignore
      }
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setRegeneratingId(assistantMsgId);
    setIsLoading(true);

    try {
      const response = await apiFetch('/api/chat', {
        method: 'POST',
        headers: getAuthHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: convId,
          message: targetUserMsg.text,
          language: selectedLanguage,
          history: historyBeforeTurn,
          isRegenerate: true,
          stream: true,
          attachments: (targetUserMsg.attachments || []).map((att) => ({
            id: att.id,
            type: att.type,
            name: att.name,
            mimeType: att.mimeType,
            dataBase64: att.dataBase64,
            textContent: att.textContent,
          })),
          referenceImages: referenceImages.map((refImg) => ({
            id: refImg.id,
            type: refImg.type,
            name: refImg.name,
            mimeType: refImg.mimeType,
            dataBase64: refImg.dataBase64,
          })),
        }),
      });

      if (
        chatSessionNonceRef.current !== requestNonce ||
        activeConversationIdRef.current !== convId
      ) {
        return;
      }

      if (!response.ok) {
        throw await readSafeErrorFromResponse(
          response,
          `Failed to regenerate response (HTTP ${response.status}).`,
          '/api/chat'
        );
      }

      const contentType = response.headers.get('content-type') || '';
      let updatedText = '';

      if (contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let streamPartialError: string | null = null;

        const processRegenEvents = (events: string[]) => {
          for (const evt of events) {
            const line = evt.trim();
            if (!line.startsWith('data:')) continue;
            let parsed: any;
            try {
              parsed = JSON.parse(line.replace(/^data:\s*/, ''));
            } catch {
              continue;
            }
            if (parsed.chunk) {
              updatedText += parsed.chunk;
              const currentText = updatedText;
              setMessages((prev) => {
                if (activeConversationIdRef.current !== convId) return prev;
                return prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        text: currentText,
                        timestamp: new Date().toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      }
                    : m
                );
              });
            }
            if (parsed.done && parsed.reply) {
              updatedText = parsed.reply;
              const finalText = updatedText;
              setMessages((prev) => {
                if (activeConversationIdRef.current !== convId) return prev;
                return prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: finalText } : m
                );
              });
            }
            if (parsed.error || parsed.errorCode) {
              const errMsg = parsed.message || parsed.error || 'AI stream error.';
              if (parsed.partial && updatedText.trim()) {
                streamPartialError = errMsg;
              } else {
                throw new Error(errMsg);
              }
            }
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (
            chatSessionNonceRef.current !== requestNonce ||
            activeConversationIdRef.current !== convId
          ) {
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            return;
          }
          if (done) {
            if (buffer.trim()) {
              processRegenEvents(buffer.replace(/\r\n/g, '\n').split('\n\n'));
              buffer = '';
            }
            break;
          }
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';
          processRegenEvents(events);
        }

        if (streamPartialError) {
          setError(streamPartialError);
        } else if (!updatedText.trim()) {
          throw new Error(
            t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.')
          );
        }
      } else {
        const data = await parseApiJsonOrThrow(response, '/api/chat');
        if (
          chatSessionNonceRef.current !== requestNonce ||
          activeConversationIdRef.current !== convId
        ) {
          return;
        }
        if (!data.reply || !String(data.reply).trim()) {
          throw new Error(
            data.message ||
              data.error ||
              t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.')
          );
        }
        updatedText = String(data.reply);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  text: updatedText,
                  timestamp: new Date().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                }
              : m
          )
        );
      }

      if (
        chatSessionNonceRef.current !== requestNonce ||
        activeConversationIdRef.current !== convId
      ) {
        return;
      }

      if (updatedText) {
        const updatedMessagesList = messages.map((m) =>
          m.id === assistantMsgId ? { ...m, text: updatedText } : m
        );
        syncConversationToStorage(convId, updatedMessagesList, selectedLanguage);
        workspaceService
          .saveConversation(
            {
              id: convId,
              module: 'chat',
              title: (targetUserMsg.text || 'Conversation').slice(0, 68),
              subtitle: updatedText.slice(0, 110),
              language: selectedLanguage,
              messages: updatedMessagesList,
            },
            user?.id
          )
          .catch(() => {});
        if (user?.id) {
          saveUserConversation(
            {
              userId: user.id,
              title: (targetUserMsg.text || 'Conversation').slice(0, 68),
              subtitle: updatedText.slice(0, 110),
              category: 'AI Assistant',
              language: selectedLanguage,
              module: 'assistant',
              targetPage: 'chat',
            },
            convId
          ).catch(() => {});
        }
      }

      if (autoReadAloud && updatedText) {
        setSpeakingMessageId(assistantMsgId);
        speak(updatedText, selectedLanguage);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (
        chatSessionNonceRef.current !== requestNonce ||
        activeConversationIdRef.current !== convId
      ) {
        return;
      }
      setError(err.message || 'Could not regenerate response. Please try again.');
    } finally {
      if (
        chatSessionNonceRef.current === requestNonce &&
        activeConversationIdRef.current === convId
      ) {
        setRegeneratingId(null);
        setIsLoading(false);
      }
    }
  };

  // Inline Edit User Message & Regenerate Follow-up Answer
  const handleEditAndResend = async (userMsgId: string) => {
    const trimmedEdit = editingText.trim();
    if (!trimmedEdit || isBusy) return;

    const convId = activeConversationIdRef.current;
    const userMsgIndex = messages.findIndex((m) => m.id === userMsgId);
    if (userMsgIndex < 0) return;

    const targetUserMsg = messages[userMsgIndex];
    const updatedUserMsg: ChatMessage = {
      ...targetUserMsg,
      text: trimmedEdit,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const truncatedBeforeAndCurrent = [...messages.slice(0, userMsgIndex), updatedUserMsg];
    const priorHistory = messages
      .slice(0, userMsgIndex)
      .filter(
        (m) =>
          m.id !== 'welcome' &&
          !m.id.startsWith('welcome_') &&
          (!m.conversationId || m.conversationId === convId)
      )
      .map((m) => ({
        role: m.sender === 'user' ? 'user' : 'model',
        text: m.text,
      }));

    setEditingMsgId(null);
    setEditingText('');
    setMessages(truncatedBeforeAndCurrent);
    syncConversationToStorage(convId, truncatedBeforeAndCurrent, selectedLanguage);

    const requestNonce = ++chatSessionNonceRef.current;
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {}
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setIsLoading(true);
    const botMsgId = `bot_${convId}_${Date.now()}`;

    try {
      const response = await apiFetch('/api/chat', {
        method: 'POST',
        headers: getAuthHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: convId,
          message: trimmedEdit,
          language: selectedLanguage,
          history: priorHistory,
          stream: false,
          attachments: (targetUserMsg.attachments || []).map((att) => ({
            id: att.id,
            type: att.type,
            name: att.name,
            mimeType: att.mimeType,
            dataBase64: att.dataBase64,
            textContent: att.textContent,
          })),
          referenceImages: referenceImages.map((refImg) => ({
            id: refImg.id,
            type: refImg.type,
            name: refImg.name,
            mimeType: refImg.mimeType,
            dataBase64: refImg.dataBase64,
          })),
        }),
      });

      if (
        chatSessionNonceRef.current !== requestNonce ||
        activeConversationIdRef.current !== convId
      ) {
        return;
      }

      const data = await parseApiJsonOrThrow(
        response,
        '/api/chat',
        `Failed to regenerate edited message (HTTP ${response.status}).`
      );

      if (!data.reply || !String(data.reply).trim()) {
        throw new Error(
          data.message ||
            data.error ||
            t('assistant.emptyResponseError', 'AI returned an empty response. Please try again.')
        );
      }
      const replyText = String(data.reply);
      const botMsg: ChatMessage = {
        id: botMsgId,
        sender: 'assistant',
        text: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isGrounded: true,
        replyToUserMsgId: userMsgId,
        conversationId: convId,
      };
      const completed = [...truncatedBeforeAndCurrent, botMsg];
      setMessages(completed);
      syncConversationToStorage(convId, completed, selectedLanguage);
      workspaceService
        .saveConversation(
          {
            id: convId,
            module: 'chat',
            title: trimmedEdit.slice(0, 68),
            subtitle: replyText.slice(0, 110),
            language: selectedLanguage,
            messages: completed,
          },
          user?.id
        )
        .catch(() => {});
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setError(err.message || 'Could not update and resend message.');
      }
    } finally {
      if (
        chatSessionNonceRef.current === requestNonce &&
        activeConversationIdRef.current === convId
      ) {
        setIsLoading(false);
      }
    }
  };

  // Trigger initialPrompt / initialAttachments from Homepage search bar in a fresh conversation
  useEffect(() => {
    const hasPrompt = Boolean(initialPrompt && initialPrompt.trim());
    const hasInitAtt = Boolean(initialAttachments && initialAttachments.length > 0);
    if (!hasPrompt && !hasInitAtt) return;

    const signature = `${initialPrompt || ''}__${(initialAttachments || [])
      .map((a) => a.id)
      .join(',')}`;
    if (initialHandledRef.current === signature) return;
    initialHandledRef.current = signature;

    handleSendMessage(initialPrompt?.trim() || '', initialAttachments || []);
    onClearInitialPrompt?.();
  }, [initialPrompt, initialAttachments, handleSendMessage, onClearInitialPrompt]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const activeSpeechOption =
    SPEECH_LANGUAGE_OPTIONS.find((o) => o.code === speechLang) || SPEECH_LANGUAGE_OPTIONS[0];

  const hasUserMessages = messages.some(
    (m) => m.id !== 'welcome' && !m.id.startsWith('welcome_')
  );

  const handleSaveResponseToLibrary = async (msg: ChatMessage, msgIdx: number) => {
    const prevUserText =
      messages[msgIdx - 1]?.sender === 'user' ? messages[msgIdx - 1].text : '';
    const title = (prevUserText || msg.text)
      .replace(/[#*`_>\n]+/g, ' ')
      .trim()
      .slice(0, 80);
    try {
      const savedItem = await workspaceService.saveLibraryItem(
        {
          title: title || 'Saved AI Response',
          itemType: 'ai-response',
          content: msg.text,
          language: selectedLanguage,
          subject: 'AI Assistant',
        },
        user?.id
      );
      if (user?.id) {
        saveAssetToFirestore(user.id, {
          id: savedItem?.id || `resp_${msg.id}`,
          title: title || 'Saved AI Response',
          itemType: 'ai-response',
          content: msg.text,
          language: selectedLanguage,
          subject: 'AI Assistant',
        }).catch(() => {});
      }
      setSavedToLibraryIds((prev) => ({ ...prev, [msg.id]: true }));
      onSavedToLibrary?.();
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Could not save response to Library.'));
    }
  };

  const starterCards: Array<{
    title: string;
    subtitle: string;
    action: () => void;
  }> = [
    {
      title: t('assistant.chipExplain', 'Explain a topic'),
      subtitle: t('assistant.chipExplainDesc', 'Clear concepts in Urdu, English or regional languages'),
      action: () => {
        setInput(`${t('assistant.chipExplain', 'Explain a topic')}: `);
        setTimeout(() => textareaRef.current?.focus(), 20);
      },
    },
    {
      title: t('assistant.chipTranslate', 'Translate text'),
      subtitle: t('assistant.chipTranslateDesc', 'Natural translation across Pakistani languages'),
      action: () => {
        setInput(`${t('assistant.chipTranslate', 'Translate text')}: `);
        setTimeout(() => textareaRef.current?.focus(), 20);
      },
    },
    {
      title: t('assistant.chipSolve', 'Solve a problem'),
      subtitle: t('assistant.chipSolveDesc', 'Step-by-step math, science, or civic guidance'),
      action: () => {
        setInput(`${t('assistant.chipSolve', 'Solve a problem')}: `);
        setTimeout(() => textareaRef.current?.focus(), 20);
      },
    },
    {
      title: t('assistant.chipAnalyzeDoc', 'Analyze a document'),
      subtitle: t('assistant.chipAnalyzeDocDesc', 'Upload PDF, text, or reference images to query'),
      action: () => {
        fileInputRef.current?.click();
      },
    },
  ];

  const renderComposerCard = () => (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(false);
        processUploadedFiles(e.dataTransfer.files, 'document', 'attachment');
      }}
      className={`w-full max-w-3xl mx-auto rounded-2xl border ${
        isDraggingFile
          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30 bg-[var(--accent-subtle)]/40'
          : 'border-[var(--border)] bg-[var(--surface)]'
      } shadow-sm overflow-hidden transition-colors`}
    >
      {/* Active Listening Indicator Banner */}
      {isListening && (
        <div className="px-3 py-2 bg-rose-500/10 border-b border-rose-500/25 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping shrink-0" />
            <div className="flex items-center gap-0.5 h-5 shrink-0" aria-hidden="true">
              {audioLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-rose-600 dark:bg-rose-400 transition-all duration-75"
                  style={{ height: `${Math.round(Math.max(0.16, Math.min(1, lvl)) * 18)}px` }}
                />
              ))}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-2">
                <span>
                  {t('assistant.listeningIn', 'Listening')} (<Bdi dir="auto">{getLocalizedLanguageDisplay(speechLang, selectedLanguage)}</Bdi>)
                </span>
                <Bdi dir="ltr" className="font-mono text-[11px] tabular-nums">
                  {Math.floor(listeningSeconds / 60)}:
                  {String(listeningSeconds % 60).padStart(2, '0')}
                </Bdi>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] truncate" dir="auto">
                {interimTranscript
                  ? `"${interimTranscript}"`
                  : t('voice.speakNow', 'Speak clearly in your chosen language...')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                autoSendAfterVoiceRef.current = true;
                toggleListening();
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer keep-emerald"
            >
              {t('assistant.stopAndSend', 'Stop & Send')}
            </button>
            <button
              type="button"
              onClick={() => {
                autoSendAfterVoiceRef.current = false;
                toggleListening();
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-semibold cursor-pointer"
            >
              {t('assistant.stopAndEdit', 'Stop & Edit')}
            </button>
            <button
              type="button"
              onClick={() => {
                autoSendAfterVoiceRef.current = false;
                stopListeningSession(true);
              }}
              className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] text-[11px] font-medium cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Upload Progress Bar */}
      {uploadProgress !== null && (
        <div className="px-3 py-1.5 bg-[var(--surface-secondary)] border-b border-[var(--border)] space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
            <span>{t('media.readingFile', 'Preparing file...')}</span>
            <Bdi dir="ltr">{uploadProgress}%</Bdi>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Active Persistent Reference Images Bar */}
      {referenceImages.length > 0 && (
        <div className="px-3 py-2 bg-emerald-500/8 border-b border-emerald-500/20 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t('assistant.activeReferenceImages', 'Active Reference Images ({count}/4)', {
                  count: referenceImages.length,
                })}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setReferenceImages([])}
              className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-rose-600 cursor-pointer"
            >
              {t('common.clear', 'Clear')}
            </button>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            {referenceImages.map((refImg) => (
              <div
                key={refImg.id}
                className="relative flex items-center gap-2 p-1.5 pe-14 rounded-xl bg-[var(--surface)] border border-emerald-500/30 shrink-0"
              >
                <button
                  type="button"
                  onClick={() =>
                    setLightboxImage({
                      url: (refImg.dataBase64 || refImg.previewUrl) as string,
                      name: refImg.name,
                    })
                  }
                  className="cursor-pointer rounded-lg overflow-hidden border border-[var(--border)] shrink-0"
                  title={t('media.previewImage', 'Preview image')}
                >
                  <img
                    src={refImg.previewUrl || refImg.dataBase64}
                    alt={refImg.name}
                    className="w-8 h-8 object-cover"
                  />
                </button>
                <div className="max-w-[110px]">
                  <p className="text-[11px] font-semibold text-[var(--text-primary)] truncate" dir="ltr">
                    {refImg.name}
                  </p>
                  <p className="text-[10px] text-[var(--text-secondary)]">
                    <Bdi dir="ltr">{formatFileSize(refImg.size)}</Bdi>
                  </p>
                </div>
                <div className="absolute top-1 end-1 flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => triggerReplaceImage('reference', refImg.id)}
                    className="p-1 rounded-md hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    title={t('assistant.replaceImage', 'Replace image')}
                    aria-label={t('assistant.replaceImage', 'Replace image')}
                  >
                    <RefreshCw className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeReferenceImage(refImg.id)}
                    className="p-1 rounded-md hover:bg-rose-600 hover:text-white text-[var(--text-secondary)] cursor-pointer"
                    title={t('assistant.removeAttachment', 'Remove reference image')}
                    aria-label={t('assistant.removeAttachment', 'Remove reference image')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Current Turn Attachment Preview Tray */}
      {attachments.length > 0 && (
        <div className="px-3 py-2 bg-[var(--surface-secondary)] border-b border-[var(--border)] flex items-center gap-2 overflow-x-auto">
          {attachments.map((att) => (
            <div
              key={att.id}
              className={`relative flex items-center gap-2 p-1.5 ${
                att.type === 'image' ? 'pe-20' : 'pe-7'
              } rounded-xl bg-[var(--surface)] border border-[var(--border)] shrink-0`}
            >
              {att.type === 'image' && (att.previewUrl || att.dataBase64) ? (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxImage({
                      url: (att.dataBase64 || att.previewUrl) as string,
                      name: att.name,
                    })
                  }
                  className="cursor-pointer rounded-lg overflow-hidden border border-[var(--border)] shrink-0"
                  title={t('media.previewImage', 'Preview image')}
                >
                  <img
                    src={att.previewUrl || att.dataBase64}
                    alt={att.name}
                    className="w-8 h-8 object-cover"
                  />
                </button>
              ) : (
                <div className="w-8 h-8 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent-text)] flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
              )}
              <div className="max-w-[120px]">
                <p className="text-[11px] font-semibold text-[var(--text-primary)] truncate" dir="ltr">
                  {att.name}
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  <Bdi dir="ltr">{formatFileSize(att.size)}</Bdi>
                </p>
              </div>
              <div className="absolute top-1 end-1 flex items-center gap-0.5">
                {att.type === 'image' && (
                  <>
                    <button
                      type="button"
                      onClick={() => pinAttachmentAsReference(att)}
                      className="p-1 rounded-md hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                      title={t('assistant.keepAsReference', 'Keep as Reference Image')}
                      aria-label={t('assistant.keepAsReference', 'Keep as Reference Image')}
                    >
                      <Layers className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerReplaceImage('attachment', att.id)}
                      className="p-1 rounded-md hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      title={t('assistant.replaceImage', 'Replace image')}
                      aria-label={t('assistant.replaceImage', 'Replace image')}
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => removeAttachment(att.id)}
                  className="p-1 rounded-md hover:bg-rose-600 hover:text-white text-[var(--text-secondary)] cursor-pointer"
                  aria-label={t('assistant.removeAttachment', 'Remove attachment')}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Compact Auto-Expanding Composer Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSendMessage();
        }}
        className="px-3 py-2 space-y-1.5"
      >
        <textarea
          ref={textareaRef}
          dir="auto"
          rows={1}
          value={
            isListening && interimTranscript
              ? `${input}${input ? ' ' : ''}${interimTranscript}`
              : input
          }
          onChange={(e) => {
            setInput(e.target.value);
            if (interimTranscript) setInterimTranscript('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              handleSendMessage();
            }
          }}
          placeholder={t('assistant.placeholder', 'Ask anything in Urdu, English, or regional languages...')}
          className="keep-custom w-full min-h-[38px] max-h-[150px] bg-transparent border-0 px-1 py-1 text-sm text-[var(--text-primary)] placeholder-[var(--input-placeholder)] focus:outline-none focus:ring-0 resize-none leading-snug text-start"
        />

        {/* Compact Single-Row Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isBusy}
              title={t('assistant.uploadFile', 'Attach Document (PDF, TXT, CSV, MD)')}
              aria-label={t('assistant.uploadFile', 'Attach document')}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer disabled:opacity-40"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={isBusy}
              title={t('assistant.uploadImage', 'Upload Image (JPG, PNG, WebP)')}
              aria-label={t('assistant.uploadImage', 'Upload image')}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer disabled:opacity-40"
            >
              <ImageIcon className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => refImageInputRef.current?.click()}
              disabled={isBusy || referenceImages.length >= 4}
              title={t('assistant.addReferenceImage', 'Add Persistent Reference Image')}
              aria-label={t('assistant.addReferenceImage', 'Add Reference Image')}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40 ${
                referenceImages.length > 0
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('assistant.referenceBtn', 'Reference')}</span>
              {referenceImages.length > 0 && <span className="font-mono">{referenceImages.length}</span>}
            </button>

            <button
              type="button"
              onClick={toggleListening}
              disabled={isBusy || isTranscribingAudio}
              title={isListening ? t('voice.stopSpeaking', 'Stop Microphone') : t('assistant.listenControl', 'Voice Input')}
              aria-label={isListening ? t('voice.stopSpeaking', 'Stop Microphone') : t('assistant.listenControl', 'Voice Input')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
                isListening
                  ? 'bg-rose-600 text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <select
              value={speechLang}
              onChange={(e) => {
                const next = e.target.value as LanguageCode;
                setSpeechLang(next);
                onSelectLanguage?.(next);
              }}
              aria-label={t('assistant.speechInputLabel', 'Language selector')}
              title={activeSpeechOption.supportNote}
              className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer max-w-[130px] truncate"
            >
              {SPEECH_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {getLocalizedLanguageDisplay(opt.code, selectedLanguage)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setAutoReadAloud((prev) => !prev)}
              className={`p-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                autoReadAloud
                  ? 'bg-[var(--accent-subtle)] border-[var(--accent-border)] text-[var(--accent-text)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
              }`}
              title={t('voiceSettings.autoPlayLabel', 'Automatically read new AI responses aloud')}
              aria-label={t('voiceSettings.autoPlayLabel', 'Automatically read new AI responses aloud')}
            >
              {autoReadAloud ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((prev) => !prev)}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
              title={isFullscreen ? t('assistant.exitFullScreen', 'Exit Full-Screen') : t('assistant.fullScreen', 'Full-Screen Chat')}
              aria-label={isFullscreen ? t('assistant.exitFullScreen', 'Exit Full-Screen') : t('assistant.fullScreen', 'Full-Screen Chat')}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            {isBusy ? (
              <button
                type="button"
                onClick={abortOngoingOperations}
                className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                title={t('assistant.stopGeneration', 'Stop Generating Response')}
              >
                <Square className="w-3 h-3 fill-current" />
                <span>{t('voice.stopBtn', 'Stop')}</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={
                  (!input.trim() && attachments.length === 0 && referenceImages.length === 0) ||
                  isTranscribingAudio
                }
                aria-label={t('common.send', 'Send Message')}
                title={t('common.send', 'Send Message')}
                className="h-8 w-8 rounded-lg bg-[var(--button-primary-bg)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--button-primary-text)] inline-flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );

  return (
    <div
      className={`relative flex flex-col w-full h-full min-h-0 bg-[var(--background)] transition-colors overflow-hidden ${
        isFullscreen ? 'fixed inset-0 z-50 h-dvh' : ''
      }`}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <WorkspaceAnimatedBackground />

      {/* Hidden File Inputs for Images, Reference Images, Image Replacement & Documents */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        onChange={handleImageUpload}
        className="hidden"
        aria-label={t('assistant.uploadImage', 'Upload image attachment')}
      />
      <input
        ref={refImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        onChange={handleReferenceImageUpload}
        className="hidden"
        aria-label={t('assistant.addReferenceImage', 'Upload reference image')}
      />
      <input
        ref={replaceImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleReplaceImageUpload}
        className="hidden"
        aria-label={t('assistant.replaceImage', 'Replace image')}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.md,.csv,.json,application/pdf,text/plain,text/csv,image/*"
        multiple
        onChange={handleFileUpload}
        className="hidden"
        aria-label={t('assistant.uploadFile', 'Upload document attachment')}
      />

      {/* Voice Notice Banner */}
      {(voiceNotice || voiceStatusNote) && (
        <div className="relative z-10 px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/25 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>{voiceStatusNote || voiceNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setVoiceStatusNote(null);
              clearVoiceNotice();
            }}
            className="p-1 rounded hover:bg-amber-500/20 cursor-pointer"
            aria-label={t('common.close', 'Dismiss notice')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Conversation Canvas (Welcome Hero or Message Stream) */}
      {!hasUserMessages && !isLoading ? (
        <div className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col items-center justify-center min-h-0">
          <div className="w-full max-w-3xl mx-auto flex flex-col items-center text-center space-y-4">
            <PakLingoLogo
              size="lg"
              showTagline={true}
              taglineText={t('brand.tagline', "AI for Pakistan's Languages")}
            />

            <div className="space-y-1 max-w-xl">
              <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight text-balance">
                {t('welcome.title', 'Your AI. Your Language. Your World.')}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                {t('welcome.subtitle', 'Explore knowledge, analyze documents & reference images, and converse in any Pakistani language.')}
              </p>
            </div>

            {error && (
              <div className="w-full p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-3 text-start">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label={t('common.close', 'Dismiss error')}
                  className="p-1 rounded hover:bg-rose-500/20 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {isTranscribingAudio && (
              <div className="w-full p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-primary)] flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-[var(--accent-text)]" />
                <span>{t('assistant.transcribing', 'Transcribing your audio...')}</span>
              </div>
            )}

            {/* Compact 2x2 Starter Cards */}
            <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-start">
              {starterCards.map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={card.action}
                  className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 hover:bg-[var(--surface-hover)] hover:border-[var(--accent-border)] transition-colors cursor-pointer text-start space-y-0.5"
                >
                  <div className="text-xs font-semibold text-[var(--text-primary)]">{card.title}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] line-clamp-1">{card.subtitle}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex-1 overflow-y-auto custom-scrollbar px-3 sm:px-6 py-4 min-h-0">
          <div className="max-w-3xl mx-auto w-full space-y-5">
            {messages
              .filter((m) => m.id !== 'welcome' && !m.id.startsWith('welcome_'))
              .map((m, idx, visibleMessages) => {
                  const isUser = m.sender === 'user';
                  const msgSourceId = `chat-msg-${m.id}`;
                  const isThisMessageActive =
                    (speakingMessageId === m.id || activeSourceId === msgSourceId) &&
                    (isSpeaking || isPaused || isLoadingAudio);
                  const isThisMessageRegenerating = regeneratingId === m.id;
                  const isThisMessageResending = resendingId === m.id;
                  const canRegenerate = !isUser && idx > 0;
                  const msgIsRTL = isMessageContentRTL(m.text, selectedLanguage);
                  const detectedMsgLang = detectSpeechLanguage(m.text, selectedLanguage);
                  const detectedLangLabel = getLocalizedLanguageDisplay(
                    detectedMsgLang as LanguageCode,
                    selectedLanguage
                  );
                  const feedback = feedbackByMsgId[m.id] || null;
                  const isSavedToLib = Boolean(savedToLibraryIds[m.id]);

                  if (isUser) {
                    return (
                      <div key={m.id} className="flex justify-end">
                        <div className="max-w-[85%] sm:max-w-[78%] space-y-1.5">
                          <div className="rounded-2xl rounded-te-sm px-4 py-3 bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] text-sm shadow-2xs">
                            {m.attachments && m.attachments.length > 0 && (
                              <div className="mb-2.5 flex flex-wrap gap-2">
                                {m.attachments.map((att) =>
                                  att.type === 'image' && (att.previewUrl || att.dataBase64) ? (
                                    <div
                                      key={att.id}
                                      className="relative group rounded-xl overflow-hidden border border-white/20 bg-black/10 max-w-[200px]"
                                    >
                                      <img
                                        src={att.previewUrl || att.dataBase64}
                                        alt={att.name}
                                        className="max-h-40 w-auto object-cover cursor-pointer"
                                        onClick={() =>
                                          setLightboxImage({
                                            url: (att.previewUrl || att.dataBase64) as string,
                                            name: att.name,
                                          })
                                        }
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightboxImage({
                                            url: (att.previewUrl || att.dataBase64) as string,
                                            name: att.name,
                                          })
                                        }
                                        className="absolute bottom-1.5 end-1.5 p-1 rounded bg-black/70 text-white opacity-0 group-hover:opacity-100 cursor-pointer"
                                        aria-label="Preview image"
                                      >
                                        <Eye className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ) : (
                                    <div
                                      key={att.id}
                                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-black/15 text-xs"
                                    >
                                      <FileText className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate max-w-[160px] font-medium">
                                        {att.name}
                                      </span>
                                    </div>
                                  )
                                )}
                              </div>
                            )}

                            <div dir={msgIsRTL ? 'rtl' : 'ltr'}>
                              {editingMsgId === m.id ? (
                                <div className="space-y-2">
                                  <textarea
                                    dir="auto"
                                    value={editingText}
                                    onChange={(e) => setEditingText(e.target.value)}
                                    rows={2}
                                    className="keep-custom w-full rounded-lg bg-black/20 border border-white/25 px-3 py-2 text-xs text-[var(--button-primary-text)] focus:outline-none resize-none text-start"
                                  />
                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMsgId(null);
                                        setEditingText('');
                                      }}
                                      className="px-2.5 py-1 rounded bg-black/15 text-xs font-medium cursor-pointer"
                                    >
                                      {t('common.cancel', 'Cancel')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleEditAndResend(m.id)}
                                      disabled={!editingText.trim() || isBusy}
                                      className="px-3 py-1 rounded bg-white text-neutral-900 text-xs font-semibold cursor-pointer disabled:opacity-40"
                                    >
                                      {t('common.send', 'Save & Send')}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <p className="whitespace-pre-wrap break-words leading-relaxed text-start bidi-auto">
                                  {m.text}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 text-[11px] text-[var(--text-secondary)] px-1">
                            <Bdi dir="ltr">{m.timestamp}</Bdi>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsgId(m.id);
                                setEditingText(m.text);
                              }}
                              disabled={isBusy}
                              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>{t('common.edit', 'Edit')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResendUserMessage(m)}
                              disabled={isBusy}
                              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
                            >
                              <CornerUpRight
                                className={`w-3 h-3 rtl:rotate-180 ${isThisMessageResending ? 'animate-bounce' : ''}`}
                              />
                              <span>{t('assistant.resend', 'Resend')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(m.text, m.id)}
                              aria-label={t('common.copy', 'Copy')}
                              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {copiedId === m.id ? (
                                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 keep-emerald" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={m.id} className="flex items-start gap-3 sm:gap-4">
                      <PakLingoMark size="sm" className="mt-0.5 shrink-0" />

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {t('brand.name', 'PakLingo AI')}
                          </span>
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            <Bdi dir="auto">{detectedLangLabel}</Bdi> • <Bdi dir="ltr">{m.timestamp}</Bdi>
                          </span>
                          {isThisMessageActive && (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 keep-emerald">
                              {isLoadingAudio
                                ? t('assistant.preparingVoice', 'Preparing voice...')
                                : isPaused
                                ? t('assistant.pausedLabel', 'Paused')
                                : t('assistant.speakingLabel', 'Speaking')}
                            </span>
                          )}
                        </div>

                        <div
                          dir={msgIsRTL ? 'rtl' : 'ltr'}
                          className={`${
                            msgIsRTL ? 'leading-[1.95]' : 'leading-relaxed'
                          } text-start text-sm text-[var(--text-primary)] break-words overflow-hidden`}
                        >
                          <FormattedMarkdown content={m.text} isRTL={msgIsRTL} />

                          {visibleVisuals[m.id] && (
                            <div className="mt-4 pt-3 border-t border-[var(--border)] space-y-4">
                              <SmartVisualCard
                                title={m.text.slice(0, 45).replace(/[#*`_]/g, '').trim()}
                                prompt={
                                  visibleMessages[idx - 1]?.sender === 'user'
                                    ? visibleMessages[idx - 1].text
                                    : m.text.slice(0, 180).replace(/[#*`_]/g, '').trim()
                                }
                                category="general"
                                language={selectedLanguage}
                                initialAspectRatio="4:3"
                                autoGenerate={true}
                              />
                              <EducationalYouTubeSection
                                topic={
                                  visibleMessages[idx - 1]?.sender === 'user'
                                    ? visibleMessages[idx - 1].text
                                        .slice(0, 60)
                                        .replace(/[?.,!]/g, '')
                                        .trim()
                                    : m.text.slice(0, 60).replace(/[?.,!]/g, '').trim()
                                }
                              />
                            </div>
                          )}
                        </div>

                        {/* AI Response Actions + Unified Voice Audio Player */}
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                            <button
                              type="button"
                              onClick={() => handleCopy(m.text, m.id)}
                              className="px-2 py-1 rounded-md hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors cursor-pointer"
                              title={t('assistant.copyResponse', 'Copy response')}
                            >
                              {copiedId === m.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 keep-emerald" />
                                  <span>{t('common.copied', 'Copied')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>{t('common.copy', 'Copy')}</span>
                                </>
                              )}
                            </button>

                            {canRegenerate && (
                              <button
                                type="button"
                                onClick={() => handleRegenerateResponse(m.id)}
                                disabled={isBusy}
                                className="px-2 py-1 rounded-md hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
                                title={t('assistant.regenerate', 'Regenerate response')}
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${
                                    isThisMessageRegenerating ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>
                                  {isThisMessageRegenerating
                                    ? t('assistant.regenerating', 'Regenerating...')
                                    : t('assistant.regenerate', 'Regenerate')}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                setFeedbackByMsgId((prev) => ({
                                  ...prev,
                                  [m.id]: prev[m.id] === 'up' ? null : 'up',
                                }))
                              }
                              className={`p-1.5 rounded-md hover:bg-[var(--surface-hover)] transition-colors cursor-pointer ${
                                feedback === 'up'
                                  ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 keep-emerald'
                                  : 'hover:text-[var(--text-primary)]'
                              }`}
                              title={t('assistant.helpful', 'Helpful')}
                              aria-label={t('assistant.helpful', 'Mark response helpful')}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setFeedbackByMsgId((prev) => ({
                                  ...prev,
                                  [m.id]: prev[m.id] === 'down' ? null : 'down',
                                }))
                              }
                              className={`p-1.5 rounded-md hover:bg-[var(--surface-hover)] transition-colors cursor-pointer ${
                                feedback === 'down'
                                  ? 'text-rose-700 dark:text-rose-400 bg-rose-500/10'
                                  : 'hover:text-[var(--text-primary)]'
                              }`}
                              title={t('assistant.notHelpful', 'Not helpful')}
                              aria-label={t('assistant.notHelpful', 'Mark response not helpful')}
                            >
                              <ThumbsDown className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSaveResponseToLibrary(m, idx)}
                              disabled={isSavedToLib}
                              className="px-2 py-1 rounded-md hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-65"
                              title={isSavedToLib ? t('assistant.saved', 'Saved to Library') : t('assistant.saveToLibrary', 'Save to Library')}
                            >
                              {isSavedToLib ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 keep-emerald" />
                                  <span>{t('assistant.saved', 'Saved')}</span>
                                </>
                              ) : (
                                <>
                                  <BookmarkPlus className="w-3.5 h-3.5" />
                                  <span>{t('assistant.saveToLibrary', 'Save')}</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setVisibleVisuals((prev) => ({
                                  ...prev,
                                  [m.id]: !prev[m.id],
                                }))
                              }
                              className={`px-2 py-1 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer ${
                                visibleVisuals[m.id]
                                  ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
                                  : 'hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>
                                {visibleVisuals[m.id]
                                  ? t('common.close', 'Hide Visual')
                                  : t('visual.diagramTitle', 'Visual')}
                              </span>
                            </button>

                            <AudioControlBar
                              text={m.text}
                              language={selectedLanguage}
                              compact={true}
                              sourceId={msgSourceId}
                              alwaysShowPlayer={
                                speakingMessageId === m.id || activeSourceId === msgSourceId
                              }
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

              {isLoading && !regeneratingId && (
                <div className="flex items-start gap-3 sm:gap-4">
                  <PakLingoMark size="sm" className="mt-0.5 shrink-0" />
                  <div className="px-3.5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-primary)] flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent-text)]" />
                    <span>
                      {t('common.generating', 'Generating...')}
                    </span>
                  </div>
                </div>
              )}

              {isTranscribingAudio && (
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <Mic className="w-4 h-4 animate-pulse" />
                  </div>
                  <div className="px-3.5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-primary)] flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-rose-600" />
                    <span>
                      {t('assistant.transcribing', 'Transcribing speech...')}
                    </span>
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    className="p-1 rounded hover:bg-rose-500/20 cursor-pointer"
                    aria-label={t('common.close', 'Dismiss error')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>
      )}

      {/* Fixed-Bottom Wide & Compact Composer (Always Accessible on Desktop, Tablet & Mobile) */}
      <div className="relative z-10 shrink-0 border-t border-[var(--border)] bg-[var(--background)]/95 backdrop-blur-sm px-3 sm:px-6 py-2.5">
        {renderComposerCard()}
      </div>

      {/* Lightbox Modal for Viewing Uploaded Images */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-3xl max-h-[85vh] bg-[var(--surface)] p-3 rounded-xl border border-[var(--border)] shadow-2xl flex flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2">
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {lightboxImage.name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1 rounded-lg hover:bg-[var(--surface-secondary)] text-[var(--text-secondary)] cursor-pointer"
                aria-label="Close image preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              className="max-h-[75vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
};
