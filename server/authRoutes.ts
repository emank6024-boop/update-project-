import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  verifyFirebaseToken,
  resolveUserFromToken,
  signInWithEmailAndPasswordServer,
  signUpWithEmailAndPasswordServer,
  sendPasswordResetEmailServer,
  confirmPasswordResetServer,
  resendEmailVerificationServer,
  invalidateFirebaseToken,
  requireAuth,
  AuthenticatedRequest,
} from './firebaseAuth.js';
import { AuthService } from './authService.js';

const SUPPORTED_LANGUAGE_CODES = new Set([
  'ur',
  'en',
  'pa',
  'sd',
  'ps',
  'bal',
  'skr',
  'hnd',
  'ks',
  'brh',
  'roman_ur',
]);

let defaultGoogleClientId = '';
try {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    defaultGoogleClientId = config.oAuthClientId || '';
  }
} catch {
  // ignore
}

export const USE_FIREBASE_EMAIL_AUTH = false;

export const authRouter = Router();

authRouter.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const { email, password, confirmPassword, name } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match. Please check both fields.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    if (USE_FIREBASE_EMAIL_AUTH) {
      const result = await signUpWithEmailAndPasswordServer(email, password, name);
      if (!result.success) {
        return res.status(400).json({ error: result.error });
      }
      return res.status(201).json(result);
    }

    const result = AuthService.register({ email, password, confirmPassword, name });
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    return res.status(201).json(result);
  } catch (err: any) {
    console.error('Registration error:', err);
    return res.status(500).json({ error: 'Failed to complete registration. Please try again.' });
  }
});

authRouter.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    if (USE_FIREBASE_EMAIL_AUTH) {
      const result = await signInWithEmailAndPasswordServer(email, password);
      if (!result.success) {
        return res.status(401).json({ error: result.error });
      }
      return res.json(result);
    }

    const result = AuthService.login(email, password);
    if (!result.success) {
      return res.status(401).json({ error: result.error });
    }

    return res.json(result);
  } catch (err: any) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Failed to sign in. Please try again.' });
  }
});

/**
 * Ephemeral Student Demo Session
 * Issues a cryptographically random server-stored session capped to role: 'student'.
 * Faculty and Admin roles cannot be obtained through demo sign-in.
 */
authRouter.post('/api/auth/demo', (_req: Request, res: Response) => {
  try {
    const { token, user } = AuthService.createDemoSession();
    return res.json({
      success: true,
      token,
      user,
      isDemo: true,
      notice: 'Student demo session active. Faculty and Admin areas require authorized role access.',
    });
  } catch {
    return res.status(500).json({ error: 'Failed to initialize demo session.' });
  }
});

/**
 * Google OAuth Authentication
 * Strictly requires a server-verified Firebase ID token OR a verified Google OAuth accessToken.
 * Rejects unverified profile payloads.
 */
authRouter.post('/api/auth/google', async (req: Request, res: Response) => {
  try {
    const { accessToken, credential, idToken } = req.body || {};
    const tokenToVerify = idToken || credential;

    if (tokenToVerify && typeof tokenToVerify === 'string') {
      const verifiedUser = await verifyFirebaseToken(tokenToVerify);
      if (verifiedUser && verifiedUser.email) {
        const synced = AuthService.handleGoogleAuth({
          id: verifiedUser.id,
          email: verifiedUser.email,
          name: verifiedUser.name,
          avatar: verifiedUser.avatar,
          emailVerified: verifiedUser.emailVerified,
        });
        if (synced.success && synced.user) {
          return res.json({
            success: true,
            token: synced.token,
            user: synced.user,
          });
        }
      }
    }

    if (accessToken && typeof accessToken === 'string') {
      const googleRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (googleRes.ok) {
        const googleData = await googleRes.json();
        if (googleData?.email && googleData.email_verified !== false) {
          const synced = AuthService.handleGoogleAuth({
            email: googleData.email,
            name: googleData.name || googleData.email.split('@')[0],
            googleId: googleData.sub,
            avatar: googleData.picture,
            emailVerified: true,
          });
          if (synced.success && synced.user) {
            return res.json({
              success: true,
              token: synced.token,
              user: synced.user,
            });
          }
        }
      }
    }

    return res.status(401).json({
      error: 'Google authentication could not be verified. Please sign in again.',
    });
  } catch (err: any) {
    console.error('Google auth error:', err);
    return res.status(500).json({ error: 'Failed to authenticate with Google.' });
  }
});

