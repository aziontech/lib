import type { SessionDriver } from 'astro';
import { getRequestContext, runInBackground } from './runtime/context';
import { createMemoryObjectStore, getBoundObjectStore, LruMap, type ObjectStore } from './runtime/object-store';
import { trimLeadingSlashes } from './runtime/path';
import {
  createRevision,
  DEFAULT_SESSION_MAX_AGE,
  DEFAULT_SESSION_PREFIX,
  HEAD_NAME,
  headKey,
  isExpiredRevision,
  isRevision,
  parseSessionKey,
  revisionKey,
} from './runtime/session-revision';

export interface SessionDriverOptions {
  /** Folder of the bucket that holds the sessions. Default: `astro-sessions`. */
  prefix?: string;
  /**
   * Seconds a session is kept after its last write. After that the driver ignores it and the cleanup deletes it.
   * Default: `session.ttl` of the Astro config, or 30 days.
   */
  maxAge?: number;
}

/** One revision of a session, as stored. */
interface SessionRecord {
  v: 1;
  /** The session, serialized by Astro. */
  data: string;
  /** Revision this one replaced. It is kept until the next write, for requests that started before this one. */
  prev?: string;
}

/** Revisions an isolate keeps in memory, so that a read right after a write does not go back to the bucket. */
const KNOWN_REVISIONS = 500;
/**
 * How long an isolate trusts a revision it has in memory. A revision never changes, but it can be deleted by
 * another isolate (`session.destroy()`), and nothing tells this one. The limit is the time the bucket itself
 * keeps serving a deleted object, so memory does not make a destroyed session live any longer.
 */
const KNOWN_REVISION_TTL_MS = 30_000;

// `astro dev` runs in Node, with no bucket: sessions live in the memory of the dev server
let devStore: ObjectStore | undefined;

/** Whether this is the Astro dev server. In a build, Vite replaces `process.env.NODE_ENV` with "production". */
function isDevServer(): boolean {
  try {
    return process.env.NODE_ENV === 'development';
  } catch {
    return false;
  }
}

function resolveStore(): ObjectStore {
  const bound = getBoundObjectStore();
  if (bound) return bound;
  if (!isDevServer()) {
    throw new Error(
      '@aziontech/presets/astro/session found no Object Storage bucket bound to the function. ' +
        "Bind the bucket of the project in azion.config (functions[].bindings.storage) with workloadsAccess: 'read_write'.",
    );
  }
  return (devStore ??= createMemoryObjectStore());
}

