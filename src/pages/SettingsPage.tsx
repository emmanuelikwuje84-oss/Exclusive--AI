import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, Server, Smartphone, Terminal } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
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
    renewSession,
    logout,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const [bridgeUrl, setBridgeUrl] = useState(preferences?.termuxBridgeUrl || 'http://127.0.0.1:4789');
  const [tokenInput, setTokenInput] = useState(termuxToken);
  const [termuxHealth, setTermuxHealth] = useState<TermuxHealth | null>(null);
  const [termuxError, setTermuxError] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageEntry[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (preferences?.termuxBridgeUrl) setBridgeUrl(preferences.termuxBridgeUrl);
  }, [preferences]);

  useEffect(() => {
    void api.ai
      .usage()
      .then((res) => setUsage(res.records))
      .catch(() => undefined);
  }, []);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setTermuxToken(tokenInput.trim());
    await updatePreferences({ theme, termuxBridgeUrl: bridgeUrl.trim() });
    setSavedMsg('Preferences saved.');
    setTimeout(() => setSavedMsg(null), 2000);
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
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold">Settings & Runtime Configuration</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Manage your EXCLUSIVE account, theme, AI provider defaults, and Android 11 Termux bridge.
        </p>
      </div>

      {/* Account & Session */}
      <section className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4">
        <h2 className="font-display text-base font-semibold">Account & Session</h2>
        <div className="text-sm space-y-1">
          <div>
            <span className="text-[var(--text-muted)]">User:</span> {user?.displayName} ({user?.email})
          </div>
          <div>
            <span className="text-[var(--text-muted)]">Authentication mode:</span>{' '}
            {user?.authMode === 'google' ? 'Google OAuth / OIDC' : 'Local Preview Guest'}
          </div>
          <div>
            <span className="text-[var(--text-muted)]">Backend storage:</span>{' '}
            {configStatus?.storageMode === 'postgresql'
              ? 'PostgreSQL'
              : 'In-memory preview (configure DATABASE_URL for PostgreSQL)'}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void renewSession()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Renew Session</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-red-500/40 text-red-400 text-xs font-medium cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </section>

      {/* Android 11 Termux Local Bridge */}
      <section className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Smartphone className="w-4 h-4" />
              <span>Android 11 Termux Local Runtime</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Connect Developer Studio directly to <code>termux/exclusive_bridge.mjs</code> running on
              your tablet at loopback <code>127.0.0.1:4789</code>.
            </p>
          </div>
        </div>

        <form onSubmit={handleSavePrefs} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Termux Bridge Loopback URL
              </label>
              <input
                type="url"
                value={bridgeUrl}
                onChange={(e) => setBridgeUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm font-mono"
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
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Theme:</label>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                theme === 'dark'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-subtle)]'
              }`}
            >
              Dark
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                theme === 'light'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-subtle)]'
              }`}
            >
              Light
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-medium cursor-pointer"
            >
              Save Settings
            </button>
            <button
              type="button"
              onClick={() => void testTermuxBridge()}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-[var(--border-hairline)] text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <Terminal className="w-4 h-4" />
              <span>Test Termux Connection</span>
            </button>
            {savedMsg && <span className="text-xs text-emerald-400">{savedMsg}</span>}
          </div>
        </form>

        {termuxError && (
          <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-400">
            {termuxError} — Run <code>bash termux/setup-exclusive-termux.sh</code> inside Termux on
            your Android 11 tablet first.
          </div>
        )}

        {termuxHealth && (
          <div className="p-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs space-y-2">
            <div className="font-semibold text-emerald-400 flex items-center gap-2">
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

      {/* OAuth Callback Reference & AI Usage */}
      {configStatus && (
        <section className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <Server className="w-4 h-4" />
            <span>OAuth Callback URLs</span>
          </h2>
          <div className="text-xs space-y-1 font-mono break-all text-[var(--text-secondary)]">
            <div>Google: {configStatus.callbacks.google}</div>
            <div>GitHub: {configStatus.callbacks.github}</div>
          </div>
        </section>
      )}

      {usage.length > 0 && (
        <section className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3">
          <h2 className="font-display text-base font-semibold">Recent AI Usage</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left tabular-nums">
              <thead className="text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
                <tr>
                  <th className="py-2 pr-4">Workflow</th>
                  <th className="py-2 pr-4">Model</th>
                  <th className="py-2 pr-4 text-right">Input Tokens</th>
                  <th className="py-2 text-right">Output Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {usage.slice(0, 10).map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-4">{u.workflow}</td>
                    <td className="py-2 pr-4 font-mono">{u.model}</td>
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
