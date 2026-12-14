import React, { useState, useEffect } from 'react';
import {
  Mail,
  Lock,
  User,
  ArrowRight,
  ArrowLeft,
  Loader2,
  Globe2,
  ShieldCheck,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  X,
  Sun,
  Moon,
  GraduationCap,
  BookOpen,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { signInWithGooglePopup } from '../../lib/firebase';
import { AnimatedBackground } from './AnimatedBackground';
import { PakLingoLogo, PakLingoMark } from '../PakLingoLogo';
import { SUPPORTED_LANGUAGES, getLocalizedLanguageDisplay } from '../../data/languages';
import { Bdi } from '../../utils/bidi';

// Official multi-color Google G icon
const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      fill="#EA4335"
    />
  </svg>
);

/**
 * Translates Firebase & backend auth errors into concise, user-friendly messages
 * without inflating the login card layout.
 */
function formatAuthErrorMessage(err: any, fallback: string): string {
  const code = typeof err?.code === 'string' ? err.code : '';
  const rawMessage = typeof err?.message === 'string' ? err.message : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in was cancelled before completion. Please try again.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups or use Email / Demo Mode.';
    case 'auth/unauthorized-domain':
      return 'Google Sign-In is not authorized for this preview domain. Use Email or Demo Mode.';
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in Firebase Console. Use Email or Demo Mode.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/network-request-failed':
      return 'Network error while connecting. Check your internet connection.';
    default:
      break;
  }

  if (rawMessage.includes('network-request-failed')) {
    return 'Network error while connecting. Check your internet connection.';
  }

  const cleaned = rawMessage
    .replace(/^Firebase:\s*Error\s*\([^)]+\)\.?\s*/i, '')
    .replace(/^Firebase:\s*/i, '')
    .trim();

  return cleaned || fallback;
}

