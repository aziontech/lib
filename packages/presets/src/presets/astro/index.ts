import type { AzionBuildPreset } from '@aziontech/config';
import config from './config';
import { getSsrConfigs } from './config.ssr';
import configV3 from './config.v3';
import configV6 from './config.v6';
import handler from './handler';
import metadata from './metadata';
import prebuild from './prebuild';
import { isAstroSsrProject } from './ssr';

const staticConfigs = { 3: configV3, 4: config, 6: configV6 };

/**
 * Astro, in two modes that the project itself selects:
 *
 * - **Static** (default): the whole `outDir` goes to Object Storage and is delivered by request rules.
 * - **SSR**: when the Astro config uses the `@aziontech/presets/astro` adapter, `<outDir>/client` goes to Object Storage
 *   and `<outDir>/server/entry.mjs` runs in an Azion Function.
 *
 * The mode is read from the Astro config each time a property is used, because the bundler asks for the config
 * (to write azion.config) before it runs the prebuild. That is why these are getters, not plain values.
 */
export const astro: AzionBuildPreset = {
  get config() {
    return isAstroSsrProject() ? getSsrConfigs()[4] : config;
  },
  get configs() {
    return isAstroSsrProject() ? getSsrConfigs() : staticConfigs;
  },
  /** The static mode mounts the site from storage. In SSR mode the entry is the server build, in `build.entry`. */
  get handler() {
    return isAstroSsrProject() ? undefined : handler;
  },
  metadata,
  prebuild,
};
