import type {
  AgentPlan,
  AttachmentKind,
  AttachmentPayload,
  AuditEntry,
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
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new Error(`Request failed (${res.status})`);
    }
    throw new Error('Unexpected response from EXCLUSIVE AI server.');
  }
  const data = await res.json();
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
    register: (payload: { email: string; password: string; displayName: string }) =>
      apiFetch<{
        token: string;
        user: User;
        expiresAt: number;
        preferences: UserPreferences;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    login: (payload: { email: string; password: string }) =>
      apiFetch<{
        token: string;
        user: User;
        expiresAt: number;
        preferences: UserPreferences;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    forgotPassword: (email: string) =>
      apiFetch<{ ok?: boolean; emailDeliveryConfigured: boolean; message?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: JSON.stringify({ email }) }
      ),
    resetPassword: (token: string, newPassword: string) =>
      apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      }),
    changePassword: (currentPassword: string | undefined, newPassword: string) =>
      apiFetch<{ ok: boolean }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
    updateProfile: (displayName: string) =>
      apiFetch<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName }),
      }),
    googleUrl: () =>
      apiFetch<{ url: string; redirectUri: string }>(
        `/api/auth/google/url?origin=${encodeURIComponent(window.location.origin)}`
      ),
    appleUrl: () =>
      apiFetch<{ url: string; redirectUri: string }>(
        `/api/auth/apple/url?origin=${encodeURIComponent(window.location.origin)}`
      ),
    startGuest: () =>
      apiFetch<{
        token: string;
        user: User;
        expiresAt: number;
        preferences: UserPreferences;
      }>('/api/auth/guest', { method: 'POST' }),
    renew: () => apiFetch<{ expiresAt: number }>('/api/auth/renew', { method: 'POST' }),
    logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    updatePreferences: (patch: Partial<Omit<UserPreferences, 'userId'>>) =>
      apiFetch<UserPreferences>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
  },

  attachments: {
    uploadWithProgress: (
      file: File,
      onProgress: (percent: number) => void
    ): Promise<{
      id: string;
      name: string;
      mimeType: string;
      kind: AttachmentKind;
      size: number;
      previewUrl: string;
    }> => {
      // Use chunked resumable upload for files > 4 MB
      if (file.size > 4 * 1024 * 1024) {
        return uploadChunkedFile(file, onProgress);
      }
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/attachments/upload');
        xhr.withCredentials = true;
        if (inMemoryToken) {
          xhr.setRequestHeader('Authorization', `Bearer ${inMemoryToken}`);
        }
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
        xhr.setRequestHeader('X-File-Mime', file.type || 'application/octet-stream');
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        };

        xhr.onload = () => {
          try {
            const json = JSON.parse(xhr.responseText || '{}');
            if (xhr.status >= 200 && xhr.status < 300 && json.attachment) {
              onProgress(100);
              resolve(json.attachment);
            } else {
              reject(new Error(json.error || `Upload failed (${xhr.status})`));
            }
          } catch {
            reject(new Error('Upload response could not be read.'));
          }
        };

        xhr.onerror = () => reject(new Error('Network error during file upload.'));
        xhr.send(file);
      });
    },
    delete: (id: string) =>
      apiFetch<{ ok: boolean }>(`/api/attachments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },

  ai: {
    listConversations: (q?: string) =>
      apiFetch<{ conversations: Conversation[] }>(
        `/api/ai/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`
      ),
    createConversation: (title: string) =>
      apiFetch<{ conversation: Conversation }>('/api/ai/conversations', {
        method: 'POST',
        body: JSON.stringify({ title }),
      }),
    importGuestConversation: (
      title: string,
      messages: Array<{
        role: 'user' | 'assistant';
        content: string;
        attachments?: ChatMessage['attachments'];
      }>
    ) =>
      apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
        '/api/ai/conversations/import-guest',
        {
          method: 'POST',
          body: JSON.stringify({ title, messages }),
        }
      ),
    getConversation: (id: string) =>
      apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
        `/api/ai/conversations/${encodeURIComponent(id)}`
      ),
    renameConversation: (id: string, title: string) =>
      apiFetch<{ conversation: Conversation }>(`/api/ai/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }),
    deleteConversation: (id: string) =>
      apiFetch<{ ok: boolean }>(`/api/ai/conversations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    deleteAllConversations: () =>
      apiFetch<{ ok: boolean; deletedCount: number }>('/api/ai/conversations', {
        method: 'DELETE',
      }),
    deleteMessage: (conversationId: string, messageId: string) =>
      apiFetch<{ ok: boolean }>(
        `/api/ai/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
        { method: 'DELETE' }
      ),
    async streamChat(
      payload: {
        isGuest?: boolean;
        conversationId?: string;
        prompt: string;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        attachments?: AttachmentPayload[];
        regenerateFromMessageId?: string;
        editedMessageContent?: string;
        clientRequestId?: string;
        responseStyle?: 'balanced' | 'fast';
      },
      onEvent: (ev: {
        type: 'meta' | 'chunk' | 'citations' | 'done' | 'error';
        conversationId?: string;
        title?: string;
        text?: string;
        content?: string;
        temporary?: boolean;
        citations?: Array<{ title: string; uri: string }>;
        message?: ChatMessage;
        error?: string;
      }) => void
    ) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (inMemoryToken) headers.Authorization = `Bearer ${inMemoryToken}`;

      const endpoint = payload.isGuest ? '/api/ai/guest/chat/stream' : '/api/ai/chat/stream';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Request failed (${res.status})`);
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
    research: (query: string, depth: string) =>
      apiFetch<{
        report: string;
        citations: Array<{ title: string; uri: string }>;
        grounded: boolean;
      }>('/api/ai/research', {
        method: 'POST',
        body: JSON.stringify({ query, depth }),
      }),
    documents: (action: string, content: string, instructions: string) =>
      apiFetch<{ result: string }>('/api/ai/documents', {
        method: 'POST',
        body: JSON.stringify({ action, content, instructions }),
      }),
    learning: (topic: string, level: string, mode: string, studentAnswer?: string) =>
      apiFetch<{ content: string }>('/api/ai/learning', {
        method: 'POST',
        body: JSON.stringify({ topic, level, mode, studentAnswer }),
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
    audit: () => apiFetch<{ logs: AuditEntry[] }>('/api/ai/audit'),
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
      apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(projectId)}/files`, {
        method: 'PUT',
        body: JSON.stringify({ path, content }),
      }),
    renameFile: (projectId: string, fromPath: string, toPath: string) =>
      apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(projectId)}/files/rename`, {
        method: 'POST',
        body: JSON.stringify({ fromPath, toPath }),
      }),
    deleteFile: (projectId: string, path: string) =>
      apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(projectId)}/files`, {
        method: 'DELETE',
        body: JSON.stringify({ path }),
      }),
    execSandbox: (projectId: string, command: string) =>
      apiFetch<{ environment: string; exitCode: number; stdout: string; stderr: string }>(
        `/api/projects/${encodeURIComponent(projectId)}/exec-sandbox`,
        { method: 'POST', body: JSON.stringify({ command }) }
      ),
  },
};

