# Astro Adapter

Reference of the Astro adapter for the [Azion Web Platform](https://www.azion.com), exported by this package as `@aziontech/presets/astro`. It lets an Astro project render pages on demand (SSR) in an Azion Function, with its static files in Object Storage.

A fully static Astro site does not need this adapter: the `astro` preset of the Azion CLI already deploys it.

## Requirements

- Astro 7. The adapter was checked with Astro 7.4.14 and 7.5.0.
- Azion CLI with a bundler that ships the SSR mode of the `astro` preset.

## Install

```bash
npm install @aziontech/presets
```

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import azion from '@aziontech/presets/astro';

export default defineConfig({
  output: 'server',
  adapter: azion(),
});
```

`output: 'server'` renders every page on demand. Keep the default `output: 'static'` and add `export const prerender = false` to the pages that need a request. Both work.

## Deploy

```bash
azion link
```

```bash
azion deploy
```

Choose the **Astro** preset in `azion link`. The preset finds the adapter in `astro.config` and deploys the project in SSR mode. See the [Astro preset guide](./preset-astro.md).

## What the build writes

| Path                        | Content                                                 | Goes to        |
| --------------------------- | ------------------------------------------------------- | -------------- |
| `<outDir>/client/`          | Hashed assets, files of `public/` and prerendered pages | Object Storage |
| `<outDir>/server/entry.mjs` | The server, with every dependency bundled               | Azion Function |

The adapter sets `build.client`, `build.server` and `build.serverEntry`, so only `outDir` can be changed.

## How a request is served

1. A path under `/_astro/` is delivered from Object Storage by a request rule, with a one-year cache. The function does not run.
2. Any other path runs the function. It first looks for a file of the client build: the exact path, then `<path>/index.html`, then `<path>.html`. A file found is read from storage and returned.
3. Everything else goes to Astro: on-demand pages, endpoints, actions, server islands and the 404 and 500 pages.

## Runtime access

`Astro.locals.azion` is available in pages, endpoints and middleware:

| Property   | Content                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------- |
| `env`      | Environment of the function                                                               |
| `ctx`      | Execution context, with `waitUntil(promise)`                                              |
| `metadata` | Request data set by Azion: GeoIP (`geoip_city`, `geoip_country_name`), TLS, `remote_addr` |

```astro
---
const { metadata } = Astro.locals.azion;
---

<p>Hello from {metadata.geoip_city ?? 'somewhere'}</p>
```

For types, extend `App.Locals` in `src/env.d.ts`:

```ts
type AzionLocals = import('@aziontech/presets/astro').AzionLocals;

declare namespace App {
  interface Locals extends AzionLocals {}
}
```

`Astro.clientAddress` is the address Azion reports for the client.

In `astro dev` and `azion dev`, `metadata` is empty and `Astro.clientAddress` is `127.0.0.1`.

## Sessions

`Astro.session` can keep its data in the Object Storage bucket of the project:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import azion, { objectStorageSession } from '@aziontech/presets/astro';

export default defineConfig({
  output: 'server',
  adapter: azion(),
  session: {
    driver: objectStorageSession(),
    ttl: 60 * 60 * 24,
  },
});
```

The function writes to the bucket, so the storage of `azion.config` needs `workloadsAccess: 'read_write'`. The preset sets it when it generates `azion.config` for a project that already uses the driver. If the file exists, change the value yourself: the build stops and says so when it is still `read_only`.

### How it works

The bucket keeps serving the old object for about 30 seconds after an overwrite. A session stored under one key would lose updates. So the driver never overwrites:

1. Every write of a session goes to a new object, `astro-sessions/<session>/<revision>`.
2. The response sets a second cookie, named after the session cookie plus `-rev` (`astro-session-rev` by default), with the revision. It has the same attributes as the session cookie.
3. The next request sends both cookies, and the driver reads that exact revision. A new object is readable at once, in any isolate.

The previous revision is kept until the next write, for requests that started before the response arrived. The one before it is deleted.

### What to expect

| Subject             | Behaviour                                                                                                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Response time       | A response that changes the session waits for the write. In our measurements the write took between 0.2 and 1.8 seconds. A response that only reads the session does not write.                                |
| Read time           | The first read of a revision in an isolate takes about 0.15 s. After that it comes from memory.                                                                                                                |
| Parallel requests   | If two requests of one browser change the session at the same time, the response that arrives last wins.                                                                                                       |
| Rollback            | A browser that sends the previous revision cookie again reads the previous state, until the next write. Do not keep in a session a value whose rollback is a problem, such as a balance or a single-use token. |
| `session.destroy()` | Deletes the session and both revisions. They can still be read for up to 30 seconds, by a request that sends the old cookies.                                                                                  |
| `session.load(id)`  | Has no revision cookie, so it reads the last revision through a pointer object that can be 30 seconds behind.                                                                                                  |
| `astro dev`         | Sessions are kept in the memory of the dev server.                                                                                                                                                             |

### Options

| Option   | Default                   | Description                                                                                                       |
| -------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `prefix` | `astro-sessions`          | Folder of the bucket that holds the sessions. It is outside the deploy prefix, so sessions survive a deploy.      |
| `maxAge` | `session.ttl`, or 30 days | Seconds a session is kept after its last write. Set it to at least the longest `ttl` you pass to `session.set()`. |

### Cleaning up expired sessions

A session that is never destroyed stays in the bucket. Nothing deletes it for you. Add an endpoint that does, and request it from a scheduler a few times a day:

```ts
// src/pages/api/cleanup-sessions.ts
import type { APIRoute } from 'astro';
import { getSecret } from 'astro:env/server';
import { cleanupExpiredSessions } from '@aziontech/presets/astro/session';

export const POST: APIRoute = async ({ request }) => {
  if (request.headers.get('authorization') !== `Bearer ${getSecret('CLEANUP_TOKEN')}`) {
    return new Response(null, { status: 401 });
  }
  return Response.json(await cleanupExpiredSessions());
};
```

The call lists every key of the bucket, because Object Storage has no listing by prefix. It deletes up to `limit` objects (500 by default) and returns `{ scanned, deleted, remaining }`.

## Route caching

Astro caches a rendered response when a route sets `Astro.cache.set()` or matches a `routeRules` entry. The cache needs a provider.

Start with Astro's memory provider. It needs no bucket access:

```js
// astro.config.mjs
import { defineConfig, memoryCache } from 'astro/config';
import azion from '@aziontech/presets/astro';

export default defineConfig({
  output: 'server',
  adapter: azion(),
  cache: { provider: memoryCache() },
  routeRules: {
    '/products/[...slug]': { maxAge: 300, swr: 60, tags: ['products'] },
  },
});
```

Each isolate has its own memory. A page is rendered once per isolate, and `Astro.cache.invalidate()` only reaches the isolate that ran it.

When a render is expensive, or an invalidation has to reach every isolate, use the provider of this adapter:

```js
import azion, { objectStorageCache } from '@aziontech/presets/astro';

export default defineConfig({
  output: 'server',
  adapter: azion(),
  cache: { provider: objectStorageCache() },
});
```

It looks for an entry in three places, in this order:

1. The memory of the isolate.
2. The Cache API of the edge node, in production.
3. Object Storage, shared by every isolate and edge node.

Like sessions, it needs `workloadsAccess: 'read_write'` in the storage of `azion.config`, unless `storage` is `false`.

### What to expect

| Subject                     | Behaviour                                                                                                                                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First request               | The isolate asks Object Storage for the entry, which took about 0.2 seconds in our measurements, then renders and sends the page. The entry is written to Object Storage after the response, so the write does not delay it. |
| Other isolates              | Read the entry from Object Storage on their first request for the URL, then from memory.                                                                                                                                     |
| Invalidation                | Immediate in the isolate that ran it. Other isolates see it after `invalidationTtl` seconds, plus up to 30 seconds when the same path or tag was invalidated before.                                                         |
| Deploy                      | Entries are stored under the prefix of the deploy. A new deploy starts with an empty cache.                                                                                                                                  |
| Not cached                  | Requests other than `GET`, responses that set a cookie, and responses with `Vary: Cookie` or `Vary: *`.                                                                                                                      |
| Routes without a cache rule | The first request for each URL asks Object Storage for an entry. After a response with no cache rule, the isolate stops asking for that URL for 5 minutes. Server islands and actions never ask.                             |
| `Vary`                      | One variant is kept per URL. A request with other values of the varied headers renders again and replaces it.                                                                                                                |
| Concurrent misses           | Requests for a URL that arrive while it is being rendered are rendered too. There is no lock.                                                                                                                                |
| Local runtime               | `astro dev` does not cache. `azion dev` caches in memory and in the local storage folder.                                                                                                                                    |

### Options

| Option            | Default                                         | Description                                                                                                   |
| ----------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `max`             | `500`                                           | Entries each isolate keeps in memory.                                                                         |
| `query`           | Tracking parameters excluded, parameters sorted | Query parameters that are part of the cache key: `{ sort, include, exclude }`, as in Astro's memory provider. |
| `storage`         | `true`                                          | Share entries through Object Storage.                                                                         |
| `cacheApi`        | `true`                                          | Keep entries in the Cache API of the edge node.                                                               |
| `maxStoredSize`   | `1048576`                                       | Responses with a larger body, in bytes, stay out of Object Storage.                                           |
| `invalidationTtl` | `10`                                            | Seconds an isolate trusts what it knows about invalidations before asking Object Storage again.               |
| `prefix`          | `astro-cache`                                   | Folder of the bucket that holds the entries.                                                                  |

### Cleaning up after deploys

The entries of earlier deploys are never read again, but they stay in the bucket. `cleanupOldCacheEntries()` from `@aziontech/presets/astro/cache` deletes them. Call it the way you call the session cleanup.

## Images

Sharp is a native Node module and does not run in an Azion Function. The adapter option `imageService` sets what happens to `astro:assets` images:

| Value           | Prerendered pages                    | Pages rendered on demand             |
| --------------- | ------------------------------------ | ------------------------------------ |
| `'compile'`     | Optimized by Sharp during the build  | Original file                        |
| `'passthrough'` | Original file                        | Original file                        |
| `'custom'`      | `image.service` of your Astro config | `image.service` of your Astro config |

```js
adapter: azion({ imageService: 'passthrough' }),
```

The default is `'compile'` with Astro 7.4 or later, and `'passthrough'` before that. When the project sets its own `image.service`, the default is `'custom'`.

Where the original file is served, `<Image>` points straight at it under `/_astro/`. The platform delivers it from Object Storage through the edge cache, and the function does not run. `widths` and `densities` produce no `srcset` there, since there is one file.

## Custom fetch handler

A project with a `src/fetch.ts` receives a bare `Request`, before Astro builds `locals`. `getRuntime()` gives the same object as `Astro.locals.azion` for the request being handled:

```ts
// src/fetch.ts
import { astro, FetchState } from 'astro/fetch';
import { getRuntime } from '@aziontech/presets/astro/fetch';

export default {
  async fetch(request: Request): Promise<Response> {
    const { metadata } = getRuntime();
    if (metadata.geoip_country_code === 'XX') {
      return new Response('Not available in your country', { status: 451 });
    }
    return astro(new FetchState(request));
  },
};
```

`getRuntime()` also works in any module called during a request, without passing `locals` down to it. `waitUntil(promise)`, from the same entry, keeps the function alive until the promise settles.

In `astro dev`, `getRuntime()` returns a stand-in: `env` is `process.env`, `metadata` is empty and `waitUntil` does nothing.

## Supported features

| Feature                                | Status                                                                                  |
| -------------------------------------- | --------------------------------------------------------------------------------------- |
| On-demand pages and endpoints          | Supported                                                                               |
| Prerendered pages (`prerender = true`) | Supported                                                                               |
| Middleware                             | Supported, in the function (`middlewareMode: 'classic'`)                                |
| Cookies and streaming                  | Supported                                                                               |
| UI framework islands                   | Supported. React is the one covered by tests                                            |
| `astro:env`, including `getSecret()`   | Supported, read from the environment of the function. Checked in the local runtime only |
| Custom 404 and 500 pages               | Supported                                                                               |
| Custom fetch handler (`src/fetch.ts`)  | Supported                                                                               |
| Actions and server islands             | Handled by Astro in the function. Not covered by tests yet                              |
| Images                                 | Optimized at build time for prerendered pages. See [Images](#images)                    |
| Sessions (`Astro.session`)             | Supported, in Object Storage. See [Sessions](#sessions)                                 |
| Route caching (`Astro.cache`)          | Supported. See [Route caching](#route-caching)                                          |
| i18n domains                           | Not supported                                                                           |

## Notes

- **`base`:** supported. Requests under `<base>/_astro/` do not match the storage rule, so those assets are served by the function.
- **`build.assets`:** the storage rule matches `/_astro/`. With another folder name the assets still work, served by the function.
- **Node APIs:** the preset builds the function with Node polyfills. `node:async_hooks`, `node:crypto`, `node:buffer`, `node:path`, `node:url` and `node:stream` were checked in production. Packages that need native modules or a real file system do not run.
- **`astro dev`:** runs in Node, not in the Azion runtime. Use `azion dev` to run the built project in the local Azion runtime.
