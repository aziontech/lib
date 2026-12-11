import type { CacheProvider } from 'astro';
import {
  decodeEntry,
  encodeEntry,
  entryToResponse,
  getCacheKey,
  getFreshness,
  getUncacheableVary,
  isInvalidated,
  matchesVary,
  normalizeQueryOptions,
  parseCacheDirectives,
  parseCacheTags,
  responseToEntry,
  sha256,
  type CacheEntry,
  type CacheQueryOptions,
} from './runtime/cache-entry';
import { getRequestContext } from './runtime/context';
import { getBoundObjectStore, getDeployId, LruMap, type ObjectStore } from './runtime/object-store';
import { trimLeadingSlashes, trimSlashes } from './runtime/path';

export type { CacheQueryOptions } from './runtime/cache-entry';

export interface CacheProviderOptions {
  /** Entries each isolate keeps in memory. Default: 500. */
  max?: number;
  /** Which query parameters are part of the cache key. */
  query?: CacheQueryOptions;
  /** Share entries between isolates and edge nodes through Object Storage. Default: `true`. */
  storage?: boolean;
  /** Keep entries in the Cache API of the edge node, where the runtime has one. Default: `true`. */
  cacheApi?: boolean;
  /** Responses with a body larger than this, in bytes, stay out of Object Storage. Default: 1 MiB. */
  maxStoredSize?: number;
  /**
   * Seconds an isolate trusts what it knows about invalidations before it asks Object Storage again.
   * An invalidation made in another isolate takes this long to be seen, plus the read delay of the bucket. Default: 10.
   */
  invalidationTtl?: number;
  /** Folder of the bucket that holds the entries. Default: `astro-cache`. */
  prefix?: string;
}

/** What the provider takes from the runtime. Tests give their own. */
export interface CacheProviderEnvironment {
  store?: ObjectStore;
  caches?: CacheStorage;
  deployId: string;
}

type Logger = { warn(message: string): void };
type Background = (task: Promise<unknown>) => void;

interface Tier {
  name: string;
  get(hash: string): Promise<CacheEntry | undefined>;
  set(hash: string, entry: CacheEntry): Promise<void>;
}

const DEFAULT_PREFIX = 'astro-cache';
const DEFAULT_MAX_STORED_SIZE = 1024 * 1024;
const ASTRO_COOKIES = Symbol.for('astro.cookies');
/** Statuses Astro replaces with the error page when the body is empty. Such a response is not the final one. */
const REROUTABLE_STATUSES = [404, 500];

/** Whether the response sets a cookie, as a header or through `Astro.cookies` (added to the response later). */
function setsCookie(response: Response): boolean {
  if (response.headers.has('set-cookie')) return true;
  const cookies = Reflect.get(response, ASTRO_COOKIES) as { headers?: () => Iterator<string> } | undefined;
  return cookies?.headers ? !cookies.headers().next().done : false;
}

