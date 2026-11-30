import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const AuthGate: React.FC = () => {
  const { configStatus, signInWithGoogle, startPreviewSession, authError } = useAuth();

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-8 space-y-6">
        <div className="space-y-2">
          <h1 className="font-display text-2xl font-bold tracking-tight">EXCLUSIVE AI</h1>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Unified AI platform for research, documents, learning, and local Android software
            development.
          </p>
        </div>

        {authError && (
          <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-400">
            {authError}
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Continue with Google</span>
          </button>

          <button
            type="button"
            onClick={() => void startPreviewSession()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-sm font-medium cursor-pointer"
          >
            Continue in Local Preview Mode
          </button>
        </div>

        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2 text-xs text-[var(--text-muted)]">
          <p>
            Google OAuth is the sole account registration method. GitHub access can be authorized
            separately inside Settings or Projects.
          </p>
          {configStatus && !configStatus.googleOAuthConfigured && (
            <div className="p-3 rounded-lg bg-[var(--bg-subtle)] space-y-1 font-mono text-[11px] break-all">
              <div className="font-sans font-medium text-[var(--text-secondary)]">
                Google OAuth Callback URL:
              </div>
              <div>{configStatus.callbacks.google}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
