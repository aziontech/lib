import { createViteConfig } from '@aziontech/vite-config';

const config = createViteConfig({
  dirname: __dirname,
  ssr: true,
  entry: {
    index: 'src/index.ts',
    server: 'src/server.ts',
    session: 'src/session.ts',
    cache: 'src/cache.ts',
    fetch: 'src/fetch.ts',
    'image-service': 'src/image-service.ts',
  },
  // The server entry is bundled by the Astro build of the project, which is where `astro/app/entrypoint`
  // (a virtual module) resolves. Nothing from `astro` may be inlined here.
  external: [/^astro($|\/|:)/, /^node:/],
  // Read by people debugging a deployed function: keep it legible.
  buildOptions: { minify: false },
  dts: { rollupTypes: false },
});

// Astro is ESM only, and so is this package.
config.build.rollupOptions.output = [
  { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: 'chunks/[name].mjs' },
];

export default config;