const pathnameOf = (path: string) => path.split(/[?#]/)[0];

const UNCACHED_URLS = 2000;
/** How long a URL that came back without a cache policy is kept out of the shared tiers: 5 minutes. */
const UNCACHED_TTL_MS = 5 * 60 * 1000;
/** Routes Astro adds itself. Their URLs carry per-render data, so a shared lookup would never hit. */
const INTERNAL_ROUTES = /\/_(?:server-islands|actions)\//;

/**
 * Route cache for `Astro.cache` and `routeRules`, in three tiers:
 * the memory of the isolate, the Cache API of the edge node and Object Storage.
 *
 * Object Storage is what makes an entry rendered by one isolate reach the others. Writes to it are slow, so they
 * run after the response is sent. Entries and invalidations are stored under the prefix of the deploy,
 * so a deploy starts with an empty cache.
 */
export function createCacheProvider(
  options: CacheProviderOptions = {},
  getEnvironment: () => CacheProviderEnvironment,
): CacheProvider {
  const query = normalizeQueryOptions(options.query);
  const prefix = trimSlashes(options.prefix || DEFAULT_PREFIX);
  const maxStoredSize = options.maxStoredSize ?? DEFAULT_MAX_STORED_SIZE;
  const invalidationTtlMs = (options.invalidationTtl ?? 10) * 1000;

  const memory = new LruMap<CacheEntry>(options.max ?? 500);
  /** Last invalidation of each path and tag this isolate knows of (0: none), and when it last asked. */
  const invalidations = new Map<string, { at: number; checkedAt: number }>();
  const revalidating = new Set<string>();
  /**
   * URLs whose last response asked for no caching, and when. Most routes of a site are like that, and looking
   * each of them up in the Cache API and in Object Storage before every render would slow them all down.
   * For a while, such a URL is looked up in memory only.
   */
  const uncached = new LruMap<number>(UNCACHED_URLS);
  const warned = new Set<string>();

  let environment: CacheProviderEnvironment | undefined;
  let tiers: Tier[] | undefined;

  const env = () => (environment ??= getEnvironment());
  const store = () => (options.storage === false ? undefined : env().store);
  const folder = () => `${prefix}/${env().deployId}`;

  function getTiers(): Tier[] {
    if (tiers) return tiers;
    tiers = [
      {
        name: 'memory',
        get: async (hash) => memory.get(hash),
        set: async (hash, entry) => memory.set(hash, entry),
      },
    ];

    const cacheStorage = options.cacheApi === false ? undefined : env().caches;
    if (cacheStorage) {
      const cacheName = `${prefix}-${env().deployId}`;
      const requestFor = (hash: string) => new Request(`https://astro-cache.internal/${env().deployId}/${hash}`);
      tiers.push({
        name: 'Cache API',
        async get(hash) {
          const hit = await (await cacheStorage.open(cacheName)).match(requestFor(hash));
          return hit ? decodeEntry(await hit.text()) : undefined;
        },
        async set(hash, entry) {
          const response = new Response(encodeEntry(entry), { headers: { 'content-type': 'application/json' } });
          await (await cacheStorage.open(cacheName)).put(requestFor(hash), response);
        },
      });
    }

    const objectStore = store();
    if (objectStore) {
      tiers.push({
        name: 'Object Storage',
        get: async (hash) => decodeEntry(await objectStore.get(`${folder()}/entries/${hash}.json`)),
        async set(hash, entry) {
          if (entry.body.byteLength > maxStoredSize) return;
          await objectStore.put(`${folder()}/entries/${hash}.json`, encodeEntry(entry));
        },
      });
    }
    return tiers;
  }

  function warnOnce(logger: Logger | undefined, key: string, message: string) {
    if (warned.has(key)) return;
    warned.add(key);
    (logger ?? console).warn(message);
  }

  /** Writes an entry to the tiers before `limit` (all of them by default). Only the memory write is immediate. */
  function save(hash: string, entry: CacheEntry, background: Background, logger?: Logger, limit = Infinity) {
    getTiers().forEach((tier, index) => {
      if (index >= limit) return;
      if (index === 0) {
        memory.set(hash, entry);
        return;
      }
      background(
        tier.set(hash, entry).catch((error) => {
          warnOnce(logger, `set:${tier.name}`, `The route cache could not write to ${tier.name}: ${String(error)}`);
        }),
      );
    });
  }

  const invalidationNames = (entry: Pick<CacheEntry, 'path' | 'tags'>) => [
    `path:${entry.path}`,
    ...entry.tags.map((tag) => `tag:${tag}`),
  ];

  const invalidationKey = async (name: string) => `${folder()}/invalidations/${await sha256(name)}.json`;

  async function refreshInvalidation(name: string): Promise<number> {
    const objectStore = store();
    let at = invalidations.get(name)?.at ?? 0;
    if (objectStore) {
      try {
        const raw = await objectStore.get(await invalidationKey(name));
        const stored = raw ? Number((JSON.parse(raw) as { at?: unknown }).at) || 0 : 0;
        // The bucket can answer with an older object for a while: never go back in time
        at = Math.max(at, stored);
      } catch {
        // Keep what this isolate already knows
      }
    }
    invalidations.set(name, { at, checkedAt: Date.now() });
    return at;
  }

  /** When the path or a tag of an entry was last invalidated, as far as this isolate can tell. */
  async function lastInvalidation(entry: CacheEntry, background: Background): Promise<number> {
    const times = await Promise.all(
      invalidationNames(entry).map((name) => {
        const known = invalidations.get(name);
        if (!known) return refreshInvalidation(name);
        if (Date.now() - known.checkedAt > invalidationTtlMs) {
          // Answer with what is known and ask again without holding the request
          known.checkedAt = Date.now();
          background(refreshInvalidation(name));
        }
        return known.at;
      }),
    );
    return Math.max(0, ...times);
  }

  /** The best entry the tiers have for a request: a fresh one from any tier, or else a stale one. */
  async function lookup(
    hash: string,
    request: Request,
    background: Background,
    memoryOnly = false,
  ): Promise<{ entry: CacheEntry; state: 'fresh' | 'stale' } | undefined> {
    let stale: CacheEntry | undefined;
    const all = memoryOnly ? getTiers().slice(0, 1) : getTiers();

    for (let index = 0; index < all.length; index += 1) {
      let entry: CacheEntry | undefined;
      try {
        entry = await all[index].get(hash);
      } catch {
        continue;
      }
      if (!entry || !matchesVary(request, entry)) continue;

      const freshness = getFreshness(entry);
      if (freshness === 'expired') continue;
      if (isInvalidated(entry, await lastInvalidation(entry, background))) continue;

      if (freshness === 'fresh') {
        // Bring it closer for the next request
        if (index > 0) save(hash, entry, background, undefined, index);
        return { entry, state: 'fresh' };
      }
      stale ??= entry;
    }
    return stale ? { entry: stale, state: 'stale' } : undefined;
  }

  /** What the response says about caching itself, or `undefined` when it must not be cached. */
  function getCachePolicy(response: Response, url: URL, logger?: Logger) {
    const { maxAge, swr } = parseCacheDirectives(response.headers.get('CDN-Cache-Control'));
    if (maxAge <= 0) return undefined;
    if (response.body === null && REROUTABLE_STATUSES.includes(response.status)) return undefined;

    const target = `${url.pathname}${url.search}`;
    if (setsCookie(response)) {
      logger?.warn(`Skipping cache for ${target} because the response sets a cookie.`);
      return undefined;
    }
    const vary = getUncacheableVary(response.headers);
    if (vary) {
      logger?.warn(`Skipping cache for ${target} because the response has Vary: ${vary}.`);
      return undefined;
    }
    return { maxAge, swr, tags: parseCacheTags(response.headers.get('Cache-Tag')), path: url.pathname };
  }

  return {
    name: 'azion',

    async onRequest(context, next) {
      const { request, url, logger } = context;
      if (request.method !== 'GET') return next();

      const background: Background = (task) => {
        const settled = task.catch(() => undefined);
        if (context.waitUntil) context.waitUntil(settled);
        else getRequestContext()?.runtime.ctx?.waitUntil?.(settled);
      };

      const hash = await sha256(getCacheKey(url, query));
      const internal = INTERNAL_ROUTES.test(url.pathname);
      const memoryOnly = internal || Date.now() - (uncached.get(hash) ?? -Infinity) < UNCACHED_TTL_MS;
      const cached = await lookup(hash, request, background, memoryOnly);

      if (cached?.state === 'fresh') return entryToResponse(cached.entry, 'HIT');

      if (cached && !revalidating.has(hash)) {
        revalidating.add(hash);
        background(
          (async () => {
            try {
              const fresh = await next();
              const policy = getCachePolicy(fresh, url, logger);
              if (policy) save(hash, await responseToEntry(fresh, request, policy), background, logger);
            } catch (error) {
              logger.warn(`Background revalidation failed for ${url.pathname}${url.search}: ${String(error)}`);
            } finally {
              revalidating.delete(hash);
            }
          })(),
        );
      }
      if (cached) return entryToResponse(cached.entry, 'STALE');

      const response = await next();
      const policy = getCachePolicy(response, url, logger);
      if (!policy) {
        uncached.set(hash, Date.now());
        return response;
      }
      uncached.delete(hash);

      // The copy is read after the response is on its way, so a streamed page still streams
      const copy = response.clone();
      response.headers.set('X-Astro-Cache', 'MISS');
      background(
        responseToEntry(copy, request, policy).then((entry) =>
          save(hash, entry, background, logger, internal ? 1 : Infinity),
        ),
      );
      return response;
    },

    async invalidate({ path, tags }) {
      const names = [
        ...(path ? [`path:${pathnameOf(path)}`] : []),
        ...(tags === undefined ? [] : Array.isArray(tags) ? tags : [tags]).map((tag) => `tag:${tag}`),
      ];
      const at = Date.now();
      const objectStore = store();

      await Promise.all(
        names.map(async (name) => {
          invalidations.set(name, { at, checkedAt: at });
          // Each path and tag has its own object: nothing is read and written back, so nothing is lost
          if (objectStore) await objectStore.put(await invalidationKey(name), JSON.stringify({ at }));
        }),
      );
    },
  };
}

const runtimeEnvironment = (): CacheProviderEnvironment => ({
  store: getBoundObjectStore(),
  caches: (globalThis as { caches?: CacheStorage }).caches,
  deployId: getDeployId(),
});

/** Cache provider for Astro, loaded from the `cache.provider` entrypoint `@aziontech/presets/astro/cache`. */
export default function azionCacheProvider(config?: CacheProviderOptions): CacheProvider {
  return createCacheProvider(config, runtimeEnvironment);
}

export interface CacheCleanupOptions {
  /** The `prefix` given to the provider, when it is not the default. */
  prefix?: string;
  /** Deletes at most this many objects per call. Default: 500. */
  limit?: number;
}

export interface CacheCleanupResult {
  /** Cache objects found in the bucket, of any deploy. */
  scanned: number;
  /** Objects deleted by this call. */
  deleted: number;
  /** Objects of earlier deploys left for the next call, because of `limit`. */
  remaining: number;
}

/**
 * Deletes from the bucket the cache entries and invalidations of earlier deploys. A deploy starts with an empty
 * cache, and what the previous ones stored is never read again, but nothing else removes it.
 * Like the session cleanup, it lists the whole bucket: run it from a scheduled request, not on every request.
 */
export async function cleanupOldCacheEntries(
  options: CacheCleanupOptions = {},
  environment: Pick<CacheProviderEnvironment, 'store' | 'deployId'> = runtimeEnvironment(),
): Promise<CacheCleanupResult> {
  const { store, deployId } = environment;
  if (!store) return { scanned: 0, deleted: 0, remaining: 0 };

  const base = `${trimSlashes(options.prefix || DEFAULT_PREFIX)}/`;
  const limit = options.limit && options.limit > 0 ? options.limit : 500;

  const keys = (await store.list()).map(trimLeadingSlashes).filter((key) => key.startsWith(base));
  const old = keys.filter((key) => !key.startsWith(`${base}${deployId}/`));
  const batch = old.slice(0, limit);
  await Promise.all(batch.map((key) => store.delete(key)));
  return { scanned: keys.length, deleted: batch.length, remaining: old.length - batch.length };
}
