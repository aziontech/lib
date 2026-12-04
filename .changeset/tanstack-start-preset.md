---
'@aziontech/presets': minor
---

Add the `tanstack-start` preset: deploys TanStack Start (React or Solid) without Nitro or an Azion Vite plugin. The prebuild runs the project's `vite build` and wraps `dist/server/server.js` in an Azion Function entry that serves `dist/client` from Object Storage and passes everything else (SSR, streaming, `/_serverFn/*`, server routes) to Start. `/assets/*` is delivered straight from storage with an immutable cache, and a `build.extend` resolves the server dependencies to their isolate builds (`worker` condition, `react-dom/server.edge`).
