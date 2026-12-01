import { AzionPrebuildResult, BuildConfiguration, BuildContext } from '@aziontech/config';
import { exec, getPackageManager } from '@aziontech/utils/node';
import { existsSync } from 'fs';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { join, posix, relative } from 'path';
import { glob } from 'tinyglobby';
import { readViteOutDir } from '../../shared/viteBuildOutput';
import { createWorkerSource } from './worker';

const DEFAULT_OUT_DIR = 'dist';
const VITE_CONFIG_FILES = ['vite.config.ts', 'vite.config.js', 'vite.config.mts', 'vite.config.mjs'];

/** Fails early, with the fix, when the project is set up for another deploy target. */
async function assertNoOtherAdapter(): Promise<void> {
  for (const file of VITE_CONFIG_FILES) {
    if (!existsSync(file)) continue;
    const source = await readFile(file, 'utf-8');
    if (/from\s+['"]nitro\/vite['"]/.test(source)) {
      throw new Error(
        `${file} uses the Nitro Vite plugin, which writes the server to .output/ instead of dist/server/. ` +
          'Remove nitro() to use the "tanstack-start" preset, or keep it and use the "nitro" preset.',
      );
    }
    if (/@cloudflare\/vite-plugin/.test(source)) {
      throw new Error(
        `${file} uses @cloudflare/vite-plugin, which rewrites the server build for Workers. ` +
          'Remove cloudflare() from the plugins to build for Azion.',
      );
    }
    return;
  }
}

/** Every file of the client build, as the URL path it is served at ("/favicon.svg"). */
async function listClientFiles(clientDir: string): Promise<string[]> {
  const files = await glob('**/*', { cwd: clientDir, dot: true, onlyFiles: true });
  return files
    .map((file) => `/${file.split('\\').join('/')}`)
    .filter((file) => !file.endsWith('/.assetsignore'))
    .sort();
}

/**
 * Prebuild for TanStack Start:
 * 1. runs the project's own build (`vite build`), unchanged;
 * 2. checks it produced `<outDir>/client` and `<outDir>/server/server.js`;
 * 3. writes `<outDir>/azion/index.js`, an Azion Function entry that serves the client
 *    files from Object Storage and passes every other request to Start's `fetch` handler.
 */
async function prebuild(buildConfig: BuildConfiguration, ctx: BuildContext): Promise<AzionPrebuildResult | void> {
  await assertNoOtherAdapter();

  if (!ctx.skipFrameworkBuild) {
    const packageManager = await getPackageManager();
    await exec(`${packageManager} run build`, {
      scope: 'TanStack Start',
      verbose: true,
    });
  }

  const outDir = (await readViteOutDir()) ?? DEFAULT_OUT_DIR;
  const clientDir = join(outDir, 'client');
  const serverEntry = join(outDir, 'server', 'server.js');
  const workerFile = join(outDir, 'azion', 'index.js');

  if (!existsSync(serverEntry)) {
    throw new Error(
      `TanStack Start server build not found at "${serverEntry}". ` +
        (ctx.skipFrameworkBuild
          ? 'Run the build without --skip-framework-build first.'
          : 'Check that the "build" script runs "vite build" with the tanstackStart() plugin.'),
    );
  }
  if (!existsSync(clientDir)) {
    throw new Error(`TanStack Start client build not found at "${clientDir}".`);
  }

  const assets = await listClientFiles(clientDir);
  const serverImport = posix.join(
    relative(join(outDir, 'azion'), join(outDir, 'server')).split('\\').join('/'),
    'server.js',
  );

  await mkdir(join(outDir, 'azion'), { recursive: true });
  await writeFile(workerFile, createWorkerSource({ serverImport: `./${serverImport}`, assets }), 'utf-8');

  // A custom vite `build.outDir` moves the generated entry; keep the preset pointing at it.
  if (outDir !== DEFAULT_OUT_DIR) {
    for (const presetConfig of [buildConfig.preset.config, ...Object.values(buildConfig.preset.configs ?? {})]) {
      if (presetConfig?.build) presetConfig.build.entry = workerFile;
    }
    console.warn(
      `[TanStack Start] build.outDir is "${outDir}": set build.entry to "${workerFile}" and the storage dir to ` +
        `"./${clientDir}" in azion.config.`,
    );
  }

  return {
    filesToInject: [],
    injection: {
      globals: {},
    },
    bundler: {
      defineVars: {
        // Start reads these at runtime; the Azion Function always runs the production build.
        'process.env.NODE_ENV': JSON.stringify('production'),
        'process.env.TSS_PRERENDERING': JSON.stringify('false'),
        'process.env.TSS_DEV_SERVER': JSON.stringify('false'),
      },
      plugins: [],
    },
  };
}

export default prebuild;
