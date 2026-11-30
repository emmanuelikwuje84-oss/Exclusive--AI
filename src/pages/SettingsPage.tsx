import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useChat } from '../contexts/ChatContext';
import { useTheme } from '../contexts/ThemeContext';
import { api } from '../lib/api';
import { termuxClient } from '../lib/termuxClient';
import type { TermuxHealth, UsageEntry } from '../types';

export const SettingsPage: React.FC = () => {
  const {
    user,
    configStatus,
    preferences,
    termuxToken,
    setTermuxToken,
    updatePreferences,
    refreshUser,
    renewSession,
    logout,
    openAuthModal,
  } = useAuth();
  const { clearAllConversations } = useChat();
  const { theme, setTheme } = useTheme();

  const [displayNameInput, setDisplayNameInput] = useState(user?.displayName || '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [responseStyle, setResponseStyle] = useState<'balanced' | 'fast'>(
    preferences?.responseStyle || 'balanced'
  );
  const [saveHistory, setSaveHistory] = useState<boolean>(preferences?.saveHistory ?? true);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearDoneMsg, setClearDoneMsg] = useState<string | null>(null);

  const [bridgeUrl, setBridgeUrl] = useState(
    preferences?.termuxBridgeUrl || 'http://127.0.0.1:4789'
  );
  const [tokenInput, setTokenInput] = useState(termuxToken);
  const [termuxHealth, setTermuxHealth] = useState<TermuxHealth | null>(null);
  const [termuxError, setTermuxError] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageEntry[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName) setDisplayNameInput(user.displayName);
  }, [user?.displayName]);

  useEffect(() => {
    if (preferences) {
      if (preferences.termuxBridgeUrl) setBridgeUrl(preferences.termuxBridgeUrl);
      setResponseStyle(preferences.responseStyle || 'balanced');
      setSaveHistory(preferences.saveHistory ?? true);
    }
  }, [preferences]);

  useEffect(() => {
    if (!user || user.isGuest) {
      setUsage([]);
      return;
    }
    void api.ai
      .usage()
      .then((res) => setUsage(Array.isArray(res?.records) ? res.records : []))
      .catch(() => setUsage([]));
  }, [user?.id, user?.isGuest]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayNameInput.trim() || user?.isGuest) return;
    const res = await api.auth.updateProfile(displayNameInput.trim());
    refreshUser(res.user);
    setProfileMsg('Profile updated.');
    setTimeout(() => setProfileMsg(null), 2000);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    try {
      await api.auth.changePassword(currentPassword || undefined, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMsg('Password updated.');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Unable to update password.');
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setTermuxToken(tokenInput.trim());
    await updatePreferences({
      theme,
      termuxBridgeUrl: bridgeUrl.trim(),
      responseStyle,
      saveHistory,
    });
    setSavedMsg('Preferences saved.');
    setTimeout(() => setSavedMsg(null), 2000);
  };

  const handleClearConversations = async () => {
    await clearAllConversations();
    setConfirmClearAll(false);
    setClearDoneMsg('Conversations cleared.');
    setTimeout(() => setClearDoneMsg(null), 2500);
  };

  const testTermuxBridge = async () => {
    setTermuxError(null);
    setTermuxHealth(null);
    termuxClient.setCredentials(bridgeUrl.trim(), tokenInput.trim());
    try {
      const health = await termuxClient.health();
      setTermuxHealth(health);
    } catch (err) {
      setTermuxError(
        err instanceof Error
          ? err.message
          : 'Could not reach Termux bridge at http://127.0.0.1:4789.'
      );
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">Settings</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Manage your EXCLUSIVE AI profile, security, privacy, appearance, and developer runtime.
        </p>
      </div>

      {/* Account & Profile */}
      <section className="p-5 sm:p-6 rounded-3xl glass-panel space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <UserIcon className="w-4 h-4 text-[var(--accent-electric)]" />
            <span>Account & Session</span>
          </h2>
          {user?.isGuest && (
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[36px] px-3.5 rounded-xl glass-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Sign In / Create Account</span>
            </button>
          )}
        </div>

        <div className="text-xs sm:text-sm space-y-1.5 text-[var(--text-secondary)]">
          <div>
            <span className="text-[var(--text-muted)]">Name:</span> {user?.displayName}
          </div>
          <div>
            <span className="text-[var(--text-muted)]">Email:</span>{' '}
            {user?.isGuest ? 'Temporary guest session (not saved)' : user?.email}
          </div>
          <div>
            <span className="text-[var(--text-muted)]">Authentication methods:</span>{' '}
            {(user?.authMethods || [user?.authMode || 'guest']).join(', ')}
          </div>
          <div>
            <span className="text-[var(--text-muted)]">Storage backend:</span>{' '}
            {configStatus?.storageMode === 'postgresql'
              ? 'PostgreSQL'
              : 'In-memory preview (configure DATABASE_URL for PostgreSQL)'}
          </div>
        </div>

        {!user?.isGuest && (
          <form onSubmit={handleSaveProfile} className="flex flex-wrap items-end gap-3 pt-1">
            <div className="flex-1 min-w-[200px] space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Display Name
              </label>
              <input
                type="text"
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                className="w-full min-h-[40px] px-3.5 rounded-xl glass-input text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl glass-btn-secondary text-xs font-semibold cursor-pointer"
            >
              Update Profile
            </button>
            {profileMsg && <span className="text-xs text-emerald-400">{profileMsg}</span>}
          </form>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            onClick={() => void renewSession()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Renew Session</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-red-400/40 bg-red-500/10 text-red-300 text-xs font-medium cursor-pointer"
          >
            {user?.isGuest ? 'Exit Guest Session' : 'Sign Out'}
          </button>
        </div>
      </section>

      {/* Password & Security (Registered Users) */}
      {!user?.isGuest && (
        <section className="p-5 sm:p-6 rounded-3xl glass-panel space-y-4">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <Lock className="w-4 h-4 text-[var(--accent-electric)]" />
            <span>Security & Password</span>
          </h2>
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password (if previously set)"
              className="min-h-[42px] px-3.5 rounded-xl glass-input text-sm"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
              className="min-h-[42px] px-3.5 rounded-xl glass-input text-sm"
            />
            <div className="md:col-span-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl glass-btn-secondary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Update Password</span>
              </button>
              {passwordMsg && <span className="text-xs text-emerald-400">{passwordMsg}</span>}
              {passwordError && <span className="text-xs text-red-400">{passwordError}</span>}
            </div>
          </form>
        </section>
      )}

      {/* Privacy, Theme & Experience Preferences */}
      <section className="p-5 sm:p-6 rounded-3xl glass-panel space-y-5">
        <h2 className="font-display text-base font-semibold flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--accent-electric)]" />
          <span>Experience & Privacy</span>
        </h2>

        <form onSubmit={handleSavePrefs} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Appearance</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
                    theme === 'dark' ? 'glass-btn-primary' : 'glass-btn-secondary'
                  }`}
                >
                  Dark Glass
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
                    theme === 'light' ? 'glass-btn-primary' : 'glass-btn-secondary'
                  }`}
                >
                  Light Glass
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                EXCLUSIVE AI Response Mode
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setResponseStyle('balanced')}
                  className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
                    responseStyle === 'balanced' ? 'glass-btn-primary' : 'glass-btn-secondary'
                  }`}
                >
                  Balanced
                </button>
                <button
                  type="button"
                  onClick={() => setResponseStyle('fast')}
                  className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
                    responseStyle === 'fast' ? 'glass-btn-primary' : 'glass-btn-secondary'
                  }`}
                >
                  Fast
                </button>
              </div>
            </div>
          </div>

          {!user?.isGuest && (
            <label className="flex items-center gap-3 text-xs sm:text-sm text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={saveHistory}
                onChange={(e) => setSaveHistory(e.target.checked)}
                className="w-4 h-4 accent-[#3478F6] rounded"
              />
              <span>Save future conversations to my account history</span>
            </label>
          )}

          {/* Android 11 Termux Local Bridge */}
          <div className="pt-4 border-t border-[var(--glass-border)] space-y-4">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[var(--accent-electric)]" />
                <span>Android 11 Termux Local Runtime</span>
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Connect Developer Studio to <code>termux/exclusive_bridge.mjs</code> on loopback{' '}
                <code>127.0.0.1:4789</code>.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Termux Bridge Loopback URL
                </label>
                <input
                  type="url"
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl glass-input text-sm font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Device Bridge Token (~/.exclusive/bridge.token)
                </label>
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste Termux bridge bearer token"
                  className="w-full min-h-[40px] px-3 rounded-xl glass-input text-sm font-mono"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-primary text-xs font-semibold cursor-pointer"
            >
              Save Preferences
            </button>
            <button
              type="button"
              onClick={() => void testTermuxBridge()}
              className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <Terminal className="w-4 h-4" />
              <span>Test Termux Connection</span>
            </button>
            {savedMsg && <span className="text-xs text-emerald-400">{savedMsg}</span>}
          </div>
        </form>

        {/* Clear All Conversations */}
        <div className="pt-4 border-t border-[var(--glass-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-secondary)]">
            {user?.isGuest
              ? 'Clear temporary messages held in your current browser session.'
              : 'Delete all saved conversations from your EXCLUSIVE AI account.'}
          </div>
          {!confirmClearAll ? (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="min-h-[36px] px-3.5 rounded-xl border border-red-400/35 bg-red-500/10 text-red-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Conversations</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleClearConversations()}
                className="min-h-[36px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Delete All
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="min-h-[36px] px-3 rounded-xl glass-btn-secondary text-xs cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
          {clearDoneMsg && <span className="text-xs text-emerald-400">{clearDoneMsg}</span>}
        </div>

        {termuxError && (
          <div className="p-3.5 rounded-2xl border border-amber-400/40 bg-amber-500/10 text-xs text-amber-200">
            {termuxError} &mdash; Run <code>bash termux/setup-exclusive-termux.sh</code> inside
            Termux on your Android 11 tablet first.
          </div>
        )}

        {termuxHealth && (
          <div className="p-4 rounded-2xl border border-emerald-400/40 bg-emerald-500/10 text-xs space-y-2">
            <div className="font-semibold text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                Connected to {termuxHealth.runtime} ({termuxHealth.platform}/{termuxHealth.arch})
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 font-mono">
              {Object.entries(termuxHealth.runtimes).map(([name, info]) => (
                <div key={name}>
                  {name}: {info.available ? info.version || 'available' : 'not installed'}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* OAuth Callback Configuration */}
      {configStatus && (
        <section className="p-5 sm:p-6 rounded-3xl glass-panel space-y-3">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <Server className="w-4 h-4 text-[var(--accent-electric)]" />
            <span>External OAuth Callback URLs</span>
          </h2>
          <div className="text-xs space-y-1.5 font-mono break-all text-[var(--text-secondary)]">
            <div>Google: {configStatus.callbacks.google}</div>
            <div>Apple: {configStatus.callbacks.apple}</div>
            <div>GitHub: {configStatus.callbacks.github}</div>
          </div>
        </section>
      )}

      {/* Activity Summary — No Provider or Model Slugs */}
      {usage.length > 0 && (
        <section className="p-5 sm:p-6 rounded-3xl glass-panel space-y-3">
          <h2 className="font-display text-base font-semibold">Recent Activity</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left tabular-nums">
              <thead className="text-[var(--text-muted)] border-b border-[var(--glass-border)]">
                <tr>
                  <th className="py-2 pr-4">Workflow</th>
                  <th className="py-2 pr-4">Mode</th>
                  <th className="py-2 pr-4 text-right">Input</th>
                  <th className="py-2 text-right">Output</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--glass-border)]">
                {usage.slice(0, 10).map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-4 capitalize">{u.workflow}</td>
                    <td className="py-2 pr-4">{u.tier}</td>
                    <td className="py-2 pr-4 text-right font-mono">{u.inputTokens}</td>
                    <td className="py-2 text-right font-mono">{u.outputTokens}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
