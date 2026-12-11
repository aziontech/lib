import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { AstroAdapter, AstroConfig, AstroIntegration, CacheProviderConfig, SessionDriverConfig } from 'astro';
import { sharpImageService } from 'astro/config';
import type { CacheProviderOptions } from './cache';
import { createRequestContext, runWithRequestContext } from './runtime/context';
import type { SessionDriverOptions } from './session';
import type { AzionRuntime } from './types';

export type { CacheCleanupOptions, CacheCleanupResult, CacheProviderOptions, CacheQueryOptions } from './cache';
export type { SessionCleanupOptions, SessionCleanupResult, SessionDriverOptions } from './session';
export type { AzionExecutionContext, AzionLocals, AzionRequestMetadata, AzionRuntime } from './types';

const PACKAGE_NAME = '@aziontech/presets/astro';
/** Entrypoint of the session driver: the value of `session.driver.entrypoint`. */
export const SESSION_DRIVER_ENTRYPOINT = `${PACKAGE_NAME}/session`;
/** Entrypoint of the cache provider: the value of `cache.provider.entrypoint`. */
export const CACHE_PROVIDER_ENTRYPOINT = `${PACKAGE_NAME}/cache`;
/** Image service that serves the original files: what runs where Sharp cannot. */
export const IMAGE_SERVICE_ENTRYPOINT = `${PACKAGE_NAME}/image-service`;
/**
 * File the build writes in `outDir` with what the project needs from the platform.
 * The `astro` preset of Azion reads it to check azion.config.
 */
export const BUILD_INFO_FILE = 'azion-adapter.json';
const SHARP_SERVICE = 'astro/assets/services/sharp';
/** Key the Astro dev server reads `Astro.locals` from on the Node request. */
const DEV_LOCALS = Symbol.for('astro.locals');

/**
 * Resolve conditions of the server build. An Azion Function is an isolate, so packages must resolve to their
 * `workerd`/`worker` builds (e.g. `react-dom/server.edge`) and never to their Node ones. `development|production`
 * is replaced by Vite with the mode of the build.
 */
export const SERVER_CONDITIONS = ['workerd', 'worker', 'module', 'browser', 'development|production'];

/** File name of the server entry inside `<outDir>/server/`. The `astro` preset of Azion reads it from there. */
export const SERVER_ENTRY = 'entry.mjs';

/**
 * Whether `image.service` is Astro's default: Sharp for everything.
 * A service split into `build` and `runtime` (Astro 7.4) is a choice of the project and is left alone.
 */
export function usesDefaultImageService(service: unknown): boolean {
  return (service as { entrypoint?: string } | undefined)?.entrypoint === SHARP_SERVICE;
}

/**
 * Sessions in the Object Storage bucket of the project, for `session.driver` of the Astro config.
 * The bucket must be writable by the function: `workloadsAccess: 'read_write'` in azion.config.
 */
export function objectStorageSession(options?: SessionDriverOptions): SessionDriverConfig {
  return { entrypoint: SESSION_DRIVER_ENTRYPOINT, config: options };
}

/**
 * Route cache in the memory of the isolate, the Cache API and Object Storage, for `cache.provider` of the
 * Astro config. Unless `storage` is `false`, the bucket must be writable by the function.
 */
export function objectStorageCache(options?: CacheProviderOptions): CacheProviderConfig<CacheProviderOptions> {
  return { name: 'azion', entrypoint: CACHE_PROVIDER_ENTRYPOINT, config: options };
}

export interface AzionAdapterOptions {
  /**
   * How `astro:assets` images are handled. Sharp is a native Node module and does not run in an Azion Function.
   * - `'compile'`: Sharp optimizes the images of prerendered pages during the build. Pages rendered on demand
   *   serve the original files. Needs Astro 7.4 or later.
   * - `'passthrough'`: no image is optimized. Every page serves the original files.
   * - `'custom'`: keep `image.service` of the Astro config as it is.
   *
   * Default: `'compile'` when the project uses Astro's default service and Astro supports it,
   * `'passthrough'` on older versions, and `'custom'` when the project sets a service of its own.
   */
  imageService?: 'compile' | 'passthrough' | 'custom';
}

/** Version of the `astro` package the project builds with. */
function getAstroVersion(root: URL): string | undefined {
  try {
    const require = createRequire(new URL('./package.json', root));
    return (require('astro/package.json') as { version?: string }).version;
  } catch {
    return undefined;
  }
}

/** Whether `image.service` can be split into `{ build, runtime }`, which Astro accepts since 7.4. */
export function supportsSplitImageService(astroVersion: string | undefined): boolean {
  const [major, minor] = (astroVersion ?? '').split('.').map((part) => Number.parseInt(part, 10));
  if (Number.isNaN(major) || Number.isNaN(minor)) return false;
  return major > 7 || (major === 7 && minor >= 4);
}

type ImageServiceMode = NonNullable<AzionAdapterOptions['imageService']>;

/** The image mode to apply, from the option, the service of the project and the Astro version. */
export function resolveImageServiceMode(
  option: AzionAdapterOptions['imageService'],
  service: unknown,
  astroVersion: string | undefined,
): ImageServiceMode {
  if (option === 'custom' || option === 'passthrough') return option;
  if (option === undefined && !usesDefaultImageService(service)) return 'custom';
  return supportsSplitImageService(astroVersion) ? 'compile' : 'passthrough';
}

const entrypointOf = (value: unknown) => (value as { entrypoint?: unknown } | undefined)?.entrypoint;

