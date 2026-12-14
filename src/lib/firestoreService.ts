import {
  doc,
  setDoc,
  getDoc,
  collection,
  query,
  where,
  getDocs,
  deleteDoc,
  limit,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { ChatConversation, ChatMessage, LanguageCode } from '../types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isFirebaseOwnerReady(userId?: string): boolean {
  if (!userId) return false;
  const uid = auth.currentUser?.uid;
  return Boolean(uid && uid === userId);
}

const FIRESTORE_CACHE_TTL_MS = 25_000;
interface CachedFirestoreEntry<T = unknown> {
  userId: string;
  value: T;
  expiresAt: number;
}

const firestoreReadCache = new Map<string, CachedFirestoreEntry>();
const inFlightFirestoreReads = new Map<string, Promise<unknown>>();
const knownExistingDocPaths = new Set<string>();

function getFirestoreCache<T>(userId: string, cacheKey: string): T | undefined {
  const fullKey = `${userId}::${cacheKey}`;
  const entry = firestoreReadCache.get(fullKey);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt || entry.userId !== userId) {
    firestoreReadCache.delete(fullKey);
    return undefined;
  }
  return entry.value as T;
}

function setFirestoreCache<T>(userId: string, cacheKey: string, value: T): void {
  const fullKey = `${userId}::${cacheKey}`;
  firestoreReadCache.set(fullKey, {
    userId,
    value,
    expiresAt: Date.now() + FIRESTORE_CACHE_TTL_MS,
  });
}

function invalidateFirestoreCache(userId: string, cachePrefix?: string): void {
  const prefix = cachePrefix ? `${userId}::${cachePrefix}` : `${userId}::`;
  for (const key of firestoreReadCache.keys()) {
    if (key.startsWith(prefix)) {
      firestoreReadCache.delete(key);
    }
  }
}

function dedupeFirestoreRead<T>(
  userId: string,
  cacheKey: string,
  loader: () => Promise<T>
): Promise<T> {
  const fullKey = `${userId}::${cacheKey}`;
  const pending = inFlightFirestoreReads.get(fullKey) as Promise<T> | undefined;
  if (pending) return pending;

  const promise = loader().finally(() => {
    inFlightFirestoreReads.delete(fullKey);
  });
  inFlightFirestoreReads.set(fullKey, promise);
  return promise;
}

export function clearFirestoreUserCache(userId?: string): void {
  if (!userId) {
    firestoreReadCache.clear();
    inFlightFirestoreReads.clear();
    knownExistingDocPaths.clear();
    return;
  }
  invalidateFirestoreCache(userId);
  for (const key of inFlightFirestoreReads.keys()) {
    if (key.startsWith(`${userId}::`)) {
      inFlightFirestoreReads.delete(key);
    }
  }
  for (const docPath of knownExistingDocPaths) {
    if (docPath.includes(`users/${userId}`)) {
      knownExistingDocPaths.delete(docPath);
    }
  }
}

export interface UserProfileData {
  email: string;
  name: string;
  avatar?: string;
  provider: 'google' | 'email';
  emailVerified?: boolean;
  preferredLanguage?: LanguageCode;
  settings?: Record<string, any>;
  createdAt?: string;
  updatedAt?: string;
}

