import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, setInMemoryAuthToken } from '../lib/api';
import { termuxClient } from '../lib/termuxClient';
import type { AuthConfigStatus, ChatMessage, User, UserPreferences } from '../types';
import { useTheme } from './ThemeContext';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  configStatus: AuthConfigStatus | null;
  preferences: UserPreferences | null;
  termuxToken: string;
  setTermuxToken: (token: string) => void;
  guestMessages: ChatMessage[];
  setGuestMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  clearGuestConversation: () => void;
  pendingGuestTransfer: ChatMessage[] | null;
  confirmGuestTransfer: (shouldTransfer: boolean) => Promise<string | null>;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  continueAsGuest: () => Promise<void>;
  logout: () => Promise<void>;
  renewSession: () => Promise<void>;
  updatePreferences: (patch: Partial<Omit<UserPreferences, 'userId'>>) => Promise<void>;
  refreshUser: (nextUser: User) => void;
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
  const [guestMessages, setGuestMessages] = useState<ChatMessage[]>([]);
  const [pendingGuestTransfer, setPendingGuestTransfer] = useState<ChatMessage[] | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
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
      setAuthError(err instanceof Error ? err.message : 'Unable to verify session.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshSession();
  }, []);

  const handleTransitionToRegisteredUser = (
    nextUser: User,
    token: string,
    prefs?: UserPreferences
  ) => {
    const hadGuestMsgs = user?.isGuest && guestMessages.length > 0 ? [...guestMessages] : null;
    setInMemoryAuthToken(token);
    setUser(nextUser);
    if (prefs) applyPreferences(prefs);
    setAuthError(null);
    setAuthModalOpen(false);

    if (hadGuestMsgs && !nextUser.isGuest) {
      // Do NOT transfer automatically; prompt user explicitly
      setPendingGuestTransfer(hadGuestMsgs);
      setGuestMessages([]);
    }
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        !origin.includes('127.0.0.1')
      ) {
        return;
      }
      if (event.data?.type === 'EXCLUSIVE_AUTH_SUCCESS' && event.data.user) {
        handleTransitionToRegisteredUser(event.data.user, event.data.token || '');
        void refreshSession();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  });

  const registerWithEmail = async (email: string, password: string, displayName: string) => {
    setAuthError(null);
    try {
      const res = await api.auth.register({ email, password, displayName });
      handleTransitionToRegisteredUser(res.user, res.token, res.preferences);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create account.';
      setAuthError(msg);
      throw err;
    }
  };

  const loginWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    try {
      const res = await api.auth.login({ email, password });
      handleTransitionToRegisteredUser(res.user, res.token, res.preferences);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setAuthError(msg);
      throw err;
    }
  };

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const { url } = await api.auth.googleUrl();
      const popup = window.open(url, 'exclusive_google_oauth', 'width=520,height=640');
      if (!popup) {
        setAuthError('Popup was blocked by the browser. Allow popups to continue with Google.');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in is unavailable.');
    }
  };

  const signInWithApple = async () => {
    setAuthError(null);
    try {
      const { url } = await api.auth.appleUrl();
      const popup = window.open(url, 'exclusive_apple_oauth', 'width=520,height=640');
      if (!popup) {
        setAuthError('Popup was blocked by the browser. Allow popups to continue with Apple.');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign in with Apple is unavailable.');
    }
  };

  const continueAsGuest = async () => {
    setAuthError(null);
    try {
      const res = await api.auth.startGuest();
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      applyPreferences(res.preferences);
      setAuthModalOpen(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start guest session.');
    }
  };

  const clearGuestConversation = () => {
    setGuestMessages([]);
  };

  const confirmGuestTransfer = async (shouldTransfer: boolean): Promise<string | null> => {
    const msgs = pendingGuestTransfer;
    setPendingGuestTransfer(null);
    if (!shouldTransfer || !msgs || msgs.length === 0) {
      return null;
    }
    const firstPrompt = msgs.find((m) => m.role === 'user')?.content || 'Guest Conversation';
    const res = await api.ai.importGuestConversation(
      firstPrompt.slice(0, 60),
      msgs
        .filter((m): m is ChatMessage & { role: 'user' | 'assistant' } =>
          m.role === 'user' || m.role === 'assistant'
        )
        .map((m) => ({
          role: m.role,
          content: m.content,
          attachments: m.attachments,
        }))
    );
    return res.conversation.id;
  };

  const logout = async () => {
    await api.auth.logout().catch(() => undefined);
    setInMemoryAuthToken(null);
    setUser(null);
    setPreferences(null);
    setGuestMessages([]);
    setPendingGuestTransfer(null);
    setAuthModalOpen(false);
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
        guestMessages,
        setGuestMessages,
        clearGuestConversation,
        pendingGuestTransfer,
        confirmGuestTransfer,
        authModalOpen,
        openAuthModal: () => {
          setAuthError(null);
          setAuthModalOpen(true);
        },
        closeAuthModal: () => setAuthModalOpen(false),
        registerWithEmail,
        loginWithEmail,
        signInWithGoogle,
        signInWithApple,
        continueAsGuest,
        logout,
        renewSession,
        updatePreferences,
        refreshUser: (nextUser) => setUser(nextUser),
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
