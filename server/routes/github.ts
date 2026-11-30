import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { config, resolveBaseUrl } from '../config.ts';
import { requireRegisteredUser, type AuthenticatedRequest } from '../middleware/auth.ts';
import { store } from '../store.ts';

export const githubRouter = Router();

const pendingGitHubStates = new Map<
  string,
  { userId: string; redirectUri: string; expiresAt: number }
>();

githubRouter.get('/status', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const conn = store.getGitHubConnection(req.user!.id);
  res.json({
    oauthConfigured: Boolean(config.githubClientId && config.githubClientSecret),
    connected: Boolean(conn),
    username: conn?.username || null,
    avatarUrl: conn?.avatarUrl || null,
    scope: conn?.scope || null,
    connectedAt: conn?.connectedAt || null,
  });
});

githubRouter.get('/auth/url', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  if (!config.githubClientId || !config.githubClientSecret) {
    return res.status(400).json({
      error:
        'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings -> Secrets.',
    });
  }
  const clientOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
  const baseUrl = resolveBaseUrl(clientOrigin, req.headers.host, req.protocol);
  const redirectUri = `${baseUrl}/api/github/callback`;
  const state = crypto.randomBytes(24).toString('hex');

  pendingGitHubStates.set(state, {
    userId: req.user!.id,
    redirectUri,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: config.githubClientId,
    redirect_uri: redirectUri,
    scope: 'repo read:user',
    state,
  });

  res.json({
    url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    redirectUri,
  });
});

async function handleGitHubCallback(req: Request, res: Response) {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  const pending = pendingGitHubStates.get(state);
  pendingGitHubStates.delete(state);

  if (!code || !pending || Date.now() > pending.expiresAt) {
    return res.status(400).send('Invalid or expired GitHub OAuth state.');
  }

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: config.githubClientId,
        client_secret: config.githubClientSecret,
        code,
        redirect_uri: pending.redirectUri,
      }),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      scope?: string;
      error_description?: string;
    };

    if (!tokenJson.access_token) {
      return res
        .status(400)
        .send(tokenJson.error_description || 'GitHub token exchange failed.');
    }

    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'EXCLUSIVE-AI',
      },
    });

    if (!userRes.ok) {
      return res.status(400).send('Failed to fetch GitHub user profile.');
    }

    const ghUser = (await userRes.json()) as { login: string; avatar_url?: string };
    store.setGitHubConnection({
      userId: pending.userId,
      username: ghUser.login,
      avatarUrl: ghUser.avatar_url,
      accessToken: tokenJson.access_token,
      scope: tokenJson.scope || 'repo',
      connectedAt: new Date().toISOString(),
    });
    store.logAudit(
      pending.userId,
      'GITHUB_CONNECTED',
      ghUser.login,
      'Authorized separate GitHub repository access'
    );

    res.send(`<!DOCTYPE html>
<html>
  <body style="font-family:system-ui,sans-serif;padding:24px;background:#090d16;color:#f8fafc;">
    <p>GitHub connected for @${ghUser.login.replace(/</g, '&lt;')}. Closing window...</p>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'EXCLUSIVE_GITHUB_AUTH_SUCCESS' }, '*');
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
  </body>
</html>`);
  } catch (err) {
    res.status(500).send(err instanceof Error ? err.message : 'GitHub callback error');
  }
}

githubRouter.get(['/callback', '/callback/'], handleGitHubCallback);

githubRouter.post('/disconnect', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  store.removeGitHubConnection(req.user!.id);
  store.logAudit(req.user!.id, 'GITHUB_DISCONNECTED', 'github', 'Revoked local GitHub session link');
  res.json({ ok: true });
});

githubRouter.get('/repos', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const conn = store.getGitHubConnection(req.user!.id);
  if (!conn) {
    return res.status(401).json({ error: 'GitHub is not connected for this account.' });
  }

  const ghRes = await fetch(
    'https://api.github.com/user/repos?sort=updated&per_page=30&affiliation=owner,collaborator',
    {
      headers: {
        Authorization: `Bearer ${conn.accessToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'EXCLUSIVE-AI',
      },
    }
  );
  if (!ghRes.ok) {
    return res.status(502).json({ error: 'Failed to list GitHub repositories.' });
  }
  const repos = await ghRes.json();
  res.json({ repos });
});

githubRouter.get('/repos/:owner/:repo/branches', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const conn = store.getGitHubConnection(req.user!.id);
  if (!conn) return res.status(401).json({ error: 'GitHub not connected.' });
  const { owner, repo } = req.params;
  const ghRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(String(owner))}/${encodeURIComponent(String(repo))}/branches`,
    {
      headers: {
        Authorization: `Bearer ${conn.accessToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'EXCLUSIVE-AI',
      },
    }
  );
  if (!ghRes.ok) return res.status(502).json({ error: 'Failed to fetch branches.' });
  res.json({ branches: await ghRes.json() });
});

githubRouter.get('/repos/:owner/:repo/commits', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const conn = store.getGitHubConnection(req.user!.id);
  if (!conn) return res.status(401).json({ error: 'GitHub not connected.' });
  const { owner, repo } = req.params;
  const ghRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(String(owner))}/${encodeURIComponent(String(repo))}/commits?per_page=15`,
    {
      headers: {
        Authorization: `Bearer ${conn.accessToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'EXCLUSIVE-AI',
      },
    }
  );
  if (!ghRes.ok) return res.status(502).json({ error: 'Failed to fetch commits.' });
  res.json({ commits: await ghRes.json() });
});