export interface ConversationDocument {
  id?: string;
  userId: string;
  title: string;
  category: string;
  language: string;
  subtitle?: string;
  type?: string;
  module?: string;
  targetPage?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FirestoreConversationMessage {
  id: string;
  userId: string;
  conversationId: string;
  sender: 'user' | 'assistant';
  text: string;
  language?: string;
  timestamp?: string;
  createdAt?: string;
}

export interface FirestoreLearningProgress {
  userId: string;
  topicId: string;
  subject: string;
  grade?: string;
  status: 'not_started' | 'in_progress' | 'completed';
  progressPercent: number;
  lastScore?: number;
  updatedAt?: string;
}

export interface FirestoreSavedAsset {
  id: string;
  userId: string;
  title: string;
  itemType: 'document' | 'pdf' | 'image' | 'ai-response' | 'note' | 'learning-material';
  subject?: string;
  language?: string;
  content?: string;
  mimeType?: string;
  size?: number;
  imageUrl?: string;
  storagePath?: string;
  sourceName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FirestoreUserDiagram {
  userId: string;
  diagramKey: string;
  topic: string;
  title: string;
  subject?: string;
  category?: string;
  aspectRatio?: string;
  language?: string;
  imageUrl: string;
  storagePath?: string;
  provider?: string;
  sourceName?: string;
  createdAt?: string;
  updatedAt?: string;
}

const LOCAL_CHAT_STORAGE_PREFIX = 'paklingo_chat_sessions_v1_';

function getLocalStorageKey(userId?: string): string {
  return `${LOCAL_CHAT_STORAGE_PREFIX}${userId || 'guest'}`;
}

export function createUniqueConversationId(): string {
  return 'chat_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
}

/**
 * Strips heavy base64 payloads from attachments when persisting to localStorage
 * so quota is never exceeded, while keeping metadata and small previews.
 */
function sanitizeMessagesForStorage(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => ({
    ...m,
    attachments: m.attachments?.map((att) => ({
      id: att.id,
      type: att.type,
      name: att.name,
      mimeType: att.mimeType,
      size: att.size,
      textContent: att.textContent ? att.textContent.slice(0, 4000) : undefined,
      previewUrl:
        att.previewUrl && att.previewUrl.length < 120000 ? att.previewUrl : undefined,
      dataBase64:
        att.dataBase64 && att.dataBase64.length < 120000 ? att.dataBase64 : undefined,
    })),
  }));
}

export function loadLocalChatConversations(userId?: string): ChatConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getLocalStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
  } catch (err) {
    console.warn('Failed to load local chat conversations:', err);
    return [];
  }
}

export function saveLocalChatConversation(
  conversation: ChatConversation,
  userId?: string
): ChatConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const existing = loadLocalChatConversations(userId);
    const sanitizedConv: ChatConversation = {
      ...conversation,
      messages: sanitizeMessagesForStorage(conversation.messages),
    };
    const filtered = existing.filter((c) => c.id !== conversation.id);
    const updated = [sanitizedConv, ...filtered].slice(0, 50);
    localStorage.setItem(getLocalStorageKey(userId), JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.warn('Failed to save local chat conversation:', err);
    return [];
  }
}

export function deleteLocalChatConversation(
  convId: string,
  userId?: string
): ChatConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const existing = loadLocalChatConversations(userId);
    const updated = existing.filter((c) => c.id !== convId);
    localStorage.setItem(getLocalStorageKey(userId), JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.warn('Failed to delete local chat conversation:', err);
    return [];
  }
}

