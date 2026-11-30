import type {
  AgentPlan,
  AttachmentPayload,
  AuthConfigStatus,
  ChatMessage,
  Conversation,
  GitHubRepo,
  GitHubStatus,
  Project,
  UsageEntry,
  User,
  UserPreferences,
} from '../types';

let inMemoryToken: string | null = null;

export function setInMemoryAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryToken;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  auth: {
    status: () => apiFetch<AuthConfigStatus>('/api/auth/status'),
    session: () =>
      apiFetch<{
        authenticated: boolean;
        user: User | null;
        expiresAt?: number;
        preferences?: UserPreferences;
      }>('/api/auth/session'),
    googleUrl: () =>
      apiFetch<{ url: string; redirectUri: string }>(
        `/api/auth/google/url?origin=${encodeURIComponent(window.location.origin)}`
      ),
    previewSession: () =>
      apiFetch<{
        token: string;
        user: User;
        expiresAt: number;
        preferences: UserPreferences;
      }>('/api/auth/preview-session', { method: 'POST' }),
    renew: () => apiFetch<{ expiresAt: number }>('/api/auth/renew', { method: 'POST' }),
    logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    updatePreferences: (patch: Partial<Omit<UserPreferences, 'userId'>>) =>
      apiFetch<UserPreferences>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
  },

  ai: {
    listConversations: (q?: string) =>
      apiFetch<{ conversations: Conversation[] }>(
        `/api/ai/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`
      ),
    createConversation: (title: string, model?: string) =>
      apiFetch<{ conversation: Conversation }>('/api/ai/conversations', {
        method: 'POST',
        body: JSON.stringify({ title, model }),
      }),
    getConversation: (id: string) =>
      apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
        `/api/ai/conversations/${id}`
      ),
    renameConversation: (id: string, title: string) =>
      apiFetch<{ conversation: Conversation }>(`/api/ai/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }),
    deleteConversation: (id: string) =>
      apiFetch<{ ok: boolean }>(`/api/ai/conversations/${id}`, { method: 'DELETE' }),
    async streamChat(
      payload: {
        conversationId?: string;
        prompt: string;
        model?: string;
        attachments?: AttachmentPayload[];
        regenerateFromMessageId?: string;
        editedMessageContent?: string;
      },
      onEvent: (ev: {
        type: 'meta' | 'chunk' | 'citations' | 'done' | 'error';
        conversationId?: string;
        title?: string;
        text?: string;
        citations?: Array<{ title: string; uri: string }>;
        message?: ChatMessage;
        error?: string;
      }) => void
    ) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (inMemoryToken) headers.Authorization = `Bearer ${inMemoryToken}`;

      const res = await fetch('/api/ai/chat/stream', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Stream failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';
        for (const chunk of lines) {
          const dataLine = chunk
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!dataLine) continue;
          try {
            const parsed = JSON.parse(dataLine.slice(6));
            onEvent(parsed);
          } catch {
            // ignore malformed frame
          }
        }
      }
    },
    research: (query: string, depth: string, model?: string) =>
      apiFetch<{
        report: string;
        citations: Array<{ title: string; uri: string }>;
        grounded: boolean;
      }>('/api/ai/research', {
        method: 'POST',
        body: JSON.stringify({ query, depth, model }),
      }),
    documents: (action: string, content: string, instructions: string, model?: string) =>
      apiFetch<{ result: string }>('/api/ai/documents', {
        method: 'POST',
        body: JSON.stringify({ action, content, instructions, model }),
      }),
    learning: (
      topic: string,
      level: string,
      mode: string,
      studentAnswer?: string,
      model?: string
    ) =>
      apiFetch<{ content: string }>('/api/ai/learning', {
        method: 'POST',
        body: JSON.stringify({ topic, level, mode, studentAnswer, model }),
      }),
    generateImage: (prompt: string) =>
      apiFetch<{ imageUrl?: string }>('/api/ai/images/generate', {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      }),
    planAgent: (payload: {
      instruction: string;
      files: Array<{ path: string; content: string }>;
      runtimeTarget: string;
      activeFile?: string;
    }) =>
      apiFetch<{ plan: AgentPlan; requiresExplicitUserApproval: boolean }>(
        '/api/ai/agent/plan',
        { method: 'POST', body: JSON.stringify(payload) }
      ),
    usage: () => apiFetch<{ records: UsageEntry[] }>('/api/ai/usage'),
  },

  github: {
    status: () => apiFetch<GitHubStatus>('/api/github/status'),
    authUrl: () =>
      apiFetch<{ url: string; redirectUri: string }>(
        `/api/github/auth/url?origin=${encodeURIComponent(window.location.origin)}`
      ),
    disconnect: () => apiFetch<{ ok: boolean }>('/api/github/disconnect', { method: 'POST' }),
    repos: () => apiFetch<{ repos: GitHubRepo[] }>('/api/github/repos'),
    branches: (owner: string, repo: string) =>
      apiFetch<{ branches: Array<{ name: string }> }>(
        `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`
      ),
    commits: (owner: string, repo: string) =>
      apiFetch<{
        commits: Array<{
          sha: string;
          commit: { message: string; author: { name: string; date: string } };
        }>;
      }>(`/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits`),
  },

  projects: {
    list: () => apiFetch<{ projects: Project[] }>('/api/projects'),
    create: (payload: {
      name: string;
      description?: string;
      runtimeTarget?: 'termux-local' | 'cloud-sandbox';
      githubRepoFullName?: string;
    }) =>
      apiFetch<{ project: Project }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    saveFile: (projectId: string, path: string, content: string) =>
      apiFetch<{ project: Project }>(`/api/projects/${projectId}/files`, {
        method: 'PUT',
        body: JSON.stringify({ path, content }),
      }),
    renameFile: (projectId: string, fromPath: string, toPath: string) =>
      apiFetch<{ project: Project }>(`/api/projects/${projectId}/files/rename`, {
        method: 'POST',
        body: JSON.stringify({ fromPath, toPath }),
      }),
    deleteFile: (projectId: string, path: string) =>
      apiFetch<{ project: Project }>(`/api/projects/${projectId}/files`, {
        method: 'DELETE',
        body: JSON.stringify({ path }),
      }),
    execSandbox: (projectId: string, command: string) =>
      apiFetch<{ environment: string; exitCode: number; stdout: string; stderr: string }>(
        `/api/projects/${projectId}/exec-sandbox`,
        { method: 'POST', body: JSON.stringify({ command }) }
      ),
  },
};
