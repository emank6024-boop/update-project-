import fs from 'fs';
import path from 'path';
import { Request, Response, NextFunction } from 'express';
import { AuthService, UserRole, PRIMARY_ADMIN_EMAIL } from './authService.js';

export interface FirebaseUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  avatar?: string;
  provider: 'google' | 'email';
  emailVerified: boolean;
  isDemo?: boolean;
  preferredLanguage?: string;
  createdAt: string;
}

export interface AuthenticatedRequest extends Request {
  user?: FirebaseUser;
}

let firebaseApiKey = '';

try {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    firebaseApiKey = config.apiKey || process.env.FIREBASE_API_KEY || '';
  } else {
    firebaseApiKey = process.env.FIREBASE_API_KEY || '';
  }
} catch (err) {
  console.warn('Could not read firebase-applet-config.json:', err);
  firebaseApiKey = process.env.FIREBASE_API_KEY || '';
}

interface CachedSession {
  user: FirebaseUser;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedSession>();
const CACHE_TTL_MS = 10 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of tokenCache.entries()) {
    if (session.expiresAt <= now) {
      tokenCache.delete(token);
    }
  }
}, 5 * 60 * 1000).unref();

export async function verifyFirebaseToken(idToken: string): Promise<FirebaseUser | null> {
  if (!idToken || typeof idToken !== 'string') return null;

  const cleanToken = idToken.trim();
  const cached = tokenCache.get(cleanToken);
  if (cached && cached.expiresAt > Date.now()) {
    const currentRole = AuthService.getRoleForEmail(cached.user.email);
    const stored = AuthService.getUserById(cached.user.id) || AuthService.getUserByEmail(cached.user.email);
    return {
      ...cached.user,
      role: currentRole,
      preferredLanguage: stored?.preferredLanguage ?? cached.user.preferredLanguage,
    };
  }

  if (!firebaseApiKey) {
    return null;
  }

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: cleanToken }),
      }
    );

    if (!response.ok) {
      tokenCache.delete(cleanToken);
      return null;
    }

    const data = await response.json();
    if (!data.users || data.users.length === 0) {
      tokenCache.delete(cleanToken);
      return null;
    }

    const fbUser = data.users[0];
    const isGoogle = fbUser.providerUserInfo?.some(
      (p: { providerId: string }) => p.providerId === 'google.com'
    );
    const email = (fbUser.email || '').toLowerCase();
    const role: UserRole =
      email === PRIMARY_ADMIN_EMAIL ? 'admin' : AuthService.getRoleForEmail(email);
    const stored = AuthService.getUserById(fbUser.localId) || AuthService.getUserByEmail(email);

    const user: FirebaseUser = {
      id: fbUser.localId,
      email,
      name: fbUser.displayName || email.split('@')[0] || 'User',
      role,
      avatar: fbUser.photoUrl || undefined,
      provider: isGoogle ? 'google' : 'email',
      emailVerified: Boolean(fbUser.emailVerified),
      preferredLanguage: stored?.preferredLanguage,
      createdAt: fbUser.createdAt
        ? new Date(Number(fbUser.createdAt)).toISOString()
        : new Date().toISOString(),
    };

    tokenCache.set(cleanToken, {
      user,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return user;
  } catch (err) {
    console.error('Error verifying Firebase ID token:', err);
    return null;
  }
}

export async function resolveUserFromToken(token: string): Promise<FirebaseUser | null> {
  if (!token || typeof token !== 'string') return null;
  const clean = token.trim();

  if (clean.startsWith('pkt_')) {
    const localUser = AuthService.getUserBySessionToken(clean);
    if (localUser) {
      return {
        id: localUser.id,
        email: localUser.email,
        name: localUser.name,
        role: localUser.role,
        avatar: localUser.avatar,
        provider: localUser.provider,
        emailVerified: localUser.emailVerified,
        isDemo: localUser.isDemo,
        preferredLanguage: localUser.preferredLanguage,
        createdAt: localUser.createdAt,
      };
    }
    return null;
  }

  return await verifyFirebaseToken(clean);
}

export async function signInWithEmailAndPasswordServer(
  emailInput: string,
  passwordInput: string
): Promise<{ success: boolean; token?: string; user?: FirebaseUser; error?: string }> {
  const cleanEmail = emailInput.trim().toLowerCase();
  const cleanPassword = passwordInput;

  if (!cleanEmail || !cleanPassword) {
    return { success: false, error: 'Email and password are required.' };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPassword,
          returnSecureToken: true,
        }),
      }
    );

    const data = await res.json();

    if (res.ok && data.idToken) {
      const user = await verifyFirebaseToken(data.idToken);
      if (user) {
        return { success: true, token: data.idToken, user };
      }
    }

    const errorCode = data.error?.message;
    let friendlyError = 'Incorrect email or password.';
    if (errorCode === 'EMAIL_NOT_FOUND') {
      friendlyError = 'No account found with this email address. Please sign up.';
    } else if (errorCode === 'INVALID_PASSWORD' || errorCode === 'INVALID_LOGIN_CREDENTIALS') {
      friendlyError = 'Incorrect password. Please try again or reset your password.';
    } else if (errorCode === 'USER_DISABLED') {
      friendlyError = 'This user account has been disabled.';
    } else if (errorCode === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
      friendlyError = 'Too many failed login attempts. Please try again later.';
    }

    return { success: false, error: friendlyError };
  } catch (err: any) {
    console.error('Firebase server sign in error:', err);
    return { success: false, error: 'Authentication service temporarily unavailable.' };
  }
}

