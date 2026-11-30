import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Conversation } from '../types';
import { useAuth } from './AuthContext';

interface ChatContextValue {
  conversations: Conversation[];
  activeConversationId: string | null;
  searchQuery: string;
  loadingConversations: boolean;
  prefillPrompt: string;
  setSearchQuery: (q: string) => void;
  setPrefillPrompt: (p: string) => void;
  refreshConversations: (q?: string) => Promise<void>;
  selectConversation: (id: string | null) => void;
  startNewChat: () => void;
  deleteConversation: (id: string) => Promise<void>;
  clearAllConversations: () => Promise<void>;
}

const ChatContext = createContext<ChatContextValue | null>(null);

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, clearGuestConversation } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [prefillPrompt, setPrefillPrompt] = useState('');

  const refreshConversations = useCallback(
    async (q?: string) => {
      if (!user || user.isGuest) {
        setConversations([]);
        return;
      }
      setLoadingConversations(true);
      try {
        const res = await api.ai.listConversations(q !== undefined ? q : searchQuery);
        setConversations(Array.isArray(res?.conversations) ? res.conversations : []);
      } catch {
        setConversations([]);
      } finally {
        setLoadingConversations(false);
      }
    },
    [user, searchQuery]
  );

  useEffect(() => {
    if (!user || user.isGuest) {
      setConversations([]);
      setActiveConversationId(null);
      return;
    }
    void refreshConversations(searchQuery);
  }, [user?.id, user?.isGuest, searchQuery, refreshConversations]);

  const selectConversation = (id: string | null) => {
    setActiveConversationId(id);
  };

  const startNewChat = () => {
    if (user?.isGuest) {
      clearGuestConversation();
    }
    setActiveConversationId(null);
  };

  const deleteConversation = async (id: string) => {
    if (!user || user.isGuest) return;
    await api.ai.deleteConversation(id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
    }
  };

  const clearAllConversations = async () => {
    if (!user || user.isGuest) {
      clearGuestConversation();
      return;
    }
    await api.ai.deleteAllConversations();
    setConversations([]);
    setActiveConversationId(null);
  };

  return (
    <ChatContext.Provider
      value={{
        conversations,
        activeConversationId,
        searchQuery,
        loadingConversations,
        prefillPrompt,
        setSearchQuery,
        setPrefillPrompt,
        refreshConversations,
        selectConversation,
        startNewChat,
        deleteConversation,
        clearAllConversations,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside ChatProvider');
  return ctx;
}
