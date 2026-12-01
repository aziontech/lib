import type { AzionRules } from '@aziontech/config';

export const ENTRY = 'dist/azion/index.js';
export const CLIENT_DIR = './dist/client';

/**
 * Points the esbuild config of the function at the server builds of its dependencies.
 *
 * Start's server build leaves its dependencies as bare imports, and the Azion bundler resolves them
 * with `platform: 'browser'`. That picks client code for a server runtime:
 * - `@tanstack/router-core/isServer` resolves to `false`, so the router builds a browser history
 *   during SSR. The `worker` condition (what edge isolates use; Cloudflare sets it too) selects the
 *   server variant here, and in Solid and other libraries.
 * - React maps `worker` to `react-dom/server.browser`, which needs `MessageChannel`. Its isolate
 *   build is `react-dom/server.edge` (what Cloudflare gets through `workerd`), so it is aliased.
 * `module` is listed again because esbuild only adds it by default when no conditions are set.
 *
 * Must stay self-contained: the bundler copies it into azion.config with `Function#toString`.
 * Mutates the config in place: @aziontech/builder runs esbuild with the object it passed in,
 * so a returned copy would be ignored.
 */
export function extendEsbuildConfig<T>(config: T): T {
  const esbuildConfig = config as { conditions?: string[]; alias?: Record<string, string> };
  const conditions = esbuildConfig.conditions ?? ['module'];
  esbuildConfig.conditions = conditions.includes('worker') ? conditions : [...conditions, 'worker'];
  esbuildConfig.alias = { 'react-dom/server': 'react-dom/server.edge', ...esbuildConfig.alias };
  return config;
}

/**
 * Request rules shared by the v4 and v6 configs.
 *
 * 1. `/assets/*` (Vite's hashed bundles) is delivered straight from Object Storage with a long
 *    cache, so the hot path never starts the function.
 * 2. Everything else runs the function. The generated wrapper serves the remaining files of
 *    `dist/client` (public files, prerendered pages) from storage and hands the rest to
 *    TanStack Start: SSR pages, server routes and `/_serverFn/*` calls. Routing by file
 *    extension here would break server routes such as `/sitemap.xml` or `/api/data.json`.
 */
export const createTanStackStartRules = ({ withActive }: { withActive: boolean }): AzionRules => {
  const active = withActive ? { active: true } : {};
  return {
    request: [
      {
        name: 'Deliver Hashed Assets',
        description: 'Deliver Vite hashed assets from storage with an immutable cache policy',
        ...active,
        criteria: [
          [
            {
              variable: '${uri}',
              conditional: 'if',
              operator: 'starts_with',
              argument: '/assets/',
            },
          ],
        ],
        behaviors: [
          {
            type: 'set_connector',
            attributes: {
              value: '$CONNECTOR_NAME',
            },
          },
          {
            type: 'set_cache_policy',
            attributes: {
              value: '$APPLICATION_NAME',
            },
          },
          {
            type: 'deliver',
          },
        ],
      },
      {
        name: 'Execute TanStack Start Function',
        description: 'Run SSR, server routes and server functions in the TanStack Start function',
        ...active,
        criteria: [
          [
            {
              variable: '${uri}',
              conditional: 'if',
              operator: 'matches',
              argument: '^/',
            },
          ],
        ],
        behaviors: [
          {
            type: 'run_function',
            attributes: {
              value: '$FUNCTION_NAME',
            },
          },
          {
            type: 'forward_cookies',
          },
        ],
      },
    ],
  } as AzionRules;
};
