export type NavSection =
  | 'home'
  | 'chat'
  | 'research'
  | 'documents'
  | 'learning'
  | 'images'
  | 'projects'
  | 'studio'
  | 'settings';

export type ThemeMode = 'dark' | 'light';
export type AuthMethod = 'email' | 'google' | 'apple' | 'guest';
export type AttachmentKind = 'image' | 'video' | 'file';

export interface User {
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

export interface AuthConfigStatus {
  googleOAuthConfigured: boolean;
  appleOAuthConfigured: boolean;
  githubOAuthConfigured: boolean;
  emailResetConfigured: boolean;
  aiConfigured: boolean;
  imageProviderConfigured: boolean;
  storageMode: 'postgresql' | 'in-memory-preview';
  callbacks: {
    google: string;
    apple: string;
    github: string;
  };
}

export interface UserPreferences {
  userId: string;
  theme: ThemeMode;
  defaultModel: string;
  termuxBridgeUrl: string;
  saveHistory: boolean;
  responseStyle: 'balanced' | 'fast';
}

export interface ComposerAttachment {
  clientId: string;
  id?: string;
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  size: number;
  progress: number;
  status: 'uploading' | 'ready' | 'error';
  error?: string;
  localPreviewUrl?: string;
  previewUrl?: string;
}

export interface AttachmentPayload {
  id?: string;
  name: string;
  mimeType: string;
  kind?: AttachmentKind;
  size: number;
  previewUrl?: string;
  contentText?: string;
  base64Data?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments?: Array<{
    id?: string;
    name: string;
    mimeType: string;
    kind: AttachmentKind;
    size: number;
    previewUrl?: string;
  }>;
  citations?: Array<{ title: string; uri: string }>;
  tokenCount?: number;
  createdAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  mode: 'chat' | 'research' | 'documents' | 'learning' | 'agent';
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFile {
  path: string;
  content: string;
  updatedAt: string;
}

export interface Project {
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

export interface GitHubStatus {
  oauthConfigured: boolean;
  connected: boolean;
  username: string | null;
  avatarUrl: string | null;
  scope: string | null;
  connectedAt: string | null;
}

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  html_url: string;
  clone_url: string;
  default_branch: string;
  language: string | null;
  updated_at: string;
  description: string | null;
}

export interface AgentPlan {
  analysis: string;
  proposedEdits: Array<{
    path: string;
    action: 'create' | 'update' | 'delete';
    content: string;
    rationale: string;
  }>;
  proposedCommands: Array<{
    command: string;
    destructive: boolean;
    rationale: string;
  }>;
}

export interface UsageEntry {
  id: string;
  workflow: string;
  tier: string;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  action: string;
  resource: string;
  detail: string;
  createdAt: string;
}

export interface TermuxHealth {
  status: string;
  runtime: string;
  platform: string;
  arch: string;
  projectsRoot: string;
  runtimes: Record<string, { available: boolean; version: string | null }>;
}