function parseRecord(raw: string | undefined): SessionRecord | undefined {
  if (!raw) return undefined;
  try {
    const record = JSON.parse(raw) as SessionRecord;
    return typeof record?.data === 'string' ? record : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Session driver over an object store.
 *
 * The bucket serves a stale object for about 30 s after an overwrite, so a session is never overwritten:
 * every write goes to a new key, `<prefix>/<session>/<revision>`. The browser learns the revision from a second
 * cookie, set by the server entry, and sends it back with the session cookie. A request therefore reads exactly
 * what the previous response of that browser wrote, in any isolate.
 *
 * `<prefix>/<session>/head` points to the last revision. It is overwritten, so it can be stale, and is used
 * only when the request has no revision cookie (a session opened with `session.load()`, or a lost cookie).
 */
export function createSessionDriver(options: SessionDriverOptions, getStore: () => ObjectStore): SessionDriver {
  const prefix = options.prefix || DEFAULT_SESSION_PREFIX;
  const maxAge = options.maxAge && options.maxAge > 0 ? options.maxAge : DEFAULT_SESSION_MAX_AGE;
  const known = new LruMap<{ record: SessionRecord; at: number }>(KNOWN_REVISIONS);

  async function readRevision(id: string, revision: string): Promise<SessionRecord | undefined> {
    if (isExpiredRevision(revision)) return undefined;
    const key = revisionKey(prefix, id, revision);
    const cached = known.get(key);
    if (cached && Date.now() - cached.at < KNOWN_REVISION_TTL_MS) return cached.record;

    const record = parseRecord(await getStore().get(key));
    if (record) known.set(key, { record, at: Date.now() });
    else known.delete(key);
    return record;
  }

  async function readHead(id: string): Promise<string | undefined> {
    const raw = await getStore().get(headKey(prefix, id));
    if (!raw) return undefined;
    try {
      const revision = (JSON.parse(raw) as { revision?: unknown }).revision;
      return isRevision(revision) ? revision : undefined;
    } catch {
      return undefined;
    }
  }

  /** The current revision of a session and its record, from the revision cookie or, failing that, from the head. */
  async function load(id: string, announce = true): Promise<{ revision: string; record: SessionRecord } | undefined> {
    const context = getRequestContext();
    const fromCookie = context?.incomingRevision?.id === id ? context.incomingRevision.revision : undefined;

    if (fromCookie) {
      const record = await readRevision(id, fromCookie);
      if (record) return { revision: fromCookie, record };
    }

    const head = await readHead(id);
    if (!head || head === fromCookie) return undefined;
    const record = await readRevision(id, head);
    if (!record) return undefined;

    // The browser has no cookie for this revision yet
    if (context && announce) context.outgoingRevision = { id, revision: head };
    return { revision: head, record };
  }

  return {
    async getItem(id) {
      const loaded = await load(id);
      if (!loaded) return null;
      getRequestContext()?.loadedRevisions.set(id, { revision: loaded.revision, previous: loaded.record.prev });
      return loaded.record.data;
    },

    async setItem(id, value) {
      const context = getRequestContext();
      const store = getStore();
      const replaced = context?.loadedRevisions.get(id);

      const revision = createRevision(maxAge);
      const record: SessionRecord = {
        v: 1,
        data: typeof value === 'string' ? value : JSON.stringify(value),
        ...(replaced ? { prev: replaced.revision } : {}),
      };
      const key = revisionKey(prefix, id, revision);

      // The response waits for this write: the next request of the browser may reach any isolate
      await store.put(key, JSON.stringify(record));
      known.set(key, { record, at: Date.now() });

      if (context) {
        context.loadedRevisions.set(id, { revision, previous: replaced?.revision });
        context.outgoingRevision = { id, revision };
      }

      const housekeeping = Promise.all([
        store.put(headKey(prefix, id), JSON.stringify({ revision })),
        // Two revisions back: no request that is still running can depend on it
        replaced?.previous ? store.delete(revisionKey(prefix, id, replaced.previous)) : undefined,
      ]);
      const settled = runInBackground(housekeeping, context);
      if (!context) await settled;
    },

    removeItem(id) {
      const context = getRequestContext();
      const store = getStore();

      const removal = (async () => {
        const revisions = new Set<string>();
        const loaded = context?.loadedRevisions.get(id);
        if (loaded) {
          revisions.add(loaded.revision);
          if (loaded.previous) revisions.add(loaded.previous);
        } else {
          // `session.destroy()` does not read the session first. The revision before the current one must go too:
          // it would otherwise stay readable by whoever kept the older cookie.
          const current = await load(id, false).catch(() => undefined);
          if (current) {
            revisions.add(current.revision);
            if (current.record.prev) revisions.add(current.record.prev);
          }
        }

        await Promise.all([
          store.delete(headKey(prefix, id)),
          ...[...revisions].map((revision) => {
            const key = revisionKey(prefix, id, revision);
            known.delete(key);
            return store.delete(key);
          }),
        ]);
      })();

      if (context) {
        context.loadedRevisions.delete(id);
        // A revision written in this request for another session (`session.regenerate()`) stays
        if (!context.outgoingRevision || context.outgoingRevision.id === id) {
          context.outgoingRevision = { id, revision: null };
        }
        // Astro does not wait for the removal when it regenerates a session
        context.runtime.ctx?.waitUntil?.(removal.catch(() => undefined));
      }
      return removal;
    },
  };
}

/** Session driver for Astro, loaded from the `session.driver` entrypoint `@aziontech/presets/astro/session`. */
export default function azionSessionDriver(config?: SessionDriverOptions): SessionDriver {
  let store: ObjectStore | undefined;
  return createSessionDriver(config ?? {}, () => (store ??= resolveStore()));
}

export interface SessionCleanupOptions {
  /** The `prefix` given to the driver, when it is not the default. */
  prefix?: string;
  /** Deletes at most this many objects per call. Default: 500. */
  limit?: number;
}

export interface SessionCleanupResult {
  /** Session objects found in the bucket. */
  scanned: number;
  /** Objects deleted by this call. */
  deleted: number;
  /** Expired objects left for the next call, because of `limit`. */
  remaining: number;
}

/**
 * Deletes the expired sessions of the bucket. Nothing calls it for you: run it from an endpoint that a scheduler
 * requests, protected by a secret. It lists the whole bucket, so call it a few times a day, not on every request.
 */
export async function cleanupExpiredSessions(
  options: SessionCleanupOptions = {},
  store: ObjectStore = resolveStore(),
): Promise<SessionCleanupResult> {
  const prefix = options.prefix || DEFAULT_SESSION_PREFIX;
  const limit = options.limit && options.limit > 0 ? options.limit : 500;
  const now = Date.now();

  const sessions = new Map<string, { head?: string; live: number; expired: string[] }>();
  let scanned = 0;
  for (const key of await store.list()) {
    const parsed = parseSessionKey(prefix, key);
    if (!parsed) continue;
    scanned += 1;

    let session = sessions.get(parsed.session);
    if (!session) sessions.set(parsed.session, (session = { live: 0, expired: [] }));

    if (parsed.name === HEAD_NAME) session.head = key;
    else if (isExpiredRevision(parsed.name, now)) session.expired.push(key);
    else session.live += 1;
  }

  const expired: string[] = [];
  for (const session of sessions.values()) {
    expired.push(...session.expired);
    // A head with no live revision points to nothing
    if (session.head && session.live === 0) expired.push(session.head);
  }

  const batch = expired.slice(0, limit);
  await Promise.all(batch.map((key) => store.delete(trimLeadingSlashes(key))));
  return { scanned, deleted: batch.length, remaining: expired.length - batch.length };
}