export async function signUpWithEmailAndPasswordServer(
  emailInput: string,
  passwordInput: string,
  nameInput?: string
): Promise<{ success: boolean; token?: string; user?: FirebaseUser; error?: string }> {
  const cleanEmail = emailInput.trim().toLowerCase();
  const cleanPassword = passwordInput;
  const formattedName =
    nameInput?.trim() || cleanEmail.split('@')[0].replace(/[._]/g, ' ') || 'PakLingo User';

  if (!cleanEmail || !cleanPassword) {
    return { success: false, error: 'Email and password are required.' };
  }
  if (cleanPassword.length < 6) {
    return { success: false, error: 'Password must be at least 6 characters long.' };
  }

  try {
    const signUpRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPassword,
          returnSecureToken: true,
        }),
      }
    );

    const signUpData = await signUpRes.json();
    if (!signUpRes.ok || !signUpData.idToken) {
      const msg = signUpData.error?.message;
      if (msg === 'EMAIL_EXISTS') {
        return {
          success: false,
          error: 'An account with this email already exists. Please sign in instead.',
        };
      }
      return { success: false, error: msg || 'Failed to create user account.' };
    }

    const idToken = signUpData.idToken;

    try {
      await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${firebaseApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken,
            displayName: formattedName,
            returnSecureToken: true,
          }),
        }
      );
    } catch {}

    const user = await verifyFirebaseToken(idToken);
    return {
      success: true,
      token: idToken,
      user: user || {
        id: signUpData.localId,
        email: cleanEmail,
        name: formattedName,
        role: AuthService.getRoleForEmail(cleanEmail),
        provider: 'email',
        emailVerified: false,
        createdAt: new Date().toISOString(),
      },
    };
  } catch (err: any) {
    console.error('Firebase server signup error:', err);
    return { success: false, error: 'Failed to create account. Please try again.' };
  }
}

export async function sendPasswordResetEmailServer(
  emailInput: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cleanEmail = emailInput.trim().toLowerCase();
  if (!cleanEmail) {
    return { success: false, error: 'Please enter a valid email address.' };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestType: 'PASSWORD_RESET',
          email: cleanEmail,
        }),
      }
    );

    const data = await res.json();
    if (res.ok) {
      return {
        success: true,
        message: 'Password reset instructions have been sent to your email address.',
      };
    }

    return { success: false, error: data.error?.message || 'Failed to send password reset.' };
  } catch {
    return { success: false, error: 'Failed to process password reset request.' };
  }
}

export async function confirmPasswordResetServer(
  oobCode: string,
  newPassword: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  if (!oobCode || !newPassword) {
    return { success: false, error: 'Reset token and new password are required.' };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oobCode,
          newPassword,
        }),
      }
    );

    const data = await res.json();
    if (res.ok) {
      return {
        success: true,
        message: 'Your password has been successfully reset. You can now sign in.',
      };
    }

    return {
      success: false,
      error: data.error?.message || 'The password reset link is invalid or has expired.',
    };
  } catch {
    return { success: false, error: 'Failed to reset password.' };
  }
}

export async function resendEmailVerificationServer(
  idTokenOrEmail: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestType: 'VERIFY_EMAIL',
          idToken: idTokenOrEmail,
        }),
      }
    );

    if (res.ok) {
      return { success: true, message: 'A fresh verification email has been sent.' };
    }
    return { success: true, message: 'Verification request received.' };
  } catch {
    return { success: true, message: 'Verification request processed.' };
  }
}

export function invalidateFirebaseToken(idToken: string): void {
  if (idToken) {
    tokenCache.delete(idToken.trim());
  }
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void | Response> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Authentication required. Please sign in to continue.',
    });
  }

  const token = authHeader.substring(7).trim();
  const user = await resolveUserFromToken(token);

  if (!user) {
    return res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'Your authentication session is invalid or has expired. Please sign in again.',
    });
  }

  req.user = user;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void | Response> => {
    if (!req.user) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'You do not have permission to access this resource.',
      });
    }
    next();
  };
}

export async function optionalAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    const user = await resolveUserFromToken(token);
    if (user) {
      req.user = user;
    }
  }
  next();
}