async function uploadChunkedFile(
  file: File,
  onProgress: (percent: number) => void
): Promise<{
  id: string;
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  size: number;
  previewUrl: string;
}> {
  const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB chunks
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  const { uploadId } = await apiFetch<{ uploadId: string }>('/api/attachments/chunked/init', {
    method: 'POST',
    body: JSON.stringify({
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      totalChunks,
    }),
  });

  for (let i = 0; i < totalChunks; i += 1) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(file.size, start + CHUNK_SIZE);
    const slice = file.slice(start, end);
    const headers: Record<string, string> = {
      'X-Chunk-Index': String(i),
      'Content-Type': 'application/octet-stream',
    };
    if (inMemoryToken) headers.Authorization = `Bearer ${inMemoryToken}`;

    const chunkRes = await fetch(`/api/attachments/chunked/${encodeURIComponent(uploadId)}/chunk`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: slice,
    });
    if (!chunkRes.ok) {
      const err = await chunkRes.json().catch(() => ({}));
      throw new Error(err.error || `Chunk upload failed at part ${i + 1}`);
    }
    onProgress(Math.min(95, Math.round(((i + 1) / totalChunks) * 95)));
  }

  const completed = await apiFetch<{
    attachment: {
      id: string;
      name: string;
      mimeType: string;
      kind: AttachmentKind;
      size: number;
      previewUrl: string;
    };
  }>(`/api/attachments/chunked/${encodeURIComponent(uploadId)}/complete`, {
    method: 'POST',
  });
  onProgress(100);
  return completed.attachment;
}
