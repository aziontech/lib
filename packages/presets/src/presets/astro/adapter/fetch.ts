import { getRequestContext } from './runtime/context';
import type { AzionRuntime } from './types';

/** What `getRuntime()` gives outside a request handled on Azion: `astro dev`, the build and tests. */
function localRuntime<Env>(): AzionRuntime<Env> {
  return {
    env: (globalThis.process?.env ?? {}) as Env,
    ctx: { waitUntil() {} },
    metadata: {},
  };
}

/**
 * The Azion runtime of the request being handled: `env`, `ctx` and `metadata`.
 *
 * It is the same object as `Astro.locals.azion`, for code that has no `locals` at hand: a custom `src/fetch.ts`
 * before it builds a `FetchState`, or a module called from many places.
 *
 * ```ts
 * // src/fetch.ts
 * import { astro, FetchState } from 'astro/fetch';
 * import { getRuntime } from '@aziontech/presets/astro/fetch';
 *
 * export default {
 *   async fetch(request: Request) {
 *     const { metadata } = getRuntime();
 *     if (metadata.geoip_country_code === 'XX') return new Response('Not available', { status: 451 });
 *     return astro(new FetchState(request));
 *   },
 * };
 * ```
 */
export function getRuntime<Env = Record<string, unknown>>(): AzionRuntime<Env> {
  return (getRequestContext()?.runtime as AzionRuntime<Env> | undefined) ?? localRuntime<Env>();
}

/** Keeps the function alive until `promise` settles, without delaying the response. */
export function waitUntil(promise: Promise<unknown>): void {
  getRuntime().ctx.waitUntil(promise);
}
