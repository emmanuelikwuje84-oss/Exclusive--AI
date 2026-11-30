import React, { useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  AlertTriangle,
  Bot,
  Check,
  Columns,
  Command,
  FileCode2,
  FilePlus,
  GitBranch,
  Play,
  RefreshCw,
  Save,
  Search,
  Smartphone,
  Terminal as TerminalIcon,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { api } from '../lib/api';
import { detectMonacoLanguage, termuxClient, type TermuxTreeNode } from '../lib/termuxClient';
import type { AgentPlan, Project, TermuxHealth } from '../types';

interface DeveloperStudioPageProps {
  initialProjectId?: string | null;
}

type ActivityTab = 'explorer' | 'search' | 'git' | 'agent';
type BottomTab = 'terminal' | 'output' | 'problems';

export const DeveloperStudioPage: React.FC<DeveloperStudioPageProps> = ({ initialProjectId }) => {
  const { user, preferences, termuxToken, openAuthModal } = useAuth();
  const { theme } = useTheme();

  const [runtimeMode, setRuntimeMode] = useState<'cloud-sandbox' | 'termux-local'>('cloud-sandbox');
  const [termuxHealth, setTermuxHealth] = useState<TermuxHealth | null>(null);
  const [termuxStatusMsg, setTermuxStatusMsg] = useState<string>('Not connected');
  const [termuxProjectName, setTermuxProjectName] = useState<string>('poc-verify');
  const [termuxTree, setTermuxTree] = useState<TermuxTreeNode[]>([]);
  const [termuxFilesCache, setTermuxFilesCache] = useState<Record<string, string>>({});

  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(initialProjectId || null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [splitFile, setSplitFile] = useState<string | null>(null);
  const [splitEnabled, setSplitEnabled] = useState(false);

  const [activityTab, setActivityTab] = useState<ActivityTab>('explorer');
  const [bottomTab, setBottomTab] = useState<BottomTab>('terminal');
  const [searchTerm, setSearchTerm] = useState('');
  const [newFileName, setNewFileName] = useState('');
  const [showNewFileInput, setShowNewFileInput] = useState(false);

  const [terminalInput, setTerminalInput] = useState('python main.py');
  const [terminalLines, setTerminalLines] = useState<Array<{ kind: 'cmd' | 'out' | 'err' | 'info'; text: string }>>([
    {
      kind: 'info',
      text: 'EXCLUSIVE Developer Studio ready. Connect Termux Local (127.0.0.1:4789) for Android device execution or use Cloud Sandbox.',
    },
  ]);
  const [outputLines, setOutputLines] = useState<string[]>([]);
  const [problems, setProblems] = useState<Array<{ file: string; line: number; message: string }>>([]);

  // Source Control state
  const [gitStatusText, setGitStatusText] = useState('');
  const [gitDiffText, setGitDiffText] = useState('');
  const [commitMessage, setCommitMessage] = useState('');

  // AI Coding Agent state
  const [agentPrompt, setAgentPrompt] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentPlan, setAgentPlan] = useState<AgentPlan | null>(null);

  // Command Palette
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');

  const editorRef = useRef<unknown>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  useEffect(() => {
    if (!user || user.isGuest) {
      setProjects([]);
      return;
    }
    void api.projects
      .list()
      .then((res) => {
        const list = Array.isArray(res?.projects) ? res.projects : [];
        setProjects(list);
        const chosen =
          (initialProjectId && list.find((p) => p.id === initialProjectId)) || list[0];
        if (chosen) {
          setActiveProjectId(chosen.id);
          const firstPath = Object.keys(chosen.files || {})[0] || null;
          if (firstPath) {
            setOpenTabs([firstPath]);
            setActiveFile(firstPath);
          }
        }
      })
      .catch(() => {
        setProjects([]);
      });
  }, [initialProjectId, user?.id, user?.isGuest]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveActiveFile();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const appendOutput = (msg: string) => {
    setOutputLines((prev) => [...prev.slice(-100), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  };

  const connectTermux = async () => {
    const bridgeUrl = preferences?.termuxBridgeUrl || 'http://127.0.0.1:4789';
    termuxClient.setCredentials(bridgeUrl, termuxToken);
    try {
      const health = await termuxClient.health();
      setTermuxHealth(health);
      setTermuxStatusMsg(`Connected (${health.arch})`);
      setRuntimeMode('termux-local');
      const treeRes = await termuxClient.tree(termuxProjectName);
      setTermuxTree(treeRes.tree);
      appendOutput(`Connected to Termux local bridge at ${bridgeUrl}`);
      setTerminalLines((prev) => [
        ...prev,
        {
          kind: 'info',
          text: `Connected to Android Termux bridge (${health.platform}/${health.arch}) · Workspace: ${health.projectsRoot}/${termuxProjectName}`,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach 127.0.0.1:4789';
      setTermuxHealth(null);
      setTermuxStatusMsg('Offline');
      setTerminalLines((prev) => [
        ...prev,
        {
          kind: 'err',
          text: `Termux bridge unreachable (${msg}). Start termux/setup-exclusive-termux.sh in Termux and configure the device token in Settings.`,
        },
      ]);
    }
  };

  const currentFilesMap: Record<string, string> = useMemo(() => {
    if (runtimeMode === 'termux-local') {
      return termuxFilesCache;
    }
    if (!activeProject) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(activeProject.files)) {
      out[k] = v.content;
    }
    return out;
  }, [runtimeMode, termuxFilesCache, activeProject]);

  const openFilePath = async (filePath: string) => {
    if (runtimeMode === 'termux-local') {
      const fullRel = termuxProjectName ? `${termuxProjectName}/${filePath}` : filePath;
      if (!(filePath in termuxFilesCache)) {
        const res = await termuxClient.readFile(fullRel);
        setTermuxFilesCache((prev) => ({ ...prev, [filePath]: res.content }));
      }
    }
    setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
    setActiveFile(filePath);
  };

  const closeTab = (filePath: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== filePath);
      if (activeFile === filePath) {
        setActiveFile(next[next.length - 1] || null);
      }
      return next;
    });
  };

  const updateFileContentLocal = (filePath: string, nextValue: string) => {
    if (runtimeMode === 'termux-local') {
      setTermuxFilesCache((prev) => ({ ...prev, [filePath]: nextValue }));
    } else if (activeProject) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProject.id
            ? {
                ...p,
                files: {
                  ...p.files,
                  [filePath]: {
                    path: filePath,
                    content: nextValue,
                    updatedAt: new Date().toISOString(),
                  },
                },
              }
            : p
        )
      );
    }
  };

  const handleSaveActiveFile = async () => {
    if (!activeFile) return;
    const content = currentFilesMap[activeFile] ?? '';
    if (runtimeMode === 'termux-local') {
      const fullRel = termuxProjectName ? `${termuxProjectName}/${activeFile}` : activeFile;
      await termuxClient.writeFile(fullRel, content);
      appendOutput(`Saved to Termux: ${fullRel}`);
    } else if (activeProject) {
      const res = await api.projects.saveFile(activeProject.id, activeFile, content);
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      appendOutput(`Saved in Cloud Sandbox: ${activeFile}`);
    }
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFileName.trim().replace(/^\/+/, '');
    if (!cleaned) return;
    if (runtimeMode === 'termux-local') {
      const fullRel = termuxProjectName ? `${termuxProjectName}/${cleaned}` : cleaned;
      await termuxClient.writeFile(fullRel, '');
      const treeRes = await termuxClient.tree(termuxProjectName);
      setTermuxTree(treeRes.tree);
      setTermuxFilesCache((prev) => ({ ...prev, [cleaned]: '' }));
    } else if (activeProject) {
      const res = await api.projects.saveFile(activeProject.id, cleaned, '');
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
    }
    setOpenTabs((prev) => (prev.includes(cleaned) ? prev : [...prev, cleaned]));
    setActiveFile(cleaned);
    setNewFileName('');
    setShowNewFileInput(false);
  };

  const handleDeleteFile = async (filePath: string) => {
    if (runtimeMode === 'termux-local') {
      const fullRel = termuxProjectName ? `${termuxProjectName}/${filePath}` : filePath;
      await termuxClient.deleteFile(fullRel);
      const treeRes = await termuxClient.tree(termuxProjectName);
      setTermuxTree(treeRes.tree);
    } else if (activeProject) {
      const res = await api.projects.deleteFile(activeProject.id, filePath);
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
    }
    closeTab(filePath);
  };

  const executeCommand = async (rawCommand: string) => {
    const cmd = rawCommand.trim();
    if (!cmd) return;
    setBottomTab('terminal');
    const prefix = runtimeMode === 'termux-local' ? 'termux$' : 'sandbox$';
    setTerminalLines((prev) => [...prev, { kind: 'cmd', text: `${prefix} ${cmd}` }]);

    try {
      if (runtimeMode === 'termux-local') {
        const res = await termuxClient.exec(termuxProjectName, cmd);
        if (res.stdout) setTerminalLines((prev) => [...prev, { kind: 'out', text: res.stdout }]);
        if (res.stderr) setTerminalLines((prev) => [...prev, { kind: 'err', text: res.stderr }]);
        setTerminalLines((prev) => [
          ...prev,
          { kind: 'info', text: `[exit code ${res.exitCode}]` },
        ]);
      } else if (activeProject) {
        const res = await api.projects.execSandbox(activeProject.id, cmd);
        if (res.stdout) setTerminalLines((prev) => [...prev, { kind: 'out', text: res.stdout }]);
        if (res.stderr) setTerminalLines((prev) => [...prev, { kind: 'err', text: res.stderr }]);
        setTerminalLines((prev) => [
          ...prev,
          { kind: 'info', text: `[${res.environment} exit ${res.exitCode}]` },
        ]);
      } else {
        setTerminalLines((prev) => [
          ...prev,
          { kind: 'err', text: 'Sign in and select a Cloud Sandbox project or connect Termux Local first.' },
        ]);
      }
    } catch (err) {
      setTerminalLines((prev) => [
        ...prev,
        { kind: 'err', text: err instanceof Error ? err.message : 'Execution failed' },
      ]);
    }
  };

  const refreshGit = async () => {
    if (runtimeMode !== 'termux-local') {
      setGitStatusText('Git repository operations require connecting your Termux local bridge.');
      return;
    }
    try {
      const [st, df] = await Promise.all([
        termuxClient.gitStatus(termuxProjectName),
        termuxClient.gitDiff(termuxProjectName),
      ]);
      setGitStatusText(st.status || 'Clean working tree');
      setGitDiffText(df.diff || '');
    } catch (err) {
      setGitStatusText(err instanceof Error ? err.message : 'Not a Git repository yet');
    }
  };

  const handleGitCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commitMessage.trim() || runtimeMode !== 'termux-local') return;
    const res = await termuxClient.gitCommit(termuxProjectName, commitMessage.trim());
    appendOutput(res.output);
    setCommitMessage('');
    await refreshGit();
  };

  const handleAskAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentPrompt.trim() || agentLoading) return;
    setAgentLoading(true);
    setAgentPlan(null);
    try {
      const filesList = Object.entries(currentFilesMap).map(([path, content]) => ({
        path,
        content,
      }));
      const res = await api.ai.planAgent({
        instruction: agentPrompt.trim(),
        files: filesList,
        runtimeTarget: runtimeMode,
        activeFile: activeFile || undefined,
      });
      setAgentPlan(res.plan);
    } catch (err) {
      appendOutput(err instanceof Error ? err.message : 'Agent planning failed');
    } finally {
      setAgentLoading(false);
    }
  };

  const applyProposedEdit = async (edit: AgentPlan['proposedEdits'][number]) => {
    if (edit.action === 'delete') {
      await handleDeleteFile(edit.path);
    } else {
      updateFileContentLocal(edit.path, edit.content);
      if (runtimeMode === 'termux-local') {
        const fullRel = termuxProjectName ? `${termuxProjectName}/${edit.path}` : edit.path;
        await termuxClient.writeFile(fullRel, edit.content);
      } else if (activeProject) {
        const res = await api.projects.saveFile(activeProject.id, edit.path, edit.content);
        setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      }
      setOpenTabs((prev) => (prev.includes(edit.path) ? prev : [...prev, edit.path]));
      setActiveFile(edit.path);
    }
    appendOutput(`User approved and applied ${edit.action} on ${edit.path}`);
  };

  const searchMatches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ path: string; line: number; preview: string }> = [];
    for (const [filePath, content] of Object.entries(currentFilesMap)) {
      content.split('\n').forEach((lineText, idx) => {
        if (lineText.toLowerCase().includes(q)) {
          results.push({ path: filePath, line: idx + 1, preview: lineText.trim() });
        }
      });
    }
    return results.slice(0, 50);
  }, [searchTerm, currentFilesMap]);

  const flatFilePaths = useMemo(() => {
    if (runtimeMode === 'cloud-sandbox') {
      return Object.keys(currentFilesMap).sort();
    }
    const paths: string[] = [];
    const walk = (nodes: TermuxTreeNode[]) => {
      for (const n of nodes) {
        if (n.type === 'directory' && n.children) walk(n.children);
        else if (n.type === 'file') {
          const stripped =
            termuxProjectName && n.path.startsWith(`${termuxProjectName}/`)
              ? n.path.slice(termuxProjectName.length + 1)
              : n.path;
          paths.push(stripped);
        }
      }
    };
    walk(termuxTree);
    return paths;
  }, [runtimeMode, currentFilesMap, termuxTree, termuxProjectName]);

  const paletteCommands = [
    { label: 'Save Active File (Ctrl+S)', run: () => void handleSaveActiveFile() },
    { label: 'Run python main.py', run: () => void executeCommand('python main.py') },
    { label: 'Check python --version', run: () => void executeCommand('python --version') },
    { label: 'Toggle Split Editor', run: () => setSplitEnabled((s) => !s) },
    { label: 'Connect Termux Bridge (127.0.0.1:4789)', run: () => void connectTermux() },
    { label: 'New File', run: () => setShowNewFileInput(true) },
  ].filter((c) => c.label.toLowerCase().includes(paletteQuery.toLowerCase()));

  return (
    <div className="h-full flex flex-col text-[var(--text-primary)] select-none">
      {/* Studio Glass Toolbar */}
      <div className="h-12 px-3 border-b border-[var(--glass-border)] glass-floating flex items-center justify-between gap-3 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-[var(--glass-border)] p-0.5 bg-[var(--bg-subtle)]">
            <button
              type="button"
              onClick={() => setRuntimeMode('cloud-sandbox')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                runtimeMode === 'cloud-sandbox'
                  ? 'bg-[var(--accent-primary)] text-[#F5F7FF]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Cloud Sandbox
            </button>
            <button
              type="button"
              onClick={() => void connectTermux()}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                runtimeMode === 'termux-local'
                  ? 'bg-[var(--accent-primary)] text-[#F5F7FF]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Termux Local ({termuxStatusMsg})</span>
            </button>
          </div>

          {runtimeMode === 'cloud-sandbox' ? (
            user?.isGuest ? (
              <button
                type="button"
                onClick={openAuthModal}
                className="px-2.5 py-1 rounded-xl glass-btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 text-[var(--accent-electric)]" />
                <span>Sign in for Cloud Projects</span>
              </button>
            ) : (
              <select
                value={activeProjectId || ''}
                onChange={(e) => {
                  const next = projects.find((p) => p.id === e.target.value);
                  setActiveProjectId(e.target.value);
                  if (next) {
                    const first = Object.keys(next.files)[0] || null;
                    setOpenTabs(first ? [first] : []);
                    setActiveFile(first);
                  }
                }}
                className="px-2.5 py-1 rounded-xl glass-input text-xs"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )
          ) : (
            <input
              type="text"
              value={termuxProjectName}
              onChange={(e) => setTermuxProjectName(e.target.value)}
              placeholder="Termux project dir"
              className="px-2.5 py-1 rounded-xl glass-input text-xs font-mono w-36"
            />
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleSaveActiveFile()}
            className="px-2.5 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSplitEnabled((prev) => !prev);
              if (!splitFile && openTabs.length > 0) setSplitFile(openTabs[0]);
            }}
            className="px-2.5 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Columns className="w-3.5 h-3.5" />
            <span>Split</span>
          </button>
          <button
            type="button"
            onClick={() => void executeCommand('python main.py')}
            className="px-3 py-1.5 rounded-xl glass-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run</span>
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open Command Palette"
            className="px-2.5 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Command className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Palette</span>
          </button>
        </div>
      </div>

      {/* Main Workbench Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Activity Bar */}
        <div className="w-12 shrink-0 border-r border-[var(--glass-border)] glass-panel flex flex-col items-center py-2 gap-2">
          {(
            [
              { id: 'explorer', icon: FileCode2, label: 'Explorer' },
              { id: 'search', icon: Search, label: 'Search' },
              { id: 'git', icon: GitBranch, label: 'Source Control' },
              { id: 'agent', icon: Bot, label: 'AI Coding Agent' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => {
                  setActivityTab(item.id);
                  if (item.id === 'git') void refreshGit();
                }}
                className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer ${
                  activityTab === item.id
                    ? 'bg-[rgba(52,120,246,0.22)] text-[var(--text-primary)] border border-[var(--glass-border-strong)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Left Side Panel */}
        <div className="w-60 lg:w-64 shrink-0 border-r border-[var(--glass-border)] glass-panel flex flex-col min-h-0">
          {activityTab === 'explorer' && (
            <>
              <div className="px-3 py-2 border-b border-[var(--glass-border)] flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Explorer</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="New File"
                    onClick={() => setShowNewFileInput((v) => !v)}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <FilePlus className="w-3.5 h-3.5" />
                  </button>
                  {runtimeMode === 'termux-local' && (
                    <button
                      type="button"
                      title="Refresh Termux Tree"
                      onClick={() => void connectTermux()}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {showNewFileInput && (
                <form
                  onSubmit={(e) => void handleCreateFile(e)}
                  className="p-2 border-b border-[var(--glass-border)] flex gap-1"
                >
                  <input
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="path/file.py"
                    autoFocus
                    className="flex-1 px-2 py-1 rounded-lg glass-input text-xs font-mono"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 text-xs glass-btn-secondary rounded-lg cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              )}

              <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                {flatFilePaths.length === 0 ? (
                  <div className="p-3 text-xs text-[var(--text-muted)]">
                    No files loaded yet. Create a file or connect Termux.
                  </div>
                ) : (
                  flatFilePaths.map((filePath) => (
                    <div
                      key={filePath}
                      className={`group flex items-center justify-between rounded-xl px-2 py-1.5 text-xs ${
                        activeFile === filePath
                          ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void openFilePath(filePath)}
                        className="flex-1 text-left truncate font-mono cursor-pointer"
                      >
                        {filePath}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${filePath}`}
                        onClick={() => void handleDeleteFile(filePath)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {activityTab === 'search' && (
            <div className="p-3 space-y-3 flex-1 overflow-y-auto">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Search Across Files
              </div>
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search symbol or text..."
                className="w-full px-2.5 py-1.5 rounded-xl glass-input text-xs"
              />
              <div className="space-y-1.5">
                {searchMatches.map((m, i) => (
                  <button
                    key={`${m.path}-${m.line}-${i}`}
                    type="button"
                    onClick={() => void openFilePath(m.path)}
                    className="w-full text-left p-2 rounded-xl border border-[var(--glass-border)] hover:bg-[var(--bg-subtle)] text-xs space-y-0.5 cursor-pointer"
                  >
                    <div className="font-mono font-medium truncate">
                      {m.path}:{m.line}
                    </div>
                    <div className="text-[var(--text-muted)] truncate font-mono">{m.preview}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activityTab === 'git' && (
            <div className="p-3 space-y-3 flex-1 overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Source Control
                </span>
                <button
                  type="button"
                  onClick={() => void refreshGit()}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              <pre className="p-2.5 rounded-xl bg-black/25 border border-[var(--glass-border)] text-[11px] font-mono whitespace-pre-wrap">
                {gitStatusText || 'Click refresh to inspect local Git status.'}
              </pre>
              {runtimeMode === 'termux-local' && (
                <form onSubmit={(e) => void handleGitCommit(e)} className="space-y-2">
                  <input
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    placeholder="Commit message..."
                    className="w-full px-2.5 py-1.5 rounded-xl glass-input text-xs"
                  />
                  <button
                    type="submit"
                    className="w-full py-1.5 rounded-xl glass-btn-primary text-xs font-medium cursor-pointer"
                  >
                    Commit All Local Changes
                  </button>
                </form>
              )}
              {gitDiffText && (
                <pre className="p-2 rounded-xl bg-black/25 border border-[var(--glass-border)] text-[10px] font-mono overflow-x-auto max-h-48">
                  {gitDiffText}
                </pre>
              )}
            </div>
          )}

          {activityTab === 'agent' && (
            <div className="p-3 space-y-3 flex-1 overflow-y-auto select-text">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                AI Coding Agent
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                Reasons over your real project files. All edits and terminal commands require
                explicit approval below.
              </p>
              <form onSubmit={(e) => void handleAskAgent(e)} className="space-y-2">
                <textarea
                  value={agentPrompt}
                  onChange={(e) => setAgentPrompt(e.target.value)}
                  rows={3}
                  placeholder="Describe bug fix, refactor, or test to prepare..."
                  className="w-full p-2.5 rounded-xl glass-input text-xs"
                />
                <button
                  type="submit"
                  disabled={agentLoading || !agentPrompt.trim()}
                  className="w-full py-1.5 rounded-xl glass-btn-primary text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {agentLoading ? 'Analyzing project...' : 'Propose Plan'}
                </button>
              </form>

              {agentPlan && (
                <div className="space-y-3 pt-2 border-t border-[var(--glass-border)]">
                  <div className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {agentPlan.analysis}
                  </div>

                  {agentPlan.proposedEdits.map((edit, idx) => (
                    <div
                      key={`${edit.path}-${idx}`}
                      className="p-2.5 rounded-xl glass-panel space-y-2"
                    >
                      <div className="text-[11px] font-mono font-semibold">
                        {edit.action.toUpperCase()}: {edit.path}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">{edit.rationale}</div>
                      <button
                        type="button"
                        onClick={() => void applyProposedEdit(edit)}
                        className="w-full py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>Approve & Apply Edit</span>
                      </button>
                    </div>
                  ))}

                  {agentPlan.proposedCommands.map((c, idx) => (
                    <div
                      key={`${c.command}-${idx}`}
                      className="p-2.5 rounded-xl glass-panel space-y-2"
                    >
                      <div className="text-[11px] font-mono flex items-center gap-1">
                        {c.destructive && <AlertTriangle className="w-3 h-3 text-amber-400" />}
                        <span>{c.command}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">{c.rationale}</div>
                      <button
                        type="button"
                        onClick={() => void executeCommand(c.command)}
                        className="w-full py-1 rounded-lg glass-btn-secondary text-[11px] font-medium cursor-pointer"
                      >
                        Approve & Run Command
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Center Editor + Bottom Terminal */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Tabs */}
          <div className="h-9 border-b border-[var(--glass-border)] glass-panel flex items-center overflow-x-auto shrink-0">
            {openTabs.map((tabPath) => (
              <div
                key={tabPath}
                className={`h-full px-3 border-r border-[var(--glass-border)] flex items-center gap-2 text-xs font-mono shrink-0 ${
                  activeFile === tabPath
                    ? 'bg-[rgba(52,120,246,0.16)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveFile(tabPath)}
                  className="cursor-pointer"
                >
                  {tabPath}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${tabPath}`}
                  onClick={() => closeTab(tabPath)}
                  className="hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          {/* Monaco Editor Area */}
          <div className="flex-1 flex min-h-0">
            <div className="flex-1 min-w-0 min-h-0">
              {activeFile ? (
                <Editor
                  height="100%"
                  path={activeFile}
                  language={detectMonacoLanguage(activeFile)}
                  value={currentFilesMap[activeFile] ?? ''}
                  theme={theme === 'dark' ? 'vs-dark' : 'light'}
                  onMount={(editor) => {
                    editorRef.current = editor;
                  }}
                  onValidate={(markers) => {
                    setProblems(
                      markers.map((m) => ({
                        file: activeFile,
                        line: m.startLineNumber,
                        message: m.message,
                      }))
                    );
                  }}
                  onChange={(val) => updateFileContentLocal(activeFile, val ?? '')}
                  options={{
                    minimap: { enabled: false },
                    fontSize: 13,
                    fontFamily: 'JetBrains Mono, monospace',
                    automaticLayout: true,
                    wordWrap: 'on',
                    tabSize: 2,
                  }}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] px-4 text-center">
                  Select a file from Explorer or press Ctrl/Cmd+K to open the Command Palette.
                </div>
              )}
            </div>

            {splitEnabled && splitFile && (
              <div className="flex-1 min-w-0 min-h-0 border-l border-[var(--glass-border)]">
                <Editor
                  height="100%"
                  path={`split-${splitFile}`}
                  language={detectMonacoLanguage(splitFile)}
                  value={currentFilesMap[splitFile] ?? ''}
                  theme={theme === 'dark' ? 'vs-dark' : 'light'}
                  onChange={(val) => updateFileContentLocal(splitFile, val ?? '')}
                  options={{
                    minimap: { enabled: false },
                    fontSize: 13,
                    fontFamily: 'JetBrains Mono, monospace',
                    automaticLayout: true,
                  }}
                />
              </div>
            )}
          </div>

          {/* Bottom Panels: Terminal, Output, Problems */}
          <div className="h-52 border-t border-[var(--glass-border)] glass-panel flex flex-col shrink-0">
            <div className="h-9 px-3 border-b border-[var(--glass-border)] flex items-center justify-between gap-4">
              <div className="flex items-center gap-4 text-xs">
                {(
                  [
                    { id: 'terminal', label: 'Terminal' },
                    { id: 'output', label: 'Output' },
                    { id: 'problems', label: `Problems (${problems.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBottomTab(t.id)}
                    className={`py-1 font-medium cursor-pointer ${
                      bottomTab === t.id
                        ? 'text-[var(--accent-electric)] underline underline-offset-4'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                {runtimeMode === 'termux-local'
                  ? `Local Termux (${termuxHealth?.arch || '127.0.0.1:4789'})`
                  : 'Preview Cloud Sandbox (python3/node/git)'}
              </div>
            </div>

            {bottomTab === 'terminal' && (
              <div className="flex-1 flex flex-col min-h-0 select-text">
                <div className="flex-1 overflow-y-auto p-3 font-mono text-xs space-y-1">
                  {terminalLines.map((line, i) => (
                    <div
                      key={i}
                      className={`whitespace-pre-wrap ${
                        line.kind === 'err'
                          ? 'text-red-400'
                          : line.kind === 'cmd'
                          ? 'text-[var(--text-primary)] font-semibold'
                          : line.kind === 'info'
                          ? 'text-[var(--text-muted)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {line.text}
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void executeCommand(terminalInput);
                    setTerminalInput('');
                  }}
                  className="px-3 py-1.5 border-t border-[var(--glass-border)] flex items-center gap-2 bg-black/20"
                >
                  <TerminalIcon className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <input
                    type="text"
                    value={terminalInput}
                    onChange={(e) => setTerminalInput(e.target.value)}
                    placeholder="Enter command (e.g., python --version, python main.py, git status)..."
                    className="flex-1 bg-transparent text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-lg glass-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    Execute
                  </button>
                </form>
              </div>
            )}

            {bottomTab === 'output' && (
              <div className="flex-1 overflow-y-auto p-3 font-mono text-xs text-[var(--text-secondary)] space-y-1 select-text">
                {outputLines.length === 0
                  ? 'No output logged yet.'
                  : outputLines.map((l, i) => <div key={i}>{l}</div>)}
              </div>
            )}

            {bottomTab === 'problems' && (
              <div className="flex-1 overflow-y-auto p-3 font-mono text-xs space-y-1 select-text">
                {problems.length === 0
                  ? 'No problems detected in open file.'
                  : problems.map((p, i) => (
                      <div key={i} className="text-amber-400">
                        {p.file}:{p.line} &mdash; {p.message}
                      </div>
                    ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Status Bar */}
      <div className="h-6 px-3 border-t border-[var(--glass-border)] glass-panel flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono shrink-0">
        <div className="flex items-center gap-3">
          <span>{runtimeMode === 'termux-local' ? 'Termux Local Bridge' : 'Cloud Sandbox'}</span>
          <span>{activeFile ? detectMonacoLanguage(activeFile) : 'No file'}</span>
        </div>
        <span>UTF-8</span>
      </div>

      {/* Command Palette Modal */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-20 p-4"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl glass-floating overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              value={paletteQuery}
              onChange={(e) => setPaletteQuery(e.target.value)}
              placeholder="Type a Developer Studio command..."
              autoFocus
              className="w-full px-4 py-3 border-b border-[var(--glass-border)] bg-transparent text-sm focus:outline-none"
            />
            <div className="max-h-64 overflow-y-auto p-2 space-y-1">
              {paletteCommands.map((cmd) => (
                <button
                  key={cmd.label}
                  type="button"
                  onClick={() => {
                    cmd.run();
                    setPaletteOpen(false);
                    setPaletteQuery('');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  {cmd.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
