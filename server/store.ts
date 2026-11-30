import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { config } from './config.ts';
import type {
  AttachmentKind,
  AuditLogRecord,
  AuthMethod,
  ConversationRecord,
  GitHubConnectionRecord,
  MessageAttachmentRef,
  MessageRecord,
  PasswordResetTokenRecord,
  ProjectRecord,
  PublicUser,
  SessionRecord,
  StoredAttachmentRecord,
  UsageRecord,
  UserPreferences,
  UserRecord,
} from './types.ts';

const UPLOAD_ROOT = path.resolve(process.cwd(), '.exclusive_uploads');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash?: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    authMode: user.authMode,
    authMethods: [...user.authMethods],
    emailVerified: user.emailVerified,
    isGuest: user.isGuest,
    createdAt: user.createdAt,
  };
}

class AppStore {
  private pgPool: Pool | null = null;
  private users = new Map<string, UserRecord>();
  private usersByEmail = new Map<string, string>();
  private authIdentities = new Map<string, { userId: string; provider: 'google' | 'apple'; subject: string; verified: boolean }>();
  private passwordResetTokens = new Map<string, PasswordResetTokenRecord>();
  private sessions = new Map<string, SessionRecord>();
  private guestUsers = new Map<string, UserRecord>();
  private conversations = new Map<string, ConversationRecord>();
  private messages = new Map<string, MessageRecord[]>();
  private attachments = new Map<string, StoredAttachmentRecord>();
  private guestEphemeralAttachments = new Map<string, StoredAttachmentRecord>();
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

  private defaultPreferences(userId: string): UserPreferences {
    return {
      userId,
      theme: 'dark',
      defaultModel: 'gemini-4-hydrogen',
      termuxBridgeUrl: 'http://127.0.0.1:4789',
      saveHistory: true,
      responseStyle: 'balanced',
    };
  }

