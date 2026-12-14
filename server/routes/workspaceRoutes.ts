import { Router, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { AuthenticatedRequest, requireAuth, requireRole } from '../firebaseAuth.js';
import { ALLOWED_DOCUMENT_MIMES, validateBase64Payload } from '../utils/fileValidation.js';

export interface WorkspaceNote {
  id: string;
  userId: string;
  title: string;
  content: string;
  subject: string;
  language: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceStudyPlan {
  id: string;
  userId: string;
  title: string;
  subject: string;
  grade: string;
  targetDate?: string;
  tasks: Array<{ id: string; text: string; done: boolean }>;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceQuizResult {
  id: string;
  userId: string;
  subject: string;
  topic: string;
  grade: string;
  score: number;
  totalQuestions: number;
  language: string;
  createdAt: string;
}

export interface WorkspaceConversationSummary {
  id: string;
  userId: string;
  module: string;
  title: string;
  subtitle?: string;
  query?: string;
  resultText?: string;
  language: string;
  messages?: Array<any>;
  createdAt: string;
  updatedAt: string;
}

export interface FacultyResource {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  toolType: string;
  subject: string;
  grade: string;
  language: string;
  content: string;
  createdAt: string;
}

export interface WorkspaceImageItem {
  id: string;
  userId: string;
  title: string;
  prompt: string;
  imageUrl: string;
  sourceUrl?: string;
  sourceName?: string;
  category?: string;
  aspectRatio?: string;
  createdAt: string;
}

export type LibraryItemType =
  | 'document'
  | 'pdf'
  | 'image'
  | 'ai-response'
  | 'note'
  | 'learning-material';

export interface WorkspaceLibraryItem {
  id: string;
  userId: string;
  title: string;
  itemType: LibraryItemType;
  mimeType?: string;
  size?: number;
  content?: string;
  dataUrl?: string;
  subject?: string;
  language?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceUserSettings {
  userId: string;
  preferredLanguage?: string;
  accessibility?: Record<string, any>;
  voiceSettings?: Record<string, any>;
  updatedAt: string;
}

export interface WorkspaceLearningProgress {
  id: string;
  userId: string;
  topicId: string;
  subject: string;
  grade?: string;
  status: 'not_started' | 'in_progress' | 'completed';
  progressPercent: number;
  lastScore?: number;
  updatedAt: string;
}

interface WorkspaceState {
  notes: WorkspaceNote[];
  studyPlans: WorkspaceStudyPlan[];
  quizResults: WorkspaceQuizResult[];
  conversations: WorkspaceConversationSummary[];
  facultyResources: FacultyResource[];
  images: WorkspaceImageItem[];
  libraryItems: WorkspaceLibraryItem[];
  userSettings: Record<string, WorkspaceUserSettings>;
  learningProgress: WorkspaceLearningProgress[];
}

const DATA_DIR = path.join(process.cwd(), 'data');
const WORKSPACE_FILE = path.join(DATA_DIR, 'workspace-store.json');

if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    // ignore
  }
}

let state: WorkspaceState = {
  notes: [],
  studyPlans: [],
  quizResults: [],
  conversations: [],
  facultyResources: [],
  images: [],
  libraryItems: [],
  userSettings: {},
  learningProgress: [],
};

function loadWorkspace() {
  try {
    if (fs.existsSync(WORKSPACE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WORKSPACE_FILE, 'utf-8'));
      state = {
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        studyPlans: Array.isArray(parsed.studyPlans) ? parsed.studyPlans : [],
        quizResults: Array.isArray(parsed.quizResults) ? parsed.quizResults : [],
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        facultyResources: Array.isArray(parsed.facultyResources) ? parsed.facultyResources : [],
        images: Array.isArray(parsed.images) ? parsed.images : [],
        libraryItems: Array.isArray(parsed.libraryItems) ? parsed.libraryItems : [],
        userSettings: parsed.userSettings && typeof parsed.userSettings === 'object' ? parsed.userSettings : {},
        learningProgress: Array.isArray(parsed.learningProgress) ? parsed.learningProgress : [],
      };
    }
  } catch (err) {
    console.error('Failed to load workspace-store.json:', err);
  }
}

let workspaceSaveTimer: NodeJS.Timeout | null = null;
let workspaceWriting = false;
let workspacePendingRewrite = false;

async function writeWorkspaceAsync() {
  if (workspaceWriting) {
    workspacePendingRewrite = true;
    return;
  }
  workspaceWriting = true;
  try {
    await fs.promises.writeFile(WORKSPACE_FILE, JSON.stringify(state), 'utf-8');
  } catch (err) {
    console.error('Failed to persist workspace-store.json:', err);
  } finally {
    workspaceWriting = false;
    if (workspacePendingRewrite) {
      workspacePendingRewrite = false;
      void writeWorkspaceAsync();
    }
  }
}

function flushWorkspaceSync() {
  if (workspaceSaveTimer) {
    clearTimeout(workspaceSaveTimer);
    workspaceSaveTimer = null;
    try {
      fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(state), 'utf-8');
    } catch (err) {
      console.error('Failed to flush workspace-store.json:', err);
    }
  }
}

