import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const HOST = '127.0.0.1'; // CRITICAL: Never bind 0.0.0.0 on the Android tablet
const PORT = Number(process.env.EXCLUSIVE_BRIDGE_PORT || 4789);
const PROJECTS_ROOT = path.resolve(
  process.env.EXCLUSIVE_PROJECTS_DIR || path.join(os.homedir(), 'exclusive-projects')
);
const BRIDGE_TOKEN =
  process.env.EXCLUSIVE_BRIDGE_TOKEN || crypto.randomBytes(24).toString('hex');

const ALLOWED_ORIGINS = (process.env.EXCLUSIVE_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function isOriginAllowed(origin) {
  if (!origin) return true; // Native Android WebView / curl with Bearer token
  if (origin === 'null') return true;
  try {
    const parsed = new URL(origin);
    if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
      return true;
    }
    if (parsed.hostname.endsWith('.run.app')) {
      return true;
    }
    return ALLOWED_ORIGINS.includes(origin);
  } catch {
    return false;
  }
}

function sendJson(res, status, data, origin) {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };
  if (origin && isOriginAllowed(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function safeResolve(relPath = '') {
  const cleaned = String(relPath).replace(/^\/+/, '');
  const resolved = path.resolve(PROJECTS_ROOT, cleaned);
  if (resolved !== PROJECTS_ROOT && !resolved.startsWith(PROJECTS_ROOT + path.sep)) {
    throw new Error('Path traversal blocked: path escapes Termux workspace root.');
  }
  return resolved;
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 5 * 1024 * 1024) {
      throw new Error('Payload too large (max 5MB)');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

async function detectRuntime(bin, args = ['--version']) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 3000 });
    return {
      available: true,
      version: (stdout || stderr).trim().split('\n')[0],
    };
  } catch {
    return { available: false, version: null };
  }
}

async function buildTree(dirPath, relBase = '') {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '__pycache__') {
      continue;
    }
    const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      result.push({
        name: entry.name,
        path: relPath,
        type: 'directory',
        children: await buildTree(fullPath, relPath),
      });
    } else {
      const stat = await fs.stat(fullPath);
      result.push({
        name: entry.name,
        path: relPath,
        type: 'file',
        size: stat.size,
      });
    }
  }
  return result.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

