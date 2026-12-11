import { BuildConfiguration, BuildContext } from '@aziontech/config';
import { exec, getPackageManager } from '@aziontech/utils/node';
import { existsSync } from 'fs';
import { mkdir } from 'fs/promises';
import {
  assertAzionConfigAllowsWrites,
  assertAzionConfigMatchesMode,
  AZION_ADAPTER,
  findOtherAdapter,
  getAstroSsrPaths,
  parseOutDir,
  readAstroConfigSource,
  usesAzionAdapter,
} from './ssr';

async function runFrameworkBuild(): Promise<void> {
  const packageManager = await getPackageManager();
  await exec(`${packageManager} run build`, {
    scope: 'Astro',
    verbose: true,
  });
}

/**
 * SSR mode: the project uses the `@aziontech/presets/astro` adapter.
 * Runs the Astro build and checks it left the server entry and the client folder where the preset config points.
 */
async function prebuildSsr(outDir: string, ctx: BuildContext): Promise<void> {
  const { serverEntry, clientDir } = getAstroSsrPaths(outDir);

  if (!ctx.skipFrameworkBuild) {
    await runFrameworkBuild();
  }

  if (!existsSync(serverEntry)) {
    throw new Error(
      `Astro server build not found at "${serverEntry}". ` +
        (ctx.skipFrameworkBuild
          ? 'Run the build without --skip-framework-build first.'
          : `Check that the "build" script runs "astro build" and that astro.config sets "adapter: azion()" from ${AZION_ADAPTER}.`),
    );
  }
  if (!existsSync(clientDir)) {
    throw new Error(`Astro client build not found at "${clientDir}".`);
  }
  // Known only now: the adapter records it during the build
  assertAzionConfigAllowsWrites(outDir);
}

/** Static mode: the whole `outDir` is the site. */
async function prebuildStatic(outDir: string, source: string, ctx: BuildContext): Promise<void> {
  const otherAdapter = findOtherAdapter(source);
  if (otherAdapter) {
    console.warn(
      `[Astro] astro.config uses ${otherAdapter}, so the project is deployed as a static site and its on-demand ` +
        `pages will not work. To render pages on demand on Azion, replace it with ${AZION_ADAPTER}.`,
    );
  }

  // If skipFrameworkBuild is true, we need to create the dist folder
  if (ctx.skipFrameworkBuild) {
    await mkdir(outDir, { recursive: true });
    return;
  }

  await runFrameworkBuild();
}

async function prebuild(_: BuildConfiguration, ctx: BuildContext): Promise<void> {
  try {
    const source = readAstroConfigSource() ?? '';
    const outDir = parseOutDir(source);

    if (usesAzionAdapter(source)) {
      assertAzionConfigMatchesMode('ssr', outDir);
      await prebuildSsr(outDir, ctx);
    } else {
      assertAzionConfigMatchesMode('static', outDir);
      await prebuildStatic(outDir, source, ctx);
    }
  } catch (error) {
    // eslint-disable-next-line preserve-caught-error -- message already embeds the original error
    throw new Error(`Error during Astro prebuild: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export default prebuild;
