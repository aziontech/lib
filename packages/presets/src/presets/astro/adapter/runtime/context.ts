import { AsyncLocalStorage } from 'node:async_hooks';
import type { AzionRuntime } from '../types';

/** Revision of a session the browser holds, or should hold from now on. `null` tells it to forget the revision. */
export interface SessionRevision {
  id: string;
  revision: string | null;
}

/** What the server entry shares with the session driver, the cache provider and the helpers during one request. */
export interface RequestContext {
  runtime: AzionRuntime;
  /** Session revision named by the cookies of the request. */
  incomingRevision?: { id: string; revision: string };
  /** Session revision the response must send to the browser, when the driver read or wrote one. */
  outgoingRevision?: SessionRevision;
  /** Revision each session was read at (and the one before it), by session ID. */
  loadedRevisions: Map<string, { revision: string; previous?: string }>;
}

// The server entry, the session driver and the cache provider are separate entry points of this package.
// The store lives on `globalThis` so that they share it even if a bundler gives each its own copy of this module.
const STORE_KEY = Symbol.for('@aziontech/presets/astro:request-context');
const globalStore = globalThis as unknown as Record<symbol, AsyncLocalStorage<RequestContext> | undefined>;
const store = (globalStore[STORE_KEY] ??= new AsyncLocalStorage<RequestContext>());

export function createRequestContext(runtime: AzionRuntime): RequestContext {
  return { runtime, loadedRevisions: new Map() };
}

/** Runs `callback` with `context` as the context of the request being handled. */
export function runWithRequestContext<T>(context: RequestContext, callback: () => T): T {
  return store.run(context, callback);
}

/** Context of the request being handled. `undefined` outside the server entry, as in `astro dev`. */
export function getRequestContext(): RequestContext | undefined {
  return store.getStore();
}

/**
 * Lets `task` finish after the response is sent. Outside a request there is nothing to keep the function alive,
 * so the caller has to wait for the returned promise instead.
 */
export function runInBackground(task: Promise<unknown>, context = getRequestContext()): Promise<void> {
  const settled = task.then(
    () => undefined,
    () => undefined,
  );
  context?.runtime.ctx?.waitUntil?.(settled);
  return settled;
}