process.once('beforeExit', flushWorkspaceSync);
process.once('SIGINT', flushWorkspaceSync);
process.once('SIGTERM', flushWorkspaceSync);

function saveWorkspace() {
  if (workspaceSaveTimer) {
    clearTimeout(workspaceSaveTimer);
  }
  workspaceSaveTimer = setTimeout(() => {
    workspaceSaveTimer = null;
    void writeWorkspaceAsync();
  }, 400);
}

loadWorkspace();

export const workspaceRouter = Router();

// Get current user's workspace state
workspaceRouter.get('/api/workspace/state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const uid = user.id;

  return res.json({
    notes: state.notes.filter((n) => n.userId === uid),
    studyPlans: state.studyPlans.filter((p) => p.userId === uid),
    quizResults: state.quizResults.filter((q) => q.userId === uid),
    conversations: state.conversations.filter((c) => c.userId === uid),
    images: state.images.filter((img) => img.userId === uid),
    libraryItems: state.libraryItems.filter((item) => item.userId === uid),
    userSettings: state.userSettings[uid] || null,
    learningProgress: state.learningProgress.filter((lp) => lp.userId === uid),
    facultyResources:
      user.role === 'faculty' || user.role === 'admin'
        ? state.facultyResources.filter((r) => r.authorId === uid || user.role === 'admin')
        : undefined,
  });
});

// User Settings Persistence
workspaceRouter.get('/api/workspace/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  return res.json({ settings: state.userSettings[uid] || null });
});

workspaceRouter.post('/api/workspace/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { preferredLanguage, accessibility, voiceSettings } = req.body || {};
  const existing = state.userSettings[uid] || { userId: uid, updatedAt: new Date().toISOString() };
  const next: WorkspaceUserSettings = {
    ...existing,
    userId: uid,
    preferredLanguage:
      typeof preferredLanguage === 'string' && preferredLanguage.trim()
        ? preferredLanguage.trim().slice(0, 20)
        : existing.preferredLanguage,
    accessibility:
      accessibility && typeof accessibility === 'object' ? accessibility : existing.accessibility,
    voiceSettings:
      voiceSettings && typeof voiceSettings === 'object' ? voiceSettings : existing.voiceSettings,
    updatedAt: new Date().toISOString(),
  };
  state.userSettings[uid] = next;
  saveWorkspace();
  return res.json({ success: true, settings: next });
});

// Learning Progress Persistence
workspaceRouter.get('/api/workspace/learning-progress', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  return res.json({ items: state.learningProgress.filter((lp) => lp.userId === uid) });
});

