/** A cached response, as kept in every tier of the cache. */
export interface CacheEntry {
  status: number;
  headers: [string, string][];
  body: Uint8Array;
  /** When the response was rendered, in milliseconds since the epoch. */
  storedAt: number;
  /** Seconds the entry is fresh. */
  maxAge: number;
  /** Seconds after `maxAge` in which the entry is served while a new one is rendered. */
  swr: number;
  tags: string[];
  /** Pathname of the request, for `invalidate({ path })`. */
  path: string;
  /** Request headers the response varies on, lowercased, and their values in the request that produced it. */
  vary?: string[];
  varyValues?: Record<string, string>;
}

export interface CacheQueryOptions {
  /** Sort the query parameters, so that their order does not change the cache key. Default: `true`. */
  sort?: boolean;
  /** Only these parameters are part of the cache key. Cannot be used with `exclude`. */
  include?: string[];
  /** Parameters left out of the cache key. `*` matches any text. Default: common tracking parameters. */
  exclude?: string[];
}

/** Tracking parameters that do not change a page. The same list as Astro's memory cache provider. */
export const DEFAULT_EXCLUDED_PARAMS = [
  'utm_*',
  'fbclid',
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'msclkid',
  'twclid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  '_ga',
  '_gl',
  '_hsenc',
  '_hsmi',
  '_ke',
  'oly_anon_id',
  'oly_enc_id',
  'rb_clickid',
  's_cid',
  'vero_id',
  'wickedid',
  'yclid',
  '__s',
  'ref',
];

export interface NormalizedQueryOptions {
  sort: boolean;
  include: Set<string> | null;
  exclude: RegExp | null;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function normalizeQueryOptions(query: CacheQueryOptions | undefined): NormalizedQueryOptions {
  if (query?.include && query?.exclude) {
    throw new Error('The cache options `query.include` and `query.exclude` cannot be used together.');
  }
  const include = query?.include ? new Set(query.include) : null;
  const patterns = include ? [] : (query?.exclude ?? DEFAULT_EXCLUDED_PARAMS);
  const exclude = patterns.length
    ? new RegExp(`^(?:${patterns.map((pattern) => pattern.split('*').map(escapeRegExp).join('.*')).join('|')})$`, 'i')
    : null;
  return { sort: query?.sort !== false, include, exclude };
}

/** Cache key of a URL: origin, pathname and the query parameters that count. */
export function getCacheKey(url: URL, query: NormalizedQueryOptions): string {
  const params = new URLSearchParams(url.searchParams);
  for (const name of [...params.keys()]) {
    if (query.include ? !query.include.has(name) : query.exclude?.test(name)) params.delete(name);
  }
  if (query.sort) params.sort();
  const search = params.toString();
  return `${url.origin}${url.pathname}${search ? `?${search}` : ''}`;
}

/** `max-age` and `stale-while-revalidate` of a `CDN-Cache-Control` header, in seconds. */
export function parseCacheDirectives(header: string | null): { maxAge: number; swr: number } {
  let maxAge = 0;
  let swr = 0;
  for (const part of (header ?? '').split(',')) {
    const directive = part.trim().toLowerCase();
    if (directive.startsWith('max-age=')) maxAge = Number.parseInt(directive.slice(8), 10) || 0;
    else if (directive.startsWith('stale-while-revalidate=')) swr = Number.parseInt(directive.slice(23), 10) || 0;
  }
  return { maxAge, swr };
}

export function parseCacheTags(header: string | null): string[] {
  return (header ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/** `Cookie` or `*` when the response varies on something a shared cache cannot key on. */
export function getUncacheableVary(headers: Headers): string | undefined {
  for (const name of (headers.get('vary') ?? '').split(',')) {
    const normalized = name.trim().toLowerCase();
    if (normalized === 'cookie') return 'Cookie';
    if (normalized === '*') return '*';
  }
  return undefined;
}

/** Request headers named by `Vary`, lowercased. */
export function parseVary(headers: Headers): string[] | undefined {
  const names = (headers.get('vary') ?? '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name && name !== 'set-cookie' && name !== '*');
  return names.length ? names : undefined;
}

export function getVaryValues(request: Request, vary: string[]): Record<string, string> {
  return Object.fromEntries(vary.map((name) => [name, request.headers.get(name) ?? '']));
}

/** Whether an entry answers a request, given the headers its response varied on. */
export function matchesVary(request: Request, entry: CacheEntry): boolean {
  if (!entry.vary || !entry.varyValues) return true;
  return entry.vary.every((name) => (request.headers.get(name) ?? '') === entry.varyValues?.[name]);
}

export type Freshness = 'fresh' | 'stale' | 'expired';

export function getFreshness(entry: CacheEntry, now = Date.now()): Freshness {
  const age = (now - entry.storedAt) / 1000;
  if (age <= entry.maxAge) return 'fresh';
  return age <= entry.maxAge + entry.swr ? 'stale' : 'expired';
}

/**
 * Margin between an invalidation and the entries it reaches. Clocks of different edge nodes are not in step,
 * and the clock of a function moves in steps of one second, so an entry stored "just after" an invalidation
 * is treated as stored before it.
 */
export const INVALIDATION_MARGIN_MS = 1000;

/** Whether an entry was stored before the last invalidation of its path or of one of its tags. */
export function isInvalidated(entry: CacheEntry, invalidatedAt: number): boolean {
  return invalidatedAt > 0 && entry.storedAt < invalidatedAt + INVALIDATION_MARGIN_MS;
}

const NULL_BODY_STATUSES = [101, 204, 205, 304];

export function entryToResponse(entry: CacheEntry, state: 'HIT' | 'STALE'): Response {
  const headers = new Headers(entry.headers);
  headers.set('X-Astro-Cache', state);
  // A copy: the entry stays in memory and is served again
  const body = NULL_BODY_STATUSES.includes(entry.status) ? null : entry.body.slice();
  return new Response(body, { status: entry.status, headers });
}

/** Reads a response into an entry. It consumes the body, so pass a clone when the response is still needed. */
export async function responseToEntry(
  response: Response,
  request: Request,
  meta: Pick<CacheEntry, 'maxAge' | 'swr' | 'tags' | 'path'>,
  now = Date.now(),
): Promise<CacheEntry> {
  const body = new Uint8Array(await response.arrayBuffer());
  const headers: [string, string][] = [];
  response.headers.forEach((value, name) => {
    if (name.toLowerCase() !== 'set-cookie') headers.push([name, value]);
  });
  const vary = parseVary(response.headers);
  return {
    status: response.status,
    headers,
    body,
    storedAt: now,
    ...meta,
    ...(vary ? { vary, varyValues: getVaryValues(request, vary) } : {}),
  };
}

const CHUNK = 0x8000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** An entry as text, for the tiers that store text (Object Storage and the Cache API). */
export function encodeEntry(entry: CacheEntry): string {
  return JSON.stringify({ v: 1, ...entry, body: toBase64(entry.body) });
}

export function decodeEntry(text: string | undefined): CacheEntry | undefined {
  if (!text) return undefined;
  try {
    const { v, body, ...rest } = JSON.parse(text) as { v: number; body: string } & Omit<CacheEntry, 'body'>;
    if (v !== 1 || typeof body !== 'string' || typeof rest.storedAt !== 'number') return undefined;
    return { ...rest, body: fromBase64(body) };
  } catch {
    return undefined;
  }
}

/** Hex SHA-256 of a text: cache keys hold URLs and header values, which are not safe as object keys. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
