export type ThemeMode = 'dark' | 'light';
export type AuthMethod = 'email' | 'google' | 'apple' | 'guest';
export type AttachmentKind = 'image' | 'video' | 'file';

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  authMode: AuthMethod;
  authMethods: AuthMethod[];
  emailVerified: boolean;
  isGuest: boolean;
  passwordHash?: string;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  authMode: AuthMethod;
  authMethods: AuthMethod[];
  emailVerified: boolean;
  isGuest: boolean;
  createdAt: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  isGuest: boolean;
  expiresAt: number;
  createdAt: number;
}

export interface AttachmentInput {
  id?: string;
  name: string;
  mimeType: string;
  kind?: AttachmentKind;
  size: number;
  contentText?: string;
  base64Data?: string;
  previewUrl?: string;
}

export interface StoredAttachmentRecord {
  id: string;
  userId: string;
  messageId?: string;
  conversationId?: string;
  isGuest: boolean;
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  size: number;
  sha256: string;
  storagePath?: string;
  contentText?: string;
  buffer?: Buffer;
  createdAt: string;
  expiresAt?: number;
}

export interface MessageAttachmentRef {
  id?: string;
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  size: number;
  previewUrl?: string;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  clientRequestId?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  provider: string;
  model?: string;
  attachments?: MessageAttachmentRef[];
  citations?: Array<{ title: string; uri: string }>;
  tokenCount?: number;
  createdAt: string;
}

export interface ConversationRecord {
  id: string;
  userId: string;
  title: string;
  mode: 'chat' | 'research' | 'documents' | 'learning' | 'agent';
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFile {
  path: string;
  content: string;
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  runtimeTarget: 'termux-local' | 'cloud-sandbox';
  githubRepoFullName?: string;
  branch: string;
  files: Record<string, ProjectFile>;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubConnectionRecord {
  userId: string;
  username: string;
  avatarUrl?: string;
  accessToken: string;
  scope: string;
  connectedAt: string;
}

export interface UsageRecord {
  id: string;
  userId: string;
  provider: string;
  model: string;
  workflow: string;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
}

export interface UserPreferences {
  userId: string;
  theme: ThemeMode;
  defaultModel: string;
  termuxBridgeUrl: string;
  saveHistory: boolean;
  responseStyle: 'balanced' | 'fast';
}

export interface AuditLogRecord {
  id: string;
  userId: string;
  action: string;
  resource: string;
  detail: string;
  createdAt: string;
}

export interface PasswordResetTokenRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
  used: boolean;
}