workspaceRouter.post('/api/workspace/learning-progress', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { topicId, subject = 'General', grade = 'Matric', status = 'in_progress', progressPercent = 0, lastScore } = req.body || {};
  if (!topicId || typeof topicId !== 'string' || !topicId.trim()) {
    return res.status(400).json({ error: 'topicId is required.' });
  }
  const cleanTopicId = topicId.trim().slice(0, 120);
  const now = new Date().toISOString();
  const allowedStatuses = new Set(['not_started', 'in_progress', 'completed']);
  const safeStatus = allowedStatuses.has(status) ? status : 'in_progress';
  const safePct = Math.max(0, Math.min(100, Number(progressPercent) || 0));

  const existingIdx = state.learningProgress.findIndex((lp) => lp.userId === uid && lp.topicId === cleanTopicId);
  const item: WorkspaceLearningProgress = {
    id: existingIdx >= 0 ? state.learningProgress[existingIdx].id : `lp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    userId: uid,
    topicId: cleanTopicId,
    subject: String(subject || 'General').slice(0, 80),
    grade: typeof grade === 'string' ? grade.slice(0, 60) : undefined,
    status: safeStatus as 'not_started' | 'in_progress' | 'completed',
    progressPercent: safePct,
    lastScore: typeof lastScore === 'number' ? lastScore : undefined,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    state.learningProgress[existingIdx] = item;
  } else {
    state.learningProgress.unshift(item);
  }
  state.learningProgress = state.learningProgress.slice(0, 500);
  saveWorkspace();
  return res.json({ success: true, item });
});

// Notes CRUD
workspaceRouter.post('/api/workspace/notes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id, title, content, subject = 'General', language = 'ur' } = req.body || {};

  if (!title || typeof title !== 'string' || !content || typeof content !== 'string') {
    return res.status(400).json({ error: 'Note title and content are required.' });
  }

  const now = new Date().toISOString();
  const noteId = typeof id === 'string' && id.trim() ? id.trim() : `note_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const existingIdx = state.notes.findIndex((n) => n.id === noteId && n.userId === uid);

  const note: WorkspaceNote = {
    id: noteId,
    userId: uid,
    title: title.trim().slice(0, 200),
    content: content.trim().slice(0, 20000),
    subject: String(subject).slice(0, 80),
    language: String(language).slice(0, 20),
    createdAt: existingIdx >= 0 ? state.notes[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.notes[existingIdx] = note;
  } else {
    state.notes.unshift(note);
  }
  saveWorkspace();
  return res.json({ success: true, note });
});

workspaceRouter.delete('/api/workspace/notes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id } = req.params;
  const before = state.notes.length;
  state.notes = state.notes.filter((n) => !(n.id === id && n.userId === uid));
  if (state.notes.length === before) {
    return res.status(404).json({ error: 'Note not found.' });
  }
  saveWorkspace();
  return res.json({ success: true });
});

// Study Plans CRUD
workspaceRouter.post('/api/workspace/study-plans', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id, title, subject = 'General', grade = 'Matric', targetDate, tasks = [] } = req.body || {};
  if (!title || typeof title !== 'string') {
    return res.status(400).json({ error: 'Study plan title is required.' });
  }

  const now = new Date().toISOString();
  const planId = typeof id === 'string' && id.trim() ? id.trim() : `plan_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const existingIdx = state.studyPlans.findIndex((p) => p.id === planId && p.userId === uid);

  const cleanTasks = Array.isArray(tasks)
    ? tasks.slice(0, 50).map((t: any, idx: number) => ({
        id: typeof t.id === 'string' ? t.id : `task_${idx}_${Date.now()}`,
        text: String(t.text || '').slice(0, 300),
        done: Boolean(t.done),
      }))
    : [];

  const plan: WorkspaceStudyPlan = {
    id: planId,
    userId: uid,
    title: title.trim().slice(0, 200),
    subject: String(subject).slice(0, 80),
    grade: String(grade).slice(0, 80),
    targetDate: typeof targetDate === 'string' ? targetDate.slice(0, 40) : undefined,
    tasks: cleanTasks,
    createdAt: existingIdx >= 0 ? state.studyPlans[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.studyPlans[existingIdx] = plan;
  } else {
    state.studyPlans.unshift(plan);
  }
  saveWorkspace();
  return res.json({ success: true, plan });
});

workspaceRouter.delete('/api/workspace/study-plans/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id } = req.params;
  const before = state.studyPlans.length;
  state.studyPlans = state.studyPlans.filter((p) => !(p.id === id && p.userId === uid));
  if (state.studyPlans.length === before) {
    return res.status(404).json({ error: 'Study plan not found.' });
  }
  saveWorkspace();
  return res.json({ success: true });
});

// Quiz Results
workspaceRouter.post('/api/workspace/quiz-results', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { subject = 'General Science', topic = 'Quiz', grade = 'Matric', score, totalQuestions, language = 'ur' } = req.body || {};

  if (typeof score !== 'number' || typeof totalQuestions !== 'number' || totalQuestions <= 0) {
    return res.status(400).json({ error: 'Valid score and totalQuestions are required.' });
  }

  const record: WorkspaceQuizResult = {
    id: `quiz_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    userId: uid,
    subject: String(subject).slice(0, 80),
    topic: String(topic).slice(0, 150),
    grade: String(grade).slice(0, 80),
    score: Math.max(0, Math.min(score, totalQuestions)),
    totalQuestions,
    language: String(language).slice(0, 20),
    createdAt: new Date().toISOString(),
  };

  state.quizResults.unshift(record);
  state.quizResults = state.quizResults.slice(0, 200);
  saveWorkspace();
  return res.json({ success: true, result: record });
});

