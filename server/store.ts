import crypto from 'node:crypto';
import { Pool } from 'pg';
import { config } from './config.ts';
import type {
  AuditLogRecord,
  ConversationRecord,
  GitHubConnectionRecord,
  MessageRecord,
  ProjectRecord,
  SessionRecord,
  UsageRecord,
  UserPreferences,
  UserRecord,
} from './types.ts';

class AppStore {
  private pgPool: Pool | null = null;
  private users = new Map<string, UserRecord>();
  private usersByEmail = new Map<string, string>();
  private sessions = new Map<string, SessionRecord>();
  private conversations = new Map<string, ConversationRecord>();
  private messages = new Map<string, MessageRecord[]>();
  private projects = new Map<string, ProjectRecord>();
  private githubConnections = new Map<string, GitHubConnectionRecord>();
  private usageRecords: UsageRecord[] = [];
  private preferences = new Map<string, UserPreferences>();
  private auditLogs: AuditLogRecord[] = [];

  constructor() {
    if (config.databaseUrl) {
      this.pgPool = new Pool({
        connectionString: config.databaseUrl,
        max: 10,
        connectionTimeoutMillis: 10000,
      });
      this.pgPool.on('error', (err) => {
        console.error('[PostgreSQL Pool Error]', err.message);
      });
    }
  }

  get storageMode(): 'postgresql' | 'in-memory-preview' {
    return this.pgPool ? 'postgresql' : 'in-memory-preview';
  }

