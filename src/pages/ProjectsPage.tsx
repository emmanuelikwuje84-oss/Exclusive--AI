import React, { useEffect, useState } from 'react';
import { Code2, ExternalLink, FolderGit2, FolderPlus, GitBranch, Loader2, Unplug, UserPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import type { GitHubRepo, GitHubStatus, Project } from '../types';

interface ProjectsPageProps {
  onOpenProjectInStudio: (projectId: string) => void;
}

export const ProjectsPage: React.FC<ProjectsPageProps> = ({ onOpenProjectInStudio }) => {
  const { user, configStatus, openAuthModal } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [ghStatus, setGhStatus] = useState<GitHubStatus | null>(null);
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [runtimeTarget, setRuntimeTarget] = useState<'termux-local' | 'cloud-sandbox'>('termux-local');
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    if (!user || user.isGuest) return;
    try {
      const [projRes, ghRes] = await Promise.all([api.projects.list(), api.github.status()]);
      setProjects(Array.isArray(projRes?.projects) ? projRes.projects : []);
      setGhStatus(ghRes);
      if (ghRes.connected) {
        setLoadingRepos(true);
        const r = await api.github.repos();
        setRepos(Array.isArray(r?.repos) ? r.repos : []);
        setLoadingRepos(false);
      } else {
        setRepos([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects.');
      setLoadingRepos(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [user?.id, user?.isGuest]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'EXCLUSIVE_GITHUB_AUTH_SUCCESS') {
        void loadAll();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [user?.id]);

  if (user?.isGuest) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="p-8 rounded-3xl glass-floating text-center space-y-4">
          <FolderGit2 className="w-8 h-8 text-[var(--accent-electric)] mx-auto" />
          <h1 className="font-display text-2xl font-bold">Projects & GitHub</h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
            Sign in or create an account to save multi-language software projects and authorize
            GitHub repositories.
          </p>
          <button
            type="button"
            onClick={openAuthModal}
            className="min-h-[42px] px-5 py-2.5 rounded-xl glass-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Sign In or Create Account</span>
          </button>
        </div>
      </div>
    );
  }

  const handleConnectGitHub = async () => {
    setError(null);
    try {
      const { url } = await api.github.authUrl();
      const popup = window.open(url, 'exclusive_github_oauth', 'width=600,height=700');
      if (!popup) setError('Popup blocked. Allow popups to authorize GitHub.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub authorization failed.');
    }
  };

  const handleDisconnectGitHub = async () => {
    await api.github.disconnect();
    await loadAll();
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      const res = await api.projects.create({ name, description, runtimeTarget });
      setName('');
      setDescription('');
      setProjects((prev) => [res.project, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    }
  };

  const handleImportRepo = async (repo: GitHubRepo) => {
    const res = await api.projects.create({
      name: repo.name,
      description: repo.description || `Linked GitHub repository: ${repo.full_name}`,
      runtimeTarget: 'termux-local',
      githubRepoFullName: repo.full_name,
    });
    setProjects((prev) => [res.project, ...prev]);
    onOpenProjectInStudio(res.project.id);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
          Projects & GitHub
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Manage multi-language projects and authorize GitHub repositories separately from sign-in.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl glass-panel border-red-400/40 bg-red-500/12 text-xs sm:text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Create Project */}
      <form onSubmit={handleCreateProject} className="p-5 sm:p-6 rounded-3xl glass-floating space-y-4">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
          Create Project
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name (e.g., api-service)"
            className="min-h-[42px] px-3.5 rounded-2xl glass-input text-sm"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description"
            className="min-h-[42px] px-3.5 rounded-2xl glass-input text-sm"
          />
          <select
            value={runtimeTarget}
            onChange={(e) => setRuntimeTarget(e.target.value as 'termux-local' | 'cloud-sandbox')}
            className="min-h-[42px] px-3.5 rounded-2xl glass-input text-sm"
          >
            <option value="termux-local">Android Termux Local Runtime</option>
            <option value="cloud-sandbox">Preview Cloud Sandbox</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={!name.trim()}
          className="min-h-[42px] px-5 py-2 rounded-xl glass-btn-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          <FolderPlus className="w-4 h-4" />
          <span>Create Project</span>
        </button>
      </form>

      {/* Project List */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
          Your Projects
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((proj) => (
            <div
              key={proj.id}
              className="p-5 rounded-2xl glass-panel flex flex-col justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-semibold truncate">{proj.name}</h3>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono shrink-0">
                    {proj.runtimeTarget === 'termux-local' ? 'Termux Local' : 'Cloud Sandbox'}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {proj.description || 'Multi-language workspace'}
                </p>
                {proj.githubRepoFullName && (
                  <div className="text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5 text-[var(--accent-electric)]" />
                    <span>{proj.githubRepoFullName}</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onOpenProjectInStudio(proj.id)}
                className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-secondary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Code2 className="w-4 h-4 text-[var(--accent-electric)]" />
                <span>Open in Developer Studio</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Separate GitHub OAuth Section */}
      <section className="p-5 sm:p-6 rounded-3xl glass-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-[var(--accent-electric)]" />
              <span>GitHub Connection</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {ghStatus?.connected
                ? `Connected as @${ghStatus.username} (${ghStatus.scope})`
                : 'Authorize GitHub separately to browse, clone, commit, and push repositories.'}
            </p>
          </div>
          {ghStatus?.connected ? (
            <button
              type="button"
              onClick={() => void handleDisconnectGitHub()}
              className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <Unplug className="w-4 h-4" />
              <span>Disconnect GitHub</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnectGitHub()}
              className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <FolderGit2 className="w-4 h-4" />
              <span>Connect GitHub</span>
            </button>
          )}
        </div>

        {!ghStatus?.oauthConfigured && configStatus && (
          <div className="p-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--glass-border)] text-xs text-[var(--text-secondary)] space-y-1">
            <div>Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET with callback URL:</div>
            <div className="font-mono text-[11px] break-all">{configStatus.callbacks.github}</div>
          </div>
        )}

        {loadingRepos && (
          <div className="text-xs text-[var(--text-muted)] inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading repositories...</span>
          </div>
        )}

        {repos.length > 0 && (
          <div className="divide-y divide-[var(--glass-border)] border-t border-[var(--glass-border)]">
            {repos.map((repo) => (
              <div key={repo.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium flex items-center gap-2">
                    <span className="truncate">{repo.full_name}</span>
                    <a
                      href={repo.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {repo.private ? 'Private' : 'Public'} &middot; {repo.language || 'Multi-language'} &middot;{' '}
                    Branch: {repo.default_branch}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleImportRepo(repo)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium cursor-pointer"
                >
                  Open in Studio
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
