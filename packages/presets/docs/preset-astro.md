# Astro Preset

This preset deploys Astro projects on the Azion Web Platform in two modes:

- **Static (SSG):** every page is generated at build time and served from Object Storage. This is the default.
- **SSR:** pages are rendered on demand in an Azion Function. The project selects this mode by using the `@aziontech/astro` adapter.

You do not choose the mode in the Azion CLI. The preset reads `astro.config` and uses the SSR mode when it finds the adapter.

## Prerequisites

- Node.js 22+
- Azion CLI installed globally
- For SSR: Astro 7

## Configuration SSG

No adapter is needed. A default Astro config is enough:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({});
```

The whole `outDir` (`dist` by default) is uploaded to Object Storage.

## Configuration SSR

Install the adapter:

```bash
npm install @aziontech/astro
```

Add it to `astro.config`:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import azion from '@aziontech/astro';

export default defineConfig({
  output: 'server',
  adapter: azion(),
});
```

With the adapter, the build writes `dist/client` (static files and prerendered pages) and `dist/server/entry.mjs` (the server). The preset uploads the first to Object Storage and runs the second in an Azion Function.

Pages with `export const prerender = true` are still generated at build time. The function serves them from storage.

See the [adapter README](../../astro/README.md) for `Astro.locals.azion`, the supported features and the limits.

## Project Setup

### 1. Link Your Project

```bash
azion link
```

When prompted, choose the **Astro** preset.

### 2. Build and Preview

```bash
azion build
```

```bash
azion dev
```

`azion dev` runs the built project in the local Azion runtime and rebuilds it when a source file changes. It is not a replacement for `astro dev`: there is no hot module reload.

To reuse an existing build:

```bash
azion dev --skip-framework-build
```

## Deployment

```bash
azion deploy --local
```

The first deploy of a new workload can take a few minutes to answer on its domain.

## What the SSR mode configures

| Item           | Value                                                                   |
| -------------- | ----------------------------------------------------------------------- |
| Function entry | `<outDir>/server/entry.mjs`, built with Node polyfills                  |
| Storage        | `<outDir>/client`, bound to the function, read-only by default          |
| Rule 1         | Paths under `/_astro/` are delivered from storage with a one-year cache |
| Rule 2         | Every other path runs the function, with cookies forwarded              |

The second rule does not route by file extension. An endpoint such as `/sitemap.xml` or `/api/data.json` reaches Astro, and a file of `public/` is read from storage by the function.

A custom `outDir` is supported when it is a string literal in `astro.config`.

## Sessions and route caching

The adapter can keep sessions and the route cache in the bucket of the project. The function then writes to the bucket, and the storage of `azion.config` needs `workloadsAccess: 'read_write'`.

- When `azion.config` is generated for a project whose `astro.config` already uses `objectStorageSession()` or `objectStorageCache()`, the preset sets `read_write`.
- When `azion.config` already exists with `read_only`, the build stops and asks you to change the value.
- The v3 config has no such setting. Use config v4 or later for these features.

See the [adapter README](../../astro/README.md#sessions) for how each feature works and what it costs.

## Switching between modes

`azion.config` is generated on the first build and kept afterwards. If you add or remove the adapter in a project that already has an `azion.config`, the build stops and asks you to delete that file. Run `azion build` again and it is generated for the new mode.

## Limits of the SSR mode

- Images are optimized during the build, for prerendered pages only. Pages rendered on demand serve the original files.
- Sessions and the route cache are stored in Object Storage, which is slow to write and serves a stale object for about 30 seconds after an overwrite. The adapter works around both, with the costs listed in its README.
- If `astro.config` uses the adapter of another platform (`@astrojs/node`, `@astrojs/cloudflare`, `@astrojs/vercel`, `@astrojs/netlify`), the project is deployed as a static site and the build warns about it.

## Getting Help

- [Azion Documentation](https://www.azion.com/en/documentation/)
- [Astro Documentation](https://docs.astro.build)
