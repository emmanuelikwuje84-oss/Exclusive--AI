import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { normalizeModel, sanitizeCustomerError } from '../server/ai/provider.ts';
import { aiRouter } from '../server/routes/ai.ts';
import {
  attachmentsRouter,
  MAX_IMAGE_BYTES,
  validateAttachmentBuffer,
} from '../server/routes/attachments.ts';
import { authRouter } from '../server/routes/auth.ts';
import { projectsRouter } from '../server/routes/projects.ts';
import { store } from '../server/store.ts';
import { detectMonacoLanguage } from '../src/lib/termuxClient.ts';

let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use('/api/auth', authRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/attachments', attachmentsRouter);
  app.use('/api/projects', projectsRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await fs.rm(path.resolve(process.cwd(), '.exclusive_uploads'), {
    recursive: true,
    force: true,
  });
});

describe('EXCLUSIVE AI Core Authentication, Guest Privacy, Uploads & Platform Invariants', () => {
  it('registers email accounts, rejects duplicates, authenticates passwords, and validates password resets', async () => {
    const email = 'creator-auth@example.com';
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'StrongPassword#2026',
        displayName: 'Creator User',
      }),
    });
    expect(regRes.status).toBe(201);
    const regData = (await regRes.json()) as { token: string; user: { email: string; authMode: string } };
    expect(regData.user.email).toBe(email);
    expect(regData.user.authMode).toBe('email');
    expect(regData.token.length).toBeGreaterThan(20);

    // Duplicate registration rejected
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'AnotherPassword123',
        displayName: 'Duplicate',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Wrong password rejected
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'WrongPassword!' }),
    });
    expect(badLogin.status).toBe(401);

    // Correct password succeeds
    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'StrongPassword#2026' }),
    });
    expect(goodLogin.status).toBe(200);

    // Single-use password reset token flow
    const issued = store.createPasswordResetToken(email);
    expect(issued).not.toBeNull();
    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: issued!.token,
        newPassword: 'UpdatedPassword#999',
      }),
    });
    expect(resetRes.status).toBe(200);

    // Reusing token fails
    const reuseRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: issued!.token,
        newPassword: 'AnotherPassword#888',
      }),
    });
    expect(reuseRes.status).toBe(400);

    // New password authenticates and logout revokes session
    const relogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'UpdatedPassword#999' }),
    });
    expect(relogin.status).toBe(200);
    const { token: newToken } = (await relogin.json()) as { token: string };

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newToken}` },
    });
    expect(logoutRes.status).toBe(200);
    expect(store.getSession(newToken)).toBeNull();
  });

  it('prevents unverified OAuth account takeover while allowing verified OAuth account linking', () => {
    store.registerEmailUser({
      email: 'linking@example.com',
      password: 'Password1234',
      displayName: 'Link User',
    });

    const unverified = store.linkOrLoginOAuthUser({
      provider: 'apple',
      subject: 'apple-sub-1',
      email: 'linking@example.com',
      emailVerified: false,
      displayName: 'Attacker',
    });
    expect(unverified.ok).toBe(false);

    const verified = store.linkOrLoginOAuthUser({
      provider: 'google',
      subject: 'google-sub-1',
      email: 'linking@example.com',
      emailVerified: true,
      displayName: 'Link User',
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.user.authMethods).toContain('email');
      expect(verified.user.authMethods).toContain('google');
    }
  });

  it('reports honest unconfigured status for external OAuth and SMTP reset delivery', async () => {
    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as {
      googleOAuthConfigured: boolean;
      appleOAuthConfigured: boolean;
      emailResetConfigured: boolean;
    };
    expect(typeof status.googleOAuthConfigured).toBe('boolean');
    expect(typeof status.appleOAuthConfigured).toBe('boolean');

    if (!status.emailResetConfigured) {
      const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@example.com' }),
      });
      const forgotData = (await forgotRes.json()) as { emailDeliveryConfigured: boolean };
      expect(forgotData.emailDeliveryConfigured).toBe(false);
    }

    if (!status.appleOAuthConfigured) {
      const appleRes = await fetch(`${baseUrl}/api/auth/apple/url`);
      expect(appleRes.status).toBe(400);
    }
  });

  it('enforces guest non-persistence and explicit opt-in transfer only', async () => {
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, { method: 'POST' });
    expect(guestRes.status).toBe(200);
    const guestData = (await guestRes.json()) as { token: string; user: { id: string; isGuest: boolean } };
    expect(guestData.user.isGuest).toBe(true);

    // Guests cannot access persistent conversations or projects
    const convList = await fetch(`${baseUrl}/api/ai/conversations`, {
      headers: { Authorization: `Bearer ${guestData.token}` },
    });
    expect(convList.status).toBe(403);

    const projList = await fetch(`${baseUrl}/api/projects`, {
      headers: { Authorization: `Bearer ${guestData.token}` },
    });
    expect(projList.status).toBe(403);

    // Guest uploads stay ephemeral and disappear upon guest logout
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const upRes = await fetch(`${baseUrl}/api/attachments/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${guestData.token}`,
        'X-File-Name': 'guest-shot.png',
        'X-File-Mime': 'image/png',
        'Content-Type': 'image/png',
      },
      body: pngBytes,
    });
    expect(upRes.status).toBe(201);
    const upJson = (await upRes.json()) as { attachment: { id: string } };
    expect(await store.getAttachment(guestData.user.id, upJson.attachment.id)).not.toBeNull();

    // Logout purges guest user and ephemeral attachments
    await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${guestData.token}` },
    });
    expect(await store.getAttachment(guestData.user.id, upJson.attachment.id)).toBeNull();

    // Registered user must explicitly call import-guest to persist guest messages
    const regUser = store.upsertUser({
      email: 'optin-owner@example.com',
      displayName: 'Opt In Owner',
      authMode: 'google',
    });
    const regSess = store.createSession(regUser.id);
    expect(store.listConversations(regUser.id).length).toBe(0);

    const importRes = await fetch(`${baseUrl}/api/ai/conversations/import-guest`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${regSess.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Saved Guest Chat',
        messages: [
          { role: 'user', content: 'Hello from guest session' },
          { role: 'assistant', content: 'Hello! Happy to help.' },
        ],
      }),
    });
    expect(importRes.status).toBe(201);
    expect(store.listConversations(regUser.id).length).toBe(1);
  });

  it('isolates conversations and attachments per owner, deduplicates requests, and cleans up deletions', async () => {
    const alice = store.upsertUser({
      email: 'alice@example.com',
      displayName: 'Alice',
      authMode: 'google',
    });
    const bob = store.upsertUser({
      email: 'bob@example.com',
      displayName: 'Bob',
      authMode: 'google',
    });

    const aliceConv = store.createConversation(alice.id, 'Alice Private Research');
    expect(store.getConversation(alice.id, aliceConv.id)).not.toBeNull();
    expect(store.getConversation(bob.id, aliceConv.id)).toBeNull();

    // Request deduplication via clientRequestId
    store.appendMessage(alice.id, aliceConv.id, {
      role: 'assistant',
      content: 'First prompt',
      provider: 'exclusive-engine',
      clientRequestId: 'req-123',
    });
    const dup = store.findMessageByClientRequestId(alice.id, aliceConv.id, 'req-123');
    expect(dup?.content).toBe('First prompt');

    // Attachment saved under Alice cannot be read by Bob
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const savedAtt = await store.saveAttachment({
      userId: alice.id,
      isGuest: false,
      name: 'diagram.png',
      mimeType: 'image/png',
      kind: 'image',
      buffer: pngBytes,
    });
    store.appendMessage(alice.id, aliceConv.id, {
      role: 'user',
      content: 'See diagram',
      provider: 'user',
      attachments: [
        {
          id: savedAtt.id,
          name: savedAtt.name,
          mimeType: savedAtt.mimeType,
          kind: savedAtt.kind,
          size: savedAtt.size,
        },
      ],
    });

    const aliceSess = store.createSession(alice.id);
    const bobSess = store.createSession(bob.id);

    const bobReadAtt = await fetch(`${baseUrl}/api/attachments/${savedAtt.id}/content`, {
      headers: { Authorization: `Bearer ${bobSess.token}` },
    });
    expect(bobReadAtt.status).toBe(404);

    const aliceReadAtt = await fetch(`${baseUrl}/api/attachments/${savedAtt.id}/content`, {
      headers: { Authorization: `Bearer ${aliceSess.token}` },
    });
    expect(aliceReadAtt.status).toBe(200);

    // Deleting Alice's conversation cascades and deletes her stored attachment
    await store.deleteConversation(alice.id, aliceConv.id);
    expect(store.getConversation(alice.id, aliceConv.id)).toBeNull();
    expect(await store.getAttachment(alice.id, savedAtt.id)).toBeNull();

    const aliceProj = store.createProject(alice.id, { name: 'secret-repo' });
    expect(store.getProject(alice.id, aliceProj.id)).not.toBeNull();
    expect(store.getProject(bob.id, aliceProj.id)).toBeNull();
  });

  it('validates file magic signatures, video MP4/WebM headers, HTTP Range requests, and blocks spoofed executables', async () => {
    const validPng = validateAttachmentBuffer({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    expect(validPng.ok).toBe(true);

    const validMp4 = validateAttachmentBuffer({
      name: 'demo.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]),
    });
    expect(validMp4.ok).toBe(true);
    if (validMp4.ok) expect(validMp4.kind).toBe('video');

    const validWebm = validateAttachmentBuffer({
      name: 'clip.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]),
    });
    expect(validWebm.ok).toBe(true);

    // Spoofed Windows PE executable disguised as PNG must fail signature check
    const fakePng = validateAttachmentBuffer({
      name: 'malware.png',
      mimeType: 'image/png',
      buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
    });
    expect(fakePng.ok).toBe(false);

    // Oversized image fails
    const hugeImage = validateAttachmentBuffer({
      name: 'huge.png',
      mimeType: 'image/png',
      buffer: Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.alloc(MAX_IMAGE_BYTES + 10),
      ]),
    });
    expect(hugeImage.ok).toBe(false);

    // HTTP Range streaming check for MP4 video
    const user = store.upsertUser({
      email: 'video-owner@example.com',
      displayName: 'Video User',
      authMode: 'email',
    });
    const sess = store.createSession(user.id);
    const mp4Buf = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    const vidAtt = await store.saveAttachment({
      userId: user.id,
      isGuest: false,
      name: 'sample.mp4',
      mimeType: 'video/mp4',
      kind: 'video',
      buffer: mp4Buf,
    });
    const rangeRes = await fetch(`${baseUrl}/api/attachments/${vidAtt.id}/content`, {
      headers: {
        Authorization: `Bearer ${sess.token}`,
        Range: 'bytes=0-3',
      },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('content-range')).toBe(`bytes 0-3/${mp4Buf.byteLength}`);
  });

  it('blocks path traversal on project saves and maps multi-language Studio extensions', () => {
    const user = store.upsertUser({
      email: 'paths@example.com',
      displayName: 'Path User',
      authMode: 'google',
    });
    const proj = store.createProject(user.id, { name: 'safe-proj' });
    expect(store.saveProjectFile(user.id, proj.id, '../etc/passwd', 'bad')).toBeNull();
    expect(store.saveProjectFile(user.id, proj.id, 'main.py', 'print(1)')).not.toBeNull();

    expect(detectMonacoLanguage('main.py')).toBe('python');
    expect(detectMonacoLanguage('Main.kt')).toBe('kotlin');
    expect(detectMonacoLanguage('lib.rs')).toBe('rust');
    expect(detectMonacoLanguage('main.go')).toBe('go');
    expect(detectMonacoLanguage('App.tsx')).toBe('typescript');
    expect(detectMonacoLanguage('schema.sql')).toBe('sql');
    expect(detectMonacoLanguage('Dockerfile')).toBe('dockerfile');
  });

  it('strips all underlying provider names and model slugs from customer-facing errors', () => {
    expect(normalizeModel('gemini-4-hydrogen')).toBe('gemini-4-hydrogen');
    expect(normalizeModel('gemini-3.1-flash-lite')).toBe('gemini-3.1-flash-lite');
    expect(normalizeModel('gemini-1.5-pro')).toBe('gemini-4-hydrogen');

    const sanitized = sanitizeCustomerError(
      new Error('Google GenAI gemini-4-hydrogen failed with GEMINI_API_KEY error')
    );
    expect(sanitized.toLowerCase()).not.toContain('gemini');
    expect(sanitized.toLowerCase()).not.toContain('google');
    expect(sanitized).toContain('EXCLUSIVE AI');
  });
});
