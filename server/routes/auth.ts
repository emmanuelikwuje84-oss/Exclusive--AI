import crypto from 'node:crypto';
import net from 'node:net';
import { Router, type Request, type Response } from 'express';
import { config, resolveBaseUrl } from '../config.ts';
import {
  extractSessionToken,
  requireAuth,
  requireRegisteredUser,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { store, toPublicUser } from '../store.ts';

export const authRouter = Router();

const pendingGoogleStates = new Map<string, { redirectUri: string; expiresAt: number }>();
const pendingAppleStates = new Map<
  string,
  { redirectUri: string; nonce: string; expiresAt: number }
>();

// Per-IP auth rate limiter for login, register, and reset endpoints
const authRateMap = new Map<string, { count: number; resetAt: number }>();
function checkAuthRateLimit(ip: string, max = 30): boolean {
  const now = Date.now();
  const entry = authRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    authRateMap.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= max;
}

function signState(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function setSessionCookie(res: Response, token: string, maxAgeSeconds = 86400) {
  res.setHeader(
    'Set-Cookie',
    `exclusive_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`
  );
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function buildAppleClientSecret(): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'ES256', kid: config.appleKeyId })
  ).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const claims = Buffer.from(
    JSON.stringify({
      iss: config.appleTeamId,
      iat: now,
      exp: now + 300,
      aud: 'https://appleid.apple.com',
      sub: config.appleClientId,
    })
  ).toString('base64url');
  const signingInput = `${header}.${claims}`;
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: config.applePrivateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${signature.toString('base64url')}`;
}

async function verifyAppleIdToken(
  idToken: string,
  expectedNonce: string
): Promise<{ sub: string; email: string; emailVerified: boolean }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Apple identity token.');
  }
  const [rawHeader, rawPayload, rawSig] = parts;
  const header = JSON.parse(Buffer.from(rawHeader, 'base64url').toString('utf8')) as {
    kid?: string;
    alg?: string;
  };
  const payload = JSON.parse(Buffer.from(rawPayload, 'base64url').toString('utf8')) as {
    iss?: string;
    aud?: string;
    exp?: number;
    nonce?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Apple identity token signing algorithm.');
  }

  const jwksRes = await fetch('https://appleid.apple.com/auth/keys');
  if (!jwksRes.ok) {
    throw new Error('Unable to retrieve Apple public verification keys.');
  }
  const jwks = (await jwksRes.json()) as {
    keys: Array<{ kid: string; kty: string; n: string; e: string }>;
  };
  const matchingKey = jwks.keys.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    throw new Error('No matching Apple verification key found.');
  }

  const pubKey = crypto.createPublicKey({ key: matchingKey, format: 'jwk' });
  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${rawHeader}.${rawPayload}`),
    pubKey,
    Buffer.from(rawSig, 'base64url')
  );
  if (!verified) {
    throw new Error('Apple identity token signature verification failed.');
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.iss !== 'https://appleid.apple.com') {
    throw new Error('Invalid Apple token issuer.');
  }
  if (payload.aud !== config.appleClientId) {
    throw new Error('Invalid Apple token audience.');
  }
  if (!payload.exp || payload.exp < now) {
    throw new Error('Apple identity token has expired.');
  }
  if (payload.nonce && payload.nonce !== expectedNonce) {
    throw new Error('Apple authentication nonce mismatch.');
  }
  if (!payload.sub || !payload.email) {
    throw new Error('Apple identity token is missing email or subject.');
  }

  return {
    sub: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
  };
}

function sendResetEmailViaSmtp(toEmail: string, resetLink: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!config.smtpHost || !config.smtpFrom) {
      resolve(false);
      return;
    }
    const socket = net.createConnection(config.smtpPort, config.smtpHost, () => {
      socket.end(
        `EHLO exclusive.local\r\nMAIL FROM:<${config.smtpFrom}>\r\nRCPT TO:<${toEmail}>\r\nDATA\r\nSubject: EXCLUSIVE AI Password Reset\r\nFrom: ${config.smtpFrom}\r\nTo: ${toEmail}\r\n\r\nReset your EXCLUSIVE AI password here (expires in 15 minutes):\n${resetLink}\r\n.\r\nQUIT\r\n`
      );
      resolve(true);
    });
    socket.setTimeout(3000, () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => resolve(false));
  });
}

