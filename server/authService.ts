import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type UserRole = 'student' | 'faculty' | 'admin';

export const PRIMARY_ADMIN_EMAIL = 'emank6024@gmail.com';

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash?: string;
  passwordSalt?: string;
  provider: 'email' | 'google';
  googleId?: string;
  avatar?: string;
  emailVerified: boolean;
  isDemo?: boolean;
  preferredLanguage?: string;
  verificationToken?: string | null;
  verificationTokenExpires?: number | null;
  resetToken?: string | null;
  resetTokenExpires?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface SanitizedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  provider: 'email' | 'google';
  avatar?: string;
  emailVerified: boolean;
  isDemo?: boolean;
  preferredLanguage?: string;
  createdAt: string;
}

export interface StoredSession {
  token: string;
  userId: string;
  isDemo?: boolean;
  createdAt: number;
  expiresAt: number;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch (e) {
    console.error('Failed to create data directory:', e);
  }
}

let usersCache: Map<string, StoredUser> = new Map();
let sessionsCache: Map<string, StoredSession> = new Map();

function normalizeRole(email: string, role?: string): UserRole {
  if (email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL) {
    return 'admin';
  }
  if (role === 'admin' || role === 'faculty' || role === 'student') {
    return role;
  }
  return 'student';
}

function loadUsers(): void {
  try {
    if (fs.existsSync(USERS_FILE)) {
      const data = fs.readFileSync(USERS_FILE, 'utf-8');
      const users: StoredUser[] = JSON.parse(data);
      usersCache = new Map(
        users.map((u) => [
          u.id,
          {
            ...u,
            role: normalizeRole(u.email, u.role),
          },
        ])
      );
    } else {
      usersCache = new Map();
      saveUsers();
    }
  } catch (err) {
    console.error('Failed to read users file:', err);
    usersCache = new Map();
  }
}

