/* eslint-disable @typescript-eslint/no-explicit-any -- the hooks are called with partial objects, not the full Astro types */
import { describe, expect, it, jest } from '@jest/globals';

// `astro/config` is ESM only; the adapter needs one function of it
jest.mock(
  'astro/config',
  () => ({
    sharpImageService: () => ({ entrypoint: 'astro/assets/services/sharp', config: {} }),
  }),
  { virtual: true },
);

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getRuntime } from './fetch';
import azion, {
  BUILD_INFO_FILE,
  getAdapter,
  getBuildInfo,
  objectStorageCache,
  objectStorageSession,
  resolveImageServiceMode,
  SERVER_CONDITIONS,
  SERVER_ENTRY,
  supportsSplitImageService,
  usesDefaultImageService,
  type AzionAdapterOptions,
} from './index';

type Hooks = Record<string, (options: any) => void | Promise<void>>;

const SHARP = { entrypoint: 'astro/assets/services/sharp' };
const logger = () => ({ info: jest.fn(), warn: jest.fn() });

/**
 * Runs `astro:config:setup`. The root is this package (jest runs from it), which builds against an Astro
 * that accepts a split image service.
 */
function runConfigSetup(
  command: 'build' | 'dev',
  service: unknown = SHARP,
  { options, config = {} }: { options?: AzionAdapterOptions; config?: Record<string, unknown> } = {},
) {
  const updateConfig = jest.fn();
  const hooks = azion(options).hooks as unknown as Hooks;
  hooks['astro:config:setup']({
    command,
    config: {
      root: pathToFileURL(`${process.cwd()}/`),
      outDir: new URL('file:///project/dist/'),
      image: { service },
      ...config,
    },
    updateConfig,
    logger: logger(),
  });
  return updateConfig.mock.calls[0][0] as any;
}

describe('azion() integration', () => {
  it('writes the client and the server builds inside outDir, with a fixed server entry', () => {
    const update = runConfigSetup('build');
    expect(update.build.client.href).toBe('file:///project/dist/client/');
    expect(update.build.server.href).toBe('file:///project/dist/server/');
    expect(update.build.serverEntry).toBe(SERVER_ENTRY);
  });

  it('follows a custom outDir', () => {
    const updateConfig = jest.fn();
    (azion().hooks as unknown as Hooks)['astro:config:setup']({
      command: 'build',
      config: {
        root: new URL('file:///project/'),
        outDir: new URL('file:///project/build/'),
        image: { service: { entrypoint: 'x' } },
      },
      updateConfig,
      logger: logger(),
    });
    const update = updateConfig.mock.calls[0][0] as any;
    expect(update.build.client.href).toBe('file:///project/build/client/');
    expect(update.build.server.href).toBe('file:///project/build/server/');
  });

  it('bundles every dependency and resolves isolate builds when building', () => {
    const update = runConfigSetup('build');
    expect(update.vite.ssr.noExternal).toBe(true);
    expect(update.vite.ssr.resolve.conditions).toEqual(SERVER_CONDITIONS);
    expect(update.vite.ssr.resolve.conditions.slice(0, 2)).toEqual(['workerd', 'worker']);
    expect(update.vite.define['process.env.NODE_ENV']).toBeDefined();
  });

  it('leaves Vite alone in astro dev, where the server runs in Node', () => {
    expect(runConfigSetup('dev').vite).toBeUndefined();
  });

  it('by default, optimizes images with Sharp in the build and serves originals at runtime', () => {
    expect(runConfigSetup('build').image.service).toEqual({
      build: { entrypoint: 'astro/assets/services/sharp', config: {} },
      runtime: { entrypoint: '@aziontech/presets/astro/image-service', config: {} },
    });
  });

  it("turns optimization off with imageService: 'passthrough'", () => {
    const update = runConfigSetup('build', SHARP, { options: { imageService: 'passthrough' } });
    expect(update.image.service).toEqual({ entrypoint: '@aziontech/presets/astro/image-service', config: {} });
  });

  it("leaves the image config alone with imageService: 'custom'", () => {
    expect(runConfigSetup('build', SHARP, { options: { imageService: 'custom' } }).image).toBeUndefined();
  });

  it('gives the session driver the lifetime of the session, unless the driver has its own', () => {
    const withTtl = runConfigSetup('build', SHARP, {
      config: { session: { driver: objectStorageSession(), ttl: 600 } },
    });
    expect(withTtl.session.driver).toEqual({ entrypoint: '@aziontech/presets/astro/session', config: { maxAge: 600 } });

    const own = { session: { driver: objectStorageSession({ maxAge: 60 }), ttl: 600 } };
    expect(runConfigSetup('build', SHARP, { config: own }).session).toBeUndefined();

    const other = { session: { driver: { entrypoint: 'unstorage/drivers/redis' }, ttl: 600 } };
    expect(runConfigSetup('build', SHARP, { config: other }).session).toBeUndefined();
    expect(runConfigSetup('build', SHARP, { config: { session: false } }).session).toBeUndefined();
  });

  it('keeps an image service the project configured', () => {
    expect(runConfigSetup('build', { entrypoint: 'my-image-cdn-service' }).image).toBeUndefined();
    const split = { build: { entrypoint: 'astro/assets/services/sharp' }, runtime: { entrypoint: 'my-cdn' } };
    expect(runConfigSetup('build', split).image).toBeUndefined();
  });

  it('registers the adapter', () => {
    const setAdapter = jest.fn();
    (azion().hooks as unknown as Hooks)['astro:config:done']({
      setAdapter,
      config: { outDir: new URL('file:///project/dist/') },
      logger: logger(),
    });
    expect(setAdapter).toHaveBeenCalledWith(getAdapter());
  });

  it('records in the build what the project needs from the platform', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'azion-astro-'));
    try {
      const hooks = azion().hooks as unknown as Hooks;
      const log = logger();
      hooks['astro:config:done']({
        setAdapter: jest.fn(),
        config: { outDir: pathToFileURL(`${directory}/`), session: { driver: objectStorageSession() } },
        logger: log,
      });
      await hooks['astro:build:done']({});

      expect(JSON.parse(readFileSync(join(directory, BUILD_INFO_FILE), 'utf-8'))).toEqual({
        adapter: '@aziontech/presets/astro',
        version: 1,
        session: true,
        cache: false,
        storageAccess: 'read_write',
      });
      expect(log.info).toHaveBeenCalledWith(expect.stringContaining("workloadsAccess: 'read_write'"));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('gives astro dev the same Astro.locals.azion shape, and makes it the runtime of the request', () => {
    const use = jest.fn();
    (azion().hooks as unknown as Hooks)['astro:server:setup']({ server: { middlewares: { use } } });
    const middleware = use.mock.calls[0][0] as (request: any, response: any, next: () => void) => void;
    const request: Record<symbol, any> = {};
    let runtimeDuringRequest: unknown;
    const next = jest.fn(() => {
      runtimeDuringRequest = getRuntime();
    });
    middleware(request, {}, next);
    const locals = request[Symbol.for('astro.locals')];
    expect(locals.azion.metadata).toEqual({});
    expect(typeof locals.azion.ctx.waitUntil).toBe('function');
    expect(next).toHaveBeenCalled();
    expect(runtimeDuringRequest).toBe(locals.azion);
  });
});

