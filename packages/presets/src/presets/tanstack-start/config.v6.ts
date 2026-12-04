import type { AzionBuild, AzionConfigV6 } from '@aziontech/config';
import { CLIENT_DIR, createTanStackStartRules, ENTRY, extendEsbuildConfig } from './rules';

const config: AzionConfigV6 = {
  version: 6,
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
      rules: createTanStackStartRules({ withActive: false }),
      functionsInstances: [
        {
          name: '$FUNCTION_INSTANCE_NAME',
          ref: '$FUNCTION_NAME',
        },
      ],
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

export default config;
