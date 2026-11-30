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

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  authMode: 'google' | 'preview-guest';
  createdAt: string;
}

export interface AuthConfigStatus {
  googleOAuthConfigured: boolean;
  githubOAuthConfigured: boolean;
  geminiConfigured: boolean;
  imageProviderConfigured: boolean;
  storageMode: 'postgresql' | 'in-memory-preview';
  callbacks: {
    google: string;
    github: string;
  };
}

export interface UserPreferences {
  userId: string;
  theme: ThemeMode;
  defaultModel: string;
  termuxBridgeUrl: string;
}

export interface AttachmentPayload {
  name: string;
  mimeType: string;
  size: number;
  contentText?: string;
  base64Data?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  provider: string;
  model?: string;
  attachments?: Array<{ name: string; mimeType: string; size: number }>;
  citations?: Array<{ title: string; uri: string }>;
  tokenCount?: number;
  createdAt: string;
}

export interface Conversation {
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
  provider: string;
  model: string;
  workflow: string;
  inputTokens: number;
  outputTokens: number;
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
