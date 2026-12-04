# TanStack Start Preset

Deploys a [TanStack Start](https://tanstack.com/start) application (React or Solid) to Azion with full-document SSR, streaming, server functions, server routes and per-route SSR modes. It needs no Nitro and no Azion-specific Vite plugin: the preset consumes the output of the project's own `vite build`.

## How it works

TanStack Start's Vite plugin builds two environments:

| Output                  | What it is                                                         | Where it goes on Azion                     |
| ----------------------- | ------------------------------------------------------------------ | ------------------------------------------ |
| `dist/client/`          | Hashed JS/CSS in `assets/`, files from `public/`, prerendered HTML | Object Storage bucket                      |
| `dist/server/server.js` | `export default { fetch(request, opts) }`                          | Azion Function, behind a generated wrapper |

The preset's prebuild:

1. runs the project's `build` script (`vite build`);
2. writes `dist/azion/index.js`, the function entry. It serves the files of `dist/client` that the rules did not deliver (public files, prerendered pages) from the bucket bound to the function, and passes every other request to Start with `{ context: { azion: { env, ctx } } }`;
3. bundles it with esbuild using the `worker` export condition and `react-dom/server` → `react-dom/server.edge`, so the router and React resolve to their server builds for edge isolates.

The Application rules deliver `/assets/*` straight from storage with an immutable cache, and send everything else (SSR, `/_serverFn/*`, server routes) to the function.

## Usage

```bash
npm create @tanstack/start@latest   # or an existing Start app
azion link --preset tanstack-start
azion deploy --local
```

The bundler also detects the preset on its own when the project depends on `@tanstack/react-start` or `@tanstack/solid-start` and does not use the Nitro Vite plugin (in that case it keeps the `nitro` preset).

`vite.config.ts` stays the standard one:

```ts
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tanstackStart(), viteReact()],
});
```

Remove `nitro()` or `cloudflare()` from the plugins if they are there: both rewrite the server build, and the prebuild stops with the fix.

## Runtime notes

- Azion request metadata (GeoIP, request ID) is on `getRequest().metadata` inside server functions and server routes.
- Environment variables are read with `process.env` in server-only code (`createServerOnlyFn`, server functions).
- A custom `src/server.ts` (Start's server entry) is supported: the wrapper calls whatever it exports.
- A custom `build.outDir` in `vite.config` is followed; update `build.entry` and the storage `dir` in `azion.config` as the build log says.

## Not covered yet

- SPA mode (`spa.enabled`): it needs a fallback to `/_shell.html` for unknown pages.
- Prerendering runs Start's own Node preview server, not the Azion runtime.