  private seedStarterProject(ownerId: string) {
    const projectId = crypto.randomUUID();
    const now = new Date().toISOString();
    this.projects.set(projectId, {
      id: projectId,
      ownerId,
      name: 'exclusive-python-starter',
      description: 'Multi-language starter workspace ready for Android Termux local development.',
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

  registerEmailUser(input: {
    email: string;
    password: string;
    displayName: string;
  }): { ok: true; user: UserRecord } | { ok: false; code: 'DUPLICATE_EMAIL'; message: string } {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (this.usersByEmail.has(normalizedEmail)) {
      return {
        ok: false,
        code: 'DUPLICATE_EMAIL',
        message: 'An account with this email already exists. Please sign in instead.',
      };
    }

    const id = crypto.randomUUID();
    const user: UserRecord = {
      id,
      email: normalizedEmail,
      displayName: input.displayName.trim() || normalizedEmail.split('@')[0],
      authMode: 'email',
      authMethods: ['email'],
      emailVerified: false,
      isGuest: false,
      passwordHash: hashPassword(input.password),
      createdAt: new Date().toISOString(),
    };

    this.users.set(id, user);
    this.usersByEmail.set(normalizedEmail, id);
    this.preferences.set(id, this.defaultPreferences(id));
    this.seedStarterProject(id);
    return { ok: true, user };
  }

  authenticateEmailUser(email: string, password: string): UserRecord | null {
    const normalizedEmail = email.trim().toLowerCase();
    const userId = this.usersByEmail.get(normalizedEmail);
    if (!userId) return null;
    const user = this.users.get(userId);
    if (!user || !user.passwordHash) return null;
    if (!verifyPassword(password, user.passwordHash)) return null;
    return user;
  }

  linkOrLoginOAuthUser(input: {
    provider: 'google' | 'apple';
    subject: string;
    email: string;
    emailVerified: boolean;
    displayName: string;
    avatarUrl?: string;
  }): { ok: true; user: UserRecord } | { ok: false; code: 'UNVERIFIED_LINK_CONFLICT'; message: string } {
    const identityKey = `${input.provider}:${input.subject}`;
    const existingIdentity = this.authIdentities.get(identityKey);

    if (existingIdentity) {
      const existingUser = this.users.get(existingIdentity.userId);
      if (existingUser) {
        const updated: UserRecord = {
          ...existingUser,
          displayName: existingUser.displayName || input.displayName,
          avatarUrl: input.avatarUrl || existingUser.avatarUrl,
          authMode: input.provider,
          authMethods: existingUser.authMethods.includes(input.provider)
            ? existingUser.authMethods
            : [...existingUser.authMethods, input.provider],
          emailVerified: existingUser.emailVerified || input.emailVerified,
        };
        this.users.set(existingUser.id, updated);
        return { ok: true, user: updated };
      }
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const existingByEmailId = this.usersByEmail.get(normalizedEmail);

    if (existingByEmailId) {
      const existingUser = this.users.get(existingByEmailId)!;
      // Strict account-linking rule: only auto-link if the identity email is verified
      if (!input.emailVerified) {
        return {
          ok: false,
          code: 'UNVERIFIED_LINK_CONFLICT',
          message:
            'An account with this email already exists and cannot be linked without a verified email claim.',
        };
      }

      const linkedUser: UserRecord = {
        ...existingUser,
        displayName: existingUser.displayName || input.displayName,
        avatarUrl: input.avatarUrl || existingUser.avatarUrl,
        authMode: input.provider,
        authMethods: existingUser.authMethods.includes(input.provider)
          ? existingUser.authMethods
          : [...existingUser.authMethods, input.provider],
        emailVerified: true,
      };
      this.users.set(existingUser.id, linkedUser);
      this.authIdentities.set(identityKey, {
        userId: existingUser.id,
        provider: input.provider,
        subject: input.subject,
        verified: true,
      });
      return { ok: true, user: linkedUser };
    }

    const id = crypto.randomUUID();
    const created: UserRecord = {
      id,
      email: normalizedEmail,
      displayName: input.displayName || normalizedEmail.split('@')[0],
      avatarUrl: input.avatarUrl,
      authMode: input.provider,
      authMethods: [input.provider],
      emailVerified: input.emailVerified,
      isGuest: false,
      createdAt: new Date().toISOString(),
    };
    this.users.set(id, created);
    this.usersByEmail.set(normalizedEmail, id);
    this.authIdentities.set(identityKey, {
      userId: id,
      provider: input.provider,
      subject: input.subject,
      verified: input.emailVerified,
    });
    this.preferences.set(id, this.defaultPreferences(id));
    this.seedStarterProject(id);
    return { ok: true, user: created };
  }

  // Backward-compatible helper used in unit tests & Google callback convenience
  upsertUser(input: {
    email: string;
    displayName: string;
    avatarUrl?: string;
    authMode: 'google' | 'apple' | 'email';
    emailVerified?: boolean;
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
        authMethods: existing.authMethods.includes(input.authMode)
          ? existing.authMethods
          : [...existing.authMethods, input.authMode],
        emailVerified: existing.emailVerified || Boolean(input.emailVerified ?? true),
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
      authMethods: [input.authMode],
      emailVerified: Boolean(input.emailVerified ?? true),
      isGuest: false,
      createdAt: new Date().toISOString(),
    };
    this.users.set(id, user);
    this.usersByEmail.set(normalizedEmail, id);
    this.preferences.set(id, this.defaultPreferences(id));
    this.seedStarterProject(id);
    return user;
  }

  createGuestSession(): { user: UserRecord; session: SessionRecord } {
    const guestId = `guest-${crypto.randomUUID()}`;
    const user: UserRecord = {
      id: guestId,
      email: 'guest@temporary.local',
      displayName: 'Guest',
      authMode: 'guest',
      authMethods: ['guest'],
      emailVerified: false,
      isGuest: true,
      createdAt: new Date().toISOString(),
    };
    this.guestUsers.set(guestId, user);
    const session = this.createSession(guestId, 1000 * 60 * 60 * 4, true);
    return { user, session };
  }

  getUserById(userId: string): UserRecord | null {
    return this.users.get(userId) || this.guestUsers.get(userId) || null;
  }

  updateUserProfile(userId: string, patch: { displayName?: string }): UserRecord | null {
    const user = this.users.get(userId);
    if (!user) return null;
    const next: UserRecord = {
      ...user,
      displayName: patch.displayName?.trim() || user.displayName,
    };
    this.users.set(userId, next);
    return next;
  }

  changeUserPassword(
    userId: string,
    currentPassword: string | undefined,
    newPassword: string
  ): { ok: true } | { ok: false; message: string } {
    const user = this.users.get(userId);
    if (!user) return { ok: false, message: 'Account not found.' };
    if (user.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
        return { ok: false, message: 'Current password is incorrect.' };
      }
    }
    const updated: UserRecord = {
      ...user,
      passwordHash: hashPassword(newPassword),
      authMethods: user.authMethods.includes('email') ? user.authMethods : [...user.authMethods, 'email'],
    };
    this.users.set(userId, updated);
    return { ok: true };
  }

  createPasswordResetToken(email: string): { token: string; user: UserRecord } | null {
    const normalizedEmail = email.trim().toLowerCase();
    const userId = this.usersByEmail.get(normalizedEmail);
    if (!userId) return null;
    const user = this.users.get(userId);
    if (!user) return null;

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    this.passwordResetTokens.set(tokenHash, {
      tokenHash,
      userId,
      expiresAt: Date.now() + 15 * 60 * 1000,
      used: false,
    });
    return { token: rawToken, user };
  }

  consumePasswordResetToken(rawToken: string, newPassword: string): boolean {
    const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
    const rec = this.passwordResetTokens.get(tokenHash);
    if (!rec || rec.used || Date.now() > rec.expiresAt) return false;
    const user = this.users.get(rec.userId);
    if (!user) return false;

    rec.used = true;
    this.passwordResetTokens.set(tokenHash, rec);
    this.users.set(user.id, {
      ...user,
      passwordHash: hashPassword(newPassword),
      authMethods: user.authMethods.includes('email') ? user.authMethods : [...user.authMethods, 'email'],
    });
    return true;
  }

  createSession(userId: string, ttlMs = 1000 * 60 * 60 * 24, isGuest = false): SessionRecord {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const session: SessionRecord = {
      token,
      userId,
      isGuest,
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
      this.revokeSession(token);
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
    const session = this.sessions.get(token);
    this.sessions.delete(token);
    if (session?.isGuest) {
      this.guestUsers.delete(session.userId);
      for (const [attId, att] of this.guestEphemeralAttachments.entries()) {
        if (att.userId === session.userId) {
          this.guestEphemeralAttachments.delete(attId);
        }
      }
    }
  }

  // Conversations (registered users ONLY)
  listConversations(userId: string, query?: string): ConversationRecord[] {
    if (this.guestUsers.has(userId)) return [];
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

  createConversation(
    userId: string,
    title: string,
    mode: ConversationRecord['mode'] = 'chat',
    model = 'gemini-4-hydrogen'
  ): ConversationRecord {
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

  async deleteConversation(userId: string, conversationId: string): Promise<boolean> {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return false;
    const msgs = this.messages.get(conversationId) || [];
    for (const msg of msgs) {
      if (msg.attachments) {
        for (const attRef of msg.attachments) {
          if (attRef.id) {
            await this.deleteAttachment(userId, attRef.id);
          }
        }
      }
    }
    this.conversations.delete(conversationId);
    this.messages.delete(conversationId);
    return true;
  }

  async deleteAllConversations(userId: string): Promise<number> {
    const owned = this.listConversations(userId);
    let count = 0;
    for (const conv of owned) {
      if (await this.deleteConversation(userId, conv.id)) {
        count += 1;
      }
    }
    return count;
  }

  getMessages(userId: string, conversationId: string): MessageRecord[] | null {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return null;
    return this.messages.get(conversationId) || [];
  }

  findMessageByClientRequestId(
    userId: string,
    conversationId: string,
    clientRequestId: string
  ): MessageRecord | null {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return null;
    const msgs = this.messages.get(conversationId) || [];
    return msgs.find((m) => m.clientRequestId === clientRequestId && m.role === 'assistant') || null;
  }

  appendMessage(
    userId: string,
    conversationId: string,
    message: Omit<MessageRecord, 'id' | 'conversationId' | 'createdAt'>
  ): MessageRecord | null {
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

  deleteMessage(userId: string, conversationId: string, messageId: string): boolean {
    const conv = this.getConversation(userId, conversationId);
    if (!conv) return false;
    const list = this.messages.get(conversationId) || [];
    const next = list.filter((m) => m.id !== messageId);
    if (next.length === list.length) return false;
    this.messages.set(conversationId, next);
    this.conversations.set(conversationId, { ...conv, updatedAt: new Date().toISOString() });
    return true;
  }

  truncateMessagesFrom(
    userId: string,
    conversationId: string,
    messageId: string,
    updatedUserContent?: string
  ): MessageRecord[] | null {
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

  importGuestConversation(
    userId: string,
    title: string,
    guestMessages: Array<{
      role: 'user' | 'assistant';
      content: string;
      attachments?: MessageAttachmentRef[];
      createdAt?: string;
    }>
  ): ConversationRecord | null {
    if (this.guestUsers.has(userId)) return null;
    const conv = this.createConversation(userId, title || 'Imported Conversation', 'chat');
    for (const m of guestMessages.slice(0, 100)) {
      this.appendMessage(userId, conv.id, {
        role: m.role,
        content: m.content,
        provider: m.role === 'assistant' ? 'exclusive-engine' : 'user',
        attachments: m.attachments,
      });
    }
    return this.getConversation(userId, conv.id);
  }

  // Attachment persistence (registered users -> scoped storage dir; guests -> short-lived ephemeral memory)
  async saveAttachment(input: {
    userId: string;
    isGuest: boolean;
    name: string;
    mimeType: string;
    kind: AttachmentKind;
    buffer: Buffer;
    contentText?: string;
  }): Promise<StoredAttachmentRecord> {
    const id = crypto.randomUUID();
    const sha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');
    const now = new Date().toISOString();

    if (input.isGuest) {
      this.pruneExpiredGuestAttachments();
      const rec: StoredAttachmentRecord = {
        id,
        userId: input.userId,
        isGuest: true,
        name: input.name,
        mimeType: input.mimeType,
        kind: input.kind,
        size: input.buffer.byteLength,
        sha256,
        contentText: input.contentText,
        buffer: input.buffer,
        createdAt: now,
        expiresAt: Date.now() + 20 * 60 * 1000,
      };
      this.guestEphemeralAttachments.set(id, rec);
      return rec;
    }

    const userDir = path.resolve(UPLOAD_ROOT, input.userId);
    if (!userDir.startsWith(UPLOAD_ROOT + path.sep)) {
      throw new Error('Invalid storage boundary');
    }
    await fs.mkdir(userDir, { recursive: true });
    const filePath = path.resolve(userDir, id);
    if (!filePath.startsWith(userDir + path.sep)) {
      throw new Error('Invalid file storage path');
    }
    await fs.writeFile(filePath, input.buffer);

    const rec: StoredAttachmentRecord = {
      id,
      userId: input.userId,
      isGuest: false,
      name: input.name,
      mimeType: input.mimeType,
      kind: input.kind,
      size: input.buffer.byteLength,
      sha256,
      storagePath: filePath,
      contentText: input.contentText,
      createdAt: now,
    };
    this.attachments.set(id, rec);
    return rec;
  }

  private pruneExpiredGuestAttachments() {
    const now = Date.now();
    for (const [id, rec] of this.guestEphemeralAttachments.entries()) {
      if (rec.expiresAt && now > rec.expiresAt) {
        this.guestEphemeralAttachments.delete(id);
      }
    }
  }

  async getAttachment(userId: string, attachmentId: string): Promise<StoredAttachmentRecord | null> {
    const guestRec = this.guestEphemeralAttachments.get(attachmentId);
    if (guestRec) {
      if (guestRec.userId !== userId) return null;
      if (guestRec.expiresAt && Date.now() > guestRec.expiresAt) {
        this.guestEphemeralAttachments.delete(attachmentId);
        return null;
      }
      return guestRec;
    }

    const rec = this.attachments.get(attachmentId);
    if (!rec || rec.userId !== userId) return null;
    if (!rec.buffer && rec.storagePath) {
      try {
        const buffer = await fs.readFile(rec.storagePath);
        return { ...rec, buffer };
      } catch {
        return rec;
      }
    }
    return rec;
  }

  async deleteAttachment(userId: string, attachmentId: string): Promise<boolean> {
    const guestRec = this.guestEphemeralAttachments.get(attachmentId);
    if (guestRec) {
      if (guestRec.userId !== userId) return false;
      this.guestEphemeralAttachments.delete(attachmentId);
      return true;
    }

    const rec = this.attachments.get(attachmentId);
    if (!rec || rec.userId !== userId) return false;
    this.attachments.delete(attachmentId);
    if (rec.storagePath) {
      await fs.unlink(rec.storagePath).catch(() => undefined);
    }
    return true;
  }

  // Projects (registered users)
  listProjects(userId: string): ProjectRecord[] {
    if (this.guestUsers.has(userId)) return [];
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
    return this.preferences.get(userId) || this.defaultPreferences(userId);
  }

  updatePreferences(userId: string, patch: Partial<Omit<UserPreferences, 'userId'>>): UserPreferences {
    const current = this.getPreferences(userId);
    const next: UserPreferences = { ...current, ...patch, userId };
    this.preferences.set(userId, next);
    return next;
  }

  logAudit(userId: string, action: string, resource: string, detail: string) {
    if (this.guestUsers.has(userId)) return;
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
