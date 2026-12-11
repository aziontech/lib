# Astro Preset

This preset enables Server-Side Rendering (SSR) and Static Site Generation (SSG) for Astro applications on the Azion Platform.

You do not choose the mode in the Azion CLI. The preset reads your `astro.config` and uses SSR when it finds the Azion adapter, and SSG otherwise.

## Prerequisites

- Node.js 22+
- Astro project (Astro 7 for SSR)
- Azion CLI installed globally

## Installation

For SSR, install the Azion package in your Astro project:

```bash
npm install @aziontech/presets
```

A static site (SSG) needs no package.

## Configuration SSR

Configure your `astro.config.mjs` to use the Azion SSR adapter:

```javascript
import { defineConfig } from 'astro/config';
import azion from '@aziontech/presets/astro';

export default defineConfig({
  output: 'server',
  adapter: azion(),
});
```

`output: 'server'` renders every page on demand. You can also keep the default `output: 'static'` and add `export const prerender = false` to the pages that need a request.

Pages with `export const prerender = true` are still generated at build time. The function serves them from storage.

## Configuration SSG

No adapter is needed. A default Astro config is enough:

```javascript
import { defineConfig } from 'astro/config';

export default defineConfig({});
```

The whole `outDir` (`dist` by default) is uploaded to Object Storage.

## Project Setup

### 1. Link Your Project

Connect your project to Azion and select the Astro preset:

```bash
azion link
```

When prompted, choose the **Astro preset** from the available options.

## Development Workflow

### Preview Your Application

#### Build and Preview

Build your application and preview it locally:

```bash
azion build
azion dev
```

`azion dev` runs the built project in the local Azion runtime and rebuilds it when a source file changes. It does not replace `astro dev`: there is no hot module reload.

#### Skip Framework Build (Optional)

If you want to skip the Astro build and use existing build artifacts:

```bash
azion dev --skip-framework-build
```

This is useful when you've already built your Astro application and want to quickly test the function behavior.

## Deployment

### Deploy to Azion

Deploy your application directly from your local environment:

```bash
azion -t <personal-token>
azion deploy --local
```

This command will:

1. Build your Astro application
2. Package the function, in SSR mode
3. Deploy to Azion's network
4. Provide you with the deployment URL

The first deploy of a new workload can take a few minutes to answer on its domain.

## What the SSR mode configures

With the adapter, the build writes `dist/client` (static files and prerendered pages) and `dist/server/entry.mjs` (the server).

| Item           | Value                                                                   |
| -------------- | ----------------------------------------------------------------------- |
| Function entry | `<outDir>/server/entry.mjs`, built with Node polyfills                  |
| Storage        | `<outDir>/client`, bound to the function, read-only by default          |
| Rule 1         | Paths under `/_astro/` are delivered from storage with a one-year cache |
| Rule 2         | Every other path runs the function, with cookies forwarded              |

The second rule does not route by file extension. An endpoint such as `/sitemap.xml` or `/api/data.json` reaches Astro, and a file of `public/` is read from storage by the function.

A custom `outDir` is supported when it is a string literal in `astro.config`.

## Sessions and route caching

The adapter can keep sessions and the route cache in the bucket of the project:

```javascript
import { defineConfig } from 'astro/config';
import azion, { objectStorageCache, objectStorageSession } from '@aziontech/presets/astro';

export default defineConfig({
  output: 'server',
  adapter: azion(),
  session: { driver: objectStorageSession(), ttl: 60 * 60 * 24 },
  cache: { provider: objectStorageCache() },
});
```

The function then writes to the bucket, and the storage of `azion.config` needs `workloadsAccess: 'read_write'`.

- When `azion.config` is generated for a project whose `astro.config` already uses `objectStorageSession()` or `objectStorageCache()`, the preset sets `read_write`.
- When `azion.config` already exists with `read_only`, the build stops and asks you to change the value.
- The v3 config has no such setting. Use config v4 or later for these features.

See the [Astro adapter reference](./astro-adapter.md) for how each feature works and what it costs, and for images, `Astro.locals.azion` and custom fetch handlers.

## Switching between SSG and SSR

`azion.config` is generated on the first build and kept afterwards. If you add or remove the adapter in a project that already has an `azion.config`, the build stops and asks you to delete that file. Run `azion build` again and it is generated for the new mode.

## Limits of the SSR mode

- Images are optimized during the build, for prerendered pages only. Pages rendered on demand serve the original files.
- Sessions and the route cache are stored in Object Storage, which is slow to write and serves a stale object for about 30 seconds after an overwrite. The adapter works around both, with the costs listed in its reference.
- If `astro.config` uses the adapter of another platform (`@astrojs/node`, `@astrojs/cloudflare`, `@astrojs/vercel`, `@astrojs/netlify`), the project is deployed as a static site and the build warns about it.

### Getting Help

For additional support:

- Check the [Azion Documentation](https://www.azion.com/en/documentation/)
- Visit the [Astro Documentation](https://docs.astro.build)
- Contact Azion Support for platform-specific issues

## Next Steps

After successful deployment:

1. Test your application on the provided URL
2. Configure custom domains if needed
