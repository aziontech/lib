import { createRequestContext, runWithRequestContext, type RequestContext } from '../src/runtime/context';
import type { ObjectStore } from '../src/runtime/object-store';

/** Runs `handler` as one request and waits for what it left for after the response. */
export async function asRequest<T>(
  handler: () => Promise<T>,
  incomingRevision?: RequestContext['incomingRevision'],
): Promise<{ result: T; context: RequestContext }> {
  const background: Promise<unknown>[] = [];
  const context = createRequestContext({
    env: {},
    ctx: { waitUntil: (promise) => void background.push(promise) },
    metadata: {},
  });
  context.incomingRevision = incomingRevision;
  const result = await runWithRequestContext(context, handler);
  await Promise.all(background);
  return { result, context };
}

/**
 * A store that behaves like the production bucket: once a key is read, readers keep getting that answer,
 * even after the key is overwritten or deleted. A key that was never read is always current.
 */
export function createStaleReadStore(
  objects = new Map<string, string>(),
): ObjectStore & { objects: Map<string, string> } {
  const readCache = new Map<string, string>();
  return {
    objects,
    async get(key) {
      const cached = readCache.get(key);
      if (cached !== undefined) return cached;
      const value = objects.get(key);
      if (value !== undefined) readCache.set(key, value);
      return value;
    },
    async put(key, value) {
      objects.set(key, value);
    },
    async delete(key) {
      objects.delete(key);
    },
    async list() {
      return [...objects.keys()];
    },
  };
}