await fs.mkdir(PROJECTS_ROOT, { recursive: true });

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (!isOriginAllowed(origin)) {
    return sendJson(res, 403, { error: 'Origin not allowed on local Termux bridge' });
  }

  if (req.method === 'OPTIONS') {
    return sendJson(res, 204, {}, origin);
  }

  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (url.pathname === '/health' && req.method === 'GET') {
    const [python, node, git, gcc, go, rustc, codeServer] = await Promise.all([
      detectRuntime('python3', ['--version']),
      detectRuntime('node', ['--version']),
      detectRuntime('git', ['--version']),
      detectRuntime('gcc', ['--version']),
      detectRuntime('go', ['version']),
      detectRuntime('rustc', ['--version']),
      detectRuntime('code-server', ['--version']),
    ]);
    return sendJson(
      res,
      200,
      {
        status: 'ok',
        runtime: 'termux-local-bridge',
        platform: os.platform(),
        arch: os.arch(),
        projectsRoot: PROJECTS_ROOT,
        runtimes: { python, node, git, gcc, go, rustc, codeServer },
      },
      origin
    );
  }

  const authHeader = req.headers.authorization || '';
  const suppliedToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const expectedBuf = Buffer.from(BRIDGE_TOKEN);
  const suppliedBuf = Buffer.from(suppliedToken);
  if (
    expectedBuf.length !== suppliedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, suppliedBuf)
  ) {
    return sendJson(res, 401, { error: 'Unauthorized: invalid Termux bridge token' }, origin);
  }

  try {
    if (url.pathname === '/fs/tree' && req.method === 'GET') {
      const project = url.searchParams.get('project') || '';
      const target = safeResolve(project);
      await fs.mkdir(target, { recursive: true });
      const tree = await buildTree(target, project);
      return sendJson(res, 200, { root: project || '/', tree }, origin);
    }

    if (url.pathname === '/fs/file' && req.method === 'GET') {
      const filePath = safeResolve(url.searchParams.get('path') || '');
      const content = await fs.readFile(filePath, 'utf8');
      return sendJson(res, 200, { path: url.searchParams.get('path'), content }, origin);
    }

    if (url.pathname === '/fs/file' && req.method === 'PUT') {
      const body = await readBody(req);
      const filePath = safeResolve(body.path);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, String(body.content ?? ''), 'utf8');
      return sendJson(res, 200, { ok: true, path: body.path }, origin);
    }

    if (url.pathname === '/fs/mkdir' && req.method === 'POST') {
      const body = await readBody(req);
      const dirPath = safeResolve(body.path);
      await fs.mkdir(dirPath, { recursive: true });
      return sendJson(res, 200, { ok: true, path: body.path }, origin);
    }

    if (url.pathname === '/fs/file' && req.method === 'DELETE') {
      const body = await readBody(req);
      const target = safeResolve(body.path);
      if (target === PROJECTS_ROOT) {
        return sendJson(res, 400, { error: 'Cannot delete workspace root' }, origin);
      }
      await fs.rm(target, { recursive: true, force: true });
      return sendJson(res, 200, { ok: true }, origin);
    }

    if (url.pathname === '/fs/rename' && req.method === 'POST') {
      const body = await readBody(req);
      const fromPath = safeResolve(body.from);
      const toPath = safeResolve(body.to);
      await fs.mkdir(path.dirname(toPath), { recursive: true });
      await fs.rename(fromPath, toPath);
      return sendJson(res, 200, { ok: true }, origin);
    }

    if (url.pathname === '/exec' && req.method === 'POST') {
      const body = await readBody(req);
      const cwd = safeResolve(body.cwd || '');
      const command = String(body.command || '').trim();
      if (!command) {
        return sendJson(res, 400, { error: 'Command is required' }, origin);
      }
      await fs.mkdir(cwd, { recursive: true });

      const result = await new Promise((resolve) => {
        const child = spawn('/bin/sh', ['-lc', command], {
          cwd,
          env: { ...process.env, HOME: os.homedir() },
        });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
          child.kill('SIGTERM');
          stderr += '\n[Timed out after 30s]';
        }, 30000);

        child.stdout.on('data', (d) => {
          if (stdout.length < 200_000) stdout += d.toString();
        });
        child.stderr.on('data', (d) => {
          if (stderr.length < 200_000) stderr += d.toString();
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          resolve({ exitCode: code ?? 0, stdout, stderr });
        });
      });

      return sendJson(res, 200, result, origin);
    }

    if (url.pathname === '/git/status' && req.method === 'GET') {
      const cwd = safeResolve(url.searchParams.get('project') || '');
      const { stdout } = await execFileAsync('git', ['status', '--porcelain', '-b'], { cwd });
      return sendJson(res, 200, { status: stdout }, origin);
    }

    if (url.pathname === '/git/diff' && req.method === 'GET') {
      const cwd = safeResolve(url.searchParams.get('project') || '');
      const { stdout } = await execFileAsync('git', ['diff'], { cwd });
      return sendJson(res, 200, { diff: stdout }, origin);
    }

    if (url.pathname === '/git/clone' && req.method === 'POST') {
      const body = await readBody(req);
      const repoUrl = String(body.repoUrl || '').trim();
      const targetName = String(body.directory || '').trim();
      if (!repoUrl.startsWith('https://')) {
        return sendJson(res, 400, { error: 'Only HTTPS repository URLs are permitted' }, origin);
      }
      const dest = safeResolve(targetName || path.basename(repoUrl, '.git'));
      await execFileAsync('git', ['clone', repoUrl, dest], { timeout: 60000 });
      return sendJson(res, 200, { ok: true, directory: path.relative(PROJECTS_ROOT, dest) }, origin);
    }

    if (url.pathname === '/git/commit' && req.method === 'POST') {
      const body = await readBody(req);
      const cwd = safeResolve(body.project || '');
      const message = String(body.message || '').trim();
      if (!message) {
        return sendJson(res, 400, { error: 'Commit message is required' }, origin);
      }
      await execFileAsync('git', ['add', '-A'], { cwd });
      const { stdout } = await execFileAsync('git', ['commit', '-m', message], { cwd });
      return sendJson(res, 200, { ok: true, output: stdout }, origin);
    }

    return sendJson(res, 404, { error: 'Not found' }, origin);
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || 'Bridge error' }, origin);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[EXCLUSIVE Termux Bridge] Listening on http://${HOST}:${PORT}`);
  console.log(`[EXCLUSIVE Termux Bridge] Workspace root: ${PROJECTS_ROOT}`);
  if (!process.env.EXCLUSIVE_BRIDGE_TOKEN) {
    console.log(`[EXCLUSIVE Termux Bridge] Ephemeral session token: ${BRIDGE_TOKEN}`);
  }
});