authRouter.get('/status', (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(
    req.headers.origin as string | undefined,
    req.headers.host,
    req.protocol
  );
  res.json({
    googleOAuthConfigured: Boolean(config.googleClientId && config.googleClientSecret),
    appleOAuthConfigured: Boolean(
      config.appleClientId && config.appleTeamId && config.appleKeyId && config.applePrivateKey
    ),
    githubOAuthConfigured: Boolean(config.githubClientId && config.githubClientSecret),
    emailResetConfigured: Boolean(config.smtpHost && config.smtpFrom),
    aiConfigured: Boolean(config.geminiApiKey),
    imageProviderConfigured: Boolean(config.imageGenApiKey),
    storageMode: store.storageMode,
    callbacks: {
      google: `${baseUrl}/api/auth/google/callback`,
      apple: `${baseUrl}/api/auth/apple/callback`,
      github: `${baseUrl}/api/github/callback`,
    },
  });
});

// Email + Password Registration
authRouter.post('/register', (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkAuthRateLimit(ip, 25)) {
    return res.status(429).json({ error: 'Too many authentication attempts. Please wait a few minutes.' });
  }

  const { email, password, displayName } = req.body || {};
  if (typeof email !== 'string' || !isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const created = store.registerEmailUser({
    email,
    password,
    displayName: typeof displayName === 'string' && displayName.trim() ? displayName.trim() : email.split('@')[0],
  });

  if (!created.ok) {
    return res.status(409).json({ error: created.message });
  }

  const session = store.createSession(created.user.id);
  store.logAudit(created.user.id, 'AUTH_EMAIL_REGISTER', 'account', `Registered ${created.user.email}`);
  setSessionCookie(res, session.token);

  res.status(201).json({
    token: session.token,
    user: toPublicUser(created.user),
    expiresAt: session.expiresAt,
    preferences: store.getPreferences(created.user.id),
  });
});

// Email + Password Login
authRouter.post('/login', (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkAuthRateLimit(ip, 30)) {
    return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
  }

  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const user = store.authenticateEmailUser(email, password);
  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const session = store.createSession(user.id);
  store.logAudit(user.id, 'AUTH_EMAIL_LOGIN', 'session', `Signed in (${user.email})`);
  setSessionCookie(res, session.token);

  res.json({
    token: session.token,
    user: toPublicUser(user),
    expiresAt: session.expiresAt,
    preferences: store.getPreferences(user.id),
  });
});

// Forgot Password
authRouter.post('/forgot-password', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkAuthRateLimit(ip, 15)) {
    return res.status(429).json({ error: 'Too many reset requests. Please wait a few minutes.' });
  }

  const { email } = req.body || {};
  if (typeof email !== 'string' || !isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const smtpConfigured = Boolean(config.smtpHost && config.smtpFrom);
  if (!smtpConfigured) {
    return res.status(503).json({
      emailDeliveryConfigured: false,
      error:
        'Password reset email delivery is not configured on this server (SMTP_HOST and SMTP_FROM are required). Contact your administrator or sign in with Google or Apple.',
    });
  }

  const result = store.createPasswordResetToken(email);
  if (result) {
    const baseUrl = resolveBaseUrl(
      req.headers.origin as string | undefined,
      req.headers.host,
      req.protocol
    );
    const resetLink = `${baseUrl}/?resetToken=${encodeURIComponent(result.token)}`;
    await sendResetEmailViaSmtp(result.user.email, resetLink);
    store.logAudit(result.user.id, 'AUTH_PASSWORD_RESET_REQUESTED', 'account', 'Issued reset token');
  }

  res.json({
    ok: true,
    emailDeliveryConfigured: true,
    message: 'If an account matches that email, a password reset link has been sent.',
  });
});

