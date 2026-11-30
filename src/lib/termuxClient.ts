import type { TermuxHealth } from '../types';

export interface TermuxTreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  children?: TermuxTreeNode[];
}

export function detectMonacoLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    py: 'python',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    java: 'java',
    kt: 'kotlin',
    kts: 'kotlin',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    cc: 'cpp',
    hpp: 'cpp',
    cs: 'csharp',
    go: 'go',
    rs: 'rust',
    php: 'php',
    rb: 'ruby',
    swift: 'swift',
    dart: 'dart',
    html: 'html',
    htm: 'html',
    css: 'css',
    scss: 'scss',
    sql: 'sql',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    ps1: 'powershell',
    json: 'json',
    yaml: 'yaml',
    yml: 'yaml',
    xml: 'xml',
    md: 'markdown',
    markdown: 'markdown',
    toml: 'ini',
    dockerfile: 'dockerfile',
  };
  if (filePath.toLowerCase().endsWith('dockerfile')) return 'dockerfile';
  return map[ext] || 'plaintext';
}

export class TermuxBridgeClient {
  private baseUrl: string;
  private token: string;

  constructor(baseUrl = 'http://127.0.0.1:4789', token = '') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  setCredentials(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers || {});
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
    if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Termux bridge error (${res.status})`);
    }
    return data as T;
  }

  health(): Promise<TermuxHealth> {
    return this.request<TermuxHealth>('/health');
  }

  tree(project = ''): Promise<{ root: string; tree: TermuxTreeNode[] }> {
    return this.request(`/fs/tree?project=${encodeURIComponent(project)}`);
  }

  readFile(filePath: string): Promise<{ path: string; content: string }> {
    return this.request(`/fs/file?path=${encodeURIComponent(filePath)}`);
  }

  writeFile(filePath: string, content: string): Promise<{ ok: boolean; path: string }> {
    return this.request('/fs/file', {
      method: 'PUT',
      body: JSON.stringify({ path: filePath, content }),
    });
  }

  deleteFile(filePath: string): Promise<{ ok: boolean }> {
    return this.request('/fs/file', {
      method: 'DELETE',
      body: JSON.stringify({ path: filePath }),
    });
  }

  mkdir(dirPath: string): Promise<{ ok: boolean }> {
    return this.request('/fs/mkdir', {
      method: 'POST',
      body: JSON.stringify({ path: dirPath }),
    });
  }

  rename(from: string, to: string): Promise<{ ok: boolean }> {
    return this.request('/fs/rename', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    });
  }

  exec(cwd: string, command: string): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    return this.request('/exec', {
      method: 'POST',
      body: JSON.stringify({ cwd, command }),
    });
  }

  gitStatus(project: string): Promise<{ status: string }> {
    return this.request(`/git/status?project=${encodeURIComponent(project)}`);
  }

  gitDiff(project: string): Promise<{ diff: string }> {
    return this.request(`/git/diff?project=${encodeURIComponent(project)}`);
  }

  gitClone(repoUrl: string, directory?: string): Promise<{ ok: boolean; directory: string }> {
    return this.request('/git/clone', {
      method: 'POST',
      body: JSON.stringify({ repoUrl, directory }),
    });
  }

  gitCommit(project: string, message: string): Promise<{ ok: boolean; output: string }> {
    return this.request('/git/commit', {
      method: 'POST',
      body: JSON.stringify({ project, message }),
    });
  }
}

export const termuxClient = new TermuxBridgeClient();