interface LoginScreenProps {
  onLoginSuccess: () => void;
  onClose?: () => void;
  selectedLanguage?: any;
  onSelectLanguage?: (lang: any) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  onClose,
  selectedLanguage: propSelectedLanguage,
  onSelectLanguage: propOnSelectLanguage,
}) => {
  const {
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    loginAsDemoUser,
    requestPasswordReset,
    resetPassword,
    resendVerification,
    verifyEmail,
    isLoading,
  } = useAuth();

  const {
    selectedLanguage: ctxSelectedLanguage,
    setSelectedLanguage: ctxSetSelectedLanguage,
    isRTL,
    t,
  } = useLanguage();
  const { isDark, toggleTheme } = useTheme();

  const currentLanguage = propSelectedLanguage || ctxSelectedLanguage;
  const handleLanguageChange = (lang: any) => {
    if (propOnSelectLanguage) {
      propOnSelectLanguage(lang);
    }
    if (ctxSetSelectedLanguage) {
      ctxSetSelectedLanguage(lang);
    }
  };

  // Mode state: 'options' | 'email'
  const [authMode, setAuthMode] = useState<'options' | 'email'>('options');
  const [emailTab, setEmailTab] = useState<'signin' | 'signup'>('signin');

  // Form input states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Status and feedback states
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [activeButton, setActiveButton] = useState<'google' | 'email' | 'demo' | 'reset' | null>(
    null
  );

  // Special sub-flows
  const [specialView, setSpecialView] = useState<
    'forgot-password' | 'reset-password' | 'verify-email-pending' | null
  >(null);
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [, setIsVerifying] = useState(false);

  // Demo modal toggle
  const [isDemoModalOpen, setIsDemoModalOpen] = useState(false);

  // Check URL query parameters for reset token or verify token
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    const action = params.get('action');

    if (token) {
      if (action === 'reset-password') {
        setResetToken(token);
        setSpecialView('reset-password');
        setAuthMode('email');
      } else if (action === 'verify-email') {
        setIsVerifying(true);
        verifyEmail(token)
          .then((res) => {
            if (res.success) {
              setAuthSuccess(
                res.message || 'Email verified successfully. You can now sign in.'
              );
              setSpecialView(null);
              setAuthMode('email');
              setEmailTab('signin');
            } else {
              setAuthError(res.message || 'Failed to verify email link.');
            }
          })
          .catch((err) => {
            setAuthError(formatAuthErrorMessage(err, 'Verification link expired or invalid.'));
          })
          .finally(() => setIsVerifying(false));
      }
    }
  }, [verifyEmail]);

  // Load remembered email if stored
  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem('paklingo_remembered_email');
      if (savedEmail) {
        setEmail(savedEmail);
        setRememberMe(true);
      }
    } catch {
      // Safe fallback
    }
  }, []);

  /**
   * GOOGLE SIGN IN
   */
  const handleGoogleSignIn = async () => {
    if (isLoading) return;
    setAuthError(null);
    setAuthSuccess(null);
    setActiveButton('google');

    try {
      const result = await signInWithGooglePopup();
      if (result && result.user) {
        const idToken = await result.user.getIdToken();
        const profile = {
          email: result.user.email || '',
          name: result.user.displayName || result.user.email?.split('@')[0] || 'Google User',
          avatar: result.user.photoURL || undefined,
          googleId: result.user.uid,
        };
        await loginWithGoogle({ idToken, profile });
        onLoginSuccess();
      } else {
        throw new Error('Google Sign-In returned no credentials.');
      }
    } catch (err: any) {
      console.warn('Google Sign-In error:', err);
      setAuthError(
        formatAuthErrorMessage(
          err,
          'Google Sign-In is currently unavailable. Please use Email or Demo Mode.'
        )
      );
    } finally {
      setActiveButton(null);
    }
  };

  /**
   * DEMO MODE ACCESS (Student-only evaluation session)
   */
  const handleDemoLogin = async () => {
    if (isLoading) return;
    setAuthError(null);
    setAuthSuccess(null);
    setActiveButton('demo');
    try {
      await loginAsDemoUser();
      setIsDemoModalOpen(false);
      onLoginSuccess();
    } catch (err: any) {
      setAuthError(formatAuthErrorMessage(err, 'Failed to start demo session.'));
    } finally {
      setActiveButton(null);
    }
  };

  /**
   * EMAIL SIGN IN
   */
  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setAuthError(null);
    setAuthSuccess(null);

    if (!email || !password) {
      setAuthError(t('auth.invalidEmail', 'Please enter both email and password.'));
      return;
    }

    setActiveButton('email');
    try {
      await loginWithEmail(email.trim(), password);

      if (rememberMe) {
        localStorage.setItem('paklingo_remembered_email', email.trim());
      } else {
        localStorage.removeItem('paklingo_remembered_email');
      }

      onLoginSuccess();
    } catch (err: any) {
      setAuthError(
        formatAuthErrorMessage(err, t('common.error', 'Invalid email or password.'))
      );
    } finally {
      setActiveButton(null);
    }
  };

  /**
   * EMAIL SIGN UP (REGISTER)
   */
  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setAuthError(null);
    setAuthSuccess(null);

    if (!email || !password) {
      setAuthError(t('auth.invalidEmail', 'Please fill in all required fields.'));
      return;
    }

    if (password !== confirmPassword) {
      setAuthError(t('auth.passwordsMismatch', 'Passwords do not match. Please verify and retype.'));
      return;
    }

    if (password.length < 6) {
      setAuthError(t('auth.passwordShort', 'Password must be at least 6 characters long.'));
      return;
    }

    setActiveButton('email');
    try {
      const res = await registerWithEmail(
        email.trim(),
        password,
        confirmPassword,
        fullName.trim() || 'PakLingo User'
      );

      if (res && res.verificationLink) {
        setPendingVerificationEmail(email);
        setSpecialView('verify-email-pending');
        setAuthSuccess(
          'Account created! Please check your verification link to continue.'
        );
      } else {
        setAuthSuccess('Account created successfully. Welcome to PakLingo.');
        onLoginSuccess();
      }
    } catch (err: any) {
      setAuthError(
        formatAuthErrorMessage(err, 'Registration failed. Email may already be registered.')
      );
    } finally {
      setActiveButton(null);
    }
  };

  /**
   * FORGOT PASSWORD SUBMIT
   */
  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setAuthError(null);
    setAuthSuccess(null);

    if (!forgotEmail) {
      setAuthError(t('auth.invalidEmail', 'Please enter your email address.'));
      return;
    }

    setActiveButton('reset');
    try {
      const res = await requestPasswordReset(forgotEmail.trim());
      setAuthSuccess(
        res.message ||
          t(
            'auth.forgotPasswordDesc',
            'Password reset link sent. Check your inbox to set a new password.'
          )
      );
    } catch (err: any) {
      setAuthError(
        formatAuthErrorMessage(err, t('common.error', 'Failed to send password reset link.'))
      );
    } finally {
      setActiveButton(null);
    }
  };

  /**
   * RESET PASSWORD SUBMIT
   */
  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setAuthError(null);
    setAuthSuccess(null);

    if (!newPassword || !confirmNewPassword) {
      setAuthError(t('auth.passwordShort', 'Please fill in both password fields.'));
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setAuthError(t('auth.passwordsMismatch', 'Passwords do not match.'));
      return;
    }

    if (newPassword.length < 6) {
      setAuthError(t('auth.passwordShort', 'Password must be at least 6 characters long.'));
      return;
    }

    setActiveButton('reset');
    try {
      await resetPassword(resetToken, newPassword, confirmNewPassword);
      setAuthSuccess('Password updated successfully. Please sign in with your new password.');
      setSpecialView(null);
      setAuthMode('email');
      setEmailTab('signin');
      setPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setAuthError(
        formatAuthErrorMessage(err, 'Password reset link is invalid or expired.')
      );
    } finally {
      setActiveButton(null);
    }
  };

  /**
   * RESEND VERIFICATION
   */
  const handleResendVerification = async () => {
    const targetEmail = pendingVerificationEmail || email;
    if (!targetEmail) return;

    try {
      await resendVerification(targetEmail);
      setAuthSuccess('Verification email resent. Please check your inbox.');
    } catch (err: any) {
      setAuthError(formatAuthErrorMessage(err, 'Failed to resend verification email.'));
    }
  };

  const welcomeHeading = t('auth.welcomeBack', 'Welcome Back').replace(/\s*👋\s*$/u, '');

  const inputClassName =
    'w-full h-10 ps-9 pe-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-xs text-start text-[#0B1F3A] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 transition-colors';

  const primaryButtonClassName =
    'w-full h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors shadow-2xs cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed';

  return (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      className={`min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden relative transition-colors duration-300 selection:bg-emerald-600 selection:text-white ${
        isDark ? 'bg-[#080F1D] text-slate-100' : 'bg-[#F8FAFC] text-[#0B1F3A]'
      }`}
    >
      {/* Clean Distraction-Free Corner Ambient Background */}
      <AnimatedBackground isDark={isDark} />

      {/* Minimal Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 shrink-0 flex items-center justify-between gap-4 relative z-20">
        {/* Compact Brand Mark */}
        <div className="flex items-center min-w-0 shrink-0">
          <PakLingoLogo size="sm" showTagline={false} />
        </div>

        {/* Top-Right Controls: Compact Language Selector + Theme Toggle + Optional Close */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 h-8 bg-white dark:bg-[#0F1D33] hover:bg-slate-50 dark:hover:bg-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 shadow-2xs transition-colors">
            <Globe2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <select
              id="auth-lang-selector"
              value={currentLanguage}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className="bg-transparent text-xs font-medium text-[#0B1F3A] dark:text-slate-100 focus:outline-hidden cursor-pointer pe-1 max-w-[130px] truncate"
              aria-label={t('nav.selectLanguage', 'Select Interface Language')}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option
                  key={lang.code}
                  value={lang.code}
                  className="bg-white dark:bg-[#0F1D33] text-[#0B1F3A] dark:text-slate-100"
                >
                  {getLocalizedLanguageDisplay(lang.code, currentLanguage)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            id="theme-toggle-header-btn"
            onClick={toggleTheme}
            className="flex items-center justify-center w-8 h-8 rounded-lg bg-white dark:bg-[#0F1D33] hover:bg-slate-50 dark:hover:bg-slate-800/80 border border-slate-200 dark:border-slate-800 text-[#0B1F3A] dark:text-slate-100 shadow-2xs transition-colors cursor-pointer"
            title={
              isDark
                ? t('topbar.lightModeTooltip', 'Switch to Light Mode')
                : t('topbar.darkModeTooltip', 'Switch to Dark Mode')
            }
            aria-label={
              isDark
                ? t('topbar.lightModeTooltip', 'Switch to Light Mode')
                : t('topbar.darkModeTooltip', 'Switch to Dark Mode')
            }
          >
            {isDark ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-[#0B1F3A]" />
            )}
          </button>

          {onClose && (
            <button
              type="button"
              id="login-close-btn"
              onClick={onClose}
              className="flex items-center gap-1 h-8 bg-white dark:bg-[#0F1D33] hover:bg-slate-50 dark:hover:bg-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 text-xs text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white shadow-2xs transition-colors cursor-pointer"
              title={t('auth.closeDialog', 'Close and continue to app')}
              aria-label={t('auth.closeDialog', 'Close login dialog')}
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline font-medium">{t('common.close', 'Close')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Centered Compact Login Card */}
      <main className="flex-1 w-full flex items-center justify-center px-4 sm:px-6 py-4 relative z-20 min-h-0">
        <section
          aria-label={t('app.authDialogLabel', 'Account Authentication')}
          className="w-full max-w-[440px] mx-auto"
        >
          <div className="w-full rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F1D33] shadow-[0_12px_36px_-12px_rgba(15,23,42,0.08)] dark:shadow-[0_18px_44px_-12px_rgba(0,0,0,0.5)] p-6 sm:p-7 transition-colors duration-200">
            {/* Compact Brand Header Inside Card */}
            <div className="flex flex-col items-center text-center mb-5">
              <PakLingoMark size="md" className="mb-3" />

              <h1 className="text-xl font-bold tracking-tight text-[#0B1F3A] dark:text-white">
                {welcomeHeading}
              </h1>
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mt-1">
                {t('brand.tagline', "AI for Pakistan's Languages")}
              </p>

              {(authMode === 'email' || specialView) && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                  {specialView === 'forgot-password'
                    ? t('auth.forgotPasswordDesc', 'Enter your email to receive password reset instructions')
                    : specialView === 'reset-password'
                    ? t('auth.resetPasswordDesc', 'Choose a new secure password for your account')
                    : specialView === 'verify-email-pending'
                    ? t('auth.verifyEmailDesc', 'Confirm your email address to activate your account')
                    : emailTab === 'signup'
                    ? t('auth.joinSubtitle', 'Create an account with email and password')
                    : t('auth.welcomeSubtitle', 'Sign in with your email and password')}
                </p>
              )}
            </div>

            {/* Compact Fixed-Height Error Message */}
            {authError && (
              <div
                id="auth-error-banner"
                role="alert"
                className="mb-4 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2 text-start"
              >
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0 max-h-14 overflow-y-auto leading-snug break-words">
                  {authError}
                </div>
                <button
                  type="button"
                  onClick={() => setAuthError(null)}
                  className="text-rose-500 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-200 shrink-0 p-0.5 cursor-pointer"
                  aria-label={t('common.close', 'Dismiss')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Compact Success Message */}
            {authSuccess && (
              <div
                id="auth-success-banner"
                role="status"
                className="keep-emerald status-success mb-4 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2 text-start"
              >
                <CheckCircle2 className="keep-emerald w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span className="flex-1 min-w-0 max-h-14 overflow-y-auto leading-snug break-words">
                  {authSuccess}
                </span>
                <button
                  type="button"
                  onClick={() => setAuthSuccess(null)}
                  className="text-emerald-600 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-200 shrink-0 p-0.5 cursor-pointer"
                  aria-label={t('common.close', 'Dismiss')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* VIEW A: PRIMARY AUTHENTICATION OPTIONS */}
            {authMode === 'options' && !specialView && (
              <div className="space-y-2.5 text-start">
                {/* Google Sign-In Button */}
                <button
                  type="button"
                  id="google-signin-btn"
                  onClick={handleGoogleSignIn}
                  disabled={isLoading}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0B1F3A] dark:text-slate-100 font-medium text-sm transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-2xs disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {activeButton === 'google' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>{t('auth.loggingIn', 'Connecting with Google...')}</span>
                    </>
                  ) : (
                    <>
                      <GoogleIcon className="w-4 h-4 shrink-0" />
                      <span>{t('auth.continueGoogle', 'Continue with Google')}</span>
                    </>
                  )}
                </button>

                {/* Email Sign-In Primary Emerald Button */}
                <button
                  type="button"
                  id="email-signin-option-btn"
                  onClick={() => {
                    setAuthError(null);
                    setAuthSuccess(null);
                    setAuthMode('email');
                    setEmailTab('signin');
                  }}
                  className="w-full h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-medium text-sm transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-2xs whitespace-nowrap"
                >
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>{t('auth.continueEmail', 'Continue with Email')}</span>
                </button>

                {/* Subtle Divider + Create Account & Demo Mode Links */}
                <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      id="open-demo-dialog-btn"
                      onClick={() => setIsDemoModalOpen(true)}
                      className="text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline font-medium cursor-pointer"
                    >
                      {t('auth.demoMode', 'Demo Mode')}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setAuthSuccess(null);
                        setAuthMode('email');
                        setEmailTab('signup');
                      }}
                      className="text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white cursor-pointer"
                    >
                      <span>{t('auth.dontHaveAccount', "Don't have an account?")} </span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
                        {t('auth.signUp', 'Create account')}
                      </span>
                    </button>
                  </div>

                  {/* Demo Student Button — Consistent Height & Typography */}
                  <button
                    type="button"
                    id="demo-student-card-btn"
                    onClick={handleDemoLogin}
                    disabled={isLoading}
                    className="w-full h-11 px-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-[#0B1F3A] dark:text-slate-100 transition-colors cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {activeButton === 'demo' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span>{t('common.loading', 'Starting demo...')}</span>
                      </>
                    ) : (
                      <>
                        <BookOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span>{t('auth.demoStudent', 'Demo Student')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* VIEW B: EMAIL LOGIN & REGISTRATION FORMS */}
            {authMode === 'email' && !specialView && (
              <div className="space-y-3.5">
                {/* Back Link & Segmented Tab Switcher */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthSuccess(null);
                      setAuthMode('options');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                    <span>{t('auth.backToLogin', 'Back')}</span>
                  </button>

                  <div className="flex p-0.5 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/80 dark:border-slate-700">
                    <button
                      type="button"
                      id="tab-signin-btn"
                      onClick={() => {
                        setAuthError(null);
                        setAuthSuccess(null);
                        setEmailTab('signin');
                      }}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        emailTab === 'signin'
                          ? 'bg-white dark:bg-[#0F1D33] text-[#0B1F3A] dark:text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
                      }`}
                    >
                      {t('auth.signIn', 'Sign In')}
                    </button>
                    <button
                      type="button"
                      id="tab-signup-btn"
                      onClick={() => {
                        setAuthError(null);
                        setAuthSuccess(null);
                        setEmailTab('signup');
                      }}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        emailTab === 'signup'
                          ? 'bg-white dark:bg-[#0F1D33] text-[#0B1F3A] dark:text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
                      }`}
                    >
                      {t('auth.signUp', 'Create Account')}
                    </button>
                  </div>
                </div>

                {/* SIGN IN FORM */}
                {emailTab === 'signin' && (
                  <form onSubmit={handleEmailSignIn} className="space-y-3 text-start">
                    <div className="space-y-1">
                      <label
                        htmlFor="email-input"
                        className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                      >
                        {t('auth.emailAddress', 'Email Address')}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="email"
                          id="email-input"
                          dir="ltr"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder={t('auth.emailPlaceholder', 'you@example.com')}
                          className={inputClassName}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="password-input"
                          className="text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                        >
                          {t('auth.password', 'Password')}
                        </label>
                        <button
                          type="button"
                          id="forgot-password-link"
                          onClick={() => {
                            setAuthError(null);
                            setAuthSuccess(null);
                            setForgotEmail(email);
                            setSpecialView('forgot-password');
                          }}
                          className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer font-medium"
                        >
                          {t('auth.forgotPassword', 'Forgot password?')}
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          id="password-input"
                          dir="ltr"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className={`${inputClassName} pe-9`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                          aria-label={t('auth.password', 'Toggle password visibility')}
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-0.5">
                      <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-600 dark:text-slate-400">
                        <input
                          type="checkbox"
                          id="remember-me-checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="w-3.5 h-3.5 rounded-sm border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span>{t('auth.rememberMe', 'Remember my email')}</span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      id="email-auth-submit-btn"
                      disabled={isLoading}
                      className={primaryButtonClassName}
                    >
                      {activeButton === 'email' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{t('auth.loggingIn', 'Signing in...')}</span>
                        </>
                      ) : (
                        <>
                          <span>{t('auth.signIn', 'Sign In')}</span>
                          <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                        </>
                      )}
                    </button>

                    <div className="pt-1 text-center text-xs text-slate-600 dark:text-slate-400">
                      <span>{t('auth.dontHaveAccount', "Don't have an account?")} </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError(null);
                          setAuthSuccess(null);
                          setEmailTab('signup');
                        }}
                        className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                      >
                        {t('auth.signUp', 'Create account')}
                      </button>
                    </div>
                  </form>
                )}

                {/* CREATE ACCOUNT FORM */}
                {emailTab === 'signup' && (
                  <form onSubmit={handleEmailSignUp} className="space-y-2.5 text-start">
                    <div className="space-y-1">
                      <label
                        htmlFor="signup-name-input"
                        className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                      >
                        {t('auth.fullName', 'Full Name')}
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          id="signup-name-input"
                          dir="auto"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder={t('auth.fullNamePlaceholder', 'Enter your full name')}
                          className={inputClassName}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="signup-email-input"
                        className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                      >
                        {t('auth.emailAddress', 'Email Address')}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="email"
                          id="signup-email-input"
                          dir="ltr"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder={t('auth.emailPlaceholder', 'you@example.com')}
                          className={inputClassName}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="signup-password-input"
                          className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                        >
                          {t('auth.password', 'Password')}
                        </label>
                        <div className="relative">
                          <Lock className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            id="signup-password-input"
                            dir="ltr"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={t('auth.minCharsHint', 'Min 6 chars')}
                            className="w-full h-10 ps-8 pe-8 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-xs text-start text-[#0B1F3A] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 transition-colors"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                            aria-label={t('auth.password', 'Toggle password visibility')}
                          >
                            {showPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="signup-confirm-password-input"
                          className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                        >
                          {t('auth.confirmPassword', 'Confirm')}
                        </label>
                        <div className="relative">
                          <Lock className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type={showConfirmPassword ? 'text' : 'password'}
                            id="signup-confirm-password-input"
                            dir="ltr"
                            required
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder={t('auth.repeatPasswordPlaceholder', 'Repeat')}
                            className="w-full h-10 ps-8 pe-8 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-xs text-start text-[#0B1F3A] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 transition-colors"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                            aria-label={t('auth.confirmPassword', 'Toggle confirm password visibility')}
                          >
                            {showConfirmPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      id="signup-submit-btn"
                      disabled={isLoading}
                      className={`${primaryButtonClassName} mt-1`}
                    >
                      {activeButton === 'email' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{t('auth.signingUp', 'Creating account...')}</span>
                        </>
                      ) : (
                        <>
                          <span>{t('auth.signUp', 'Create Account')}</span>
                          <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                        </>
                      )}
                    </button>

                    <div className="pt-1 text-center text-xs text-slate-600 dark:text-slate-400">
                      <span>{t('auth.alreadyHaveAccount', 'Already a member?')} </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError(null);
                          setAuthSuccess(null);
                          setEmailTab('signin');
                        }}
                        className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                      >
                        {t('auth.signIn', 'Sign in')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* VIEW C: FORGOT PASSWORD */}
            {specialView === 'forgot-password' && (
              <form onSubmit={handleForgotPasswordSubmit} className="space-y-3 text-start">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0B1F3A] dark:text-slate-100">
                    {t('auth.resetPassword', 'Reset Password')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthSuccess(null);
                      setSpecialView(null);
                      setAuthMode('email');
                      setEmailTab('signin');
                    }}
                    className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                    <span>{t('auth.backToLogin', 'Back to Sign In')}</span>
                  </button>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="forgot-email-input"
                    className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                  >
                    {t('auth.emailAddress', 'Registered Email Address')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      id="forgot-email-input"
                      dir="ltr"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder={t('auth.emailPlaceholder', 'you@example.com')}
                      className={inputClassName}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  id="forgot-password-submit-btn"
                  disabled={isLoading}
                  className={primaryButtonClassName}
                >
                  {activeButton === 'reset' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('app.sending', 'Sending instructions...')}</span>
                    </>
                  ) : (
                    <>
                      <span>{t('auth.sendResetLink', 'Send Password Reset Link')}</span>
                      <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                    </>
                  )}
                </button>
              </form>
            )}

            {/* VIEW D: RESET PASSWORD (With Token) */}
            {specialView === 'reset-password' && (
              <form onSubmit={handleResetPasswordSubmit} className="space-y-3 text-start">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0B1F3A] dark:text-slate-100">
                    {t('auth.resetPassword', 'New Password')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthSuccess(null);
                      setSpecialView(null);
                      setAuthMode('options');
                    }}
                    className="text-xs text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    {t('common.cancel', 'Cancel')}
                  </button>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="reset-new-password-input"
                    className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                  >
                    {t('auth.newPasswordLabel', 'Enter New Password')}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="password"
                      id="reset-new-password-input"
                      dir="ltr"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={t('auth.minCharsHint', 'Min 6 chars')}
                      className={inputClassName}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="reset-confirm-password-input"
                    className="block text-xs font-medium text-[#0B1F3A] dark:text-slate-200"
                  >
                    {t('auth.confirmPassword', 'Confirm New Password')}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="password"
                      id="reset-confirm-password-input"
                      dir="ltr"
                      required
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder={t('auth.repeatPasswordPlaceholder', 'Repeat password')}
                      className={inputClassName}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  id="reset-password-submit-btn"
                  disabled={isLoading}
                  className={primaryButtonClassName}
                >
                  {activeButton === 'reset' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('common.loading', 'Updating password...')}</span>
                    </>
                  ) : (
                    <>
                      <span>{t('auth.signIn', 'Save & Sign In')}</span>
                      <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                    </>
                  )}
                </button>
              </form>
            )}

            {/* VIEW E: EMAIL VERIFICATION PENDING */}
            {specialView === 'verify-email-pending' && (
              <div className="space-y-3 text-start">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center space-y-2">
                  <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <Mail className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                    {t('auth.verificationPendingTitle', 'Verify Your Email Address')}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t('auth.verificationPendingDesc', 'Please verify your email address to unlock full account security features.')}{' '}
                    <Bdi dir="ltr" className="text-[#0B1F3A] dark:text-slate-100 font-medium">
                      {pendingVerificationEmail || email || ''}
                    </Bdi>
                  </p>
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer font-medium pt-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t('auth.resendVerifyBtn', 'Resend verification email')}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onLoginSuccess}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-[#0B1F3A] dark:text-slate-100 text-center cursor-pointer transition-colors"
                >
                  {t('auth.guestContinue', 'Continue')}
                </button>
              </div>
            )}

            {/* Security Indicator */}
            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>{t('auth.securityBadge', 'Protected by encrypted authentication')}</span>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Minimal Footer */}
      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-10 shrink-0 flex items-center justify-center text-slate-500 dark:text-slate-400 text-[11px] relative z-20">
        <p className="truncate">
          © 2026 {t('brand.name', 'PakLingo AI')} · {t('brand.tagline', "AI for Pakistan's Languages")}
        </p>
      </footer>

      {/* Dedicated Demo Choices Modal */}
      {isDemoModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs"
        >
          <div className="w-full max-w-[420px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1D33] text-[#0B1F3A] dark:text-slate-100 shadow-xl p-6 space-y-4 relative text-start">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A] dark:text-white">
                  {t('auth.demoAccountTitle', 'Try PakLingo AI Demo')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('auth.testingOnly', 'Testing Only')} · {t('auth.demoStudent', 'Student Experience')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDemoModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#0B1F3A] dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label={t('common.close', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                {t('common.notice', 'Notice')}
              </p>
              <p className="leading-relaxed text-amber-800 dark:text-amber-300">
                {t(
                  'auth.demoDisclaimer',
                  'Demo accounts provide instant pre-populated access for evaluation and demonstration. Changes made in demo mode are simulated and separate from production accounts.'
                )}
              </p>
            </div>

            <button
              type="button"
              id="demo-student-role-btn"
              onClick={handleDemoLogin}
              disabled={isLoading}
              className={primaryButtonClassName}
            >
              {activeButton === 'demo' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('common.loading', 'Starting demo...')}</span>
                </>
              ) : (
                <>
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>{t('auth.demoStudent', 'Demo Student')}</span>
                  <ArrowRight className="w-4 h-4 rtl:rotate-180 shrink-0" />
                </>
              )}
            </button>

            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <GraduationCap className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>
                {t(
                  'auth.facultyRoleNote',
                  'Faculty & Admin portals require verified educator or administrator accounts.'
                )}
              </span>
            </p>

            <div className="pt-1 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setIsDemoModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t('common.cancel', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
