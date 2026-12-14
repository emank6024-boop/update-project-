import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { AuthService, PRIMARY_ADMIN_EMAIL, UserRole } from './authService.js';
import { getGeminiApiKey } from './env.js';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'super_admin' | 'admin' | 'auditor';
  avatar?: string;
  createdAt: string;
  lastLoginAt: string;
}

export interface AppUserRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  provider: 'google' | 'email' | 'guest';
  status: 'active' | 'deactivated';
  createdAt: string;
  lastActiveAt: string;
  preferredLanguage: string;
  theme: string;
  fontSize: string;
  voicePreference: string;
  mostRecentFeature: string;
  stats: {
    conversationsCount: number;
    searchesCount: number;
    translationsCount: number;
    documentsCount: number;
    aiRequestsCount: number;
    featuresUsed: string[];
    languagesUsed: string[];
  };
}

export interface UserActivityEvent {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  type: 'chat' | 'search' | 'translation' | 'document' | 'tool_use' | 'settings_change' | 'auth';
  feature: string;
  language: string;
  summary: string;
  details?: Record<string, any>;
  timestamp: string;
}

export interface ConversationRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  title: string;
  category: string;
  language: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  messages: Array<{
    id: string;
    sender: 'user' | 'assistant' | 'system';
    text: string;
    timestamp: string;
  }>;
}

export interface TranslationRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  sourceLang: string;
  targetLang: string;
  sourceTextSnippet: string;
  translatedSnippet: string;
  charCount: number;
  timestamp: string;
  tool: string;
}

export interface DocumentRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  fileName: string;
  fileSize: string;
  mimeType: string;
  processingStatus: 'completed' | 'processing' | 'failed';
  feature: string;
  language: string;
  summary: string;
  timestamp: string;
}

export interface AdminAuditLog {
  id: string;
  adminEmail: string;
  action:
    | 'user_deactivated'
    | 'user_reactivated'
    | 'user_role_updated'
    | 'export_data'
    | 'settings_updated'
    | 'admin_login'
    | 'admin_logout'
    | 'admin_setup';
  targetType: 'user' | 'system' | 'export' | 'session';
  targetId?: string;
  details: string;
  timestamp: string;
  ipAddress?: string;
}

export interface SystemSettingsConfig {
  siteName: string;
  maintenanceMode: boolean;
  allowPublicSignups: boolean;
  dataRetentionDays: number;
  rateLimitPerMinute: number;
  defaultLanguage: string;
  enabledFeatures: {
    chat: boolean;
    translate: boolean;
    ocrDocuments: boolean;
    governmentAssistant: boolean;
    teacher: boolean;
    medical: boolean;
    farmer: boolean;
    legal: boolean;
    voiceAssistant: boolean;
    fakeNewsDetector: boolean;
    signLanguage: boolean;
  };
  aiModels: {
    primaryModel: string;
    fallbackModel: string;
    ttsModel: string;
  };
  auditLogRetentionDays: number;
}

interface PersistedAdminState {
  adminPasscodeHash?: string;
  adminPasscodeSalt?: string;
  users: AppUserRecord[];
  activities: UserActivityEvent[];
  conversations: ConversationRecord[];
  translations: TranslationRecord[];
  documents: DocumentRecord[];
  auditLogs: AdminAuditLog[];
  settings: SystemSettingsConfig;
  latencySamplesMs: number[];
  requestOutcomes: { success: number; failure: number };
}

const DATA_DIR = path.join(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'admin-store.json');

if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch (e) {
    console.error('Failed to create data directory:', e);
  }
}

const DEFAULT_SETTINGS: SystemSettingsConfig = {
  siteName: 'PakLingo AI - Pakistan Multilingual AI Platform',
  maintenanceMode: false,
  allowPublicSignups: true,
  dataRetentionDays: 90,
  rateLimitPerMinute: 60,
  defaultLanguage: 'ur',
  enabledFeatures: {
    chat: true,
    translate: true,
    ocrDocuments: true,
    governmentAssistant: true,
    teacher: true,
    medical: true,
    farmer: true,
    legal: true,
    voiceAssistant: true,
    fakeNewsDetector: true,
    signLanguage: true,
  },
  aiModels: {
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
    ttsModel: 'gemini-3.8-flash-lite-tts',
  },
  auditLogRetentionDays: 180,
};