authRouter.get('/api/auth/me', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No active session token provided.' });
    }

    const token = authHeader.substring(7).trim();
    const user = await resolveUserFromToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Session has expired or is invalid. Please sign in.' });
    }

    return res.json({ success: true, user });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve user session.' });
  }
});

authRouter.patch(
  '/api/auth/preferences',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      const rawLang = req.body?.preferredLanguage;
      if (rawLang !== undefined) {
        const normalizedLang = rawLang === 'roman' ? 'roman_ur' : String(rawLang || '').trim();
        if (!SUPPORTED_LANGUAGE_CODES.has(normalizedLang)) {
          return res.status(400).json({ error: 'Unsupported language preference.' });
        }
        const updated = AuthService.updateUserPreferences(
          req.user.id,
          { preferredLanguage: normalizedLang },
          {
            email: req.user.email,
            name: req.user.name,
            provider: req.user.provider,
            emailVerified: req.user.emailVerified,
            role: req.user.role,
          }
        );
        if (!updated) {
          return res.status(404).json({ error: 'User profile not found.' });
        }
        return res.json({ success: true, user: updated });
      }

      return res.json({ success: true, user: req.user });
    } catch (err) {
      console.error('Update preferences error:', err);
      return res.status(500).json({ error: 'Failed to update preferences.' });
    }
  }
);

authRouter.post('/api/auth/logout', (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();
      if (token.startsWith('pkt_')) {
        AuthService.invalidateSession(token);
      } else {
        invalidateFirebaseToken(token);
      }
    }
    return res.json({ success: true, message: 'Signed out successfully.' });
  } catch {
    return res.status(500).json({ error: 'Failed to logout.' });
  }
});

authRouter.post('/api/auth/verify-email', (req: Request, res: Response) => {
  try {
    const { token } = req.body || {};
    if (!token) {
      return res.status(400).json({ error: 'Verification token is required.' });
    }
    if (USE_FIREBASE_EMAIL_AUTH) {
      return res.json({ success: true, message: 'Email address verified successfully.' });
    }
    const result = AuthService.verifyEmail(token);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    return res.json(result);
  } catch {
    return res.status(500).json({ error: 'Email verification failed.' });
  }
});

authRouter.post('/api/auth/resend-verification', async (req: Request, res: Response) => {
  try {
    const { email, idToken } = req.body || {};
    if (USE_FIREBASE_EMAIL_AUTH) {
      const result = await resendEmailVerificationServer(idToken || email);
      return res.json(result);
    }
    const result = AuthService.resendVerification(email);
    return res.json(result);
  } catch {
    return res.status(500).json({ error: 'Failed to resend verification.' });
  }
});

authRouter.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const { email } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (USE_FIREBASE_EMAIL_AUTH) {
      const result = await sendPasswordResetEmailServer(email);
      if (!result.success) {
        return res.status(400).json({ error: result.error });
      }
      return res.json(result);
    }
    const result = AuthService.requestPasswordReset(email);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    return res.json(result);
  } catch {
    return res.status(500).json({ error: 'Failed to process password reset request.' });
  }
});

authRouter.post('/api/auth/reset-password', async (req: Request, res: Response) => {
  try {
    const { token, newPassword, confirmPassword } = req.body || {};
    if (!token) {
      return res.status(400).json({ error: 'Missing password reset token.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }
    if (USE_FIREBASE_EMAIL_AUTH) {
      const result = await confirmPasswordResetServer(token, newPassword);
      if (!result.success) {
        return res.status(400).json({ error: result.error });
      }
      return res.json(result);
    }
    const result = AuthService.resetPassword({ token, newPassword, confirmPassword });
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    return res.json(result);
  } catch {
    return res.status(500).json({ error: 'Failed to reset password.' });
  }
});

authRouter.get('/api/auth/config', (_req: Request, res: Response) => {
  const googleClientId = defaultGoogleClientId || '';
  return res.json({
    googleClientId,
    hasGoogleConfig: Boolean(googleClientId),
  });
});