authRouter.post('/reset-password', (req: Request, res: Response) => {
  const { token, newPassword } = req.body || {};
  if (typeof token !== 'string' || !token.trim()) {
    return res.status(400).json({ error: 'Reset token is required.' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  const ok = store.consumePasswordResetToken(token, newPassword);
  if (!ok) {
    return res.status(400).json({ error: 'Reset token is invalid or has expired.' });
  }

  res.json({ ok: true, message: 'Your password has been updated. You may now sign in.' });
});

authRouter.post('/change-password', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }
  const result = store.changeUserPassword(
    req.user!.id,
    typeof currentPassword === 'string' ? currentPassword : undefined,
    newPassword
  );
  if (!result.ok) {
    return res.status(400).json({ error: result.message });
  }
  store.logAudit(req.user!.id, 'AUTH_PASSWORD_CHANGED', 'account', 'Updated account password');
  res.json({ ok: true });
});

authRouter.patch('/profile', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const { displayName } = req.body || {};
  if (typeof displayName !== 'string' || !displayName.trim()) {
    return res.status(400).json({ error: 'Display name is required.' });
  }
  const updated = store.updateUserProfile(req.user!.id, { displayName: displayName.trim() });
  if (!updated) return res.status(404).json({ error: 'Account not found.' });
  res.json({ user: toPublicUser(updated) });
});

// Google OAuth / OIDC
authRouter.get('/google/url', (req: Request, res: Response) => {
  if (!config.googleClientId || !config.googleClientSecret) {
    return res.status(400).json({
      error:
        'Google sign-in is not configured yet. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.',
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
    return res.status(400).send('Invalid or expired Google authentication state.');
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
      return res.status(400).send(`Google sign-in failed: ${text}`);
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return res.status(400).send('Google access token missing.');
    }

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });

    if (!profileRes.ok) {
      return res.status(400).send('Failed to verify Google profile.');
    }

    const profile = (await profileRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.email || !profile.sub) {
      return res.status(400).send('Google profile did not return required identity claims.');
    }

    const linked = store.linkOrLoginOAuthUser({
      provider: 'google',
      subject: profile.sub,
      email: profile.email,
      emailVerified: Boolean(profile.email_verified),
      displayName: profile.name || profile.email.split('@')[0],
      avatarUrl: profile.picture,
    });

    if (!linked.ok) {
      return res.status(409).send(linked.message);
    }

    const session = store.createSession(linked.user.id);
    store.logAudit(
      linked.user.id,
      'AUTH_GOOGLE_LOGIN',
      'session',
      `Signed in via Google (${linked.user.email})`
    );
    setSessionCookie(res, session.token);

    const payload = JSON.stringify({
      type: 'EXCLUSIVE_AUTH_SUCCESS',
      token: session.token,
      user: toPublicUser(linked.user),
      expiresAt: session.expiresAt,
    }).replace(/</g, '\\u003c');

    res.send(`<!DOCTYPE html>
<html>
  <body style="font-family:system-ui,sans-serif;padding:24px;background:#080D1B;color:#F5F7FF;">
    <p>Signed in to EXCLUSIVE AI. Closing window...</p>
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

// Apple Sign In OAuth / OIDC
authRouter.get('/apple/url', (req: Request, res: Response) => {
  if (
    !config.appleClientId ||
    !config.appleTeamId ||
    !config.appleKeyId ||
    !config.applePrivateKey
  ) {
    return res.status(400).json({
      error:
        'Sign in with Apple is not configured yet. Configure APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY on the server.',
    });
  }

  const clientOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
  const baseUrl = resolveBaseUrl(clientOrigin, req.headers.host, req.protocol);
  const redirectUri = `${baseUrl}/api/auth/apple/callback`;
  const nonce = crypto.randomBytes(16).toString('hex');
  const state = signState({ nonce });
  pendingAppleStates.set(state, {
    redirectUri,
    nonce,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: config.appleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'form_post',
    scope: 'name email',
    nonce,
    state,
  });

  res.json({
    url: `https://appleid.apple.com/auth/authorize?${params.toString()}`,
    redirectUri,
  });
});

