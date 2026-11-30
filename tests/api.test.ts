import { describe, expect, it } from 'vitest';
import { normalizeModel } from '../server/ai/provider.ts';
import { store } from '../server/store.ts';
import { detectMonacoLanguage } from '../src/lib/termuxClient.ts';

describe('EXCLUSIVE AI Core Security & Platform Invariants', () => {
  it('isolates conversations and projects per authenticated user', () => {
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

    const aliceProj = store.createProject(alice.id, { name: 'secret-repo' });
    expect(store.getProject(alice.id, aliceProj.id)).not.toBeNull();
    expect(store.getProject(bob.id, aliceProj.id)).toBeNull();
  });

  it('supports session creation, renewal, expiration, and revocation', () => {
    const user = store.upsertUser({
      email: 'session@example.com',
      displayName: 'Session User',
      authMode: 'google',
    });
    const session = store.createSession(user.id, 60_000);
    expect(store.getSession(session.token)).not.toBeNull();

    const renewed = store.renewSession(session.token, 120_000);
    expect(renewed).not.toBeNull();
    expect(renewed!.expiresAt).toBeGreaterThan(session.expiresAt);

    store.revokeSession(session.token);
    expect(store.getSession(session.token)).toBeNull();

    const expired = store.createSession(user.id, -10);
    expect(store.getSession(expired.token)).toBeNull();
  });

  it('blocks path traversal on project file saves', () => {
    const user = store.upsertUser({
      email: 'paths@example.com',
      displayName: 'Path User',
      authMode: 'google',
    });
    const proj = store.createProject(user.id, { name: 'safe-proj' });
    expect(store.saveProjectFile(user.id, proj.id, '../etc/passwd', 'bad')).toBeNull();
    expect(store.saveProjectFile(user.id, proj.id, 'main.py', 'print(1)')).not.toBeNull();
  });

  it('maps multi-language file extensions accurately for Developer Studio', () => {
    expect(detectMonacoLanguage('main.py')).toBe('python');
    expect(detectMonacoLanguage('Main.kt')).toBe('kotlin');
    expect(detectMonacoLanguage('lib.rs')).toBe('rust');
    expect(detectMonacoLanguage('main.go')).toBe('go');
    expect(detectMonacoLanguage('App.tsx')).toBe('typescript');
    expect(detectMonacoLanguage('schema.sql')).toBe('sql');
    expect(detectMonacoLanguage('Dockerfile')).toBe('dockerfile');
  });

  it('enforces valid non-deprecated Gemini model aliases', () => {
    expect(normalizeModel('gemini-4-hydrogen')).toBe('gemini-4-hydrogen');
    expect(normalizeModel('gemini-3.1-flash-lite')).toBe('gemini-3.1-flash-lite');
    expect(normalizeModel('gemini-1.5-pro')).toBe('gemini-4-hydrogen');
  });
});
