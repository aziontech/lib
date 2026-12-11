import { createViteConfig } from '@aziontech/vite-config';

// The Astro adapter, exported as `@aziontech/presets/astro` and its subpaths.
// It has a build of its own because Astro projects import these files, and Vite bundles the server entry into
// the function: nothing of the rest of this package may come along.
const adapterDir = 'src/presets/astro/adapter';

const config = createViteConfig({
  dirname: __dirname,
  ssr: true,
  entry: {
    index: `${adapterDir}/index.ts`,
    server: `${adapterDir}/server.ts`,
    session: `${adapterDir}/session.ts`,
    cache: `${adapterDir}/cache.ts`,
    fetch: `${adapterDir}/fetch.ts`,
    'image-service': `${adapterDir}/image-service.ts`,
  },
  // `astro/app/entrypoint` is a virtual module that only resolves in the Astro build of the project
  external: [/^astro($|\/|:)/, /^node:/],
  buildOptions: {
    outDir: 'dist/astro',
    // the other builds of this package write to dist/ first
    emptyOutDir: false,
    // read by people debugging a deployed function: keep it legible
    minify: false,
  },
  dts: {
    rollupTypes: false,
    entryRoot: adapterDir,
    outDir: 'dist/astro',
    include: [`${adapterDir}/**/*`],
    exclude: [`${adapterDir}/**/*.test.ts`, `${adapterDir}/test-helpers.ts`],
  },
});

// Astro is ESM only, and so is the adapter.
config.build.rollupOptions.output = [
  { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: 'chunks/[name].mjs' },
];

export default config;
