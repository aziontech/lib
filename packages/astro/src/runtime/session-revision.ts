import type { SessionRevision } from './context';

/** Folder of the bucket that holds the sessions. It is outside the deploy prefix, so sessions survive a deploy. */
export const DEFAULT_SESSION_PREFIX = 'astro-sessions';
/** Seconds a session is kept after its last write when neither the driver nor `session.ttl` says otherwise: 30 days. */
export const DEFAULT_SESSION_MAX_AGE = 60 * 60 * 24 * 30;
/** Name of the object that points to the last revision of a session. */
export const HEAD_NAME = 'head';
/** The revision cookie is named after the session cookie, plus this. */
export const REVISION_COOKIE_SUFFIX = '-rev';
const DEFAULT_SESSION_COOKIE = 'astro-session';

const SAFE_ID = /^[\w-]{1,128}$/;
const REVISION = /^([0-9a-z]{1,11})-[0-9a-f]{32}$/;

/**
 * A new revision name: `<expiry>-<random>`. The expiry (seconds since the epoch, in base 36) is in the name
 * so that the cleanup can tell an expired object from its key, without reading it.
 */
export function createRevision(maxAgeSeconds: number, now = Date.now()): string {
  const expires = Math.ceil(now / 1000) + Math.max(1, Math.floor(maxAgeSeconds));
  return `${expires.toString(36)}-${crypto.randomUUID().replaceAll('-', '')}`;
}

export function isRevision(value: unknown): value is string {
  return typeof value === 'string' && REVISION.test(value);
}

/** When a revision expires, in milliseconds since the epoch. `undefined` when the name is not a revision. */
export function revisionExpiresAt(revision: string): number | undefined {
  const match = REVISION.exec(revision);
  return match ? Number.parseInt(match[1], 36) * 1000 : undefined;
}

export function isExpiredRevision(revision: string, now = Date.now()): boolean {
  const expiresAt = revisionExpiresAt(revision);
  return expiresAt === undefined || expiresAt <= now;
}

/**
 * Session ID as a key segment. Astro generates UUIDs, which are used as they are.
 * An ID given to `session.load()` can be any string, so anything else is encoded.
 */
export function encodeSessionId(id: string): string {
  if (SAFE_ID.test(id)) return id;
  const bytes = new TextEncoder().encode(id);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `~${btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
}

const trimSlashes = (value: string) => value.replace(/^\/+|\/+$/g, '');

export function revisionKey(prefix: string, id: string, revision: string): string {
  return `${trimSlashes(prefix)}/${encodeSessionId(id)}/${revision}`;
}

export function headKey(prefix: string, id: string): string {
  return `${trimSlashes(prefix)}/${encodeSessionId(id)}/${HEAD_NAME}`;
}

/** Splits a key of the bucket into the session folder and the object name. `undefined` for keys of anything else. */
export function parseSessionKey(prefix: string, key: string): { session: string; name: string } | undefined {
  const base = `${trimSlashes(prefix)}/`;
  const normalized = key.replace(/^\/+/, '');
  if (!normalized.startsWith(base)) return undefined;
  const parts = normalized.slice(base.length).split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
  return { session: parts[0], name: parts[1] };
}

/** Cookies of a `Cookie` request header, by name. */
export function parseCookieHeader(header: string | null | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const pair of (header ?? '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator === -1) continue;
    const name = pair.slice(0, separator).trim();
    if (name && !cookies.has(name)) cookies.set(name, pair.slice(separator + 1).trim());
  }
  return cookies;
}

/** The `session.cookie` option of the Astro config, as the build manifest carries it. */
export type SessionCookieConfig =
  | string
  | {
      name?: string;
      domain?: string;
      path?: string;
      maxAge?: number;
      sameSite?: 'lax' | 'strict' | 'none' | boolean;
      secure?: boolean;
    }
  | undefined;

export function getSessionCookieName(config: SessionCookieConfig): string {
  if (typeof config === 'string') return config || DEFAULT_SESSION_COOKIE;
  return config?.name || DEFAULT_SESSION_COOKIE;
}

/** The session revision named by the cookies of a request, when it belongs to the session of the session cookie. */
export function readRevisionCookie(
  cookieHeader: string | null | undefined,
  config: SessionCookieConfig,
): { id: string; revision: string } | undefined {
  const sessionCookie = getSessionCookieName(config);
  const cookies = parseCookieHeader(cookieHeader);
  const id = cookies.get(sessionCookie);
  const value = cookies.get(`${sessionCookie}${REVISION_COOKIE_SUFFIX}`);
  if (!id || !value) return undefined;

  const separator = value.lastIndexOf('.');
  if (separator === -1) return undefined;
  const revision = value.slice(separator + 1);
  // A revision of another session (the ID changed, or the cookie was copied) is of no use
  if (value.slice(0, separator) !== encodeSessionId(id) || !isRevision(revision)) return undefined;
  return { id, revision };
}

/**
 * `Set-Cookie` value that gives the browser the revision of its session, or removes it.
 * The cookie has the attributes of the session cookie, so both live and die together.
 */
export function serializeRevisionCookie(config: SessionCookieConfig, { id, revision }: SessionRevision): string {
  const options = typeof config === 'object' && config !== null ? config : {};
  const name = `${getSessionCookieName(config)}${REVISION_COOKIE_SUFFIX}`;
  const parts = [
    `${name}=${revision === null ? '' : `${encodeSessionId(id)}.${revision}`}`,
    `Path=${options.path ?? '/'}`,
  ];

  if (options.domain) parts.push(`Domain=${options.domain}`);
  if (revision === null) {
    parts.push('Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  } else if (typeof options.maxAge === 'number') {
    parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  }
  parts.push('HttpOnly');
  // Same default as Astro's session cookie in a built server
  if (options.secure ?? true) parts.push('Secure');

  const sameSite = options.sameSite ?? 'lax';
  if (sameSite === true) parts.push('SameSite=Strict');
  else if (sameSite) parts.push(`SameSite=${sameSite[0].toUpperCase()}${sameSite.slice(1)}`);

  return parts.join('; ');
}