// Conversations / Feature History Sync
workspaceRouter.post('/api/workspace/conversations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id, module = 'chat', title, subtitle, query, resultText, language = 'ur', messages } = req.body || {};
  if (!title || typeof title !== 'string') {
    return res.status(400).json({ error: 'Title is required.' });
  }

  const now = new Date().toISOString();
  const convId = typeof id === 'string' && id.trim() ? id.trim() : `conv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const existingIdx = state.conversations.findIndex((c) => c.id === convId && c.userId === uid);

  const entry: WorkspaceConversationSummary = {
    id: convId,
    userId: uid,
    module: String(module).slice(0, 40),
    title: title.trim().slice(0, 300),
    subtitle: typeof subtitle === 'string' ? subtitle.slice(0, 500) : undefined,
    query: typeof query === 'string' ? query.slice(0, 2000) : undefined,
    resultText: typeof resultText === 'string' ? resultText.slice(0, 15000) : undefined,
    language: String(language).slice(0, 20),
    messages: Array.isArray(messages) ? messages.slice(-60) : undefined,
    createdAt: existingIdx >= 0 ? state.conversations[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.conversations[existingIdx] = entry;
  } else {
    state.conversations.unshift(entry);
  }
  saveWorkspace();
  return res.json({ success: true, conversation: entry });
});

workspaceRouter.patch('/api/workspace/conversations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id } = req.params;
  const { title } = req.body || {};
  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'A valid conversation title is required.' });
  }
  const idx = state.conversations.findIndex((c) => c.id === id && c.userId === uid);
  if (idx < 0) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  state.conversations[idx] = {
    ...state.conversations[idx],
    title: title.trim().slice(0, 150),
    updatedAt: new Date().toISOString(),
  };
  saveWorkspace();
  return res.json({ success: true, conversation: state.conversations[idx] });
});

workspaceRouter.delete('/api/workspace/conversations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id } = req.params;
  state.conversations = state.conversations.filter((c) => !(c.id === id && c.userId === uid));
  saveWorkspace();
  return res.json({ success: true });
});

// Workspace Images History CRUD
workspaceRouter.get('/api/workspace/images', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  return res.json({ images: state.images.filter((img) => img.userId === uid) });
});

workspaceRouter.post('/api/workspace/images', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { title, prompt, imageUrl, sourceUrl, sourceName, category, aspectRatio } = req.body || {};
  if (!imageUrl || typeof imageUrl !== 'string' || !prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'Prompt and valid image URL are required.' });
  }
  const cleanUrl = imageUrl.trim();
  if (
    !cleanUrl.startsWith('https://') &&
    !cleanUrl.startsWith('http://') &&
    !cleanUrl.startsWith('data:image/') &&
    !cleanUrl.startsWith('/api/image/assets/')
  ) {
    return res.status(400).json({ error: 'Invalid image URL scheme.' });
  }
  const item: WorkspaceImageItem = {
    id: `img_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    userId: uid,
    title: String(title || prompt).trim().slice(0, 180),
    prompt: prompt.trim().slice(0, 500),
    imageUrl: cleanUrl.slice(0, 2000),
    sourceUrl: typeof sourceUrl === 'string' ? sourceUrl.slice(0, 1000) : undefined,
    sourceName: typeof sourceName === 'string' ? sourceName.slice(0, 160) : undefined,
    category: typeof category === 'string' ? category.slice(0, 80) : 'general',
    aspectRatio: typeof aspectRatio === 'string' ? aspectRatio.slice(0, 20) : '4:3',
    createdAt: new Date().toISOString(),
  };
  state.images.unshift(item);
  state.images = state.images.slice(0, 300);
  saveWorkspace();
  return res.status(201).json({ success: true, image: item });
});

workspaceRouter.delete('/api/workspace/images/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id } = req.params;
  const before = state.images.length;
  state.images = state.images.filter((img) => !(img.id === id && img.userId === uid));
  if (state.images.length === before) {
    return res.status(404).json({ error: 'Image entry not found.' });
  }
  saveWorkspace();
  return res.json({ success: true });
});

// Workspace Library CRUD (Documents, PDFs, Images, Saved AI Responses, Learning Materials)
workspaceRouter.get('/api/workspace/library', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  return res.json({ items: state.libraryItems.filter((item) => item.userId === uid) });
});

