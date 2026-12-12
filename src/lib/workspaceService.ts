/**
 * Workspace & Persistence Service for PakLingo AI
 * Connects Student/Faculty Dashboards, Notes, Study Plans, Quiz Results, and History
 * to the Express persistence API (/api/workspace/*) with guest localStorage fallback.
 */

import { apiFetch, parseApiJsonOrThrow, parseJsonSafely } from './apiClient';

export interface WorkspaceNote {
  id: string;
  userId?: string;
  title: string;
  content: string;
  subject: string;
  language: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceStudyTask {
  id: string;
  text: string;
  done: boolean;
}

export interface WorkspaceStudyPlan {
  id: string;
  userId?: string;
  title: string;
  subject: string;
  grade: string;
  targetDate?: string;
  tasks: WorkspaceStudyTask[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceQuizResult {
  id: string;
  userId?: string;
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
  userId?: string;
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
  userId?: string;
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
  userId?: string;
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

export interface WorkspaceState {
  notes: WorkspaceNote[];
  studyPlans: WorkspaceStudyPlan[];
  quizResults: WorkspaceQuizResult[];
  conversations: WorkspaceConversationSummary[];
  images?: WorkspaceImageItem[];
  libraryItems?: WorkspaceLibraryItem[];
  facultyResources?: FacultyResource[];
}

const TOKEN_STORAGE_KEY = 'paklingo_auth_token';
const GUEST_WORKSPACE_PREFIX = 'paklingo_guest_workspace_v1_';

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getStoredAuthToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra || {}),
  };
}

function getGuestStorageKey(userId?: string): string {
  return `${GUEST_WORKSPACE_PREFIX}${userId || 'guest'}`;
}

function loadLocalWorkspace(userId?: string): WorkspaceState {
  if (typeof window === 'undefined') {
    return { notes: [], studyPlans: [], quizResults: [], conversations: [], images: [], libraryItems: [] };
  }
  try {
    const raw = localStorage.getItem(getGuestStorageKey(userId));
    if (!raw) return { notes: [], studyPlans: [], quizResults: [], conversations: [], images: [], libraryItems: [] };
    const parsed = JSON.parse(raw);
    return {
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      studyPlans: Array.isArray(parsed.studyPlans) ? parsed.studyPlans : [],
      quizResults: Array.isArray(parsed.quizResults) ? parsed.quizResults : [],
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      images: Array.isArray(parsed.images) ? parsed.images : [],
      libraryItems: Array.isArray(parsed.libraryItems) ? parsed.libraryItems : [],
    };
  } catch {
    return { notes: [], studyPlans: [], quizResults: [], conversations: [], images: [], libraryItems: [] };
  }
}

function saveLocalWorkspace(state: WorkspaceState, userId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      getGuestStorageKey(userId),
      JSON.stringify({
        notes: state.notes.slice(0, 100),
        studyPlans: state.studyPlans.slice(0, 100),
        quizResults: state.quizResults.slice(0, 200),
        conversations: state.conversations.slice(0, 100),
        images: (state.images || []).slice(0, 100),
        libraryItems: (state.libraryItems || []).slice(0, 100),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export const workspaceService = {
  async getWorkspaceState(userId?: string): Promise<WorkspaceState> {
    const token = getStoredAuthToken();
    const local = loadLocalWorkspace(userId);
    if (!token) {
      return local;
    }
    try {
      const res = await apiFetch('/api/workspace/state', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        return local;
      }
      const data = await parseJsonSafely<any>(res, '/api/workspace/state');
      const serverState: WorkspaceState = {
        notes: Array.isArray(data.notes) ? data.notes : [],
        studyPlans: Array.isArray(data.studyPlans) ? data.studyPlans : [],
        quizResults: Array.isArray(data.quizResults) ? data.quizResults : [],
        conversations: Array.isArray(data.conversations) ? data.conversations : [],
        images: Array.isArray(data.images) ? data.images : [],
        libraryItems: Array.isArray(data.libraryItems) ? data.libraryItems : [],
        facultyResources: Array.isArray(data.facultyResources) ? data.facultyResources : undefined,
      };
      saveLocalWorkspace(serverState, userId);
      return serverState;
    } catch {
      return local;
    }
  },

  async saveNote(
    input: { id?: string; title: string; content: string; subject?: string; language?: string },
    userId?: string
  ): Promise<WorkspaceNote> {
    const now = new Date().toISOString();
    const token = getStoredAuthToken();

    if (token) {
      const res = await apiFetch('/api/workspace/notes', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const data = await parseJsonSafely<any>(res, '/api/workspace/notes');
        if (data.note) {
          const local = loadLocalWorkspace(userId);
          const filtered = local.notes.filter((n) => n.id !== data.note.id);
          saveLocalWorkspace({ ...local, notes: [data.note, ...filtered] }, userId);
          return data.note;
        }
      } else if (res.status === 400) {
        const err = await parseJsonSafely<any>(res, '/api/workspace/notes').catch(() => ({}));
        throw new Error(err.error || err.message || 'Invalid note input.');
      }
    }

    const local = loadLocalWorkspace(userId);
    const id = input.id || `note_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = local.notes.find((n) => n.id === id);
    const note: WorkspaceNote = {
      id,
      userId,
      title: input.title.trim(),
      content: input.content.trim(),
      subject: input.subject || 'General',
      language: input.language || 'ur',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    const filtered = local.notes.filter((n) => n.id !== id);
    saveLocalWorkspace({ ...local, notes: [note, ...filtered] }, userId);
    return note;
  },

  async deleteNote(id: string, userId?: string): Promise<void> {
    const token = getStoredAuthToken();
    if (token) {
      await apiFetch(`/api/workspace/notes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace(
      { ...local, notes: local.notes.filter((n) => n.id !== id) },
      userId
    );
  },

  async saveStudyPlan(
    input: {
      id?: string;
      title: string;
      subject?: string;
      grade?: string;
      targetDate?: string;
      tasks: WorkspaceStudyTask[];
    },
    userId?: string
  ): Promise<WorkspaceStudyPlan> {
    const now = new Date().toISOString();
    const token = getStoredAuthToken();

    if (token) {
      const res = await apiFetch('/api/workspace/study-plans', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const data = await parseJsonSafely<any>(res, '/api/workspace/study-plans');
        if (data.plan) {
          const local = loadLocalWorkspace(userId);
          const filtered = local.studyPlans.filter((p) => p.id !== data.plan.id);
          saveLocalWorkspace({ ...local, studyPlans: [data.plan, ...filtered] }, userId);
          return data.plan;
        }
      }
    }

    const local = loadLocalWorkspace(userId);
    const id = input.id || `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = local.studyPlans.find((p) => p.id === id);
    const plan: WorkspaceStudyPlan = {
      id,
      userId,
      title: input.title.trim(),
      subject: input.subject || 'General',
      grade: input.grade || 'Matric',
      targetDate: input.targetDate,
      tasks: input.tasks || [],
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    const filtered = local.studyPlans.filter((p) => p.id !== id);
    saveLocalWorkspace({ ...local, studyPlans: [plan, ...filtered] }, userId);
    return plan;
  },

  async deleteStudyPlan(id: string, userId?: string): Promise<void> {
    const token = getStoredAuthToken();
    if (token) {
      await apiFetch(`/api/workspace/study-plans/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace(
      { ...local, studyPlans: local.studyPlans.filter((p) => p.id !== id) },
      userId
    );
  },

  async saveQuizResult(
    input: {
      subject: string;
      topic: string;
      grade?: string;
      score: number;
      totalQuestions: number;
      language?: string;
    },
    userId?: string
  ): Promise<WorkspaceQuizResult> {
    const now = new Date().toISOString();
    const token = getStoredAuthToken();

    if (token) {
      try {
        const res = await apiFetch('/api/workspace/quiz-results', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(input),
        });
        if (res.ok) {
          const data = await parseJsonSafely<any>(res, '/api/workspace/quiz-results');
          if (data.result) {
            const local = loadLocalWorkspace(userId);
            saveLocalWorkspace(
              { ...local, quizResults: [data.result, ...local.quizResults] },
              userId
            );
            return data.result;
          }
        }
      } catch {
        // fallback locally
      }
    }

    const local = loadLocalWorkspace(userId);
    const result: WorkspaceQuizResult = {
      id: `quiz_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      userId,
      subject: input.subject || 'General Science',
      topic: input.topic || 'Quiz',
      grade: input.grade || 'Matric',
      score: Math.max(0, Math.min(input.score, input.totalQuestions)),
      totalQuestions: input.totalQuestions,
      language: input.language || 'ur',
      createdAt: now,
    };
    saveLocalWorkspace({ ...local, quizResults: [result, ...local.quizResults] }, userId);
    return result;
  },

  async saveConversation(
    input: {
      id?: string;
      module: string;
      title: string;
      subtitle?: string;
      query?: string;
      resultText?: string;
      language?: string;
      messages?: Array<any>;
    },
    userId?: string
  ): Promise<WorkspaceConversationSummary | null> {
    const token = getStoredAuthToken();
    if (token) {
      try {
        const res = await apiFetch('/api/workspace/conversations', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(input),
        });
        if (res.ok) {
          const data = await parseJsonSafely<any>(res, '/api/workspace/conversations');
          if (data.conversation) {
            const local = loadLocalWorkspace(userId);
            const filtered = local.conversations.filter((c) => c.id !== data.conversation.id);
            saveLocalWorkspace(
              { ...local, conversations: [data.conversation, ...filtered] },
              userId
            );
            return data.conversation;
          }
        }
      } catch {
        // ignore network errors
      }
    }
    const now = new Date().toISOString();
    const local = loadLocalWorkspace(userId);
    const id = input.id || `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = local.conversations.find((c) => c.id === id);
    const conv: WorkspaceConversationSummary = {
      id,
      userId,
      module: input.module || 'chat',
      title: input.title,
      subtitle: input.subtitle,
      query: input.query,
      resultText: input.resultText,
      language: input.language || 'ur',
      messages: input.messages,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    const filtered = local.conversations.filter((c) => c.id !== id);
    saveLocalWorkspace({ ...local, conversations: [conv, ...filtered] }, userId);
    return conv;
  },

  async renameConversation(id: string, title: string, userId?: string): Promise<void> {
    const trimmed = title.trim();
    if (!trimmed) return;
    const token = getStoredAuthToken();
    if (token) {
      await apiFetch(`/api/workspace/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ title: trimmed }),
      }).catch(() => {});
    }
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace(
      {
        ...local,
        conversations: local.conversations.map((c) =>
          c.id === id ? { ...c, title: trimmed, updatedAt: new Date().toISOString() } : c
        ),
      },
      userId
    );
  },

  async deleteConversation(id: string, userId?: string): Promise<void> {
    const token = getStoredAuthToken();
    if (token) {
      await apiFetch(`/api/workspace/conversations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace(
      { ...local, conversations: local.conversations.filter((c) => c.id !== id) },
      userId
    );
  },

  async saveImageItem(
    input: {
      title: string;
      prompt: string;
      imageUrl: string;
      sourceUrl?: string;
      sourceName?: string;
      category?: string;
      aspectRatio?: string;
    },
    userId?: string
  ): Promise<WorkspaceImageItem> {
    const token = getStoredAuthToken();
    if (token) {
      const res = await apiFetch('/api/workspace/images', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const data = await parseJsonSafely<any>(res, '/api/workspace/images');
        if (data.image) {
          const local = loadLocalWorkspace(userId);
          saveLocalWorkspace(
            { ...local, images: [data.image, ...(local.images || []).filter((i) => i.id !== data.image.id)] },
            userId
          );
          return data.image;
        }
      }
    }
    const item: WorkspaceImageItem = {
      id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      userId,
      title: input.title,
      prompt: input.prompt,
      imageUrl: input.imageUrl,
      sourceUrl: input.sourceUrl,
      sourceName: input.sourceName,
      category: input.category,
      aspectRatio: input.aspectRatio,
      createdAt: new Date().toISOString(),
    };
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace({ ...local, images: [item, ...(local.images || [])] }, userId);
    return item;
  },

  async deleteImageItem(id: string, userId?: string): Promise<void> {
    const token = getStoredAuthToken();
    if (token) {
      await apiFetch(`/api/workspace/images/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace(
      { ...local, images: (local.images || []).filter((img) => img.id !== id) },
      userId
    );
  },

  async saveLibraryItem(
    input: {
      id?: string;
      title: string;
      itemType: LibraryItemType;
      mimeType?: string;
      size?: number;
      content?: string;
      dataUrl?: string;
      subject?: string;
      language?: string;
    },
    userId?: string
  ): Promise<WorkspaceLibraryItem> {
    const token = getStoredAuthToken();
    if (token) {
      const res = await apiFetch('/api/workspace/library', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(input),
      });
      const data = await parseApiJsonOrThrow<any>(res, '/api/workspace/library', 'Failed to save library item.');
      if (data.item) {
        const local = loadLocalWorkspace(userId);
        const filtered = (local.libraryItems || []).filter((i) => i.id !== data.item.id);
        saveLocalWorkspace({ ...local, libraryItems: [data.item, ...filtered] }, userId);
        return data.item;
      }
    }
    const now = new Date().toISOString();
    const id = input.id || `lib_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const item: WorkspaceLibraryItem = {
      id,
      userId,
      title: input.title.trim(),
      itemType: input.itemType,
      mimeType: input.mimeType,
      size: input.size,
      content: input.content,
      dataUrl: input.dataUrl,
      subject: input.subject || 'General',
      language: input.language || 'ur',
      createdAt: now,
      updatedAt: now,
    };
    const local = loadLocalWorkspace(userId);
    const filtered = (local.libraryItems || []).filter((i) => i.id !== id);
    saveLocalWorkspace({ ...local, libraryItems: [item, ...filtered] }, userId);
    return item;
  },

  async renameLibraryItem(id: string, title: string, userId?: string): Promise<void> {
    const trimmed = title.trim();
    if (!trimmed) return;
    const token = getStoredAuthToken();
    if (token) {
      const res = await apiFetch(`/api/workspace/library/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok && res.status !== 404) {
        const data = await parseJsonSafely<any>(res, '/api/workspace/library').catch(() => ({}));
        throw new Error(data.error || data.message || 'Failed to rename item.');
      }
    }
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace(
      {
        ...local,
        libraryItems: (local.libraryItems || []).map((i) =>
          i.id === id ? { ...i, title: trimmed, updatedAt: new Date().toISOString() } : i
        ),
      },
      userId
    );
  },

  async deleteLibraryItem(id: string, userId?: string): Promise<void> {
    const token = getStoredAuthToken();
    if (token) {
      await apiFetch(`/api/workspace/library/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    const local = loadLocalWorkspace(userId);
    saveLocalWorkspace(
      { ...local, libraryItems: (local.libraryItems || []).filter((i) => i.id !== id) },
      userId
    );
  },

  async getFacultyResources(): Promise<FacultyResource[]> {
    const token = getStoredAuthToken();
    if (!token) {
      throw new Error('Authentication required for faculty resources.');
    }
    const res = await apiFetch('/api/workspace/faculty-resources', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await parseApiJsonOrThrow<any>(
      res,
      '/api/workspace/faculty-resources',
      'Failed to load faculty resources.'
    );
    return Array.isArray(data.resources) ? data.resources : [];
  },

  async saveFacultyResource(input: {
    title: string;
    toolType: string;
    subject: string;
    grade: string;
    language: string;
    content: string;
  }): Promise<FacultyResource> {
    const token = getStoredAuthToken();
    if (!token) {
      throw new Error('Authentication required to save faculty resources.');
    }
    const res = await apiFetch('/api/workspace/faculty-resources', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(input),
    });
    const data = await parseApiJsonOrThrow<any>(
      res,
      '/api/workspace/faculty-resources',
      'Failed to save faculty resource.'
    );
    return data.resource;
  },

  async deleteFacultyResource(id: string): Promise<void> {
    const token = getStoredAuthToken();
    if (!token) {
      throw new Error('Authentication required to delete faculty resources.');
    }
    const res = await apiFetch(`/api/workspace/faculty-resources/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await parseJsonSafely<any>(res, '/api/workspace/faculty-resources').catch(() => ({}));
      throw new Error(data.error || data.message || 'Failed to delete faculty resource.');
    }
  },
};