  async pingPostgres(): Promise<boolean> {
    if (!this.pgPool) return false;
    try {
      await this.pgPool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  upsertUser(input: {
    email: string;
    displayName: string;
    avatarUrl?: string;
    authMode: 'google' | 'preview-guest';
  }): UserRecord {
    const normalizedEmail = input.email.toLowerCase();
    const existingId = this.usersByEmail.get(normalizedEmail);
    if (existingId) {
      const existing = this.users.get(existingId)!;
      const updated: UserRecord = {
        ...existing,
        displayName: input.displayName || existing.displayName,
        avatarUrl: input.avatarUrl || existing.avatarUrl,
        authMode: input.authMode,
      };
      this.users.set(existingId, updated);
      return updated;
    }

    const id = crypto.randomUUID();
    const user: UserRecord = {
      id,
      email: normalizedEmail,
      displayName: input.displayName,
      avatarUrl: input.avatarUrl,
      authMode: input.authMode,
      createdAt: new Date().toISOString(),
    };
    this.users.set(id, user);
    this.usersByEmail.set(normalizedEmail, id);
    this.preferences.set(id, {
      userId: id,
      theme: 'dark',
      defaultModel: 'gemini-4-hydrogen',
      termuxBridgeUrl: 'http://127.0.0.1:4789',
    });
    this.seedStarterProject(id);
    return user;
  }

  private seedStarterProject(ownerId: string) {
    const projectId = crypto.randomUUID();
    const now = new Date().toISOString();
    this.projects.set(projectId, {
      id: projectId,
      ownerId,
      name: 'exclusive-python-starter',
      description: 'Multi-language starter workspace ready for Android Termux PoC Tests 5–10.',
      runtimeTarget: 'termux-local',
      branch: 'main',
      files: {
        'main.py': {
          path: 'main.py',
          content: 'print("EXCLUSIVE LOCAL DEVELOPMENT WORKS")\n',
          updatedAt: now,
        },
        'README.md': {
          path: 'README.md',
          content: '# Exclusive Starter Project\n\nRun `python main.py` in your local Termux terminal.\n',
          updatedAt: now,
        },
        'src/app.ts': {
          path: 'src/app.ts',
          content: 'export function greet(target: string): string {\n  return `Hello from ${target}`;\n}\n',
          updatedAt: now,
        },
      },
      createdAt: now,
      updatedAt: now,
    });
  }

  getUserById(userId: string): UserRecord | null {
    return this.users.get(userId) || null;
  }

  createSession(userId: string, ttlMs = 1000 * 60 * 60 * 24): SessionRecord {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const session: SessionRecord = {
      token,
      userId,
      createdAt: now,
      expiresAt: now + ttlMs,
    };
    this.sessions.set(token, session);
    return session;
  }

  getSession(token: string): SessionRecord | null {
    const session = this.sessions.get(token);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  renewSession(token: string, ttlMs = 1000 * 60 * 60 * 24): SessionRecord | null {
    const existing = this.getSession(token);
    if (!existing) return null;
    const renewed: SessionRecord = {
      ...existing,
      expiresAt: Date.now() + ttlMs,
    };
    this.sessions.set(token, renewed);
    return renewed;
  }

  revokeSession(token: string) {
    this.sessions.delete(token);
  }

  listConversations(userId: string, query?: string): ConversationRecord[] {
    const q = query?.trim().toLowerCase() || '';
    return Array.from(this.conversations.values())
      .filter((c) => c.userId === userId)
      .filter((c) => {
        if (!q) return true;
        if (c.title.toLowerCase().includes(q)) return true;
        const msgs = this.messages.get(c.id) || [];
        return msgs.some((m) => m.content.toLowerCase().includes(q));
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createConversation(userId: string, title: string, mode: ConversationRecord['mode'] = 'chat', model = 'gemini-4-hydrogen'): ConversationRecord {
    const now = new Date().toISOString();
    const conv: ConversationRecord = {
      id: crypto.randomUUID(),
      userId,
      title: title.trim() || 'New Conversation',
      mode,
      model,
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.set(conv.id, conv);
    this.messages.set(conv.id, []);
    return conv;
  }

  getConversation(userId: string, conversationId: string): ConversationRecord | null {
    const conv = this.conversations.get(conversationId);
    if (!conv || conv.userId !== userId) return null;
    return conv;
  }

  renameConversation(userId: string, conversationId: string, title: string): ConversationRecord | null {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return null;
    const updated = { ...conv, title: title.trim() || conv.title, updatedAt: new Date().toISOString() };
    this.conversations.set(conversationId, updated);
    return updated;
  }

  deleteConversation(userId: string, conversationId: string): boolean {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return false;
    this.conversations.delete(conversationId);
    this.messages.delete(conversationId);
    return true;
  }

  getMessages(userId: string, conversationId: string): MessageRecord[] | null {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return null;
    return this.messages.get(conversationId) || [];
  }

  appendMessage(userId: string, conversationId: string, message: Omit<MessageRecord, 'id' | 'conversationId' | 'createdAt'>): MessageRecord | null {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return null;
    const full: MessageRecord = {
      ...message,
      id: crypto.randomUUID(),
      conversationId,
      createdAt: new Date().toISOString(),
    };
    const list = this.messages.get(conversationId) || [];
    list.push(full);
    this.messages.set(conversationId, list);
    this.conversations.set(conversationId, { ...conv, updatedAt: full.createdAt });
    return full;
  }

  truncateMessagesFrom(userId: string, conversationId: string, messageId: string, updatedUserContent?: string): MessageRecord[] | null {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return null;
    const list = this.messages.get(conversationId) || [];
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) return null;
    const target = list[idx];
    const sliced = list.slice(0, target.role === 'user' ? idx + 1 : idx);
    if (target.role === 'user' && updatedUserContent !== undefined) {
      sliced[sliced.length - 1] = { ...target, content: updatedUserContent };
    }
    this.messages.set(conversationId, sliced);
    return sliced;
  }

  listProjects(userId: string): ProjectRecord[] {
    return Array.from(this.projects.values())
      .filter((p) => p.ownerId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getProject(userId: string, projectId: string): ProjectRecord | null {
    const p = this.projects.get(projectId);
    if (!p || p.ownerId !== userId) return null;
    return p;
  }

  createProject(
    userId: string,
    input: {
      name: string;
      description?: string;
      runtimeTarget?: ProjectRecord['runtimeTarget'];
      githubRepoFullName?: string;
    }
  ): ProjectRecord {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const project: ProjectRecord = {
      id,
      ownerId: userId,
      name: input.name.trim() || 'untitled-project',
      description: input.description || '',
      runtimeTarget: input.runtimeTarget || 'termux-local',
      githubRepoFullName: input.githubRepoFullName,
      branch: 'main',
      files: {
        'README.md': {
          path: 'README.md',
          content: `# ${input.name.trim() || 'Untitled Project'}\n`,
          updatedAt: now,
        },
      },
      createdAt: now,
      updatedAt: now,
    };
    this.projects.set(id, project);
    return project;
  }

  saveProjectFile(userId: string, projectId: string, filePath: string, content: string): ProjectRecord | null {
    const project = this.getProject(userId, projectId);
    if (!project) return null;
    const cleanPath = filePath.replace(/^\/+/, '');
    if (!cleanPath || cleanPath.includes('..')) return null;
    const now = new Date().toISOString();
    project.files[cleanPath] = { path: cleanPath, content, updatedAt: now };
    project.updatedAt = now;
    return project;
  }

  deleteProjectFile(userId: string, projectId: string, filePath: string): ProjectRecord | null {
    const project = this.getProject(userId, projectId);
    if (!project) return null;
    const cleanPath = filePath.replace(/^\/+/, '');
    delete project.files[cleanPath];
    for (const key of Object.keys(project.files)) {
      if (key.startsWith(`${cleanPath}/`)) {
        delete project.files[key];
      }
    }
    project.updatedAt = new Date().toISOString();
    return project;
  }

  renameProjectFile(userId: string, projectId: string, fromPath: string, toPath: string): ProjectRecord | null {
    const project = this.getProject(userId, projectId);
    if (!project) return null;
    const cleanFrom = fromPath.replace(/^\/+/, '');
    const cleanTo = toPath.replace(/^\/+/, '');
    if (!cleanFrom || !cleanTo || cleanTo.includes('..')) return null;
    const now = new Date().toISOString();
    if (project.files[cleanFrom]) {
      project.files[cleanTo] = {
        path: cleanTo,
        content: project.files[cleanFrom].content,
        updatedAt: now,
      };
      delete project.files[cleanFrom];
    }
    project.updatedAt = now;
    return project;
  }

  setGitHubConnection(conn: GitHubConnectionRecord) {
    this.githubConnections.set(conn.userId, conn);
  }

  getGitHubConnection(userId: string): GitHubConnectionRecord | null {
    return this.githubConnections.get(userId) || null;
  }

  removeGitHubConnection(userId: string) {
    this.githubConnections.delete(userId);
  }

  recordUsage(entry: Omit<UsageRecord, 'id' | 'createdAt'>) {
    this.usageRecords.push({
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    });
  }

  getUsage(userId: string): UsageRecord[] {
    return this.usageRecords
      .filter((u) => u.userId === userId)
      .slice(-100)
      .reverse();
  }

  getPreferences(userId: string): UserPreferences {
    return (
      this.preferences.get(userId) || {
        userId,
        theme: 'dark',
        defaultModel: 'gemini-4-hydrogen',
        termuxBridgeUrl: 'http://127.0.0.1:4789',
      }
    );
  }

  updatePreferences(userId: string, patch: Partial<Omit<UserPreferences, 'userId'>>): UserPreferences {
    const current = this.getPreferences(userId);
    const next: UserPreferences = { ...current, ...patch, userId };
    this.preferences.set(userId, next);
    return next;
  }

  logAudit(userId: string, action: string, resource: string, detail: string) {
    this.auditLogs.push({
      id: crypto.randomUUID(),
      userId,
      action,
      resource,
      detail,
      createdAt: new Date().toISOString(),
    });
  }

  getAuditLogs(userId: string): AuditLogRecord[] {
    return this.auditLogs
      .filter((a) => a.userId === userId)
      .slice(-100)
      .reverse();
  }
}

export const store = new AppStore();
