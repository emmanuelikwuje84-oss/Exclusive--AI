import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { config, resolveBaseUrl } from '../config.ts';
import { extractSessionToken, requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { store } from '../store.ts';

export const authRouter = Router();

const pendingGoogleStates = new Map<string, { redirectUri: string; expiresAt: number }>();

function signState(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function setSessionCookie(res: Response, token: string) {
  res.setHeader(
    'Set-Cookie',
    `exclusive_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=86400`
  );
}

authRouter.get('/status', (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(
    req.headers.origin as string | undefined,
    req.headers.host,
    req.protocol
  );
  res.json({
    googleOAuthConfigured: Boolean(config.googleClientId && config.googleClientSecret),
    githubOAuthConfigured: Boolean(config.githubClientId && config.githubClientSecret),
    geminiConfigured: Boolean(config.geminiApiKey),
    imageProviderConfigured: Boolean(config.imageGenApiKey),
    storageMode: store.storageMode,
    callbacks: {
      google: `${baseUrl}/api/auth/google/callback`,
      github: `${baseUrl}/api/github/callback`,
    },
  });
});

authRouter.get('/google/url', (req: Request, res: Response) => {
  if (!config.googleClientId || !config.googleClientSecret) {
    return res.status(400).json({
      error:
        'Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings -> Secrets.',
    });
  }
  const clientOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
  const baseUrl = resolveBaseUrl(clientOrigin, req.headers.host, req.protocol);
  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  const state = signState({ nonce: crypto.randomBytes(16).toString('hex') });
  pendingGoogleStates.set(state, { redirectUri, expiresAt: Date.now() + 10 * 60 * 1000 });

  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });

  res.json({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    redirectUri,
  });
});

async function handleGoogleCallback(req: Request, res: Response) {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  const pending = pendingGoogleStates.get(state);
  pendingGoogleStates.delete(state);

  if (!code || !pending || Date.now() > pending.expiresAt) {
    return res.status(400).send('Invalid or expired Google OAuth state.');
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        redirect_uri: pending.redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      const text = await tokenRes.text();
      return res.status(400).send(`Google token exchange failed: ${text}`);
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return res.status(400).send('Google access token missing.');
    }

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });

    if (!profileRes.ok) {
      return res.status(400).send('Failed to verify Google user profile.');
    }

    const profile = (await profileRes.json()) as {
      email?: string;
      name?: string;
      picture?: string;
    };

    if (!profile.email) {
      return res.status(400).send('Google profile did not include an email address.');
    }

    const user = store.upsertUser({
      email: profile.email,
      displayName: profile.name || profile.email.split('@')[0],
      avatarUrl: profile.picture,
      authMode: 'google',
    });

    const session = store.createSession(user.id);
    store.logAudit(user.id, 'AUTH_GOOGLE_LOGIN', 'session', `Signed in via Google (${user.email})`);
    setSessionCookie(res, session.token);

    const payload = JSON.stringify({
      type: 'EXCLUSIVE_GOOGLE_AUTH_SUCCESS',
      token: session.token,
      user,
      expiresAt: session.expiresAt,
    }).replace(/</g, '\\u003c');

    res.send(`<!DOCTYPE html>
<html>
  <body style="font-family:system-ui,sans-serif;padding:24px;background:#090d16;color:#f8fafc;">
    <p>Signed in to EXCLUSIVE AI with Google. Closing window...</p>
    <script>
      if (window.opener) {
        window.opener.postMessage(${payload}, '*');
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
  </body>
</html>`);
  } catch (err) {
    res.status(500).send(err instanceof Error ? err.message : 'Google authentication error');
  }
}

authRouter.get(['/google/callback', '/google/callback/'], handleGoogleCallback);

authRouter.post('/preview-session', (_req: Request, res: Response) => {
  const user = store.upsertUser({
    email: 'preview@exclusive.local',
    displayName: 'Local Preview User',
    authMode: 'preview-guest',
  });
  const session = store.createSession(user.id);
  store.logAudit(user.id, 'AUTH_PREVIEW_SESSION', 'session', 'Started unconfigured local preview session');
  setSessionCookie(res, session.token);
  res.json({
    token: session.token,
    user,
    expiresAt: session.expiresAt,
    preferences: store.getPreferences(user.id),
  });
});

authRouter.get('/session', (req: Request, res: Response) => {
  const token = extractSessionToken(req);
  if (!token) {
    return res.json({ authenticated: false, user: null });
  }
  const session = store.getSession(token);
  if (!session) {
    return res.json({ authenticated: false, user: null });
  }
  const user = store.getUserById(session.userId);
  if (!user) {
    return res.json({ authenticated: false, user: null });
  }
  res.json({
    authenticated: true,
    user,
    expiresAt: session.expiresAt,
    preferences: store.getPreferences(user.id),
  });
});

authRouter.post('/renew', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const renewed = store.renewSession(req.session!.token);
  if (!renewed) {
    return res.status(401).json({ error: 'Session could not be renewed.' });
  }
  setSessionCookie(res, renewed.token);
  res.json({ expiresAt: renewed.expiresAt });
});

authRouter.post('/logout', (req: Request, res: Response) => {
  const token = extractSessionToken(req);
  if (token) {
    const session = store.getSession(token);
    if (session) {
      store.logAudit(session.userId, 'AUTH_LOGOUT', 'session', 'User logged out');
    }
    store.revokeSession(token);
  }
  res.setHeader(
    'Set-Cookie',
    'exclusive_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
  );
  res.json({ ok: true });
});

authRouter.get('/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(store.getPreferences(req.user!.id));
});

authRouter.patch('/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const { theme, defaultModel, termuxBridgeUrl } = req.body || {};
  const patch: Record<string, string> = {};
  if (theme === 'dark' || theme === 'light') patch.theme = theme;
  if (typeof defaultModel === 'string' && defaultModel.trim()) patch.defaultModel = defaultModel.trim();
  if (typeof termuxBridgeUrl === 'string' && termuxBridgeUrl.trim()) {
    try {
      const parsed = new URL(termuxBridgeUrl.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        patch.termuxBridgeUrl = parsed.origin;
      }
    } catch {
      return res.status(400).json({ error: 'Invalid Termux bridge URL.' });
    }
  }
  res.json(store.updatePreferences(req.user!.id, patch));
});