async function handleAppleCallback(req: Request, res: Response) {
  const source = req.method === 'POST' ? req.body || {} : req.query;
  const code = typeof source.code === 'string' ? source.code : '';
  const state = typeof source.state === 'string' ? source.state : '';
  const rawUser = typeof source.user === 'string' ? source.user : '';

  const pending = pendingAppleStates.get(state);
  pendingAppleStates.delete(state);

  if (!code || !pending || Date.now() > pending.expiresAt) {
    return res.status(400).send('Invalid or expired Apple authentication state.');
  }

  try {
    const clientSecret = buildAppleClientSecret();
    const tokenRes = await fetch('https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.appleClientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: pending.redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      const txt = await tokenRes.text();
      return res.status(400).send(`Apple token exchange failed: ${txt}`);
    }

    const tokenJson = (await tokenRes.json()) as { id_token?: string };
    if (!tokenJson.id_token) {
      return res.status(400).send('Apple identity token missing.');
    }

    const claims = await verifyAppleIdToken(tokenJson.id_token, pending.nonce);

    let displayName = claims.email.split('@')[0];
    if (rawUser) {
      try {
        const parsedUser = JSON.parse(rawUser) as {
          name?: { firstName?: string; lastName?: string };
        };
        const fullName = [parsedUser.name?.firstName, parsedUser.name?.lastName]
          .filter(Boolean)
          .join(' ')
          .trim();
        if (fullName) displayName = fullName;
      } catch {
        // ignore optional Apple user name JSON parse failure
      }
    }

    const linked = store.linkOrLoginOAuthUser({
      provider: 'apple',
      subject: claims.sub,
      email: claims.email,
      emailVerified: claims.emailVerified,
      displayName,
    });

    if (!linked.ok) {
      return res.status(409).send(linked.message);
    }

    const session = store.createSession(linked.user.id);
    store.logAudit(
      linked.user.id,
      'AUTH_APPLE_LOGIN',
      'session',
      `Signed in via Apple (${linked.user.email})`
    );
    setSessionCookie(res, session.token);

    const payload = JSON.stringify({
      type: 'EXCLUSIVE_AUTH_SUCCESS',
      token: session.token,
      user: toPublicUser(linked.user),
      expiresAt: session.expiresAt,
    }).replace(/</g, '\\u003c');

    res.send(`<!DOCTYPE html>
<html>
  <body style="font-family:system-ui,sans-serif;padding:24px;background:#080D1B;color:#F5F7FF;">
    <p>Signed in to EXCLUSIVE AI with Apple. Closing window...</p>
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
    res.status(500).send(err instanceof Error ? err.message : 'Apple authentication error');
  }
}

authRouter.post(['/apple/callback', '/apple/callback/'], handleAppleCallback);
authRouter.get(['/apple/callback', '/apple/callback/'], handleAppleCallback);

// True Temporary Guest Mode (no persistent database records)
authRouter.post('/guest', (_req: Request, res: Response) => {
  const { user, session } = store.createGuestSession();
  setSessionCookie(res, session.token, 14400);
  res.json({
    token: session.token,
    user: toPublicUser(user),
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
    user: toPublicUser(user),
    expiresAt: session.expiresAt,
    preferences: store.getPreferences(user.id),
  });
});

authRouter.post('/renew', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const ttl = req.user?.isGuest ? 1000 * 60 * 60 * 4 : 1000 * 60 * 60 * 24;
  const renewed = store.renewSession(req.session!.token, ttl);
  if (!renewed) {
    return res.status(401).json({ error: 'Session could not be renewed.' });
  }
  setSessionCookie(res, renewed.token, Math.floor(ttl / 1000));
  res.json({ expiresAt: renewed.expiresAt });
});

authRouter.post('/logout', (req: Request, res: Response) => {
  const token = extractSessionToken(req);
  if (token) {
    const session = store.getSession(token);
    if (session && !session.isGuest) {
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
  const { theme, defaultModel, termuxBridgeUrl, saveHistory, responseStyle } = req.body || {};
  const patch: Partial<{
    theme: 'dark' | 'light';
    defaultModel: string;
    termuxBridgeUrl: string;
    saveHistory: boolean;
    responseStyle: 'balanced' | 'fast';
  }> = {};

  if (theme === 'dark' || theme === 'light') patch.theme = theme;
  if (responseStyle === 'balanced' || responseStyle === 'fast') {
    patch.responseStyle = responseStyle;
    patch.defaultModel = responseStyle === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
  }
  if (typeof defaultModel === 'string' && defaultModel.trim()) {
    patch.defaultModel = defaultModel.trim();
  }
  if (typeof saveHistory === 'boolean' && !req.user!.isGuest) {
    patch.saveHistory = saveHistory;
  }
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
