import { createApp } from 'astro/app/entrypoint';
import { setGetEnv } from 'astro/env/setup';
import { cacheControlFor, decodePathname, isHashedAsset, removeBase, resolveAssetPath } from './runtime/assets';
import { createRequestContext, runWithRequestContext } from './runtime/context';
import { getClientAddress, getRequestMetadata } from './runtime/request';
import { readRevisionCookie, serializeRevisionCookie, type SessionCookieConfig } from './runtime/session-revision';
import type { AzionExecutionContext, AzionLocals } from './types';

const app = createApp();

/**
 * Reads a file of the client build from the Object Storage bucket bound to the function.
 * The runtime maps `file://` URLs to that bucket.
 */
async function fetchFromStorage(storagePath: string): Promise<Response> {
  try {
    return await fetch(new URL(storagePath, 'file://'));
  } catch {
    // `azion dev` throws for a missing file, where production answers 404
    return new Response(null, { status: 404 });
  }
}

/** Serves a public file, a hashed asset or a prerendered page, or nothing when the path is none of them. */
async function serveAsset(request: Request, pathname: string): Promise<Response | null> {
  const { assets, base, assetsDir } = app.manifest;

  const decoded = decodePathname(pathname);
  // The manifest is written before the build optimizes images, so it does not list them.
  // Everything in the folder of hashed assets is a build file, listed or not.
  const assetPath =
    resolveAssetPath(decoded, assets) ?? (isHashedAsset(removeBase(decoded, base), assetsDir) ? decoded : null);
  if (!assetPath) return null;

  const storagePath = removeBase(assetPath, base);
  const stored = await fetchFromStorage(storagePath);
  if (!stored.ok) return null;

  // Storage answers with the content type only: the cache policy is set here.
  const headers = new Headers(stored.headers);
  headers.set('cache-control', cacheControlFor(storagePath, assetsDir));
  return new Response(request.method === 'HEAD' ? null : stored.body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: Record<string, unknown>, ctx: AzionExecutionContext): Promise<Response> {
    // `astro:env` secrets are read from the environment of the function
    setGetEnv((key) => {
      const value = env?.[key] ?? globalThis.process?.env?.[key];
      return typeof value === 'string' ? value : undefined;
    });

    if (request.method === 'GET' || request.method === 'HEAD') {
      const asset = await serveAsset(request, new URL(request.url).pathname);
      if (asset) return asset;
    }

    const locals: AzionLocals = { azion: { env, ctx, metadata: getRequestMetadata(request) } };

    // Shared with the session driver, the cache provider and `getRuntime()` for the length of the request
    const context = createRequestContext(locals.azion);
    const sessionCookie = app.manifest.sessionConfig?.cookie as SessionCookieConfig;
    if (app.manifest.sessionConfig) {
      context.incomingRevision = readRevisionCookie(request.headers.get('cookie'), sessionCookie);
    }

    const response = await runWithRequestContext(context, () =>
      app.render(request, {
        routeData: app.match(request),
        locals,
        clientAddress: getClientAddress(request),
        waitUntil: ctx?.waitUntil ? (promise) => ctx.waitUntil(promise) : undefined,
        // 404.html and 500.html, when prerendered, are in storage like every other page
        prerenderedErrorPageFetch: (url) => fetchFromStorage(removeBase(new URL(url).pathname, app.manifest.base)),
      }),
    );

    // The session is saved before `render` resolves. When the driver read or wrote a revision the browser
    // does not have, the response tells it which one.
    const revision = context.outgoingRevision;
    if (revision && revision.revision !== context.incomingRevision?.revision) {
      response.headers.append('Set-Cookie', serializeRevisionCookie(sessionCookie, revision));
    }

    for (const cookie of app.setCookieHeaders(response)) {
      response.headers.append('Set-Cookie', cookie);
    }
    return response;
  },
};
