import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.ts';
import { authRouter } from './routes/auth.ts';
import { aiRouter } from './routes/ai.ts';
import { githubRouter } from './routes/github.ts';
import { projectsRouter } from './routes/projects.ts';
import { store } from './store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const app = express();
app.set('trust proxy', 1);

app.use(express.json({ limit: '6mb' }));

// Simple per-IP rate limiter for API protection
const rateHits = new Map<string, { count: number; resetAt: number }>();
app.use('/api', (req, res, next) => {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = rateHits.get(key);
  if (!entry || now > entry.resetAt) {
    rateHits.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  entry.count += 1;
  if (entry.count > 120) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
  }
  next();
});

app.get('/api/health', async (_req, res) => {
  const pgOk = await store.pingPostgres();
  res.json({
    status: 'ok',
    service: 'exclusive-ai',
    storageMode: store.storageMode,
    postgresConnected: pgOk,
  });
});

app.use('/api/auth', authRouter);
app.use('/api/ai', aiRouter);
app.use('/api/github', githubRouter);
app.use('/api/projects', projectsRouter);

if (!config.isProduction) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distDir = path.join(rootDir, 'dist');
  app.use(express.static(distDir));
  app.use((_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(config.port, '0.0.0.0', () => {
  console.log(`[EXCLUSIVE AI] Listening on http://0.0.0.0:${config.port}`);
});
