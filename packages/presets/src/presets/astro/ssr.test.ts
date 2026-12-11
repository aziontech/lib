import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { processConfig, resolvePresetConfig, validateConfig } from '@aziontech/config';
import { createTempProject } from '../__helpers__/tempProject';
import config from './config';
import { getSsrConfigs } from './config.ssr';
import handler from './handler';
import { astro } from './index';
import {
  findOtherAdapter,
  getAstroSsrPaths,
  getStorageAccess,
  isAstroSsrProject,
  parseOutDir,
  readAstroConfigSource,
  usesAzionAdapter,
  usesWritableStorage,
} from './ssr';

const SSR_CONFIG = `import { defineConfig } from 'astro/config';
import azion from '@aziontech/presets/astro';

export default defineConfig({ output: 'server', adapter: azion() });
`;
const STATIC_CONFIG = `import { defineConfig } from 'astro/config';

export default defineConfig({});
`;

describe('usesAzionAdapter', () => {
  it('finds the adapter import, in any quote style', () => {
    expect(usesAzionAdapter(SSR_CONFIG)).toBe(true);
    expect(usesAzionAdapter('import azion from "@aziontech/presets/astro";')).toBe(true);
    expect(usesAzionAdapter("const azion = require('@aziontech/presets/astro');")).toBe(true);
  });

  it('is false without the adapter', () => {
    expect(usesAzionAdapter(STATIC_CONFIG)).toBe(false);
    expect(usesAzionAdapter("import node from '@astrojs/node';")).toBe(false);
    // the presets package itself, without the adapter subpath
    expect(usesAzionAdapter("import { astro } from '@aziontech/presets';")).toBe(false);
    expect(usesAzionAdapter("import adapter from '@aziontech/presets/sveltekit';")).toBe(false);
    // another package of the same scope
    expect(usesAzionAdapter("import { x } from '@aziontech/presets/astro-tools';")).toBe(false);
  });

  it('ignores an import that is commented out', () => {
    expect(usesAzionAdapter("// import azion from '@aziontech/presets/astro';")).toBe(false);
    expect(usesAzionAdapter("/* import azion from '@aziontech/presets/astro'; */")).toBe(false);
  });
});

const SESSION_CONFIG = `import { defineConfig } from 'astro/config';
import azion, { objectStorageSession } from '@aziontech/presets/astro';

export default defineConfig({ adapter: azion(), session: { driver: objectStorageSession(), ttl: 3600 } });
`;

describe('usesWritableStorage', () => {
  it('finds sessions and the route cache kept in Object Storage', () => {
    expect(usesWritableStorage(SESSION_CONFIG)).toBe(true);
    expect(usesWritableStorage('cache: { provider: objectStorageCache({ max: 100 }) }')).toBe(true);
    expect(usesWritableStorage("session: { driver: { entrypoint: '@aziontech/presets/astro/session' } }")).toBe(true);
    expect(usesWritableStorage('cache: { provider: { entrypoint: "@aziontech/presets/astro/cache" } }')).toBe(true);
  });

  it('is false for the adapter alone, for other drivers and for commented-out code', () => {
    expect(usesWritableStorage(SSR_CONFIG)).toBe(false);
    expect(usesWritableStorage("session: { driver: sessionDrivers.redis({ url: '...' }) }")).toBe(false);
    expect(usesWritableStorage("import { objectStorageSession } from '@aziontech/presets/astro';")).toBe(false);
    expect(usesWritableStorage('// session: { driver: objectStorageSession() },')).toBe(false);
  });

  it('decides the bucket access of the project', () => {
    expect(getStorageAccess(SESSION_CONFIG)).toBe('read_write');
    expect(getStorageAccess(SSR_CONFIG)).toBe('read_only');
  });
});

describe('findOtherAdapter', () => {
  it('names the adapter of another platform', () => {
    expect(findOtherAdapter("import node from '@astrojs/node';")).toBe('@astrojs/node');
    expect(findOtherAdapter("import cloudflare from '@astrojs/cloudflare';")).toBe('@astrojs/cloudflare');
    expect(findOtherAdapter("import vercel from '@astrojs/vercel/serverless';")).toBe('@astrojs/vercel');
  });

  it('is undefined for integrations that are not deploy adapters', () => {
    expect(findOtherAdapter("import react from '@astrojs/react';")).toBeUndefined();
    expect(findOtherAdapter(STATIC_CONFIG)).toBeUndefined();
  });
});

describe('parseOutDir', () => {
  it('defaults to dist', () => {
    expect(parseOutDir(STATIC_CONFIG)).toBe('dist');
    expect(parseOutDir('')).toBe('dist');
  });

  it('reads a literal outDir and normalizes it', () => {
    expect(parseOutDir("export default { outDir: './build/' }")).toBe('build');
    expect(parseOutDir('export default { outDir:"out/site" }')).toBe('out/site');
    expect(parseOutDir('export default { outDir: `public_html` }')).toBe('public_html');
  });
});

describe('getAstroSsrPaths', () => {
  it('points at the layout the adapter writes inside outDir', () => {
    expect(getAstroSsrPaths('dist')).toEqual({
      outDir: 'dist',
      serverEntry: 'dist/server/entry.mjs',
      clientDir: './dist/client',
    });
    expect(getAstroSsrPaths('build').serverEntry).toBe('build/server/entry.mjs');
  });
});

