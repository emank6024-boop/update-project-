import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Telemetry } from '../lib/telemetry';
import {
  auth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
  linkWithCredential,
  EmailAuthProvider,
  onAuthStateChanged,
  signOut,
  checkRedirectResult,
} from '../lib/firebase';
import {
  syncUserProfileToFirestore,
  loadUserProfileFromFirestore,
  syncUserSettingsToFirestore,
  clearFirestoreUserCache,
} from '../lib/firestoreService';
import { workspaceService, clearWorkspaceCache } from '../lib/workspaceService';
import { clearClientSearchCache } from '../utils/useOptimizedSearch';
import { apiFetch, parseApiJsonOrThrow, parseJsonSafely } from '../lib/apiClient';
import { LanguageCode } from '../types';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role?: 'student' | 'faculty' | 'admin';
  avatar?: string;
  provider: 'google' | 'email';
  emailVerified: boolean;
  isDemo?: boolean;
  preferredLanguage?: LanguageCode;
  createdAt: string;
}

export interface VerificationResult {
  success: boolean;
  message?: string;
  error?: string;
}

export interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  token: string | null;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (
    email: string,
    password: string,
    confirmPassword: string,
    name?: string
  ) => Promise<{ verificationLink?: string }>;
  loginWithGoogle: (payload: {
    accessToken?: string;
    credential?: string;
    idToken?: string;
    profile?: { email: string; name: string; avatar?: string; googleId?: string };
  }) => Promise<void>;
  loginAsDemoUser: () => Promise<void>;
  verifyEmail: (token: string) => Promise<VerificationResult>;
  resendVerification: (email?: string) => Promise<{ success: boolean; message?: string; verificationLink?: string; error?: string }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message?: string; resetLink?: string; error?: string }>;
  resetPassword: (
    token: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<{ success: boolean; message?: string; error?: string }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateLanguagePreference: (lang: LanguageCode) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const TOKEN_STORAGE_KEY = 'paklingo_auth_token';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const activeUserIdRef = useRef<string | null>(null);

  const clearAllUserCaches = useCallback(() => {
    clearFirestoreUserCache();
    clearWorkspaceCache();
    clearClientSearchCache();
  }, []);

  // Validate active session token against server on initial load
  const validateSession = useCallback(async (authToken: string | null) => {
    if (!authToken) {
      if (activeUserIdRef.current) {
        activeUserIdRef.current = null;
        clearAllUserCaches();
      }
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const res = await apiFetch('/api/auth/me', {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });

      if (res.ok) {
        const data = await parseJsonSafely<any>(res, '/api/auth/me');
        if (data.user) {
          if (activeUserIdRef.current && activeUserIdRef.current !== data.user.id) {
            clearAllUserCaches();
          }
          activeUserIdRef.current = data.user.id;
          setUser(data.user);
          Telemetry.syncUser({
            id: data.user.id,
            name: data.user.name,
            email: data.user.email,
            provider: data.user.provider,
          });
        } else {
          // Stale session
          activeUserIdRef.current = null;
          clearAllUserCaches();
          setUser(null);
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
        }
      } else {
        // Token invalid or expired
        activeUserIdRef.current = null;
        clearAllUserCaches();
        setUser(null);
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken(null);
      }
    } catch (err) {
      console.warn('Session verification error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [clearAllUserCaches]);

  useEffect(() => {
    let isMounted = true;

    // Check if user is returning from a Firebase Google sign-in redirect
    checkRedirectResult()
      .then(async (redirectResult) => {
        if (!isMounted || !redirectResult?.user) return;
        try {
          const fbUser = redirectResult.user;
          const idToken = await fbUser.getIdToken();
          const isGoogle = fbUser.providerData?.some((p) => p.providerId === 'google.com');
          const profile: UserProfile = {
            id: fbUser.uid,
            email: fbUser.email || '',
            name: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
            avatar: fbUser.photoURL || undefined,
            provider: isGoogle ? 'google' : 'email',
            emailVerified: fbUser.emailVerified,
            createdAt: fbUser.metadata.creationTime || new Date().toISOString(),
          };

          // Sync user profile to Firestore
          syncUserProfileToFirestore(fbUser.uid, {
            email: profile.email,
            name: profile.name,
            avatar: profile.avatar,
            provider: profile.provider,
            emailVerified: profile.emailVerified,
          }).catch((err) => console.warn('Firestore sync note on redirect:', err));

          saveSession(idToken, profile);
          setIsLoading(false);
        } catch (redirSyncErr) {
          console.warn('Redirect sync error in AuthContext:', redirSyncErr);
        }
      })
      .catch((err) => {
        console.warn('AuthContext checkRedirectResult notice:', err);
      });

    // Check stored server session token immediately on mount to prevent auth flickering
    const storedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (storedToken) {
      validateSession(storedToken);
    }

    // Listen to Firebase Authentication state for live sync
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!isMounted) return;

      if (fbUser) {
        try {
          const idToken = await fbUser.getIdToken();
          const isGoogle = fbUser.providerData?.some((p) => p.providerId === 'google.com');
          let remoteProfile: { preferredLanguage?: LanguageCode } | null = null;
          try {
            remoteProfile = await loadUserProfileFromFirestore(fbUser.uid);
          } catch {
            // ignore if initial profile does not exist or permissions are not yet deployed
          }
          const profile: UserProfile = {
            id: fbUser.uid,
            email: fbUser.email || '',
            name: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
            avatar: fbUser.photoURL || undefined,
            provider: isGoogle ? 'google' : 'email',
            emailVerified: fbUser.emailVerified,
            preferredLanguage: remoteProfile?.preferredLanguage,
            createdAt: fbUser.metadata.creationTime || new Date().toISOString(),
          };

          // Sync user profile to Firestore
          syncUserProfileToFirestore(fbUser.uid, {
            email: profile.email,
            name: profile.name,
            avatar: profile.avatar,
            provider: profile.provider,
            emailVerified: profile.emailVerified,
          }).catch((err) => console.warn('Firestore sync note on auth change:', err));

          saveSession(idToken, profile);
          setIsLoading(false);
          return;
        } catch (syncErr) {
          console.warn('Firebase session restore note:', syncErr);
        }
      }

      // If no active Firebase user and no stored token, clear session
      const currentStoredToken = localStorage.getItem(TOKEN_STORAGE_KEY);
      if (!currentStoredToken && isMounted) {
        setUser(null);
        setIsLoading(false);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [validateSession]);

  const saveSession = (authToken: string, authUser: UserProfile) => {
    if (activeUserIdRef.current && activeUserIdRef.current !== authUser.id) {
      clearAllUserCaches();
    }
    activeUserIdRef.current = authUser.id;
    setToken(authToken);
    setUser(authUser);
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, authToken);
    } catch {}
    Telemetry.syncUser({
      id: authUser.id,
      name: authUser.name,
      email: authUser.email,
      provider: authUser.provider,
    });
  };

  // ============================================================================
  // FIREBASE EMAIL/PASSWORD AUTHENTICATION ISOLATION
  // Set to true if you configure Firebase Email/Password in Firebase Console.
  // Isolated here to eliminate Firebase project/domain configuration dependencies.
  // ============================================================================
  const USE_FIREBASE_EMAIL_CLIENT = false;

  /**
   * Secure Email & Password Login
   * Uses server-side cryptographic verification (PBKDF2-SHA512 with 100,000 iterations).
   * Firebase Email code is safely isolated and preserved for future restoration.
   */
  const loginWithEmail = async (emailInput: string, passwordInput: string) => {
    setIsLoading(true);
    const cleanEmail = emailInput.trim().toLowerCase();
    const cleanPassword = passwordInput;

    try {
      if (USE_FIREBASE_EMAIL_CLIENT) {
        try {
          const userCred = await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);
          const firebaseUser = userCred.user;
          if (firebaseUser) {
            const idToken = await firebaseUser.getIdToken();
            const profile: UserProfile = {
              id: firebaseUser.uid,
              email: firebaseUser.email || cleanEmail,
              name: firebaseUser.displayName || cleanEmail.split('@')[0],
              avatar: firebaseUser.photoURL || undefined,
              provider: 'email',
              emailVerified: firebaseUser.emailVerified,
              createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
            };
            syncUserProfileToFirestore(firebaseUser.uid, {
              email: profile.email,
              name: profile.name,
              avatar: profile.avatar,
              provider: 'email',
              emailVerified: firebaseUser.emailVerified,
            }).catch((err) => console.warn('Firestore sync note:', err));
            saveSession(idToken, profile);
            return;
          }
        } catch (fbErr: any) {
          console.warn('Firebase Client Email sign-in attempt notice:', fbErr?.code);
        }
      }

      // Secure Backend Authentication (PBKDF2 cryptographic hashing on server)
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password: cleanPassword }),
      });

      const data = await parseApiJsonOrThrow<any>(res, '/api/auth/login', 'Incorrect email or password.');
      if (!data.success) {
        throw new Error(data.error || 'Incorrect email or password.');
      }

      saveSession(data.token, data.user);
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Secure Email Registration
   * Uses server-side cryptographic hashing. Passwords are never stored plain-text or in localStorage.
   * Firebase Email code is safely isolated and preserved for future restoration.
   */
  const registerWithEmail = async (
    emailInput: string,
    passwordInput: string,
    confirmPasswordInput: string,
    nameInput?: string
  ) => {
    setIsLoading(true);
    const cleanEmail = emailInput.trim().toLowerCase();
    const cleanPassword = passwordInput;
    const formattedName =
      nameInput?.trim() ||
      cleanEmail.split('@')[0].replace(/[._]/g, ' ') ||
      'PakLingo User';

    if (cleanPassword !== confirmPasswordInput) {
      setIsLoading(false);
      throw new Error('Passwords do not match. Please verify both password fields.');
    }

    try {
      if (USE_FIREBASE_EMAIL_CLIENT) {
        try {
          const userCred = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPassword);
          const firebaseUser = userCred.user;
          if (firebaseUser) {
            await updateProfile(firebaseUser, { displayName: formattedName });
            sendEmailVerification(firebaseUser).catch((e) =>
              console.warn('Firebase email verification notice:', e)
            );
            const idToken = await firebaseUser.getIdToken();
            const profile: UserProfile = {
              id: firebaseUser.uid,
              email: cleanEmail,
              name: formattedName,
              provider: 'email',
              emailVerified: firebaseUser.emailVerified,
              createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
            };
            syncUserProfileToFirestore(firebaseUser.uid, {
              email: cleanEmail,
              name: formattedName,
              provider: 'email',
              emailVerified: firebaseUser.emailVerified,
            }).catch((e) => console.warn('Firestore sync note:', e));
            saveSession(idToken, profile);
            return {};
          }
        } catch (fbErr: any) {
          console.warn('Firebase createUserWithEmailAndPassword notice:', fbErr?.code);
        }
      }

      // Secure Backend Registration (PBKDF2 cryptographic hashing on server)
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPassword,
          confirmPassword: confirmPasswordInput,
          name: formattedName,
        }),
      });

      const data = await parseApiJsonOrThrow<any>(res, '/api/auth/register', 'Failed to create account.');
      if (!data.success) {
        throw new Error(data.error || 'Failed to create account.');
      }

      saveSession(data.token, data.user);
      return {
        verificationLink: data.verificationLink,
      };
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Demo Mode Authentication (Strictly student-scoped server session)
   */
  const loginAsDemoUser = async () => {
    setIsLoading(true);
    try {
      const res = await apiFetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'student' }),
      });
      const data = await parseApiJsonOrThrow<any>(res, '/api/auth/demo', 'Demo login is currently unavailable.');
      if (!data.token || !data.user) {
        throw new Error(data.error || 'Demo login is currently unavailable.');
      }
      saveSession(data.token, data.user);
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Google OAuth Authentication via Firebase
   */
  const loginWithGoogle = async (payload: {
    accessToken?: string;
    credential?: string;
    idToken?: string;
    profile?: { email: string; name: string; avatar?: string; googleId?: string };
  }) => {
    setIsLoading(true);
    try {
      const res = await apiFetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await parseApiJsonOrThrow<any>(res, '/api/auth/google', 'Google authentication failed.');
      if (!data.success) {
        throw new Error(data.error || 'Google authentication failed.');
      }

      saveSession(data.token, data.user);
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Verify Email
   */
  const verifyEmail = async (verifyToken: string): Promise<VerificationResult> => {
    try {
      const res = await apiFetch('/api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: verifyToken }),
      });

      const data = await parseJsonSafely<any>(res, '/api/auth/verify-email');
      if (res.ok && data.success) {
        if (user) {
          setUser({ ...user, emailVerified: true });
        }
        return { success: true, message: data.message };
      }
      return { success: false, error: data.error || 'Email verification failed.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error verifying email. Please try again.' };
    }
  };

  /**
   * Resend Verification Email
   */
  const resendVerification = async (targetEmail?: string) => {
    try {
      if (auth.currentUser) {
        try {
          await sendEmailVerification(auth.currentUser);
          return {
            success: true,
            message: 'A fresh verification email has been sent to your inbox.',
          };
        } catch (fbErr) {
          console.warn('Client Firebase sendEmailVerification notice:', fbErr);
        }
      }

      const emailToSend = targetEmail || user?.email;
      const res = await apiFetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailToSend, idToken: token }),
      });

      const data = await parseJsonSafely<any>(res, '/api/auth/resend-verification');
      if (res.ok && data.success) {
        return {
          success: true,
          message: data.message,
        };
      }
      return { success: false, error: data.error || 'Failed to resend verification.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error resending verification.' };
    }
  };

  /**
   * Request Password Reset
   */
  const requestPasswordReset = async (email: string) => {
    try {
      const cleanEmail = email.trim().toLowerCase();

      // 1. Send password reset email directly via Firebase Client SDK
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        return {
          success: true,
          message: 'Password reset instructions sent to your email.',
        };
      } catch (clientFbErr: any) {
        console.warn('Client Firebase sendPasswordResetEmail notice:', clientFbErr?.code);
      }

      // 2. Server-side fallback via Firebase Identity Toolkit
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });

      const data = await parseJsonSafely<any>(res, '/api/auth/forgot-password');
      if (res.ok && data.success) {
        return {
          success: true,
          message: data.message,
          resetLink: data.resetLink,
        };
      }
      return { success: false, error: data.error || 'Failed to send password reset.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error requesting password reset.' };
    }
  };

  /**
   * Reset Password
   */
  const resetPassword = async (
    resetToken: string,
    newPassword: string,
    confirmPassword: string
  ) => {
    try {
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword, confirmPassword }),
      });

      const data = await parseJsonSafely<any>(res, '/api/auth/reset-password');
      if (res.ok && data.success) {
        return { success: true, message: data.message };
      }
      return { success: false, error: data.error || 'Failed to reset password.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error resetting password.' };
    }
  };

  /**
   * Logout
   */
  const logout = async () => {
    try {
      await signOut(auth);
    } catch {}
    if (token) {
      try {
        await apiFetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {}
    }
    activeUserIdRef.current = null;
    clearAllUserCaches();
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {}
  };

  const refreshUser = async () => {
    if (token) {
      await validateSession(token);
    }
  };

  const updateLanguagePreference = useCallback(
    async (lang: LanguageCode) => {
      const normalized = (lang === 'roman' ? 'roman_ur' : lang) as LanguageCode;
      setUser((prev) => (prev ? { ...prev, preferredLanguage: normalized } : prev));

      if (token) {
        try {
          const res = await apiFetch('/api/auth/preferences', {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ preferredLanguage: normalized }),
          });
          if (res.ok) {
            const data = await parseJsonSafely<any>(res, '/api/auth/preferences').catch(() => null);
            if (data?.user) {
              setUser((prev) => (prev ? { ...prev, ...data.user } : data.user));
            }
          }
        } catch {
          // Non-fatal: localStorage and workspace settings retain user choice
        }
      }

      workspaceService.saveUserSettings({ preferredLanguage: normalized }, user?.id).catch(() => {});

      if (user?.id) {
        syncUserSettingsToFirestore(user.id, {
          preferredLanguage: normalized,
        }).catch(() => {});
      }
    },
    [token, user?.id]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        token,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        loginAsDemoUser,
        verifyEmail,
        resendVerification,
        requestPasswordReset,
        resetPassword,
        logout,
        refreshUser,
        updateLanguagePreference,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const useOptionalAuth = (): AuthContextType | null => {
  return useContext(AuthContext) ?? null;
};
