import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock, Mail, User as UserIcon, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { ExclusiveLogo } from './ExclusiveLogo';
import { LegalModal } from './LegalModal';

type AuthModeTab = 'login' | 'register' | 'forgot' | 'reset';

interface AuthGateProps {
  modal?: boolean;
  onClose?: () => void;
}

const GoogleMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path
      fill="#EA4335"
      d="M12 5.04c1.66 0 3.15.57 4.32 1.69l3.24-3.24C17.6 1.66 15.05.6 12 .6 7.31.6 3.26 3.29 1.29 7.21l3.77 2.93C5.95 7.45 8.73 5.04 12 5.04z"
    />
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.28 1.5-1.12 2.77-2.39 3.62l3.71 2.88c2.17-2 3.7-4.95 3.7-8.74z"
    />
    <path
      fill="#FBBC05"
      d="M5.06 14.86A7.17 7.17 0 0 1 4.68 12c0-.99.18-1.95.38-2.86L1.29 6.21A11.38 11.38 0 0 0 .6 12c0 1.85.44 3.6 1.29 5.79l3.17-2.93z"
    />
    <path
      fill="#34A853"
      d="M12 23.4c3.05 0 5.61-1.01 7.48-2.74l-3.71-2.88c-1.01.68-2.31 1.09-3.77 1.09-3.27 0-6.05-2.41-6.94-5.61l-3.77 2.93C3.26 20.71 7.31 23.4 12 23.4z"
    />
  </svg>
);

const AppleMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
    <path d="M16.36 12.7c-.03-2.91 2.38-4.32 2.49-4.39-1.36-1.99-3.47-2.26-4.21-2.29-1.77-.18-3.49 1.06-4.39 1.06-.92 0-2.31-1.04-3.81-1.01-1.94.03-3.74 1.15-4.73 2.89-2.04 3.53-.52 8.73 1.44 11.58.97 1.4 2.11 2.96 3.61 2.91 1.46-.06 2.01-.93 3.77-.93 1.75 0 2.26.93 3.79.9 1.57-.03 2.55-1.41 3.49-2.82 1.11-1.61 1.56-3.18 1.58-3.26-.04-.02-3.01-1.15-3.03-4.64zM13.5 4.18c.79-.97 1.33-2.29 1.18-3.63-1.14.05-2.55.76-3.36 1.71-.72.83-1.36 2.2-1.19 3.5 1.28.1 2.58-.62 3.37-1.58z" />
  </svg>
);

