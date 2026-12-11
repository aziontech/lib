import type { AzionRules } from '@aziontech/config';
import { HASHED_ASSETS_PATH } from './ssr';

/**
 * Request rules of the SSR mode, shared by the v4 and v6 configs.
 *
 * 1. `/_astro/*` (the files Astro content-hashes) is delivered straight from Object Storage with a long
 *    cache, so the most requested files never start the function.
 * 2. Everything else runs the function. The server entry of `@aziontech/presets/astro` serves the remaining files
 *    of `<outDir>/client` (public files and prerendered pages) from storage and hands the rest to Astro:
 *    on-demand pages, endpoints, actions and server islands. Routing by file extension here would break
 *    endpoints such as `/sitemap.xml` or `/api/data.json`.
 */
export const createAstroSsrRules = ({ withActive }: { withActive: boolean }): AzionRules => {
  const active = withActive ? { active: true } : {};
  return {
    request: [
      {
        name: 'Deliver Hashed Assets',
        description: 'Deliver the assets Astro content-hashes from storage, with a long cache policy',
        ...active,
        criteria: [
          [
            {
              variable: '${uri}',
              conditional: 'if',
              operator: 'starts_with',
              argument: HASHED_ASSETS_PATH,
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
        name: 'Execute Astro Function',
        description: 'Run on-demand pages and endpoints, and serve the other static files, in the Astro function',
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
