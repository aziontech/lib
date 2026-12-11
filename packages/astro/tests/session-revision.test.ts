import { describe, expect, it } from '@jest/globals';
import {
  createRevision,
  encodeSessionId,
  headKey,
  isExpiredRevision,
  isRevision,
  parseCookieHeader,
  parseSessionKey,
  readRevisionCookie,
  revisionExpiresAt,
  revisionKey,
  serializeRevisionCookie,
} from '../src/runtime/session-revision';

const ID = '0b7c1a52-3f0e-4c57-9d53-0a4f3a1e2b6c';
const NOW = Date.UTC(2026, 11, 11);

describe('revisions', () => {
  it('carry their expiry in the name', () => {
    const revision = createRevision(3600, NOW);
    expect(isRevision(revision)).toBe(true);
    expect(revisionExpiresAt(revision)).toBe(NOW + 3600_000);
    expect(isExpiredRevision(revision, NOW + 3599_000)).toBe(false);
    expect(isExpiredRevision(revision, NOW + 3600_000)).toBe(true);
  });

  it('are unique', () => {
    expect(createRevision(60, NOW)).not.toBe(createRevision(60, NOW));
  });

  it('reject anything that is not a revision name', () => {
    expect(isRevision('head')).toBe(false);
    expect(isRevision('../../etc')).toBe(false);
    expect(isRevision(undefined)).toBe(false);
    expect(isExpiredRevision('head', NOW)).toBe(true);
  });
});

describe('session keys', () => {
  it('put each revision and the head in the folder of the session', () => {
    expect(revisionKey('astro-sessions', ID, 'abc')).toBe(`astro-sessions/${ID}/abc`);
    expect(headKey('/astro-sessions/', ID)).toBe(`astro-sessions/${ID}/head`);
  });

  it('encode an ID that is not safe as a key segment', () => {
    const encoded = encodeSessionId('user/42.x');
    expect(encoded).toMatch(/^~[\w-]+$/);
    expect(encodeSessionId(ID)).toBe(ID);
    expect(revisionKey('s', '../other', 'abc')).not.toContain('..');
  });

  it('are parsed back, and keys of anything else are ignored', () => {
    expect(parseSessionKey('astro-sessions', `astro-sessions/${ID}/head`)).toEqual({ session: ID, name: 'head' });
    expect(parseSessionKey('astro-sessions', `/astro-sessions/${ID}/abc`)).toEqual({ session: ID, name: 'abc' });
    expect(parseSessionKey('astro-sessions', '20261211/index.html')).toBeUndefined();
    expect(parseSessionKey('astro-sessions', 'astro-sessions/loose-file')).toBeUndefined();
  });
});

describe('revision cookie', () => {
  const revision = createRevision(3600, NOW);

  it('parses a Cookie header', () => {
    expect(parseCookieHeader('a=1; b=two=2;  c = 3 ')).toEqual(
      new Map([
        ['a', '1'],
        ['b', 'two=2'],
        ['c', '3'],
      ]),
    );
    expect(parseCookieHeader(null).size).toBe(0);
  });

  it('is named after the session cookie and has its attributes', () => {
    expect(serializeRevisionCookie(undefined, { id: ID, revision })).toBe(
      `astro-session-rev=${ID}.${revision}; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    expect(
      serializeRevisionCookie(
        { name: 'sid', path: '/app', domain: 'example.com', maxAge: 600, sameSite: 'strict', secure: false },
        { id: ID, revision },
      ),
    ).toBe(`sid-rev=${ID}.${revision}; Path=/app; Domain=example.com; Max-Age=600; HttpOnly; SameSite=Strict`);
    expect(serializeRevisionCookie('sid', { id: ID, revision })).toContain(`sid-rev=${ID}.`);
  });

  it('is removed when the session is', () => {
    expect(serializeRevisionCookie(undefined, { id: ID, revision: null })).toBe(
      'astro-session-rev=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax',
    );
  });

  it('is read back from the request', () => {
    const header = `theme=dark; astro-session=${ID}; astro-session-rev=${ID}.${revision}`;
    expect(readRevisionCookie(header, undefined)).toEqual({ id: ID, revision });
    expect(readRevisionCookie(`sid=${ID}; sid-rev=${ID}.${revision}`, { name: 'sid' })).toEqual({ id: ID, revision });
  });

  it('is ignored when it belongs to another session or is malformed', () => {
    const other = '11111111-2222-4333-8444-555555555555';
    expect(
      readRevisionCookie(`astro-session=${other}; astro-session-rev=${ID}.${revision}`, undefined),
    ).toBeUndefined();
    expect(readRevisionCookie(`astro-session=${ID}; astro-session-rev=${ID}.../../x`, undefined)).toBeUndefined();
    expect(readRevisionCookie(`astro-session=${ID}; astro-session-rev=garbage`, undefined)).toBeUndefined();
    expect(readRevisionCookie(`astro-session-rev=${ID}.${revision}`, undefined)).toBeUndefined();
    expect(readRevisionCookie(null, undefined)).toBeUndefined();
  });
});
