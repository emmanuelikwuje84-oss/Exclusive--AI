import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Router, type Response } from 'express';
import { requireRegisteredUser, type AuthenticatedRequest } from '../middleware/auth.ts';
import { store } from '../store.ts';

const execFileAsync = promisify(execFile);

export const projectsRouter = Router();
projectsRouter.use(requireRegisteredUser);

projectsRouter.get('/', (req: AuthenticatedRequest, res: Response) => {
  res.json({ projects: store.listProjects(req.user!.id) });
});

projectsRouter.post('/', (req: AuthenticatedRequest, res: Response) => {
  const { name, description, runtimeTarget, githubRepoFullName } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Project name is required.' });
  }
  const project = store.createProject(req.user!.id, {
    name,
    description,
    runtimeTarget: runtimeTarget === 'cloud-sandbox' ? 'cloud-sandbox' : 'termux-local',
    githubRepoFullName,
  });
  store.logAudit(req.user!.id, 'PROJECT_CREATED', project.name, `Target: ${project.runtimeTarget}`);
  res.status(201).json({ project });
});

projectsRouter.get('/:id', (req: AuthenticatedRequest, res: Response) => {
  const project = store.getProject(req.user!.id, String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  res.json({ project });
});

projectsRouter.put('/:id/files', (req: AuthenticatedRequest, res: Response) => {
  const { path: filePath, content } = req.body || {};
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return res.status(400).json({ error: 'File path is required.' });
  }
  const updated = store.saveProjectFile(
    req.user!.id,
    String(req.params.id),
    filePath,
    String(content ?? '')
  );
  if (!updated) return res.status(404).json({ error: 'Project or valid path not found.' });
  res.json({ project: updated });
});

projectsRouter.post('/:id/files/rename', (req: AuthenticatedRequest, res: Response) => {
  const { fromPath, toPath } = req.body || {};
  if (typeof fromPath !== 'string' || typeof toPath !== 'string') {
    return res.status(400).json({ error: 'fromPath and toPath are required.' });
  }
  const updated = store.renameProjectFile(req.user!.id, String(req.params.id), fromPath, toPath);
  if (!updated) return res.status(404).json({ error: 'Project or file not found.' });
  res.json({ project: updated });
});

projectsRouter.delete('/:id/files', (req: AuthenticatedRequest, res: Response) => {
  const { path: filePath } = req.body || {};
  if (typeof filePath !== 'string') {
    return res.status(400).json({ error: 'File path is required.' });
  }
  const updated = store.deleteProjectFile(req.user!.id, String(req.params.id), filePath);
  if (!updated) return res.status(404).json({ error: 'Project not found.' });
  res.json({ project: updated });
});

// Cloud Sandbox runner — explicitly labeled as cloud-sandbox, NEVER pretends to be the Android Termux terminal.
projectsRouter.post('/:id/exec-sandbox', async (req: AuthenticatedRequest, res: Response) => {
  const project = store.getProject(req.user!.id, String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  const { command } = req.body || {};
  if (typeof command !== 'string' || !command.trim()) {
    return res.status(400).json({ error: 'Command is required.' });
  }

  const tokens = command.trim().split(/\s+/);
  const bin = tokens[0];
  const args = tokens.slice(1);
  const ALLOWED_BINS = new Map<string, string>([
    ['python', 'python3'],
    ['python3', 'python3'],
    ['node', 'node'],
    ['git', 'git'],
  ]);

  const resolvedBin = ALLOWED_BINS.get(bin);
  if (!resolvedBin) {
    return res.status(400).json({
      error: `Cloud sandbox only allows python3, node, or git commands. Connect your Android Termux local bridge (127.0.0.1:4789) for full local shell execution.`,
    });
  }

  const sandboxDir = await fs.mkdtemp(path.join(os.tmpdir(), 'exclusive-sandbox-'));
  try {
    for (const [relPath, file] of Object.entries(project.files)) {
      const target = path.resolve(sandboxDir, relPath);
      if (!target.startsWith(sandboxDir + path.sep)) continue;
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, file.content, 'utf8');
    }

    const { stdout, stderr } = await execFileAsync(resolvedBin, args, {
      cwd: sandboxDir,
      timeout: 10000,
    });

    res.json({
      environment: 'cloud-sandbox',
      exitCode: 0,
      stdout,
      stderr,
    });
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    res.json({
      environment: 'cloud-sandbox',
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout || '',
      stderr: e.stderr || e.message || 'Execution failed',
    });
  } finally {
    await fs.rm(sandboxDir, { recursive: true, force: true });
  }
});