export function renameLocalChatConversation(
  convId: string,
  newTitle: string,
  userId?: string
): ChatConversation[] {
  if (typeof window === 'undefined') return [];
  const trimmed = newTitle.trim();
  if (!trimmed) return loadLocalChatConversations(userId);
  try {
    const existing = loadLocalChatConversations(userId);
    const updated = existing.map((c) =>
      c.id === convId
        ? { ...c, title: trimmed.slice(0, 100), updatedAt: new Date().toISOString() }
        : c
    );
    localStorage.setItem(getLocalStorageKey(userId), JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.warn('Failed to rename local chat conversation:', err);
    return [];
  }
}

export function getLocalChatConversationById(
  convId: string,
  userId?: string
): ChatConversation | null {
  if (!convId) return null;
  const all = loadLocalChatConversations(userId);
  return all.find((c) => c.id === convId) || null;
}

/**
 * Reconstructs a ChatConversation from a Firestore ConversationDocument if local message
 * history is not present on this device.
 */
export function buildConversationFromFirestoreDoc(
  docItem: ConversationDocument
): ChatConversation {
  const convId = docItem.id || createUniqueConversationId();
  const createdTime = docItem.createdAt
    ? new Date(docItem.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const reconstructedMessages: ChatMessage[] = [];
  if (docItem.title) {
    reconstructedMessages.push({
      id: `usr_${convId}_1`,
      sender: 'user',
      text: docItem.title,
      timestamp: createdTime,
      conversationId: convId,
    });
  }
  if (docItem.subtitle) {
    reconstructedMessages.push({
      id: `bot_${convId}_1`,
      sender: 'assistant',
      text: docItem.subtitle,
      timestamp: createdTime,
      isGrounded: true,
      conversationId: convId,
    });
  }

  return {
    id: convId,
    title: docItem.title || 'Saved Conversation',
    subtitle: docItem.subtitle || '',
    language: (docItem.language as LanguageCode) || 'ur',
    category: docItem.category || 'AI Assistant',
    createdAt: docItem.createdAt || new Date().toISOString(),
    updatedAt: docItem.createdAt || new Date().toISOString(),
    messages: reconstructedMessages,
  };
}

export async function loadUserProfileFromFirestore(
  userId: string
): Promise<UserProfileData | null> {
  if (!isFirebaseOwnerReady(userId)) return null;
  const cached = getFirestoreCache<UserProfileData | null>(userId, 'profile');
  if (cached !== undefined) return cached;

  const path = `users/${userId}`;
  return dedupeFirestoreRead(userId, 'profile', async () => {
    try {
      const snap = await getDoc(doc(db, 'users', userId));
      const data = snap.exists() ? (snap.data() as UserProfileData) : null;
      if (snap.exists()) {
        knownExistingDocPaths.add(path);
      }
      setFirestoreCache(userId, 'profile', data);
      return data;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  });
}

export async function syncUserProfileToFirestore(
  userId: string,
  profile: Partial<UserProfileData>
): Promise<void> {
  if (!isFirebaseOwnerReady(userId)) return;
  const path = `users/${userId}`;
  const writeUpdate = async (userRef: ReturnType<typeof doc>, nowIso: string) => {
    const updatePayload: Record<string, any> = {
      updatedAt: nowIso,
    };
    if (profile.name) updatePayload.name = profile.name.slice(0, 150);
    if (profile.avatar) updatePayload.avatar = profile.avatar.slice(0, 2000);
    if (typeof profile.emailVerified === 'boolean') updatePayload.emailVerified = profile.emailVerified;
    if (profile.preferredLanguage) updatePayload.preferredLanguage = profile.preferredLanguage;
    if (profile.settings && typeof profile.settings === 'object') updatePayload.settings = profile.settings;
    await setDoc(userRef, updatePayload, { merge: true });
    const cached = getFirestoreCache<UserProfileData | null>(userId, 'profile');
    if (cached) {
      setFirestoreCache(userId, 'profile', { ...cached, ...updatePayload });
    }
  };

  try {
    const userRef = doc(db, 'users', userId);
    const nowIso = new Date().toISOString();

    if (knownExistingDocPaths.has(path)) {
      try {
        await writeUpdate(userRef, nowIso);
        return;
      } catch {
        knownExistingDocPaths.delete(path);
      }
    }

    const existing = await getDoc(userRef);
    if (!existing.exists()) {
      const createPayload: Record<string, any> = {
        email: profile.email || auth.currentUser?.email || 'user@paklingo.app',
        name: (profile.name || auth.currentUser?.displayName || 'User').slice(0, 150),
        provider: profile.provider === 'google' ? 'google' : 'email',
        createdAt: profile.createdAt || nowIso,
        updatedAt: nowIso,
      };
      if (profile.avatar) createPayload.avatar = profile.avatar.slice(0, 2000);
      if (typeof profile.emailVerified === 'boolean') createPayload.emailVerified = profile.emailVerified;
      if (profile.preferredLanguage) createPayload.preferredLanguage = profile.preferredLanguage;
      if (profile.settings && typeof profile.settings === 'object') createPayload.settings = profile.settings;
      await setDoc(userRef, createPayload);
      knownExistingDocPaths.add(path);
      setFirestoreCache(userId, 'profile', createPayload as UserProfileData);
    } else {
      knownExistingDocPaths.add(path);
      setFirestoreCache(userId, 'profile', existing.data() as UserProfileData);
      await writeUpdate(userRef, nowIso);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncUserSettingsToFirestore(
  userId: string,
  settingsPatch: { preferredLanguage?: LanguageCode; settings?: Record<string, any> }
): Promise<void> {
  if (!isFirebaseOwnerReady(userId)) return;
  const path = `users/${userId}`;
  try {
    const userRef = doc(db, 'users', userId);
    const nowIso = new Date().toISOString();
    let existingData = getFirestoreCache<UserProfileData | null>(userId, 'profile') ?? undefined;

    if (!existingData || !knownExistingDocPaths.has(path)) {
      const existing = await getDoc(userRef);
      if (!existing.exists()) {
        await syncUserProfileToFirestore(userId, {
          email: auth.currentUser?.email || 'user@paklingo.app',
          name: auth.currentUser?.displayName || 'User',
          provider: auth.currentUser?.providerData?.some((p) => p.providerId === 'google.com')
            ? 'google'
            : 'email',
          preferredLanguage: settingsPatch.preferredLanguage,
          settings: settingsPatch.settings,
        });
        return;
      }
      knownExistingDocPaths.add(path);
      existingData = existing.data() as UserProfileData;
      setFirestoreCache(userId, 'profile', existingData);
    }

    const payload: Record<string, any> = { updatedAt: nowIso };
    if (settingsPatch.preferredLanguage) payload.preferredLanguage = settingsPatch.preferredLanguage;
    if (settingsPatch.settings) {
      payload.settings = {
        ...(existingData.settings || {}),
        ...settingsPatch.settings,
      };
    }
    await setDoc(userRef, payload, { merge: true });
    setFirestoreCache(userId, 'profile', { ...existingData, ...payload });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserConversation(
  conv: ConversationDocument,
  customConvId?: string
): Promise<string | null> {
  if (!isFirebaseOwnerReady(conv.userId)) return null;
  const safeCustomId =
    customConvId && /^[a-zA-Z0-9_-]{1,128}$/.test(customConvId) ? customConvId : undefined;
  const convId =
    safeCustomId || 'conv_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
  const path = `conversations/${convId}`;

  const writeUpdate = async (convRef: ReturnType<typeof doc>, nowIso: string) => {
    const updateData: Record<string, any> = {
      title: (conv.title || 'New Conversation').substring(0, 500),
      category: (conv.category || 'general').substring(0, 100),
      language: (conv.language || 'ur').substring(0, 50),
      subtitle: (conv.subtitle || '').substring(0, 1000),
      type: (conv.type || 'chat').substring(0, 50),
      module: (conv.module || 'assistant').substring(0, 100),
      targetPage: (conv.targetPage || 'chat').substring(0, 50),
      updatedAt: nowIso,
    };
    await setDoc(convRef, updateData, { merge: true });
  };

  try {
    const convRef = doc(db, 'conversations', convId);
    const nowIso = new Date().toISOString();

    if (knownExistingDocPaths.has(path)) {
      try {
        await writeUpdate(convRef, nowIso);
        invalidateFirestoreCache(conv.userId, 'conversations');
        return convId;
      } catch {
        knownExistingDocPaths.delete(path);
      }
    }

    const existing = await getDoc(convRef);
    if (!existing.exists()) {
      const createData: Record<string, any> = {
        userId: conv.userId,
        title: (conv.title || 'New Conversation').substring(0, 500),
        category: (conv.category || 'general').substring(0, 100),
        language: (conv.language || 'ur').substring(0, 50),
        subtitle: (conv.subtitle || '').substring(0, 1000),
        type: (conv.type || 'chat').substring(0, 50),
        module: (conv.module || 'assistant').substring(0, 100),
        targetPage: (conv.targetPage || 'chat').substring(0, 50),
        createdAt: conv.createdAt || nowIso,
        updatedAt: conv.updatedAt || nowIso,
      };
      await setDoc(convRef, createData);
    } else {
      await writeUpdate(convRef, nowIso);
    }
    knownExistingDocPaths.add(path);
    invalidateFirestoreCache(conv.userId, 'conversations');
    return convId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveConversationMessageToFirestore(
  userId: string,
  conversationId: string,
  msg: ChatMessage,
  language?: string
): Promise<void> {
  if (!isFirebaseOwnerReady(userId)) return;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) return;
  const safeMsgId = /^[a-zA-Z0-9_-]{1,128}$/.test(msg.id)
    ? msg.id
    : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const convPath = `conversations/${conversationId}`;
  const path = `conversations/${conversationId}/messages/${safeMsgId}`;
  try {
    if (!knownExistingDocPaths.has(convPath)) {
      const convRef = doc(db, 'conversations', conversationId);
      const convSnap = await getDoc(convRef);
      if (!convSnap.exists()) return;
      knownExistingDocPaths.add(convPath);
    }

    const msgRef = doc(db, 'conversations', conversationId, 'messages', safeMsgId);
    const alreadyExists = knownExistingDocPaths.has(path);
    let isUpdate = alreadyExists;

    if (!alreadyExists) {
      const existing = await getDoc(msgRef);
      isUpdate = existing.exists();
    }

    const payload: Record<string, any> = isUpdate
      ? {
          text: (msg.text || '').slice(0, 32000),
          language: (language || 'ur').slice(0, 20),
          timestamp: (msg.timestamp || '').slice(0, 64),
        }
      : {
          userId,
          conversationId,
          sender: msg.sender === 'user' ? 'user' : 'assistant',
          text: (msg.text || '').slice(0, 32000),
          language: (language || 'ur').slice(0, 20),
          timestamp: (msg.timestamp || '').slice(0, 64),
          createdAt: new Date().toISOString(),
        };
    await setDoc(msgRef, payload, { merge: isUpdate });
    knownExistingDocPaths.add(path);
    invalidateFirestoreCache(userId, `messages:${conversationId}`);
  } catch (error) {
    knownExistingDocPaths.delete(path);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getConversationMessagesFromFirestore(
  userId: string,
  conversationId: string
): Promise<FirestoreConversationMessage[]> {
  if (!isFirebaseOwnerReady(userId)) return [];
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) return [];
  const cacheKey = `messages:${conversationId}`;
  const cached = getFirestoreCache<FirestoreConversationMessage[]>(userId, cacheKey);
  if (cached !== undefined) return cached;

  const path = `conversations/${conversationId}/messages`;
  return dedupeFirestoreRead(userId, cacheKey, async () => {
    try {
      const q = query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('userId', '==', userId),
        limit(100)
      );
      const snap = await getDocs(q);
      const rows: FirestoreConversationMessage[] = [];
      knownExistingDocPaths.add(`conversations/${conversationId}`);
      snap.forEach((d) => {
        knownExistingDocPaths.add(`conversations/${conversationId}/messages/${d.id}`);
        rows.push({ id: d.id, ...(d.data() as Omit<FirestoreConversationMessage, 'id'>) });
      });
      const sorted = rows.sort(
        (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
      );
      setFirestoreCache(userId, cacheKey, sorted);
      return sorted;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  });
}

export async function getUserConversations(userId: string): Promise<ConversationDocument[]> {
  if (!isFirebaseOwnerReady(userId)) return [];
  const cached = getFirestoreCache<ConversationDocument[]>(userId, 'conversations');
  if (cached !== undefined) return cached;

  const path = 'conversations';
  return dedupeFirestoreRead(userId, 'conversations', async () => {
    try {
      const q = query(collection(db, path), where('userId', '==', userId), limit(50));
      const snapshot = await getDocs(q);
      const list: ConversationDocument[] = [];
      snapshot.forEach((d) => {
        knownExistingDocPaths.add(`conversations/${d.id}`);
        list.push({ id: d.id, ...(d.data() as ConversationDocument) });
      });
      const sorted = list.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
      setFirestoreCache(userId, 'conversations', sorted);
      return sorted;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  });
}

export async function deleteUserConversation(convId: string): Promise<boolean> {
  const uid = auth.currentUser?.uid;
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(convId)) return false;
  const path = `conversations/${convId}`;
  try {
    await deleteDoc(doc(db, 'conversations', convId));
    knownExistingDocPaths.delete(path);
    invalidateFirestoreCache(uid, 'conversations');
    invalidateFirestoreCache(uid, `messages:${convId}`);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveLearningProgressToFirestore(
  userId: string,
  progress: Omit<FirestoreLearningProgress, 'userId' | 'updatedAt'>
): Promise<void> {
  if (!isFirebaseOwnerReady(userId)) return;
  const safeTopicId = progress.topicId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeTopicId) return;
  const path = `users/${userId}/learningProgress/${safeTopicId}`;
  try {
    const ref = doc(db, 'users', userId, 'learningProgress', safeTopicId);
    let isUpdate = knownExistingDocPaths.has(path);
    if (!isUpdate) {
      const existing = await getDoc(ref);
      isUpdate = existing.exists();
    }
    const nowIso = new Date().toISOString();
    const payload: Record<string, any> = isUpdate
      ? {
          subject: progress.subject.slice(0, 100),
          status: progress.status,
          progressPercent: Math.max(0, Math.min(100, progress.progressPercent)),
          updatedAt: nowIso,
        }
      : {
          userId,
          topicId: safeTopicId,
          subject: progress.subject.slice(0, 100),
          status: progress.status,
          progressPercent: Math.max(0, Math.min(100, progress.progressPercent)),
          updatedAt: nowIso,
        };
    if (progress.grade) payload.grade = progress.grade.slice(0, 60);
    if (typeof progress.lastScore === 'number') payload.lastScore = progress.lastScore;
    await setDoc(ref, payload, { merge: isUpdate });
    knownExistingDocPaths.add(path);
    invalidateFirestoreCache(userId, 'learningProgress');
  } catch (error) {
    knownExistingDocPaths.delete(path);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getLearningProgressFromFirestore(
  userId: string
): Promise<FirestoreLearningProgress[]> {
  if (!isFirebaseOwnerReady(userId)) return [];
  const cached = getFirestoreCache<FirestoreLearningProgress[]>(userId, 'learningProgress');
  if (cached !== undefined) return cached;

  const path = `users/${userId}/learningProgress`;
  return dedupeFirestoreRead(userId, 'learningProgress', async () => {
    try {
      const q = query(
        collection(db, 'users', userId, 'learningProgress'),
        where('userId', '==', userId),
        limit(100)
      );
      const snap = await getDocs(q);
      const items: FirestoreLearningProgress[] = [];
      snap.forEach((d) => {
        knownExistingDocPaths.add(`users/${userId}/learningProgress/${d.id}`);
        items.push(d.data() as FirestoreLearningProgress);
      });
      const sorted = items.sort(
        (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
      );
      setFirestoreCache(userId, 'learningProgress', sorted);
      return sorted;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  });
}

export async function saveAssetToFirestore(
  userId: string,
  asset: Omit<FirestoreSavedAsset, 'userId'>
): Promise<void> {
  if (!isFirebaseOwnerReady(userId)) return;
  const safeId = asset.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeId) return;
  const path = `users/${userId}/savedAssets/${safeId}`;
  try {
    const ref = doc(db, 'users', userId, 'savedAssets', safeId);
    let isUpdate = knownExistingDocPaths.has(path);
    if (!isUpdate) {
      const existing = await getDoc(ref);
      isUpdate = existing.exists();
    }
    const nowIso = new Date().toISOString();
    if (!isUpdate) {
      const payload: Record<string, any> = {
        userId,
        title: asset.title.slice(0, 200),
        itemType: asset.itemType,
        createdAt: asset.createdAt || nowIso,
        updatedAt: nowIso,
      };
      if (asset.subject) payload.subject = asset.subject.slice(0, 100);
      if (asset.language) payload.language = asset.language.slice(0, 20);
      if (asset.content) payload.content = asset.content.slice(0, 90000);
      if (asset.mimeType) payload.mimeType = asset.mimeType.slice(0, 100);
      if (typeof asset.size === 'number') payload.size = asset.size;
      if (asset.imageUrl && asset.imageUrl.length <= 2000) payload.imageUrl = asset.imageUrl;
      if (asset.storagePath) payload.storagePath = asset.storagePath.slice(0, 500);
      if (asset.sourceName) payload.sourceName = asset.sourceName.slice(0, 160);
      await setDoc(ref, payload);
    } else {
      const payload: Record<string, any> = {
        title: asset.title.slice(0, 200),
        updatedAt: nowIso,
      };
      if (asset.subject) payload.subject = asset.subject.slice(0, 100);
      if (asset.language) payload.language = asset.language.slice(0, 20);
      if (asset.content) payload.content = asset.content.slice(0, 90000);
      if (asset.imageUrl && asset.imageUrl.length <= 2000) payload.imageUrl = asset.imageUrl;
      if (asset.storagePath) payload.storagePath = asset.storagePath.slice(0, 500);
      if (asset.sourceName) payload.sourceName = asset.sourceName.slice(0, 160);
      await setDoc(ref, payload, { merge: true });
    }
    knownExistingDocPaths.add(path);
    invalidateFirestoreCache(userId, 'savedAssets');
  } catch (error) {
    knownExistingDocPaths.delete(path);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getSavedAssetsFromFirestore(
  userId: string
): Promise<FirestoreSavedAsset[]> {
  if (!isFirebaseOwnerReady(userId)) return [];
  const cached = getFirestoreCache<FirestoreSavedAsset[]>(userId, 'savedAssets');
  if (cached !== undefined) return cached;

  const path = `users/${userId}/savedAssets`;
  return dedupeFirestoreRead(userId, 'savedAssets', async () => {
    try {
      const q = query(
        collection(db, 'users', userId, 'savedAssets'),
        where('userId', '==', userId),
        limit(100)
      );
      const snap = await getDocs(q);
      const items: FirestoreSavedAsset[] = [];
      snap.forEach((d) => {
        knownExistingDocPaths.add(`users/${userId}/savedAssets/${d.id}`);
        items.push({ id: d.id, ...(d.data() as Omit<FirestoreSavedAsset, 'id'>) });
      });
      const sorted = items.sort(
        (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
      setFirestoreCache(userId, 'savedAssets', sorted);
      return sorted;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  });
}

export async function deleteSavedAssetFromFirestore(
  userId: string,
  assetId: string
): Promise<void> {
  if (!isFirebaseOwnerReady(userId)) return;
  const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeId) return;
  const path = `users/${userId}/savedAssets/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'savedAssets', safeId));
    knownExistingDocPaths.delete(path);
    invalidateFirestoreCache(userId, 'savedAssets');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getUserDiagramFromFirestore(
  userId: string,
  diagramKey: string
): Promise<FirestoreUserDiagram | null> {
  if (!isFirebaseOwnerReady(userId)) return null;
  const safeId = diagramKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeId) return null;

  const cacheKey = `diagram:${safeId}`;
  const cached = getFirestoreCache<FirestoreUserDiagram | null>(userId, cacheKey);
  if (cached !== undefined) return cached;

  const path = `users/${userId}/diagrams/${safeId}`;
  return dedupeFirestoreRead(userId, cacheKey, async () => {
    try {
      const snap = await getDoc(doc(db, 'users', userId, 'diagrams', safeId));
      const data = snap.exists() ? (snap.data() as FirestoreUserDiagram) : null;
      if (snap.exists()) {
        knownExistingDocPaths.add(path);
      }
      setFirestoreCache(userId, cacheKey, data);
      return data;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  });
}

export async function saveUserDiagramToFirestore(
  userId: string,
  diagram: Omit<FirestoreUserDiagram, 'userId'>
): Promise<void> {
  if (!isFirebaseOwnerReady(userId)) return;
  const safeId = diagram.diagramKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!safeId || !diagram.imageUrl || diagram.imageUrl.length > 2000) return;

  const path = `users/${userId}/diagrams/${safeId}`;
  try {
    const ref = doc(db, 'users', userId, 'diagrams', safeId);
    let isUpdate = knownExistingDocPaths.has(path);
    if (!isUpdate) {
      const existing = await getDoc(ref);
      isUpdate = existing.exists();
    }
    const nowIso = new Date().toISOString();
    const payload: Record<string, any> = isUpdate
      ? {
          topic: diagram.topic.slice(0, 600),
          title: diagram.title.slice(0, 250),
          imageUrl: diagram.imageUrl.slice(0, 2000),
          updatedAt: nowIso,
        }
      : {
          userId,
          diagramKey: safeId,
          topic: diagram.topic.slice(0, 600),
          title: diagram.title.slice(0, 250),
          imageUrl: diagram.imageUrl.slice(0, 2000),
          createdAt: diagram.createdAt || nowIso,
          updatedAt: nowIso,
        };
    if (diagram.subject) payload.subject = diagram.subject.slice(0, 120);
    if (diagram.category) payload.category = diagram.category.slice(0, 80);
    if (diagram.aspectRatio) payload.aspectRatio = diagram.aspectRatio.slice(0, 20);
    if (diagram.language) payload.language = diagram.language.slice(0, 20);
    if (diagram.storagePath) payload.storagePath = diagram.storagePath.slice(0, 500);
    if (diagram.provider) payload.provider = diagram.provider.slice(0, 80);
    if (diagram.sourceName) payload.sourceName = diagram.sourceName.slice(0, 160);

    await setDoc(ref, payload, { merge: isUpdate });
    knownExistingDocPaths.add(path);
    setFirestoreCache(userId, `diagram:${safeId}`, {
      userId,
      diagramKey: safeId,
      ...diagram,
      updatedAt: nowIso,
    } as FirestoreUserDiagram);
  } catch (error) {
    knownExistingDocPaths.delete(path);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface FeatureHistoryItem {
  id: string;
  module: 'chat' | 'teacher' | 'student' | 'farmer' | 'medical' | 'legal' | 'government' | 'tools';
  title: string;
  subtitle?: string;
  query: string;
  resultText?: string;
  subject?: string;
  topic?: string;
  crop?: string;
  language: string;
  imageUrl?: string;
  sourceUrl?: string;
  sourceName?: string;
  formulas?: string[];
  youtubeVideos?: Array<{ id: string; title: string; url: string; thumbnail: string; channel?: string }>;
  createdAt: string;
  updatedAt?: string;
}

const FEATURE_STORAGE_KEY_PREFIX = 'paklingo_feature_history_v1_';

export function getFeatureHistoryKey(module: string, userId?: string): string {
  return `${FEATURE_STORAGE_KEY_PREFIX}${module}_${userId || 'guest'}`;
}

export function loadFeatureHistory(module: string, userId?: string): FeatureHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getFeatureHistoryKey(module, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  } catch (e) {
    console.warn(`Failed to load history for ${module}:`, e);
    return [];
  }
}

export function saveFeatureHistoryItem(
  module: string,
  item: Omit<FeatureHistoryItem, 'id' | 'module' | 'createdAt'> & { id?: string; createdAt?: string },
  userId?: string
): FeatureHistoryItem {
  if (typeof window === 'undefined') {
    return {
      ...item,
      id: item.id || `hist_${Date.now()}`,
      module: module as any,
      createdAt: item.createdAt || new Date().toISOString(),
    };
  }
  try {
    const existing = loadFeatureHistory(module, userId);
    const id = item.id || `hist_${module}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const fullItem: FeatureHistoryItem = {
      ...item,
      id,
      module: module as any,
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const filtered = existing.filter((x) => x.id !== id && x.query !== item.query);
    const updated = [fullItem, ...filtered].slice(0, 40);
    localStorage.setItem(getFeatureHistoryKey(module, userId), JSON.stringify(updated));

    // Mirror to Firestore if user is authenticated
    if (userId) {
      saveUserConversation(
        {
          userId,
          title: item.title,
          subtitle: item.subtitle || item.query.slice(0, 120),
          category: module,
          language: item.language,
          module,
          targetPage: module,
          createdAt: fullItem.createdAt,
        },
        id
      ).catch(() => {});
    }

    return fullItem;
  } catch (e) {
    console.warn(`Failed to save history for ${module}:`, e);
    return {
      ...item,
      id: item.id || `hist_${Date.now()}`,
      module: module as any,
      createdAt: item.createdAt || new Date().toISOString(),
    };
  }
}

export function deleteFeatureHistoryItem(module: string, id: string, userId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadFeatureHistory(module, userId);
    const updated = existing.filter((x) => x.id !== id);
    localStorage.setItem(getFeatureHistoryKey(module, userId), JSON.stringify(updated));
    if (userId) {
      deleteUserConversation(id).catch(() => {});
    }
  } catch (e) {
    console.warn(`Failed to delete history item for ${module}:`, e);
  }
}

export function loadAllFeaturesHistory(userId?: string): FeatureHistoryItem[] {
  const modules = ['chat', 'teacher', 'student', 'farmer', 'medical', 'legal', 'government'];
  let all: FeatureHistoryItem[] = [];
  for (const m of modules) {
    all = all.concat(loadFeatureHistory(m, userId));
  }
  // Also incorporate any local chat sessions
  const localChats = loadLocalChatConversations(userId);
  for (const c of localChats) {
    if (!all.some((x) => x.id === c.id)) {
      const lastMsg = c.messages?.[c.messages.length - 1]?.text || c.subtitle || '';
      all.push({
        id: c.id,
        module: 'chat',
        title: c.title,
        subtitle: c.subtitle || lastMsg.slice(0, 100),
        query: c.title,
        resultText: lastMsg,
        language: c.language,
        createdAt: c.createdAt || new Date().toISOString(),
        updatedAt: c.updatedAt,
      });
    }
  }
  return all.sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
}