function saveUsers(): void {
  try {
    const list = Array.from(usersCache.values());
    fs.writeFileSync(USERS_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to save users file:', err);
  }
}

function loadSessions(): void {
  try {
    if (fs.existsSync(SESSIONS_FILE)) {
      const data = fs.readFileSync(SESSIONS_FILE, 'utf-8');
      const sessions: StoredSession[] = JSON.parse(data);
      const now = Date.now();
      sessionsCache = new Map(
        sessions.filter((s) => s.expiresAt > now).map((s) => [s.token, s])
      );
    } else {
      sessionsCache = new Map();
      saveSessions();
    }
  } catch (err) {
    console.error('Failed to read sessions file:', err);
    sessionsCache = new Map();
  }
}

function saveSessions(): void {
  try {
    const list = Array.from(sessionsCache.values());
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to save sessions file:', err);
  }
}

loadUsers();
loadSessions();

export class AuthService {
  static hashPassword(password: string): { salt: string; hash: string } {
    const salt = crypto.randomBytes(32).toString('hex');
    const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
    return { salt, hash };
  }

  static verifyPassword(password: string, salt: string, storedHash: string): boolean {
    try {
      const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
      const bufA = Buffer.from(hash, 'hex');
      const bufB = Buffer.from(storedHash, 'hex');
      if (bufA.length !== bufB.length) return false;
      return crypto.timingSafeEqual(bufA, bufB);
    } catch {
      return false;
    }
  }

  static sanitizeUser(user: StoredUser): SanitizedUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: normalizeRole(user.email, user.role),
      provider: user.provider,
      avatar: user.avatar,
      emailVerified: user.emailVerified,
      isDemo: user.isDemo,
      preferredLanguage: user.preferredLanguage,
      createdAt: user.createdAt,
    };
  }

  static updateUserPreferences(
    userId: string,
    prefs: { preferredLanguage?: string },
    fallbackIdentity?: { email?: string; name?: string; provider?: 'email' | 'google'; emailVerified?: boolean; role?: UserRole }
  ): SanitizedUser | null {
    let user = usersCache.get(userId);
    if (!user && fallbackIdentity?.email) {
      const cleanEmail = fallbackIdentity.email.trim().toLowerCase();
      user = Array.from(usersCache.values()).find((u) => u.email === cleanEmail);
      if (!user) {
        const now = new Date().toISOString();
        user = {
          id: userId,
          email: cleanEmail,
          name: fallbackIdentity.name || cleanEmail.split('@')[0] || 'PakLingo User',
          role: normalizeRole(cleanEmail, fallbackIdentity.role),
          provider: fallbackIdentity.provider || 'email',
          emailVerified: Boolean(fallbackIdentity.emailVerified),
          createdAt: now,
          updatedAt: now,
        };
      }
    }
    if (!user) return null;

    if (prefs.preferredLanguage !== undefined) {
      user.preferredLanguage = prefs.preferredLanguage;
    }
    user.updatedAt = new Date().toISOString();
    usersCache.set(user.id, user);
    saveUsers();
    return this.sanitizeUser(user);
  }

  static getRoleForEmail(email: string): UserRole {
    const clean = (email || '').trim().toLowerCase();
    if (clean === PRIMARY_ADMIN_EMAIL) return 'admin';
    const user = this.getUserByEmail(clean);
    return user ? normalizeRole(clean, user.role) : 'student';
  }

  static setUserRole(userIdOrEmail: string, newRole: UserRole): SanitizedUser | null {
    const clean = (userIdOrEmail || '').trim().toLowerCase();
    const user =
      usersCache.get(userIdOrEmail) ||
      Array.from(usersCache.values()).find((u) => u.email.toLowerCase() === clean);
    if (!user) return null;
    if (user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL && newRole !== 'admin') {
      return this.sanitizeUser(user);
    }
    user.role = newRole;
    user.updatedAt = new Date().toISOString();
    usersCache.set(user.id, user);
    saveUsers();
    return this.sanitizeUser(user);
  }

  static getAllUsers(): SanitizedUser[] {
    return Array.from(usersCache.values()).map((u) => this.sanitizeUser(u));
  }

  static createSession(userId: string, isDemo = false): { token: string; expiresAt: number } {
    const token = 'pkt_' + crypto.randomBytes(48).toString('hex');
    const ttl = isDemo ? 4 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
    const expiresAt = Date.now() + ttl;
    const session: StoredSession = {
      token,
      userId,
      isDemo,
      createdAt: Date.now(),
      expiresAt,
    };
    sessionsCache.set(token, session);
    saveSessions();
    return { token, expiresAt };
  }

  /**
   * Creates an ephemeral student-only demo session stored server-side.
   * Never grants faculty or admin privileges.
   */
  static createDemoSession(): { token: string; user: SanitizedUser } {
    const demoId = 'demo_student_' + crypto.randomBytes(8).toString('hex');
    const now = new Date().toISOString();
    const demoUser: StoredUser = {
      id: demoId,
      email: `${demoId}@demo.paklingo.local`,
      name: 'Demo Learner',
      role: 'student',
      provider: 'email',
      emailVerified: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    };
    usersCache.set(demoId, demoUser);
    saveUsers();
    const { token } = this.createSession(demoId, true);
    return {
      token,
      user: this.sanitizeUser(demoUser),
    };
  }

  static getUserBySessionToken(token: string): SanitizedUser | null {
    if (!token) return null;
    const session = sessionsCache.get(token);
    if (!session) return null;

    if (Date.now() > session.expiresAt) {
      sessionsCache.delete(token);
      saveSessions();
      return null;
    }

    const user = usersCache.get(session.userId);
    if (!user) return null;

    return this.sanitizeUser(user);
  }

  static getUserByEmail(email: string): StoredUser | undefined {
    const clean = (email || '').trim().toLowerCase();
    return Array.from(usersCache.values()).find((u) => u.email === clean);
  }

  static getUserById(id: string): StoredUser | undefined {
    return usersCache.get(id);
  }

  static invalidateSession(token: string): void {
    if (sessionsCache.has(token)) {
      sessionsCache.delete(token);
      saveSessions();
    }
  }

  static invalidateAllUserSessions(userId: string): void {
    let changed = false;
    for (const [token, session] of sessionsCache.entries()) {
      if (session.userId === userId) {
        sessionsCache.delete(token);
        changed = true;
      }
    }
    if (changed) saveSessions();
  }

  static register(params: {
    email: string;
    password: string;
    confirmPassword: string;
    name?: string;
  }): {
    success: boolean;
    error?: string;
    message?: string;
    user?: SanitizedUser;
    token?: string;
  } {
    const email = (params.email || '').trim().toLowerCase();
    const password = params.password;
    const confirmPassword = params.confirmPassword;
    const rawName =
      params.name?.trim() || email.split('@')[0].replace(/[._]/g, ' ') || 'PakLingo User';
    const formattedName = rawName
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      return { success: false, error: 'Please provide a valid email address.' };
    }

    if (!password || password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters long.' };
    }

    if (password !== confirmPassword) {
      return { success: false, error: 'Passwords do not match. Please re-enter your password.' };
    }

    const existing = Array.from(usersCache.values()).find((u) => u.email === email);
    if (existing) {
      if (!existing.passwordHash) {
        const { salt, hash } = this.hashPassword(password);
        existing.passwordHash = hash;
        existing.passwordSalt = salt;
        existing.updatedAt = new Date().toISOString();
        if (formattedName && (!existing.name || existing.name === 'User' || existing.name === 'PakLingo User')) {
          existing.name = formattedName;
        }
        usersCache.set(existing.id, existing);
        saveUsers();

        const { token } = this.createSession(existing.id);
        return {
          success: true,
          user: this.sanitizeUser(existing),
          token,
          message: 'Password created and linked to your account successfully.',
        };
      }
      return {
        success: false,
        error: 'An account with this email address already exists. Please sign in with your email and password.',
      };
    }

    const { salt, hash } = this.hashPassword(password);
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000;

    const newUser: StoredUser = {
      id: 'usr_' + crypto.randomBytes(12).toString('hex'),
      email,
      name: formattedName,
      role: normalizeRole(email, 'student'),
      passwordHash: hash,
      passwordSalt: salt,
      provider: 'email',
      emailVerified: false,
      verificationToken,
      verificationTokenExpires,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    usersCache.set(newUser.id, newUser);
    saveUsers();

    const { token } = this.createSession(newUser.id);
    if (process.env.NODE_ENV !== 'production') {
      console.info(`[Auth] Verification issued for ${email}: /verify-email?token=${verificationToken}`);
    }

    return {
      success: true,
      user: this.sanitizeUser(newUser),
      token,
      message: 'Account created! Please check your email inbox for verification instructions.',
    };
  }

  static login(emailInput: string, passwordInput: string): {
    success: boolean;
    error?: string;
    user?: SanitizedUser;
    token?: string;
  } {
    const email = (emailInput || '').trim().toLowerCase();
    const password = passwordInput || '';

    if (!email || !password) {
      return { success: false, error: 'Please enter both your email and password.' };
    }

    const user = Array.from(usersCache.values()).find((u) => u.email === email);
    if (!user) {
      return { success: false, error: 'Incorrect email or password.' };
    }

    if (!user.passwordHash || !user.passwordSalt) {
      return {
        success: false,
        error: 'No password has been set for this account yet. Please continue with Google, or set a password using "Forgot password?".',
      };
    }

    const isValid = this.verifyPassword(password, user.passwordSalt, user.passwordHash);
    if (!isValid) {
      return { success: false, error: 'Incorrect email or password.' };
    }

    const { token } = this.createSession(user.id);
    return {
      success: true,
      user: this.sanitizeUser(user),
      token,
    };
  }

  static verifyEmail(token: string): { success: boolean; message?: string; error?: string } {
    if (!token || typeof token !== 'string') {
      return { success: false, error: 'Verification token is required.' };
    }

    const user = Array.from(usersCache.values()).find(
      (u) => u.verificationToken && u.verificationToken === token.trim()
    );

    if (!user) {
      return {
        success: false,
        error: 'The verification link is invalid or has already been used.',
      };
    }

    if (user.verificationTokenExpires && user.verificationTokenExpires < Date.now()) {
      return {
        success: false,
        error: 'This verification link has expired. Please request a new verification email.',
      };
    }

    user.emailVerified = true;
    user.verificationToken = null;
    user.verificationTokenExpires = null;
    user.updatedAt = new Date().toISOString();
    usersCache.set(user.id, user);
    saveUsers();

    return {
      success: true,
      message: 'Email address verified successfully! Your account is now fully verified.',
    };
  }

  static resendVerification(emailInput: string): {
    success: boolean;
    error?: string;
    message?: string;
  } {
    const email = (emailInput || '').trim().toLowerCase();
    const user = Array.from(usersCache.values()).find((u) => u.email === email);

    if (!user) {
      return {
        success: true,
        message: 'If an account exists with this email, a verification link has been sent.',
      };
    }

    if (user.emailVerified) {
      return { success: true, message: 'This email address is already verified.' };
    }

    const verificationToken = crypto.randomBytes(32).toString('hex');
    user.verificationToken = verificationToken;
    user.verificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000;
    user.updatedAt = new Date().toISOString();
    usersCache.set(user.id, user);
    saveUsers();

    if (process.env.NODE_ENV !== 'production') {
      console.info(`[Auth] Resent verification for ${email}: /verify-email?token=${verificationToken}`);
    }

    return {
      success: true,
      message: 'If your email is registered and unverified, a verification link has been issued.',
    };
  }

  static requestPasswordReset(emailInput: string): {
    success: boolean;
    error?: string;
    message?: string;
  } {
    const email = (emailInput || '').trim().toLowerCase();
    const user = Array.from(usersCache.values()).find((u) => u.email === email);

    if (!user) {
      return {
        success: true,
        message: 'If an account exists with this email, password reset instructions have been sent.',
      };
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetToken = resetToken;
    user.resetTokenExpires = Date.now() + 60 * 60 * 1000;
    user.updatedAt = new Date().toISOString();
    usersCache.set(user.id, user);
    saveUsers();

    if (process.env.NODE_ENV !== 'production') {
      console.info(`[Auth] Password reset issued for ${email}: /reset-password?token=${resetToken}`);
    }

    return {
      success: true,
      message: 'If an account exists with this email, password reset instructions have been sent.',
    };
  }

  static resetPassword(params: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }): { success: boolean; error?: string; message?: string } {
    const { token, newPassword, confirmPassword } = params;

    if (!token || typeof token !== 'string') {
      return { success: false, error: 'Password reset token is required.' };
    }

    if (!newPassword || newPassword.length < 6) {
      return { success: false, error: 'New password must be at least 6 characters long.' };
    }

    if (newPassword !== confirmPassword) {
      return { success: false, error: 'Passwords do not match. Please verify.' };
    }

    const user = Array.from(usersCache.values()).find(
      (u) => u.resetToken && u.resetToken === token.trim()
    );
    if (!user) {
      return {
        success: false,
        error: 'This password reset link is invalid or expired. Please request a new reset link.',
      };
    }

    if (user.resetTokenExpires && user.resetTokenExpires < Date.now()) {
      return {
        success: false,
        error: 'This password reset link has expired. Please request a new link.',
      };
    }

    const { salt, hash } = this.hashPassword(newPassword);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.resetToken = null;
    user.resetTokenExpires = null;
    user.updatedAt = new Date().toISOString();
    usersCache.set(user.id, user);
    saveUsers();

    this.invalidateAllUserSessions(user.id);

    return {
      success: true,
      message: 'Your password has been securely reset. You can now sign in with your new password.',
    };
  }

  static handleGoogleAuth(profile: {
    id?: string;
    email: string;
    name: string;
    googleId?: string;
    avatar?: string;
    emailVerified?: boolean;
  }): {
    success: boolean;
    error?: string;
    user?: SanitizedUser;
    token?: string;
  } {
    const email = (profile.email || '').trim().toLowerCase();
    if (!email) {
      return { success: false, error: 'Google account did not return a valid email address.' };
    }

    let user = Array.from(usersCache.values()).find((u) => u.email === email);

    if (user) {
      if (profile.googleId) user.googleId = profile.googleId;
      if (profile.avatar) user.avatar = profile.avatar;
      if (profile.name) user.name = profile.name;
      user.role = normalizeRole(email, user.role);
      user.emailVerified = profile.emailVerified !== false;
      user.updatedAt = new Date().toISOString();
      usersCache.set(user.id, user);
      saveUsers();
    } else {
      user = {
        id: profile.id || profile.googleId || 'usr_g_' + crypto.randomBytes(12).toString('hex'),
        email,
        name: profile.name || email.split('@')[0],
        role: normalizeRole(email, 'student'),
        provider: 'google',
        googleId: profile.googleId,
        avatar: profile.avatar,
        emailVerified: profile.emailVerified !== false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      usersCache.set(user.id, user);
      saveUsers();
    }

    const { token } = this.createSession(user.id);
    return {
      success: true,
      user: this.sanitizeUser(user),
      token,
    };
  }
}