workspaceRouter.post('/api/workspace/library', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const {
    id,
    title,
    itemType = 'document',
    mimeType,
    size,
    content,
    dataUrl,
    subject = 'General',
    language = 'ur',
  } = req.body || {};

  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Item title is required.' });
  }

  let validatedDataUrl: string | undefined;
  let resolvedMime = typeof mimeType === 'string' ? mimeType.slice(0, 100) : undefined;
  let resolvedSize = typeof size === 'number' ? size : undefined;

  if (dataUrl && typeof dataUrl === 'string') {
    const check = validateBase64Payload(dataUrl, resolvedMime || 'application/pdf', ALLOWED_DOCUMENT_MIMES);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    resolvedMime = check.mimeType;
    resolvedSize = check.byteLength;
    validatedDataUrl = `data:${check.mimeType};base64,${check.cleanBase64}`;
  }

  const allowedTypes: LibraryItemType[] = [
    'document',
    'pdf',
    'image',
    'ai-response',
    'note',
    'learning-material',
  ];
  const safeType: LibraryItemType = allowedTypes.includes(itemType) ? itemType : 'document';

  const now = new Date().toISOString();
  const itemId =
    typeof id === 'string' && id.trim()
      ? id.trim().slice(0, 80)
      : `lib_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const existingIdx = state.libraryItems.findIndex((x) => x.id === itemId && x.userId === uid);

  const item: WorkspaceLibraryItem = {
    id: itemId,
    userId: uid,
    title: title.trim().slice(0, 200),
    itemType: safeType,
    mimeType: resolvedMime,
    size: resolvedSize,
    content: typeof content === 'string' ? content.slice(0, 60000) : undefined,
    dataUrl: validatedDataUrl,
    subject: String(subject || 'General').slice(0, 80),
    language: String(language || 'ur').slice(0, 20),
    createdAt: existingIdx >= 0 ? state.libraryItems[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.libraryItems[existingIdx] = item;
  } else {
    state.libraryItems.unshift(item);
  }
  state.libraryItems = state.libraryItems.slice(0, 400);
  saveWorkspace();
  return res.status(201).json({ success: true, item });
});

workspaceRouter.patch('/api/workspace/library/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id } = req.params;
  const { title } = req.body || {};
  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'A valid title is required.' });
  }
  const idx = state.libraryItems.findIndex((item) => item.id === id && item.userId === uid);
  if (idx < 0) {
    return res.status(404).json({ error: 'Library item not found.' });
  }
  state.libraryItems[idx] = {
    ...state.libraryItems[idx],
    title: title.trim().slice(0, 200),
    updatedAt: new Date().toISOString(),
  };
  saveWorkspace();
  return res.json({ success: true, item: state.libraryItems[idx] });
});

workspaceRouter.delete('/api/workspace/library/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.user!.id;
  const { id } = req.params;
  const before = state.libraryItems.length;
  state.libraryItems = state.libraryItems.filter((item) => !(item.id === id && item.userId === uid));
  if (state.libraryItems.length === before) {
    return res.status(404).json({ error: 'Library item not found.' });
  }
  saveWorkspace();
  return res.json({ success: true });
});

// Faculty-Only Resources (RBAC Enforced)
workspaceRouter.get(
  '/api/workspace/faculty-resources',
  requireAuth,
  requireRole('faculty', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const resources = state.facultyResources.filter(
      (r) => r.authorId === user.id || user.role === 'admin'
    );
    return res.json({ resources });
  }
);

workspaceRouter.post(
  '/api/workspace/faculty-resources',
  requireAuth,
  requireRole('faculty', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const { title, toolType = 'lesson_plan', subject = 'General', grade = 'Matric', language = 'ur', content } = req.body || {};

    if (!title || !content) {
      return res.status(400).json({ error: 'Title and content are required.' });
    }

    const resource: FacultyResource = {
      id: `fac_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      authorId: user.id,
      authorName: user.name,
      title: String(title).slice(0, 200),
      toolType: String(toolType).slice(0, 60),
      subject: String(subject).slice(0, 80),
      grade: String(grade).slice(0, 80),
      language: String(language).slice(0, 20),
      content: String(content).slice(0, 30000),
      createdAt: new Date().toISOString(),
    };

    state.facultyResources.unshift(resource);
    saveWorkspace();
    return res.status(201).json({ success: true, resource });
  }
);

workspaceRouter.delete(
  '/api/workspace/faculty-resources/:id',
  requireAuth,
  requireRole('faculty', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const { id } = req.params;
    const before = state.facultyResources.length;
    state.facultyResources = state.facultyResources.filter(
      (r) => !(r.id === id && (r.authorId === user.id || user.role === 'admin'))
    );
    if (state.facultyResources.length === before) {
      return res.status(404).json({ error: 'Faculty resource not found.' });
    }
    saveWorkspace();
    return res.json({ success: true });
  }
);
