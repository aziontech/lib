import type { AzionBuild, AzionConfig } from '@aziontech/config';
import { CLIENT_DIR, createTanStackStartRules, ENTRY, extendEsbuildConfig } from './rules';

const config: AzionConfig = {
  build: {
    entry: ENTRY,
    polyfills: true,
    bundler: 'esbuild',
    preset: 'tanstack-start',
    extend: extendEsbuildConfig,
  } as AzionBuild,
  storage: [
    {
      name: '$BUCKET_NAME',
      prefix: '$BUCKET_PREFIX',
      dir: CLIENT_DIR,
      workloadsAccess: 'read_only',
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
      path: './functions/index.js',
      bindings: {
        storage: {
          bucket: '$BUCKET_NAME',
          prefix: '$BUCKET_PREFIX',
        },
      },
    },
  ],
  applications: [
    {
      name: '$APPLICATION_NAME',
      cache: [
        {
          // Applied only to /assets/*: Vite content-hashes these files, so they never change.
          name: '$APPLICATION_NAME',
          browser: {
            maxAgeSeconds: 31536000,
          },
          edge: {
            maxAgeSeconds: 31536000,
          },
        },
      ],
      rules: createTanStackStartRules({ withActive: true }),
      functionsInstances: [
        {
          name: '$FUNCTION_INSTANCE_NAME',
          ref: '$FUNCTION_NAME',
        },
      ],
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

export default config;
