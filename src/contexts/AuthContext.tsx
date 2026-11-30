import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, setInMemoryAuthToken } from '../lib/api';
import { termuxClient } from '../lib/termuxClient';
import type { AuthConfigStatus, User, UserPreferences } from '../types';
import { useTheme } from './ThemeContext';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  configStatus: AuthConfigStatus | null;
  preferences: UserPreferences | null;
  termuxToken: string;
  setTermuxToken: (token: string) => void;
  signInWithGoogle: () => Promise<void>;
  startPreviewSession: () => Promise<void>;
  logout: () => Promise<void>;
  renewSession: () => Promise<void>;
  updatePreferences: (patch: Partial<Omit<UserPreferences, 'userId'>>) => Promise<void>;
  authError: string | null;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [configStatus, setConfigStatus] = useState<AuthConfigStatus | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [termuxToken, setTermuxTokenState] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const { setTheme } = useTheme();

  const applyPreferences = (prefs?: UserPreferences | null) => {
    if (!prefs) return;
    setPreferences(prefs);
    setTheme(prefs.theme);
    termuxClient.setCredentials(prefs.termuxBridgeUrl, termuxToken);
  };

  const setTermuxToken = (token: string) => {
    setTermuxTokenState(token);
    termuxClient.setCredentials(preferences?.termuxBridgeUrl || 'http://127.0.0.1:4789', token);
  };

  const refreshSession = async () => {
    try {
      const [status, sess] = await Promise.all([api.auth.status(), api.auth.session()]);
      setConfigStatus(status);
      if (sess.authenticated && sess.user) {
        setUser(sess.user);
        applyPreferences(sess.preferences || null);
      } else {
        setUser(null);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to verify session');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshSession();
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost') && !origin.includes('127.0.0.1')) {
        return;
      }
      if (event.data?.type === 'EXCLUSIVE_GOOGLE_AUTH_SUCCESS') {
        setInMemoryAuthToken(event.data.token || null);
        setUser(event.data.user || null);
        setAuthError(null);
        void refreshSession();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const { url } = await api.auth.googleUrl();
      const popup = window.open(url, 'exclusive_google_oauth', 'width=520,height=640');
      if (!popup) {
        setAuthError('Popup was blocked by the browser. Allow popups for Google sign-in.');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start Google sign-in');
    }
  };

  const startPreviewSession = async () => {
    setAuthError(null);
    try {
      const res = await api.auth.previewSession();
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      applyPreferences(res.preferences);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to start local preview session');
    }
  };

  const logout = async () => {
    await api.auth.logout().catch(() => undefined);
    setInMemoryAuthToken(null);
    setUser(null);
    setPreferences(null);
  };

  const renewSession = async () => {
    await api.auth.renew();
  };

  const updatePreferences = async (patch: Partial<Omit<UserPreferences, 'userId'>>) => {
    const updated = await api.auth.updatePreferences(patch);
    applyPreferences(updated);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        configStatus,
        preferences,
        termuxToken,
        setTermuxToken,
        signInWithGoogle,
        startPreviewSession,
        logout,
        renewSession,
        updatePreferences,
        authError,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