/** What a project needs from the platform, from its resolved Astro config. */
export function getBuildInfo(config: Pick<AstroConfig, 'session' | 'cache'>) {
  // `session: false` turns sessions off
  const session = entrypointOf((config.session || undefined)?.driver) === SESSION_DRIVER_ENTRYPOINT;
  const provider = config.cache?.provider as { entrypoint?: unknown; config?: CacheProviderOptions } | undefined;
  const cache = provider?.entrypoint === CACHE_PROVIDER_ENTRYPOINT;
  const cacheInStorage = cache && provider?.config?.storage !== false;
  return {
    adapter: PACKAGE_NAME,
    version: 1,
    session,
    cache,
    /** Access the function needs to the bucket of the project. */
    storageAccess: session || cacheInStorage ? ('read_write' as const) : ('read_only' as const),
  };
}

export function getAdapter(): AstroAdapter {
  return {
    name: PACKAGE_NAME,
    entrypointResolution: 'auto',
    serverEntrypoint: `${PACKAGE_NAME}/server`,
    adapterFeatures: {
      // Always write <outDir>/client and <outDir>/server, even when every page is prerendered:
      // the preset deploys that layout.
      buildOutput: 'server',
      middlewareMode: 'classic',
    },
    supportedAstroFeatures: {
      staticOutput: 'stable',
      hybridOutput: 'stable',
      serverOutput: 'stable',
      envGetSecret: 'stable',
      i18nDomains: 'unsupported',
      sharpImageService: {
        support: 'limited',
        message:
          'Sharp does not run in Azion Functions. It optimizes the images of prerendered pages during the build; ' +
          'pages rendered on demand serve the original files.',
        suppress: 'default',
      },
    },
  };
}

/**
 * Astro adapter for the Azion Web Platform.
 *
 * The build writes the static files to `<outDir>/client` and the server to `<outDir>/server/entry.mjs`.
 * Deploy it with the Azion CLI and the `astro` preset.
 */
export default function azion(options: AzionAdapterOptions = {}): AstroIntegration {
  let outDir: URL | undefined;
  let buildInfo: ReturnType<typeof getBuildInfo> | undefined;

  return {
    name: PACKAGE_NAME,
    hooks: {
      'astro:config:setup': ({ command, config, updateConfig, logger }) => {
        const isBuild = command === 'build';

        const imageMode = resolveImageServiceMode(
          options.imageService,
          config.image.service,
          getAstroVersion(config.root),
        );
        if (options.imageService === 'compile' && imageMode !== 'compile') {
          logger.warn("imageService: 'compile' needs Astro 7.4 or later. Images will not be optimized.");
        }
        const originalFiles = { entrypoint: IMAGE_SERVICE_ENTRYPOINT, config: {} };
        const imageService =
          imageMode === 'compile'
            ? { build: sharpImageService(), runtime: originalFiles }
            : imageMode === 'passthrough'
              ? originalFiles
              : undefined;

        // A session that never expires would never be cleaned up: give the driver the lifetime of the session
        const sessionConfig = config.session || undefined;
        const sessionDriver = sessionConfig?.driver as SessionDriverConfig | string | undefined;
        const sessionTtl = sessionConfig?.ttl;
        const sessionMaxAge =
          typeof sessionDriver === 'object' &&
          sessionDriver.entrypoint === SESSION_DRIVER_ENTRYPOINT &&
          typeof sessionTtl === 'number' &&
          sessionDriver.config?.maxAge === undefined
            ? { session: { driver: { ...sessionDriver, config: { ...sessionDriver.config, maxAge: sessionTtl } } } }
            : {};

        updateConfig({
          ...sessionMaxAge,
          build: {
            client: new URL('./client/', config.outDir),
            server: new URL('./server/', config.outDir),
            serverEntry: SERVER_ENTRY,
          },
          ...(imageService ? { image: { service: imageService } } : {}),
          // `astro dev` runs the server in Node, so the isolate settings apply to the build only
          ...(isBuild
            ? {
                vite: {
                  define: {
                    // Libraries choose their production code with this at runtime (React does)
                    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
                  },
                  ssr: {
                    // The function is one file: no import may be left for a node_modules folder
                    noExternal: true,
                    resolve: { conditions: SERVER_CONDITIONS },
                  },
                },
              }
            : {}),
        });
      },
      'astro:config:done': ({ setAdapter, config, logger }) => {
        setAdapter(getAdapter());

        outDir = config.outDir;
        buildInfo = getBuildInfo(config);
        if (buildInfo.storageAccess === 'read_write') {
          const features = [buildInfo.session && 'sessions', buildInfo.cache && 'the route cache'].filter(Boolean);
          logger.info(
            `${features.join(' and ')} ${features.length > 1 ? 'write' : 'writes'} to Object Storage: ` +
              'the storage of azion.config needs ' +
              "workloadsAccess: 'read_write'.",
          );
        }
      },
      'astro:build:done': async () => {
        if (!outDir || !buildInfo) return;
        await writeFile(new URL(BUILD_INFO_FILE, outDir), `${JSON.stringify(buildInfo, null, 2)}\n`);
      },
      'astro:server:setup': ({ server }) => {
        // `astro dev`: give pages the same `Astro.locals.azion` shape they get on Azion,
        // and make it the runtime `getRuntime()` returns while the request is handled
        server.middlewares.use((request, _response, next) => {
          const runtime: AzionRuntime = { env: process.env, ctx: { waitUntil() {} }, metadata: {} };
          (request as unknown as Record<symbol, unknown>)[DEV_LOCALS] = { azion: runtime };
          runWithRequestContext(createRequestContext(runtime), next);
        });
      },
    },
  };
}