function hashPasscode(passcode: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasscodeHash(passcode: string, salt: string, expectedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

class AdminStore {
  private adminSessions = new Map<string, { admin: AdminUser; expiresAt: number }>();
  private users = new Map<string, AppUserRecord>();
  private activities: UserActivityEvent[] = [];
  private conversations = new Map<string, ConversationRecord>();
  private translations: TranslationRecord[] = [];
  private documents: DocumentRecord[] = [];
  private auditLogs: AdminAuditLog[] = [];
  private settings: SystemSettingsConfig = { ...DEFAULT_SETTINGS };
  private adminPasscodeHash?: string;
  private adminPasscodeSalt?: string;
  private latencySamplesMs: number[] = [];
  private requestOutcomes = { success: 0, failure: 0 };
  private dataVersion = 0;
  private saveTimer: NodeJS.Timeout | null = null;
  private isWritingDisk = false;
  private pendingRewrite = false;
  private lastReconcileAt = 0;
  private overviewCache: { version: number; value: any } | null = null;
  private analyticsCache = new Map<string, { version: number; value: any }>();

  constructor() {
    this.loadFromDisk();
    const flushOnExit = () => this.flushSync();
    process.once('beforeExit', flushOnExit);
    process.once('SIGINT', flushOnExit);
    process.once('SIGTERM', flushOnExit);
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(STORE_FILE)) {
        const raw = fs.readFileSync(STORE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedAdminState>;
        this.adminPasscodeHash = parsed.adminPasscodeHash;
        this.adminPasscodeSalt = parsed.adminPasscodeSalt;
        if (Array.isArray(parsed.users)) {
          this.users = new Map(
            parsed.users.map((u) => [
              u.id,
              {
                ...u,
                role:
                  u.email.toLowerCase() === PRIMARY_ADMIN_EMAIL
                    ? 'admin'
                    : u.role || AuthService.getRoleForEmail(u.email),
              },
            ])
          );
        }
        if (Array.isArray(parsed.activities)) this.activities = parsed.activities;
        if (Array.isArray(parsed.conversations)) {
          this.conversations = new Map(parsed.conversations.map((c) => [c.id, c]));
        }
        if (Array.isArray(parsed.translations)) this.translations = parsed.translations;
        if (Array.isArray(parsed.documents)) this.documents = parsed.documents;
        if (Array.isArray(parsed.auditLogs)) this.auditLogs = parsed.auditLogs;
        if (parsed.settings) {
          this.settings = {
            ...DEFAULT_SETTINGS,
            ...parsed.settings,
            enabledFeatures: {
              ...DEFAULT_SETTINGS.enabledFeatures,
              ...(parsed.settings.enabledFeatures || {}),
            },
            aiModels: {
              ...DEFAULT_SETTINGS.aiModels,
              ...(parsed.settings.aiModels || {}),
            },
          };
        }
        if (Array.isArray(parsed.latencySamplesMs)) {
          this.latencySamplesMs = parsed.latencySamplesMs.slice(-200);
        }
        if (parsed.requestOutcomes) {
          this.requestOutcomes = {
            success: Number(parsed.requestOutcomes.success) || 0,
            failure: Number(parsed.requestOutcomes.failure) || 0,
          };
        }
      }
    } catch (err) {
      console.error('Failed to load admin-store.json:', err);
    }

    // Ensure real registered users from AuthService are reflected in users map
    this.reconcileAuthUsers();
  }

  private reconcileAuthUsers(force = false) {
    const now = Date.now();
    if (!force && now - this.lastReconcileAt < 5000) {
      return;
    }
    this.lastReconcileAt = now;
    let changed = false;
    for (const authUser of AuthService.getAllUsers()) {
      if (authUser.isDemo) continue;
      if (!this.users.has(authUser.id)) {
        this.users.set(authUser.id, {
          id: authUser.id,
          name: authUser.name,
          email: authUser.email,
          role: authUser.role,
          provider: authUser.provider,
          status: 'active',
          createdAt: authUser.createdAt,
          lastActiveAt: authUser.createdAt,
          preferredLanguage: 'ur',
          theme: 'dark',
          fontSize: 'md',
          voicePreference: 'Kore',
          mostRecentFeature: 'Login',
          stats: {
            conversationsCount: 0,
            searchesCount: 0,
            translationsCount: 0,
            documentsCount: 0,
            aiRequestsCount: 0,
            featuresUsed: [],
            languagesUsed: [],
          },
        });
        changed = true;
      } else {
        const existing = this.users.get(authUser.id)!;
        if (existing.role !== authUser.role) {
          existing.role = authUser.role;
          changed = true;
        }
      }
    }
    if (changed) this.saveToDisk();
  }

  private buildPersistPayload(): string {
    const payload: PersistedAdminState = {
      adminPasscodeHash: this.adminPasscodeHash,
      adminPasscodeSalt: this.adminPasscodeSalt,
      users: Array.from(this.users.values()),
      activities: this.activities.slice(0, 2000),
      conversations: Array.from(this.conversations.values()),
      translations: this.translations.slice(0, 1000),
      documents: this.documents.slice(0, 500),
      auditLogs: this.auditLogs.slice(0, 500),
      settings: this.settings,
      latencySamplesMs: this.latencySamplesMs.slice(-200),
      requestOutcomes: this.requestOutcomes,
    };
    return JSON.stringify(payload);
  }

  private saveToDisk() {
    this.dataVersion += 1;
    this.overviewCache = null;
    this.analyticsCache.clear();

    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.writeDiskAsync();
    }, 400);
  }

  private async writeDiskAsync(): Promise<void> {
    if (this.isWritingDisk) {
      this.pendingRewrite = true;
      return;
    }
    this.isWritingDisk = true;
    try {
      const json = this.buildPersistPayload();
      await fs.promises.writeFile(STORE_FILE, json, 'utf-8');
    } catch (err) {
      console.error('Failed to persist admin-store.json:', err);
    } finally {
      this.isWritingDisk = false;
      if (this.pendingRewrite) {
        this.pendingRewrite = false;
        void this.writeDiskAsync();
      }
    }
  }

  public flushSync(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      try {
        fs.writeFileSync(STORE_FILE, this.buildPersistPayload(), 'utf-8');
      } catch (err) {
        console.error('Failed to flush admin-store.json:', err);
      }
    }
  }

  // --- Admin Auth & Bootstrap ---

  public isAuthorizedAdminEmail(email: string): boolean {
    const clean = (email || '').trim().toLowerCase();
    if (!clean) return false;
    if (clean === PRIMARY_ADMIN_EMAIL) return true;
    const role = AuthService.getRoleForEmail(clean);
    return role === 'admin';
  }

  public hasPasscodeConfigured(): boolean {
    return Boolean(process.env.ADMIN_PASSCODE?.trim() || (this.adminPasscodeHash && this.adminPasscodeSalt));
  }

  public setupInitialPasscode(
    email: string,
    passcode: string
  ): { success: true; token: string; admin: AdminUser } | { success: false; error: string } {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanEmail !== PRIMARY_ADMIN_EMAIL) {
      return {
        success: false,
        error: `Only the primary owner (${PRIMARY_ADMIN_EMAIL}) can initialize the admin passcode.`,
      };
    }
    if (this.hasPasscodeConfigured()) {
      return {
        success: false,
        error: 'Administrator passcode is already configured. Please sign in normally.',
      };
    }
    if (!passcode || passcode.length < 8) {
      return {
        success: false,
        error: 'Passcode must be at least 8 characters long.',
      };
    }

    const { salt, hash } = hashPasscode(passcode);
    this.adminPasscodeSalt = salt;
    this.adminPasscodeHash = hash;
    this.auditLogs.unshift({
      id: `audit_${Date.now()}`,
      adminEmail: cleanEmail,
      action: 'admin_setup',
      targetType: 'session',
      details: 'Initial administrator passcode configured securely.',
      timestamp: new Date().toISOString(),
    });
    this.saveToDisk();

    return this.createAdminSession(cleanEmail, 'Eman (Administrator)');
  }

  private createAdminSession(email: string, name?: string): { success: true; token: string; admin: AdminUser } {
    const cleanEmail = email.trim().toLowerCase();
    const admin: AdminUser = {
      id: cleanEmail === PRIMARY_ADMIN_EMAIL ? 'adm_owner' : `adm_${crypto.createHash('sha256').update(cleanEmail).digest('hex').slice(0, 10)}`,
      name: name || (cleanEmail === PRIMARY_ADMIN_EMAIL ? 'Eman (System Owner)' : cleanEmail.split('@')[0]),
      email: cleanEmail,
      role: 'super_admin',
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };

    const token = 'adm_tok_' + crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    this.adminSessions.set(token, { admin, expiresAt });

    this.auditLogs.unshift({
      id: `audit_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      adminEmail: cleanEmail,
      action: 'admin_login',
      targetType: 'session',
      details: 'Administrator authenticated via admin gateway.',
      timestamp: new Date().toISOString(),
    });
    this.saveToDisk();

    return { success: true, token, admin };
  }

  public authenticateAdmin(email: string, password: string): { token: string; admin: AdminUser } | null {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!this.isAuthorizedAdminEmail(cleanEmail) || !password) {
      return null;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    let valid = false;

    if (envPasscode) {
      const bufA = crypto.createHash('sha256').update(password).digest();
      const bufB = crypto.createHash('sha256').update(envPasscode).digest();
      valid = crypto.timingSafeEqual(bufA, bufB);
    } else if (this.adminPasscodeHash && this.adminPasscodeSalt) {
      valid = verifyPasscodeHash(password, this.adminPasscodeSalt, this.adminPasscodeHash);
    }

    if (!valid) {
      return null;
    }

    const session = this.createAdminSession(cleanEmail);
    return { token: session.token, admin: session.admin };
  }

  public authenticateVerifiedAdminIdentity(user: {
    email: string;
    name?: string;
    role?: UserRole;
    emailVerified?: boolean;
  }): { token: string; admin: AdminUser } | null {
    const cleanEmail = (user.email || '').trim().toLowerCase();
    if (!cleanEmail || user.emailVerified === false) return null;
    if (cleanEmail !== PRIMARY_ADMIN_EMAIL && user.role !== 'admin') {
      return null;
    }
    const session = this.createAdminSession(cleanEmail, user.name);
    return { token: session.token, admin: session.admin };
  }

  public verifyAdminToken(token: string): AdminUser | null {
    if (!token) return null;
    const session = this.adminSessions.get(token);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      this.adminSessions.delete(token);
      return null;
    }
    return session.admin;
  }

  public invalidateAdminToken(token: string): void {
    const session = this.adminSessions.get(token);
    if (session) {
      this.auditLogs.unshift({
        id: `audit_${Date.now()}`,
        adminEmail: session.admin.email,
        action: 'admin_logout',
        targetType: 'session',
        details: 'Administrator logged out.',
        timestamp: new Date().toISOString(),
      });
      this.adminSessions.delete(token);
      this.saveToDisk();
    }
  }

  // --- Telemetry & Live User Synchronization ---

  public recordApiPerformance(latencyMs: number, success: boolean): void {
    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      this.latencySamplesMs.push(Math.round(latencyMs));
      if (this.latencySamplesMs.length > 200) {
        this.latencySamplesMs.shift();
      }
    }
    if (success) {
      this.requestOutcomes.success += 1;
    } else {
      this.requestOutcomes.failure += 1;
    }
  }

  public syncUserFromClient(user: {
    id: string;
    name: string;
    email: string;
    role?: UserRole;
    provider?: string;
    preferredLanguage?: string;
    theme?: string;
    fontSize?: string;
  }): AppUserRecord {
    const existing = this.users.get(user.id);
    const now = new Date().toISOString();
    const resolvedRole: UserRole =
      (user.email || '').trim().toLowerCase() === PRIMARY_ADMIN_EMAIL
        ? 'admin'
        : user.role || AuthService.getRoleForEmail(user.email);

    if (existing) {
      existing.name = user.name || existing.name;
      existing.email = user.email || existing.email;
      existing.role = resolvedRole;
      existing.lastActiveAt = now;
      if (user.preferredLanguage) existing.preferredLanguage = user.preferredLanguage;
      if (user.theme) existing.theme = user.theme;
      if (user.fontSize) existing.fontSize = user.fontSize;
      this.saveToDisk();
      return existing;
    }

    const newUser: AppUserRecord = {
      id: user.id,
      name: user.name || 'PakLingo User',
      email: user.email || 'user@paklingo.local',
      role: resolvedRole,
      provider: (user.provider as any) || 'email',
      status: 'active',
      createdAt: now,
      lastActiveAt: now,
      preferredLanguage: user.preferredLanguage || 'ur',
      theme: user.theme || 'dark',
      fontSize: user.fontSize || 'md',
      voicePreference: 'Kore',
      mostRecentFeature: 'Home',
      stats: {
        conversationsCount: 0,
        searchesCount: 0,
        translationsCount: 0,
        documentsCount: 0,
        aiRequestsCount: 0,
        featuresUsed: [],
        languagesUsed: user.preferredLanguage ? [user.preferredLanguage] : [],
      },
    };

    this.users.set(newUser.id, newUser);
    this.saveToDisk();
    return newUser;
  }

  public recordActivity(activity: {
    userId: string;
    userName: string;
    userEmail: string;
    type: 'chat' | 'search' | 'translation' | 'document' | 'tool_use' | 'settings_change' | 'auth';
    feature: string;
    language?: string;
    summary: string;
    details?: Record<string, any>;
  }): UserActivityEvent {
    const event: UserActivityEvent = {
      id: `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: activity.userId,
      userName: activity.userName,
      userEmail: activity.userEmail,
      type: activity.type,
      feature: activity.feature,
      language: activity.language || 'ur',
      summary: activity.summary,
      details: activity.details,
      timestamp: new Date().toISOString(),
    };

    this.activities.unshift(event);
    if (this.activities.length > 2000) {
      this.activities.pop();
    }

    const u = this.users.get(activity.userId);
    if (u) {
      u.lastActiveAt = event.timestamp;
      u.mostRecentFeature = activity.feature;
      u.stats.aiRequestsCount += 1;

      if (activity.type === 'chat') u.stats.conversationsCount += 1;
      if (activity.type === 'search') u.stats.searchesCount += 1;
      if (activity.type === 'translation') u.stats.translationsCount += 1;
      if (activity.type === 'document') u.stats.documentsCount += 1;

      if (!u.stats.featuresUsed.includes(activity.feature)) {
        u.stats.featuresUsed.push(activity.feature);
      }
      if (activity.language && !u.stats.languagesUsed.includes(activity.language)) {
        u.stats.languagesUsed.push(activity.language);
      }
    }

    this.saveToDisk();
    return event;
  }

  public recordConversation(record: {
    id?: string;
    userId: string;
    userName: string;
    userEmail: string;
    title: string;
    category: string;
    language: string;
    messages: Array<{ sender: 'user' | 'assistant' | 'system'; text: string }>;
  }): ConversationRecord {
    const convId = record.id || `conv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const conv: ConversationRecord = {
      id: convId,
      userId: record.userId,
      userName: record.userName,
      userEmail: record.userEmail,
      title: record.title,
      category: record.category,
      language: record.language,
      messageCount: record.messages.length,
      createdAt: this.conversations.get(convId)?.createdAt || now,
      updatedAt: now,
      messages: record.messages.map((m, idx) => ({
        id: `m_${idx}_${Date.now()}`,
        sender: m.sender,
        text: m.text,
        timestamp: now,
      })),
    };

    this.conversations.set(convId, conv);
    this.recordActivity({
      userId: record.userId,
      userName: record.userName,
      userEmail: record.userEmail,
      type: 'chat',
      feature: record.category || 'Chat Assistant',
      language: record.language,
      summary: `Conversation: "${record.title.slice(0, 60)}"`,
    });

    return conv;
  }

  public recordTranslation(record: Omit<TranslationRecord, 'id' | 'timestamp'>): TranslationRecord {
    const tr: TranslationRecord = {
      ...record,
      id: `tr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.translations.unshift(tr);
    if (this.translations.length > 1000) this.translations.pop();

    this.recordActivity({
      userId: record.userId,
      userName: record.userName,
      userEmail: record.userEmail,
      type: 'translation',
      feature: record.tool || 'Live Translator',
      language: record.targetLang,
      summary: `Translated ${record.charCount} chars from ${record.sourceLang.toUpperCase()} to ${record.targetLang.toUpperCase()}`,
    });

    return tr;
  }

  public recordDocument(record: Omit<DocumentRecord, 'id' | 'timestamp'>): DocumentRecord {
    const doc: DocumentRecord = {
      ...record,
      id: `doc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.documents.unshift(doc);
    if (this.documents.length > 500) this.documents.pop();

    this.recordActivity({
      userId: record.userId,
      userName: record.userName,
      userEmail: record.userEmail,
      type: 'document',
      feature: record.feature,
      language: record.language,
      summary: `Analyzed document: ${record.fileName} (${record.fileSize})`,
    });

    return doc;
  }

  // --- Admin Queries & Operations (100% Real Data) ---

  public getOverview() {
    this.reconcileAuthUsers();
    if (this.overviewCache && this.overviewCache.version === this.dataVersion) {
      return this.overviewCache.value;
    }
    const userList = Array.from(this.users.values());
    const totalUsers = userList.length;
    const activeUsers = userList.filter((u) => u.status === 'active').length;

    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const newUsers = userList.filter((u) => new Date(u.createdAt).getTime() > thirtyDaysAgo).length;
    const returningUsers = Math.max(0, totalUsers - newUsers);

    let totalConversations = 0;
    let totalSearches = 0;
    let totalTranslations = 0;
    let totalDocuments = 0;
    let totalAiRequests = 0;

    for (const u of userList) {
      totalConversations += u.stats.conversationsCount;
      totalSearches += u.stats.searchesCount;
      totalTranslations += u.stats.translationsCount;
      totalDocuments += u.stats.documentsCount;
      totalAiRequests += u.stats.aiRequestsCount;
    }

    const featureCount: Record<string, number> = {};
    const languageCount: Record<string, number> = {};

    for (const act of this.activities) {
      if (act.feature) {
        featureCount[act.feature] = (featureCount[act.feature] || 0) + 1;
      }
      if (act.language) {
        languageCount[act.language] = (languageCount[act.language] || 0) + 1;
      }
    }

    const mostUsedFeatures = Object.entries(featureCount)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const mostUsedLanguages = Object.entries(languageCount)
      .map(([language, count]) => ({ language, count }))
      .sort((a, b) => b.count - a.count);

    const overviewResult = {
      stats: {
        totalUsers,
        activeUsers,
        newUsers,
        returningUsers,
        totalConversations: Math.max(totalConversations, this.conversations.size),
        totalSearches,
        totalTranslations: Math.max(totalTranslations, this.translations.length),
        totalDocumentsProcessed: Math.max(totalDocuments, this.documents.length),
        totalAiRequests: Math.max(totalAiRequests, this.activities.length),
      },
      mostUsedFeatures,
      mostUsedLanguages,
      recentActivity: this.activities.slice(0, 15),
    };
    this.overviewCache = { version: this.dataVersion, value: overviewResult };
    return overviewResult;
  }

  public getUsers(options: {
    search?: string;
    status?: string;
    language?: string;
    sortBy?: 'createdAt' | 'lastActiveAt' | 'name' | 'aiRequestsCount';
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }) {
    this.reconcileAuthUsers();
    let list = Array.from(this.users.values());

    if (options.search && options.search.trim()) {
      const q = options.search.trim().toLowerCase();
      list = list.filter(
        (u) =>
          u.id.toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.preferredLanguage.toLowerCase().includes(q)
      );
    }

    if (options.status && options.status !== 'all') {
      list = list.filter((u) => u.status === options.status);
    }

    if (options.language && options.language !== 'all') {
      list = list.filter((u) => u.preferredLanguage.toLowerCase() === options.language?.toLowerCase());
    }

    const sortBy = options.sortBy || 'lastActiveAt';
    const isAsc = options.sortOrder === 'asc';

    list.sort((a, b) => {
      let valA: any = a[sortBy as keyof AppUserRecord] ?? a.stats?.aiRequestsCount;
      let valB: any = b[sortBy as keyof AppUserRecord] ?? b.stats?.aiRequestsCount;
      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();
      if (valA < valB) return isAsc ? -1 : 1;
      if (valA > valB) return isAsc ? 1 : -1;
      return 0;
    });

    const page = Math.max(1, options.page || 1);
    const limit = Math.max(1, Math.min(options.limit || 20, 100));
    const total = list.length;
    const paginated = list.slice((page - 1) * limit, page * limit);

    return {
      users: paginated,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  public getUserDetail(id: string) {
    this.reconcileAuthUsers();
    const user = this.users.get(id);
    if (!user) return null;

    return {
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        provider: user.provider,
        createdAt: user.createdAt,
        lastActiveAt: user.lastActiveAt,
      },
      usage: { ...user.stats },
      preferences: {
        selectedTheme: user.theme,
        fontSizePreference: user.fontSize,
        languagePreference: user.preferredLanguage,
        voicePreference: user.voicePreference,
      },
      activity: {
        recentActivities: this.activities.filter((a) => a.userId === id).slice(0, 20),
        recentConversations: Array.from(this.conversations.values())
          .filter((c) => c.userId === id)
          .slice(0, 10),
        recentTranslations: this.translations.filter((t) => t.userId === id).slice(0, 10),
        recentDocuments: this.documents.filter((d) => d.userId === id).slice(0, 10),
      },
    };
  }

  public setUserStatus(id: string, status: 'active' | 'deactivated', adminEmail: string) {
    const user = this.users.get(id);
    if (!user) return null;
    if (user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL && status === 'deactivated') {
      return null;
    }

    user.status = status;
    this.auditLogs.unshift({
      id: `audit_${Date.now()}`,
      adminEmail,
      action: status === 'active' ? 'user_reactivated' : 'user_deactivated',
      targetType: 'user',
      targetId: id,
      details: `User "${user.name}" (${user.email}) status changed to ${status}`,
      timestamp: new Date().toISOString(),
    });
    this.saveToDisk();

    return user;
  }

  public setUserRole(id: string, role: UserRole, adminEmail: string): AppUserRecord | null {
    const user = this.users.get(id);
    if (!user) return null;
    if (user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL && role !== 'admin') {
      return user;
    }

    user.role = role;
    AuthService.setUserRole(user.email, role);
    this.auditLogs.unshift({
      id: `audit_${Date.now()}`,
      adminEmail,
      action: 'user_role_updated',
      targetType: 'user',
      targetId: id,
      details: `User "${user.name}" (${user.email}) role set to ${role}`,
      timestamp: new Date().toISOString(),
    });
    this.saveToDisk();
    return user;
  }

  public getConversations(options: {
    search?: string;
    category?: string;
    language?: string;
    page?: number;
    limit?: number;
  }) {
    let list = Array.from(this.conversations.values());

    if (options.search && options.search.trim()) {
      const q = options.search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.userName.toLowerCase().includes(q) ||
          c.userEmail.toLowerCase().includes(q) ||
          c.messages.some((m) => m.text.toLowerCase().includes(q))
      );
    }

    if (options.category && options.category !== 'all') {
      list = list.filter((c) => c.category.toLowerCase().includes(options.category!.toLowerCase()));
    }

    if (options.language && options.language !== 'all') {
      list = list.filter((c) => c.language.toLowerCase().includes(options.language!.toLowerCase()));
    }

    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    const page = Math.max(1, options.page || 1);
    const limit = Math.max(1, Math.min(options.limit || 15, 50));
    const total = list.length;
    const paginated = list.slice((page - 1) * limit, page * limit);

    return {
      conversations: paginated,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  public getConversationById(id: string) {
    return this.conversations.get(id) || null;
  }

  public getTranslations(options: {
    search?: string;
    sourceLang?: string;
    targetLang?: string;
    page?: number;
    limit?: number;
  }) {
    let list = [...this.translations];

    if (options.search && options.search.trim()) {
      const q = options.search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.userName.toLowerCase().includes(q) ||
          t.sourceTextSnippet.toLowerCase().includes(q) ||
          t.translatedSnippet.toLowerCase().includes(q)
      );
    }

    if (options.sourceLang && options.sourceLang !== 'all') {
      list = list.filter((t) => t.sourceLang === options.sourceLang);
    }

    if (options.targetLang && options.targetLang !== 'all') {
      list = list.filter((t) => t.targetLang === options.targetLang);
    }

    const page = Math.max(1, options.page || 1);
    const limit = Math.max(1, Math.min(options.limit || 15, 50));
    const total = list.length;
    const paginated = list.slice((page - 1) * limit, page * limit);

    return {
      translations: paginated,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  public getDocuments(options: {
    search?: string;
    status?: string;
    feature?: string;
    page?: number;
    limit?: number;
  }) {
    let list = [...this.documents];

    if (options.search && options.search.trim()) {
      const q = options.search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          d.fileName.toLowerCase().includes(q) ||
          d.userName.toLowerCase().includes(q) ||
          d.summary.toLowerCase().includes(q)
      );
    }

    if (options.status && options.status !== 'all') {
      list = list.filter((d) => d.processingStatus === options.status);
    }

    if (options.feature && options.feature !== 'all') {
      list = list.filter((d) => d.feature.toLowerCase().includes(options.feature!.toLowerCase()));
    }

    const page = Math.max(1, options.page || 1);
    const limit = Math.max(1, Math.min(options.limit || 15, 50));
    const total = list.length;
    const paginated = list.slice((page - 1) * limit, page * limit);

    return {
      documents: paginated,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  public getAnalytics(timeframe: 'day' | 'week' | 'month' | 'all' = 'week') {
    const cachedAnalytics = this.analyticsCache.get(timeframe);
    if (cachedAnalytics && cachedAnalytics.version === this.dataVersion) {
      return cachedAnalytics.value;
    }

    const now = Date.now();
    const cutoffMs =
      timeframe === 'day'
        ? now - 24 * 3600 * 1000
        : timeframe === 'week'
          ? now - 7 * 24 * 3600 * 1000
          : timeframe === 'month'
            ? now - 30 * 24 * 3600 * 1000
            : 0;

    const filteredActivities = this.activities.filter(
      (a) => !cutoffMs || new Date(a.timestamp).getTime() >= cutoffMs
    );

    const topicCounts = new Map<string, { topic: string; count: number; category: string }>();
    const featureCounts = new Map<string, number>();
    const langCounts = new Map<string, number>();

    for (const act of filteredActivities) {
      featureCounts.set(act.feature, (featureCounts.get(act.feature) || 0) + 1);
      if (act.language) {
        langCounts.set(act.language, (langCounts.get(act.language) || 0) + 1);
      }
      if (act.summary) {
        const key = act.summary.slice(0, 70);
        const existing = topicCounts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          topicCounts.set(key, { topic: key, count: 1, category: act.feature });
        }
      }
    }

    const totalActs = filteredActivities.length || 1;
    const featureUsageStats = Array.from(featureCounts.entries())
      .map(([feature, count]) => ({
        feature,
        count,
        percentage: Math.round((count / totalActs) * 100),
        trend: 'Live',
      }))
      .sort((a, b) => b.count - a.count);

    const LANG_META: Record<string, { name: string; native: string }> = {
      ur: { name: 'Urdu', native: 'اردو' },
      en: { name: 'English', native: 'English' },
      roman_ur: { name: 'Roman Urdu', native: 'Roman Urdu' },
      pa: { name: 'Punjabi', native: 'پنجابی' },
      sd: { name: 'Sindhi', native: 'سنڌي' },
      ps: { name: 'Pashto', native: 'پښتو' },
      bal: { name: 'Balochi', native: 'بلوچی' },
      skr: { name: 'Saraiki', native: 'سرائیکی' },
      hnd: { name: 'Hindko', native: 'ہندکو' },
      ks: { name: 'Kashmiri', native: 'کشمیری' },
      brh: { name: 'Brahui', native: 'براہوئی' },
    };

    const languageUsageStats = Array.from(langCounts.entries())
      .map(([code, count]) => ({
        code,
        name: LANG_META[code]?.name || code,
        native: LANG_META[code]?.native || code,
        share: Math.round((count / totalActs) * 100),
        requestCount: count,
      }))
      .sort((a, b) => b.requestCount - a.requestCount);

    // Real language pairs computed from persisted translations
    const pairCounts = new Map<string, number>();
    for (const tr of this.translations) {
      if (cutoffMs && new Date(tr.timestamp).getTime() < cutoffMs) continue;
      const label = `${(LANG_META[tr.sourceLang]?.name || tr.sourceLang).toUpperCase()} -> ${(LANG_META[tr.targetLang]?.name || tr.targetLang).toUpperCase()}`;
      pairCounts.set(label, (pairCounts.get(label) || 0) + 1);
    }
    const languagePairs = Array.from(pairCounts.entries())
      .map(([pair, count]) => ({ pair, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // 7-day rolling timeline built from real activity timestamps
    const dayBuckets: Array<{ date: string; key: string; requests: number; usersSet: Set<string>; translations: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 24 * 3600 * 1000);
      dayBuckets.push({
        date: d.toLocaleDateString('en-US', { weekday: 'short' }),
        key: d.toISOString().slice(0, 10),
        requests: 0,
        usersSet: new Set<string>(),
        translations: 0,
      });
    }

    for (const act of filteredActivities) {
      const dayKey = act.timestamp.slice(0, 10);
      const bucket = dayBuckets.find((b) => b.key === dayKey);
      if (bucket) {
        bucket.requests += 1;
        bucket.usersSet.add(act.userId);
        if (act.type === 'translation') bucket.translations += 1;
      }
    }

    const activityTimeline = dayBuckets.map((b) => ({
      date: b.date,
      requests: b.requests,
      users: b.usersSet.size,
      translations: b.translations,
    }));

    const avgLatency =
      this.latencySamplesMs.length > 0
        ? Math.round(
            this.latencySamplesMs.reduce((a, b) => a + b, 0) / this.latencySamplesMs.length
          )
        : 0;
    const totalOutcomes = this.requestOutcomes.success + this.requestOutcomes.failure;
    const successRate =
      totalOutcomes > 0
        ? `${((this.requestOutcomes.success / totalOutcomes) * 100).toFixed(1)}%`
        : '—';

    const analyticsResult = {
      timeframe,
      mostSearchedTopics: Array.from(topicCounts.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      featureUsageStats,
      languageUsageStats,
      languagePairs,
      activityTimeline,
      summary: {
        totalQueries: filteredActivities.length,
        averageResponseTimeMs: avgLatency,
        cacheHitRate: '—',
        successRate,
      },
    };
    this.analyticsCache.set(timeframe, { version: this.dataVersion, value: analyticsResult });
    return analyticsResult;
  }

  public globalSearch(query: string) {
    if (!query || !query.trim()) {
      return { users: [], conversations: [], translations: [], documents: [], activities: [], totalMatches: 0 };
    }

    const q = query.trim().toLowerCase();

    const matchedUsers = Array.from(this.users.values())
      .filter((u) => u.id.toLowerCase().includes(q) || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
      .slice(0, 6);

    const matchedConversations = Array.from(this.conversations.values())
      .filter((c) => c.title.toLowerCase().includes(q) || c.userName.toLowerCase().includes(q) || c.messages.some((m) => m.text.toLowerCase().includes(q)))
      .slice(0, 6);

    const matchedTranslations = this.translations
      .filter((t) => t.sourceTextSnippet.toLowerCase().includes(q) || t.translatedSnippet.toLowerCase().includes(q))
      .slice(0, 6);

    const matchedDocuments = this.documents
      .filter((d) => d.fileName.toLowerCase().includes(q) || d.summary.toLowerCase().includes(q))
      .slice(0, 6);

    const matchedActivities = this.activities
      .filter((a) => a.summary.toLowerCase().includes(q) || a.feature.toLowerCase().includes(q) || a.userName.toLowerCase().includes(q))
      .slice(0, 6);

    return {
      query,
      users: matchedUsers,
      conversations: matchedConversations,
      translations: matchedTranslations,
      documents: matchedDocuments,
      activities: matchedActivities,
      totalMatches:
        matchedUsers.length +
        matchedConversations.length +
        matchedTranslations.length +
        matchedDocuments.length +
        matchedActivities.length,
    };
  }

  public exportData(
    type: 'users' | 'activity' | 'conversations' | 'documents',
    format: 'csv' | 'json',
    adminEmail: string
  ) {
    this.auditLogs.unshift({
      id: `audit_${Date.now()}`,
      adminEmail,
      action: 'export_data',
      targetType: 'export',
      details: `Administrative data export: "${type}" formatted as ${format.toUpperCase()}`,
      timestamp: new Date().toISOString(),
    });
    this.saveToDisk();

    if (type === 'users') {
      const sanitizedUsers = Array.from(this.users.values()).map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        provider: u.provider,
        createdAt: u.createdAt,
        lastActiveAt: u.lastActiveAt,
        preferredLanguage: u.preferredLanguage,
        theme: u.theme,
        fontSize: u.fontSize,
        totalAiRequests: u.stats.aiRequestsCount,
      }));
      if (format === 'json') return JSON.stringify(sanitizedUsers, null, 2);
      const headers = ['User ID', 'Name', 'Email', 'Role', 'Status', 'Provider', 'Created At', 'Last Active', 'Language', 'AI Requests'];
      const rows = sanitizedUsers.map((u) => [
        u.id,
        `"${u.name.replace(/"/g, '""')}"`,
        `"${u.email.replace(/"/g, '""')}"`,
        u.role,
        u.status,
        u.provider,
        u.createdAt,
        u.lastActiveAt,
        u.preferredLanguage,
        u.totalAiRequests,
      ]);
      return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    }

    if (type === 'activity') {
      const sanitized = this.activities.map((a) => ({
        id: a.id,
        userId: a.userId,
        userName: a.userName,
        type: a.type,
        feature: a.feature,
        language: a.language,
        summary: a.summary,
        timestamp: a.timestamp,
      }));
      if (format === 'json') return JSON.stringify(sanitized, null, 2);
      const headers = ['Activity ID', 'User ID', 'User Name', 'Type', 'Feature', 'Language', 'Summary', 'Timestamp'];
      const rows = sanitized.map((a) => [
        a.id,
        a.userId,
        `"${a.userName.replace(/"/g, '""')}"`,
        a.type,
        `"${a.feature.replace(/"/g, '""')}"`,
        a.language,
        `"${a.summary.replace(/"/g, '""')}"`,
        a.timestamp,
      ]);
      return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    }

    if (type === 'conversations') {
      const sanitized = Array.from(this.conversations.values()).map((c) => ({
        id: c.id,
        userId: c.userId,
        userName: c.userName,
        title: c.title,
        category: c.category,
        language: c.language,
        messageCount: c.messageCount,
        createdAt: c.createdAt,
      }));
      if (format === 'json') return JSON.stringify(sanitized, null, 2);
      const headers = ['Conversation ID', 'User ID', 'User Name', 'Title', 'Category', 'Language', 'Message Count', 'Created At'];
      const rows = sanitized.map((c) => [
        c.id,
        c.userId,
        `"${c.userName.replace(/"/g, '""')}"`,
        `"${c.title.replace(/"/g, '""')}"`,
        `"${c.category.replace(/"/g, '""')}"`,
        c.language,
        c.messageCount,
        c.createdAt,
      ]);
      return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    }

    const sanitized = this.documents.map((d) => ({
      id: d.id,
      userId: d.userId,
      userName: d.userName,
      fileName: d.fileName,
      fileSize: d.fileSize,
      status: d.processingStatus,
      feature: d.feature,
      language: d.language,
      timestamp: d.timestamp,
    }));
    if (format === 'json') return JSON.stringify(sanitized, null, 2);
    const headers = ['Document ID', 'User ID', 'User Name', 'File Name', 'Size', 'Status', 'Feature', 'Language', 'Timestamp'];
    const rows = sanitized.map((d) => [
      d.id,
      d.userId,
      `"${d.userName.replace(/"/g, '""')}"`,
      `"${d.fileName.replace(/"/g, '""')}"`,
      d.fileSize,
      d.status,
      `"${d.feature.replace(/"/g, '""')}"`,
      d.language,
      d.timestamp,
    ]);
    return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  }

  public getSystemInfo() {
    return {
      version: '2.5.0',
      nodeVersion: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryUsage: process.memoryUsage(),
      environment: process.env.NODE_ENV || 'development',
      serverTime: new Date().toISOString(),
      geminiConfigured: Boolean(getGeminiApiKey()),
      databaseStatus: 'healthy',
      activeAdminSessions: this.adminSessions.size,
      totalRegisteredUsers: this.users.size,
      totalLoggedActivities: this.activities.length,
      auditLogCount: this.auditLogs.length,
    };
  }

  public getSettings(): SystemSettingsConfig {
    return { ...this.settings };
  }

  public updateSettings(partial: Partial<SystemSettingsConfig>, adminEmail: string): SystemSettingsConfig {
    this.settings = {
      ...this.settings,
      ...partial,
      enabledFeatures: {
        ...this.settings.enabledFeatures,
        ...(partial.enabledFeatures || {}),
      },
      aiModels: {
        ...this.settings.aiModels,
        ...(partial.aiModels || {}),
      },
    };

    this.auditLogs.unshift({
      id: `audit_${Date.now()}`,
      adminEmail,
      action: 'settings_updated',
      targetType: 'system',
      details: 'System configuration updated by administrator',
      timestamp: new Date().toISOString(),
    });
    this.saveToDisk();

    return { ...this.settings };
  }

  public getAuditLogs(limit = 50): AdminAuditLog[] {
    return this.auditLogs.slice(0, limit);
  }
}

export const adminStore = new AdminStore();
