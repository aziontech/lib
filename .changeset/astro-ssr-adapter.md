---
'@aziontech/astro': minor
'@aziontech/presets': minor
---

Add on-demand rendering (SSR) for Astro.

- `@aziontech/astro` is a new package: an Astro 7 adapter that builds the server for Azion Functions and serves the static files and prerendered pages from Object Storage.
- The `astro` preset gains an SSR mode, used when `astro.config` imports `@aziontech/astro`. It deploys `<outDir>/client` to Object Storage and `<outDir>/server/entry.mjs` to a function. Projects without the adapter keep the static mode unchanged.
- `@aziontech/astro` stores sessions (`objectStorageSession()`) and the route cache (`objectStorageCache()`) in the Object Storage bucket of the project, optimizes the images of prerendered pages with Sharp during the build, and exposes the Azion runtime of a request to a custom `src/fetch.ts` through `@aziontech/astro/fetch`.
- In SSR mode, the preset gives the function write access to the bucket (`workloadsAccess: 'read_write'`) only when `astro.config` uses the session driver or the cache provider, and stops the build when an existing `azion.config` is still read-only.