export const AuthGate: React.FC<AuthGateProps> = ({ modal = false, onClose }) => {
  const {
    configStatus,
    registerWithEmail,
    loginWithEmail,
    signInWithGoogle,
    signInWithApple,
    continueAsGuest,
    authError,
    clearAuthError,
  } = useAuth();

  const [tab, setTab] = useState<AuthModeTab>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get('resetToken');
    if (tokenParam) {
      setResetToken(tokenParam);
      setTab('reset');
    }
  }, []);

  const switchTab = (next: AuthModeTab) => {
    setTab(next);
    setLocalError(null);
    setInfoMsg(null);
    clearAuthError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMsg(null);
    clearAuthError();

    if (tab === 'register') {
      if (!displayName.trim()) {
        setLocalError('Enter your name to create an account.');
        return;
      }
      if (password.length < 8) {
        setLocalError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        await registerWithEmail(email.trim(), password, displayName.trim());
      } catch {
        // Error surfaced in authError
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (tab === 'login') {
      if (!email.trim() || !password) {
        setLocalError('Enter both your email address and password.');
        return;
      }
      setSubmitting(true);
      try {
        await loginWithEmail(email.trim(), password);
      } catch {
        // Error surfaced in authError
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (tab === 'forgot') {
      if (!email.trim()) {
        setLocalError('Enter the email address associated with your account.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.auth.forgotPassword(email.trim());
        if (!res.emailDeliveryConfigured) {
          setLocalError(
            res.message ||
              'Password reset email delivery is not configured on this server (configure SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM).'
          );
        } else {
          setInfoMsg(res.message || 'If an account matches that email, a reset link has been sent.');
        }
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Unable to send reset request.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (tab === 'reset') {
      if (!resetToken.trim() || newPassword.length < 8) {
        setLocalError('Provide a valid reset token and a new password of at least 8 characters.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.auth.resetPassword(resetToken.trim(), newPassword);
        setInfoMsg(res.message || 'Password updated. Sign in with your new password.');
        setTab('login');
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Reset token could not be verified.');
      } finally {
        setSubmitting(false);
      }
    }
  };

  const activeError = localError || authError;

  const card = (
    <div className="w-full max-w-md glass-floating rounded-3xl p-6 sm:p-8 space-y-6 relative">
      {modal && onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute top-4 right-4 w-9 h-9 rounded-xl glass-btn-secondary flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      <div className="space-y-3 text-center">
        <div className="flex justify-center">
          <ExclusiveLogo showTagline />
        </div>
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {tab === 'login' && 'Welcome back'}
            {tab === 'register' && 'Create your account'}
            {tab === 'forgot' && 'Reset your password'}
            {tab === 'reset' && 'Set a new password'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {tab === 'login' && 'Sign in to access saved conversations, files, and projects.'}
            {tab === 'register' && 'One workspace for conversations, documents, research, and engineering.'}
            {tab === 'forgot' && 'Enter your email address to request a password reset link.'}
            {tab === 'reset' && 'Enter your reset token and choose a new password.'}
          </p>
        </div>
      </div>

      {/* Mode Switch Tabs for Login / Create Account */}
      {(tab === 'login' || tab === 'register') && (
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--glass-border)]">
          <button
            type="button"
            onClick={() => switchTab('login')}
            className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              tab === 'login'
                ? 'bg-[var(--accent-primary)] text-[#F5F7FF] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchTab('register')}
            className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              tab === 'register'
                ? 'bg-[var(--accent-primary)] text-[#F5F7FF] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Create Account
          </button>
        </div>
      )}

      {activeError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl border border-red-400/35 bg-red-500/12 text-xs text-red-200 leading-relaxed"
        >
          {activeError}
        </div>
      )}

      {infoMsg && (
        <div className="p-3.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/12 text-xs text-emerald-200 leading-relaxed">
          {infoMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {tab === 'register' && (
          <div className="space-y-1.5">
            <label htmlFor="auth-name" className="text-xs font-medium text-[var(--text-secondary)]">
              Full Name
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
                placeholder="Your name"
                className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl glass-input text-sm"
              />
            </div>
          </div>
        )}

        {(tab === 'login' || tab === 'register' || tab === 'forgot') && (
          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="text-xs font-medium text-[var(--text-secondary)]">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@example.com"
                className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl glass-input text-sm"
              />
            </div>
          </div>
        )}

        {(tab === 'login' || tab === 'register') && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className="text-xs font-medium text-[var(--text-secondary)]">
                Password
              </label>
              {tab === 'login' && (
                <button
                  type="button"
                  onClick={() => switchTab('forgot')}
                  className="text-xs text-[var(--accent-electric)] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                placeholder={tab === 'register' ? 'At least 8 characters' : 'Enter password'}
                className="w-full min-h-[44px] pl-10 pr-11 rounded-xl glass-input text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}

        {tab === 'register' && (
          <div className="space-y-1.5">
            <label htmlFor="auth-confirm" className="text-xs font-medium text-[var(--text-secondary)]">
              Confirm Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-confirm"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Re-enter password"
                className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl glass-input text-sm"
              />
            </div>
          </div>
        )}

        {tab === 'reset' && (
          <>
            <div className="space-y-1.5">
              <label htmlFor="auth-reset-token" className="text-xs font-medium text-[var(--text-secondary)]">
                Reset Token
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-reset-token"
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste reset token"
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl glass-input text-sm font-mono"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="auth-new-pass" className="text-xs font-medium text-[var(--text-secondary)]">
                New Password
              </label>
              <input
                id="auth-new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full min-h-[44px] px-3.5 rounded-xl glass-input text-sm"
              />
            </div>
          </>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl glass-btn-primary text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>
            {tab === 'login' && 'Sign In'}
            {tab === 'register' && 'Create Account'}
            {tab === 'forgot' && 'Send Reset Link'}
            {tab === 'reset' && 'Update Password'}
          </span>
        </button>

        {(tab === 'forgot' || tab === 'reset') && (
          <div className="flex items-center justify-between text-xs pt-1">
            <button
              type="button"
              onClick={() => switchTab('login')}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Back to Sign In
            </button>
            {tab === 'forgot' && (
              <button
                type="button"
                onClick={() => switchTab('reset')}
                className="text-[var(--accent-electric)] hover:underline cursor-pointer"
              >
                Have a reset token?
              </button>
            )}
          </div>
        )}
      </form>

      {(tab === 'login' || tab === 'register') && (
        <>
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-[var(--glass-border)]" />
            <span className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">or</span>
            <div className="h-px flex-1 bg-[var(--glass-border)]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl glass-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              <GoogleMark />
              <span>Continue with Google</span>
            </button>
            <button
              type="button"
              onClick={() => void signInWithApple()}
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl glass-btn-secondary text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              <AppleMark />
              <span>Continue with Apple</span>
            </button>
          </div>

          {configStatus && (!configStatus.googleOAuthConfigured || !configStatus.appleOAuthConfigured) && (
            <p className="text-[11px] text-[var(--text-muted)] text-center leading-relaxed">
              {!configStatus.googleOAuthConfigured && !configStatus.appleOAuthConfigured
                ? 'OAuth providers require server client credentials before external sign-in.'
                : !configStatus.googleOAuthConfigured
                ? 'Google OAuth requires server configuration.'
                : 'Apple Sign In requires server OIDC configuration.'}
            </p>
          )}
        </>
      )}

      {!modal && (
        <div className="pt-1 space-y-3 border-t border-[var(--glass-border)]">
          <button
            type="button"
            onClick={() => void continueAsGuest()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl glass-btn-secondary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            Continue as Guest
          </button>
          <p className="text-[11px] text-center text-[var(--text-muted)] leading-relaxed">
            Guest sessions keep messages only in active session memory and do not persist to an
            account.
          </p>
        </div>
      )}

      <div className="flex items-center justify-center gap-4 text-[11px] text-[var(--text-muted)] pt-1">
        <button
          type="button"
          onClick={() => setLegalDoc('terms')}
          className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline cursor-pointer"
        >
          Terms of Service
        </button>
        <span>&middot;</span>
        <button
          type="button"
          onClick={() => setLegalDoc('privacy')}
          className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline cursor-pointer"
        >
          Privacy Policy
        </button>
      </div>

      {legalDoc && <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />}
    </div>
  );

  if (modal) {
    return (
      <div
        className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
        onClick={onClose}
      >
        <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md my-auto">
          {card}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen exclusive-ambient-bg flex flex-col justify-center items-center px-4 py-8">
      {card}
    </div>
  );
};