describe('astro preset mode', () => {
  let project: ReturnType<typeof createTempProject>;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('is static for a project without an Astro config', () => {
    expect(readAstroConfigSource()).toBeUndefined();
    expect(isAstroSsrProject()).toBe(false);
    expect(astro.config).toBe(config);
    expect(astro.handler).toBe(handler);
    expect(astro.configs?.[4]).toBe(astro.config);
  });

  it('is static for a project without the Azion adapter', () => {
    project.write({ 'astro.config.mjs': STATIC_CONFIG });

    expect(isAstroSsrProject()).toBe(false);
    expect(astro.config).toBe(config);
    expect(astro.config.storage?.[0].dir).toBe('./dist');
    expect(astro.config.functions).toBeUndefined();
    expect(astro.handler).toBe(handler);
  });

  it.each(['astro.config.mjs', 'astro.config.ts', 'astro.config.js'])('is SSR when %s uses the adapter', (file) => {
    project.write({ [file]: SSR_CONFIG });

    expect(isAstroSsrProject()).toBe(true);
  });

  it('in SSR mode, has no built-in handler: the entry is the server build', () => {
    project.write({ 'astro.config.mjs': SSR_CONFIG });

    expect(astro.handler).toBeUndefined();
    expect(astro.config.build?.entry).toBe('dist/server/entry.mjs');
    expect(astro.config.build?.polyfills).toBe(true);
  });

  it('in SSR mode, sends the client folder to storage and binds the bucket to the function', () => {
    project.write({ 'astro.config.mjs': SSR_CONFIG });

    const ssr = astro.config;
    expect(ssr.storage?.[0].dir).toBe('./dist/client');
    expect(ssr.functions?.[0].path).toBe('./functions/entry.js');
    expect(ssr.functions?.[0].bindings?.storage).toEqual({ bucket: '$BUCKET_NAME', prefix: '$BUCKET_PREFIX' });
  });

  it('in SSR mode, keeps the bucket read-only unless sessions or the route cache are stored in it', () => {
    project.write({ 'astro.config.mjs': SSR_CONFIG });
    expect(astro.config.storage?.[0].workloadsAccess).toBe('read_only');
    expect(astro.configs?.[6]?.storage?.[0].workloadsAccess).toBe('read_only');

    project.write({ 'astro.config.mjs': SESSION_CONFIG });
    expect(astro.config.storage?.[0].workloadsAccess).toBe('read_write');
    expect(astro.configs?.[6]?.storage?.[0].workloadsAccess).toBe('read_write');
    expect(astro.configs?.[4]).toBe(astro.config);
  });

  it('in SSR mode, delivers /_astro/ from storage and runs the function for everything else', () => {
    project.write({ 'astro.config.mjs': SSR_CONFIG });

    const rules = astro.config.applications?.[0].rules?.request ?? [];
    expect(rules).toHaveLength(2);
    expect(JSON.stringify(rules[0].criteria)).toContain('"/_astro/"');
    expect(rules[0].behaviors?.map((behavior) => behavior.type)).toEqual([
      'set_connector',
      'set_cache_policy',
      'deliver',
    ]);
    expect(JSON.stringify(rules[1].criteria)).toContain('"^/"');
    expect(rules[1].behaviors?.map((behavior) => behavior.type)).toEqual(['run_function', 'forward_cookies']);
  });

  it('in SSR mode, keeps `config` as the v4 config and returns the same objects on every read', () => {
    project.write({ 'astro.config.mjs': SSR_CONFIG });

    expect(astro.configs?.[4]).toBe(astro.config);
    expect(astro.config).toBe(astro.config);
    expect(resolvePresetConfig(astro)).toEqual(astro.config);
  });

  it('in SSR mode, follows a custom outDir', () => {
    project.write({
      'astro.config.mjs': SSR_CONFIG.replace("output: 'server'", "output: 'server', outDir: './build'"),
    });

    expect(astro.config.build?.entry).toBe('build/server/entry.mjs');
    expect(astro.config.storage?.[0].dir).toBe('./build/client');
  });

  it('switches mode when the Astro config changes, without reloading the preset', () => {
    project.write({ 'astro.config.mjs': STATIC_CONFIG });
    expect(astro.handler).toBe(handler);

    project.write({ 'astro.config.mjs': SSR_CONFIG });
    expect(astro.handler).toBeUndefined();
  });
});

describe('astro SSR configs', () => {
  const configs = getSsrConfigs(getAstroSsrPaths('dist'));

  it.each([3, 4, 6] as const)('v%s validates', (version) => {
    expect(() => validateConfig(configs[version])).not.toThrow();
  });

  it('v6 produces the same build, storage, functions and application as v4', () => {
    const withoutActive = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (key, item) => (key === 'active' ? undefined : item)));
    const v4 = processConfig(configs[4]);
    const v6 = processConfig(configs[6]);

    expect(v6.version).toBe(6);
    expect(v6.build).toEqual(v4.build);
    expect(v6.storage).toEqual(v4.storage);
    expect(v6.functions).toEqual(withoutActive(v4.functions));
    expect(v6.applications).toEqual(withoutActive(v4.applications));
    expect(v6.applications[0].modules.functions.enabled).toBe(true);
  });

  it('v3 runs the function for every path that is not a hashed asset', () => {
    const v3 = configs[3];
    expect(v3.build?.entry).toBe('dist/server/entry.mjs');
    expect(v3.origin?.[0].dir).toBe('./dist/client');
    expect(v3.rules?.request?.map((rule) => rule.name)).toEqual(['Deliver Hashed Assets', 'Execute Astro Function']);
    expect(v3.rules?.request?.[1].behavior?.runFunction).toBe(v3.functions?.[0].name);
  });
});
