import type { AzionBuild, AzionConfig, AzionConfigV3, AzionConfigV6 } from '@aziontech/config';
import { createAstroSsrRules } from './rules.ssr';
import {
  DEFAULT_OUT_DIR,
  getAstroSsrPaths,
  getStorageAccess,
  HASHED_ASSETS_PATH,
  type AstroSsrPaths,
  type StorageAccess,
} from './ssr';

/** Output of the bundler for the server entry: it is named after the entry file (`entry.mjs`). */
const FUNCTION_PATH = './functions/entry.js';
/** The hashed assets never change, so the cache policy of their rule can be as long as the platform allows. */
const HASHED_ASSETS_MAX_AGE = 31536000;

const build = ({ serverEntry }: AstroSsrPaths): AzionBuild =>
  ({
    entry: serverEntry,
    bundler: 'esbuild',
    preset: 'astro',
    // Astro and UI frameworks import Node built-ins (node:async_hooks, node:crypto, node:buffer, ...)
    polyfills: true,
  }) as AzionBuild;

const storageBinding = () => ({
  storage: {
    bucket: '$BUCKET_NAME',
    prefix: '$BUCKET_PREFIX',
  },
});

const cache = () => [
  {
    // Applied only to the hashed assets rule
    name: '$APPLICATION_NAME',
    browser: {
      maxAgeSeconds: HASHED_ASSETS_MAX_AGE,
    },
    edge: {
      maxAgeSeconds: HASHED_ASSETS_MAX_AGE,
    },
  },
];

const functionsInstances = () => [
  {
    name: '$FUNCTION_INSTANCE_NAME',
    ref: '$FUNCTION_NAME',
  },
];

export function createSsrConfig(paths: AstroSsrPaths, access: StorageAccess = 'read_only'): AzionConfig {
  return {
    build: build(paths),
    storage: [
      {
        name: '$BUCKET_NAME',
        prefix: '$BUCKET_PREFIX',
        dir: paths.clientDir,
        // read_write only when sessions or the route cache are kept in the bucket
        workloadsAccess: access,
      },
    ],
    connectors: [
      {
        name: '$CONNECTOR_NAME',
        active: true,
        type: 'storage',
        attributes: {
          bucket: '$BUCKET_NAME',
          prefix: '$BUCKET_PREFIX',
        },
      },
    ],
    functions: [
      {
        name: '$FUNCTION_NAME',
        path: FUNCTION_PATH,
        bindings: storageBinding(),
      },
    ],
    applications: [
      {
        name: '$APPLICATION_NAME',
        cache: cache(),
        rules: createAstroSsrRules({ withActive: true }),
        functionsInstances: functionsInstances(),
      },
    ],
    workloads: [
      {
        name: '$WORKLOAD_NAME',
        active: true,
        infrastructure: 1,
        deployments: [
          {
            name: '$DEPLOYMENT_NAME',
            current: true,
            active: true,
            strategy: {
              type: 'default',
              attributes: {
                application: '$APPLICATION_NAME',
              },
            },
          },
        ],
      },
    ],
  };
}

export function createSsrConfigV6(paths: AstroSsrPaths, access: StorageAccess = 'read_only'): AzionConfigV6 {
  return {
    version: 6,
    build: build(paths),
    storage: [
      {
        name: '$BUCKET_NAME',
        prefix: '$BUCKET_PREFIX',
        dir: paths.clientDir,
        // read_write only when sessions or the route cache are kept in the bucket
        workloadsAccess: access,
      },
    ],
    connectors: [
      {
        name: '$CONNECTOR_NAME',
        type: 'storage',
        attributes: {
          bucket: '$BUCKET_NAME',
          prefix: '$BUCKET_PREFIX',
        },
      },
    ],
    functions: [
      {
        name: '$FUNCTION_NAME',
        path: FUNCTION_PATH,
        bindings: storageBinding(),
      },
    ],
    applications: [
      {
        name: '$APPLICATION_NAME',
        cache: cache(),
        rules: createAstroSsrRules({ withActive: false }),
        functionsInstances: functionsInstances(),
      },
    ],
    environments: [
      {
        name: '$ENVIRONMENT_NAME',
        deploymentPolicy: 'single_version',
      },
    ],
    // the application a deployment serves is set by the Azion CLI when it creates the release
    deployments: [
      {
        name: '$DEPLOYMENT_NAME',
        bindingPolicy: 'FLEXIBLE',
      },
    ],
    workloads: [
      {
        name: '$WORKLOAD_NAME',
        infrastructure: 1,
        bindings: [
          {
            environment: '$ENVIRONMENT_NAME',
            deployment: '$DEPLOYMENT_NAME',
          },
        ],
      },
    ],
  };
}

export function createSsrConfigV3(paths: AstroSsrPaths): AzionConfigV3 {
  const origin = () => ({ name: 'origin-storage-default', type: 'object_storage' as const });
  return {
    version: 3,
    build: {
      entry: paths.serverEntry,
      bundler: 'esbuild',
      preset: 'astro',
      polyfills: true,
    },
    origin: [{ ...origin(), dir: paths.clientDir }],
    functions: [
      {
        name: 'entry',
        path: FUNCTION_PATH,
      },
    ],
    rules: {
      request: [
        {
          name: 'Deliver Hashed Assets',
          description: 'Deliver the assets Astro content-hashes from storage',
          criteria: [
            {
              variable: '${uri}',
              operator: 'starts_with',
              conditional: 'if',
              inputValue: HASHED_ASSETS_PATH,
            },
          ],
          behavior: {
            setOrigin: origin(),
            deliver: true,
          },
        },
        {
          name: 'Execute Astro Function',
          match: '^/',
          behavior: {
            runFunction: 'entry',
            forwardCookies: true,
          },
        },
      ],
    },
  } as AzionConfigV3;
}

export interface AstroSsrConfigs {
  3: AzionConfigV3;
  4: AzionConfig;
  6: AzionConfigV6;
}

const configsByProject = new Map<string, AstroSsrConfigs>();

/**
 * SSR configs of the project in the current directory, for each config version.
 * The same objects are returned for the same `outDir` and bucket access, so `configs[4]` is always the default `config`.
 *
 * The v3 config has no bucket access setting: sessions and the route cache in Object Storage need v4 or later.
 */
export function getSsrConfigs(
  paths: AstroSsrPaths = getAstroSsrPaths(),
  access: StorageAccess = getStorageAccess(),
): AstroSsrConfigs {
  const key = `${paths.outDir}|${access}`;
  let configs = configsByProject.get(key);
  if (!configs) {
    configs = { 3: createSsrConfigV3(paths), 4: createSsrConfig(paths, access), 6: createSsrConfigV6(paths, access) };
    configsByProject.set(key, configs);
  }
  return configs;
}

export { DEFAULT_OUT_DIR };
