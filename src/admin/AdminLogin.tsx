/**
 * PakLingo AI - Administrative Login Gateway
 * High-security administrator sign-in & first-run bootstrap setup portal.
 */

import React, { useState, useEffect } from 'react';
import {
  Lock,
  Mail,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Key,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAdminAuth } from './context/AdminAuthContext';
import { AdminAPI } from './api';
import { motion } from 'motion/react';
import { PakLingoMark } from '../components/PakLingoLogo';
import { useLanguage } from '../context/LanguageContext';
import { SUPPORTED_LANGUAGES } from '../data/languages';
import { LanguageCode } from '../types';
import { Bdi } from '../utils/bidi';

export const AdminLogin: React.FC = () => {
  const { login, setupPasscode, loginWithSessionToken, isLoading } = useAdminAuth();
  const { t, isRTL, selectedLanguage, setSelectedLanguage } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [passcodeConfigured, setPasscodeConfigured] = useState<boolean>(true);
  const [primaryAdminEmail, setPrimaryAdminEmail] = useState<string>('');
  const [isCheckingBootstrap, setIsCheckingBootstrap] = useState<boolean>(true);
  const [hasUserSessionToken, setHasUserSessionToken] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    try {
      const token = localStorage.getItem('paklingo_auth_token');
      if (token) setHasUserSessionToken(true);
    } catch {
      // ignore
    }

    AdminAPI.getBootstrapStatus()
      .then((status) => {
        if (!active) return;
        setPasscodeConfigured(status.passcodeConfigured);
        setPrimaryAdminEmail(status.primaryAdminEmail || '');
        if (!status.passcodeConfigured && status.primaryAdminEmail) {
          setEmail(status.primaryAdminEmail);
        }
      })
      .catch(() => {
        // Default to standard login view if check fails
      })
      .finally(() => {
        if (active) setIsCheckingBootstrap(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError(t('admin.errorEmailPasscodeRequired', 'Please enter both administrator email and passcode.'));
      return;
    }

    setError(null);

    if (!passcodeConfigured) {
      if (password.length < 10) {
        setError(t('admin.errorPasscodeLength', 'Administrator passcode must be at least 10 characters long.'));
        return;
      }
      if (password !== confirmPasscode) {
        setError(t('admin.errorPasscodeMismatch', 'Passcodes do not match.'));
        return;
      }
      try {
        await setupPasscode(email.trim(), password);
      } catch (err: any) {
        setError(err.message || t('admin.errorSetupFailed', 'Initial administrator setup failed.'));
      }
      return;
    }

    try {
      await login(email.trim(), password);
    } catch (err: any) {
      setError(err.message || t('admin.errorAuthFailed', 'Authentication failed. Please check administrator credentials.'));
    }
  };

  const handleSignedInAccountLogin = async () => {
    setError(null);
    try {
      const token = localStorage.getItem('paklingo_auth_token');
      if (!token) {
        setError(t('admin.errorNoSessionToken', 'No active signed-in account token found in this browser.'));
        setHasUserSessionToken(false);
        return;
      }
      await loginWithSessionToken(token);
    } catch (err: any) {
      setError(err.message || t('admin.errorNoPrivileges', 'Your signed-in account does not have administrator privileges.'));
    }
  };

  return (
    <div
      id="admin-login-screen"
      dir={isRTL ? 'rtl' : 'ltr'}
      className="min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6 bg-[var(--app-bg)] text-[var(--text-primary)] relative"
    >
      {/* Top-end Language Selector */}
      <div className="absolute top-4 end-4 z-20">
        <select
          value={selectedLanguage}
          onChange={(e) => setSelectedLanguage(e.target.value as LanguageCode)}
          aria-label={t('nav.selectLanguage', 'Select Language')}
          className="px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-medium text-[var(--text-primary)] shadow-xs focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
        >
          {SUPPORTED_LANGUAGES.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {lang.nativeName}
            </option>
          ))}
        </select>
      </div>

      {/* Background Accent Gradients */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 w-[700px] h-[500px] bg-[var(--accent)]/10 blur-[130px] rounded-full" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-md relative z-10"
      >
        {/* Header Badge */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center mb-3">
            <PakLingoMark size="xl" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {!passcodeConfigured
              ? t('admin.loginSetupTitle', 'Initial Admin Setup')
              : t('admin.loginGateway', 'Administrative Gateway')}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-xs mx-auto">
            {t('admin.loginPortalSub', 'PakLingo AI Operations & Oversight Portal')}
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)]">
            <Lock className="w-3 h-3 text-[var(--accent)]" />
            <span>{t('admin.loginRestricted', 'Restricted Access • Server Authorized')}</span>
          </div>
        </div>

        {/* Login / Setup Card */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 sm:p-7 shadow-xl space-y-5">
          {!isCheckingBootstrap && !passcodeConfigured && (
            <div className="p-3.5 rounded-xl bg-[var(--accent-subtle)] border border-[var(--accent-border)] text-xs text-[var(--text-primary)] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">{t('admin.firstRunTitle', 'First-Run Administrator Configuration')}</div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {t('admin.firstRunDesc', 'No administrator passcode is configured yet. Create a strong passcode (10+ characters) using the owner account')}
                  {primaryAdminEmail ? (
                    <>
                      {' '}
                      (<Bdi dir="ltr">{primaryAdminEmail}</Bdi>)
                    </>
                  ) : null}
                  .
                </p>
              </div>
            </div>
          )}

          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span dir="auto">{error}</span>
            </motion.div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-email-input"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5"
              >
                {t('admin.emailLabel', 'Administrator Email')}
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-[var(--text-secondary)]">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  id="admin-email-input"
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={primaryAdminEmail || 'owner@example.com'}
                  required
                  className="w-full ps-10 pe-3.5 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-password-input"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5"
              >
                {!passcodeConfigured
                  ? t('admin.createPasscodeLabel', 'Create Security Passcode (min 10 chars)')
                  : t('admin.passcodeLabel', 'Security Passcode')}
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-[var(--text-secondary)]">
                  <Key className="w-4 h-4" />
                </div>
                <input
                  id="admin-password-input"
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••••••"
                  minLength={!passcodeConfigured ? 10 : undefined}
                  required
                  className="w-full ps-10 pe-3.5 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                />
              </div>
            </div>

            {!passcodeConfigured && (
              <div>
                <label
                  htmlFor="admin-confirm-password-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5"
                >
                  {t('admin.confirmPasscodeLabel', 'Confirm Passcode')}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-[var(--text-secondary)]">
                    <Key className="w-4 h-4" />
                  </div>
                  <input
                    id="admin-confirm-password-input"
                    type="password"
                    dir="ltr"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="••••••••••••••••"
                    minLength={10}
                    required
                    className="w-full ps-10 pe-3.5 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                  />
                </div>
              </div>
            )}

            <button
              id="admin-login-submit-btn"
              type="submit"
              disabled={isLoading || isCheckingBootstrap}
              className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
            >
              {isLoading ? (
                <span>{t('admin.verifyingBtn', 'Verifying Authorization...')}</span>
              ) : (
                <>
                  <span>
                    {!passcodeConfigured
                      ? t('admin.setupBtn', 'Configure Passcode & Enter')
                      : t('admin.signInBtn', 'Sign In as Administrator')}
                  </span>
                  <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                </>
              )}
            </button>
          </form>

          {hasUserSessionToken && (
            <div className="pt-4 border-t border-[var(--border)] space-y-2">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                {t('admin.verifiedAccountSession', 'Verified Account Session')}
              </div>
              <button
                type="button"
                id="admin-session-token-login-btn"
                onClick={handleSignedInAccountLogin}
                disabled={isLoading}
                className="w-full py-2.5 px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <UserCheck className="w-4 h-4 text-[var(--accent-text)]" />
                <span>{t('admin.sessionBtn', 'Continue with Signed-In Admin Account')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Back to Public App */}
        <div className="text-center mt-5">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
            <span>{t('admin.returnPublic', 'Return to User Public Interface')}</span>
          </a>
        </div>
      </motion.div>
    </div>
  );
};