describe('getAdapter', () => {
  const adapter = getAdapter() as any;

  it('uses the entrypoint API of Astro 6+, with the server entry of this package', () => {
    expect(adapter.entrypointResolution).toBe('auto');
    expect(adapter.serverEntrypoint).toBe('@aziontech/presets/astro/server');
  });

  it('always builds the client and server folders', () => {
    expect(adapter.adapterFeatures.buildOutput).toBe('server');
  });

  it('declares on-demand, hybrid and static output as supported', () => {
    expect(adapter.supportedAstroFeatures.serverOutput).toBe('stable');
    expect(adapter.supportedAstroFeatures.hybridOutput).toBe('stable');
    expect(adapter.supportedAstroFeatures.staticOutput).toBe('stable');
    expect(adapter.supportedAstroFeatures.sharpImageService.support).toBe('limited');
  });
});

describe('usesDefaultImageService', () => {
  it('is true only for a single Sharp service', () => {
    expect(usesDefaultImageService({ entrypoint: 'astro/assets/services/sharp' })).toBe(true);
    expect(usesDefaultImageService({ entrypoint: 'astro/assets/services/noop' })).toBe(false);
    expect(usesDefaultImageService({ build: { entrypoint: 'astro/assets/services/sharp' }, runtime: {} })).toBe(false);
    expect(usesDefaultImageService(undefined)).toBe(false);
  });
});

describe('image service mode', () => {
  it('needs Astro 7.4 for the split service', () => {
    expect(supportsSplitImageService('7.4.0')).toBe(true);
    expect(supportsSplitImageService('7.5.0')).toBe(true);
    expect(supportsSplitImageService('8.0.0-beta.1')).toBe(true);
    expect(supportsSplitImageService('7.3.9')).toBe(false);
    expect(supportsSplitImageService(undefined)).toBe(false);
  });

  it('follows the option, then the service of the project, then the Astro version', () => {
    expect(resolveImageServiceMode(undefined, SHARP, '7.5.0')).toBe('compile');
    expect(resolveImageServiceMode(undefined, SHARP, '7.2.0')).toBe('passthrough');
    expect(resolveImageServiceMode(undefined, { entrypoint: 'my-cdn' }, '7.5.0')).toBe('custom');
    expect(resolveImageServiceMode('compile', { entrypoint: 'my-cdn' }, '7.5.0')).toBe('compile');
    expect(resolveImageServiceMode('compile', SHARP, '7.2.0')).toBe('passthrough');
    expect(resolveImageServiceMode('passthrough', SHARP, '7.5.0')).toBe('passthrough');
    expect(resolveImageServiceMode('custom', SHARP, '7.5.0')).toBe('custom');
  });
});

describe('sessions and route cache in the config', () => {
  it('have helpers that point at the entrypoints of this package', () => {
    expect(objectStorageSession({ maxAge: 60 })).toEqual({
      entrypoint: '@aziontech/presets/astro/session',
      config: { maxAge: 60 },
    });
    expect(objectStorageCache()).toEqual({
      name: 'azion',
      entrypoint: '@aziontech/presets/astro/cache',
      config: undefined,
    });
  });

  it('need a writable bucket only when they store something in it', () => {
    expect(getBuildInfo({} as any).storageAccess).toBe('read_only');
    expect(getBuildInfo({ session: false } as any).storageAccess).toBe('read_only');
    expect(getBuildInfo({ session: { driver: 'redis' } } as any)).toMatchObject({
      session: false,
      storageAccess: 'read_only',
    });
    expect(getBuildInfo({ session: { driver: objectStorageSession() } } as any)).toMatchObject({
      session: true,
      storageAccess: 'read_write',
    });
    expect(getBuildInfo({ cache: { provider: objectStorageCache() } } as any)).toMatchObject({
      cache: true,
      storageAccess: 'read_write',
    });
    expect(getBuildInfo({ cache: { provider: objectStorageCache({ storage: false }) } } as any)).toMatchObject({
      cache: true,
      storageAccess: 'read_only',
    });
    expect(getBuildInfo({ cache: { provider: { entrypoint: 'astro/cache/memory' } } } as any).cache).toBe(false);
  });
});
