import type { AzionBuildPreset } from '@aziontech/config';
import config from './config';
import configV6 from './config.v6';
import metadata from './metadata';
import prebuild from './prebuild';

/**
 * TanStack Start (React or Solid) without Nitro.
 * Deploys the standard `vite build` output: `dist/client` goes to Object Storage and
 * `dist/server/server.js` runs in an Azion Function behind a generated wrapper.
 */
export const tanstackStart: AzionBuildPreset = { config, configs: { 4: config, 6: configV6 }, metadata, prebuild };
