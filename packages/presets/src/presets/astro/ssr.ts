import { existsSync, readFileSync } from 'fs';
import { posix } from 'path';

/** Config files Astro loads, in the order it looks for them. */
export const ASTRO_CONFIG_FILES = [
  'astro.config.mjs',
  'astro.config.js',
  'astro.config.ts',
  'astro.config.mts',
  'astro.config.cjs',
  'astro.config.cts',
] as const;

/** The Astro adapter for Azion. A project that uses it is deployed in SSR mode. */
export const AZION_ADAPTER = '@aziontech/presets/astro';

export const DEFAULT_OUT_DIR = 'dist';
/** File name the adapter gives the server entry, inside `<outDir>/server/`. */
export const SERVER_ENTRY_FILE = 'entry.mjs';
/** Folder of the files Astro content-hashes, inside `<outDir>/client/`. It is `build.assets` in the Astro config. */
export const HASHED_ASSETS_PATH = '/_astro/';

/** Source of the Astro config of the project in the current directory, if it has one. */
export function readAstroConfigSource(): string | undefined {
  for (const file of ASTRO_CONFIG_FILES) {
    if (!existsSync(file)) continue;
    try {
      return readFileSync(file, 'utf-8');
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Removes block comments and whole-line comments, so that commented-out code is not read as config. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Whether the source of an Astro config imports the Azion adapter. */
export function usesAzionAdapter(source: string): boolean {
  return /['"`]@aziontech\/presets\/astro['"`]/.test(stripComments(source));
}

/** Access of the functions of the project to its bucket. */
export type StorageAccess = 'read_only' | 'read_write';

/**
 * Whether the Astro config keeps sessions or the route cache in Object Storage, with the helpers or the
 * entrypoints of the adapter. The function then writes to the bucket, which is read-only otherwise.
 */
export function usesWritableStorage(source: string): boolean {
  const code = stripComments(source);
  return (
    /\bobjectStorage(?:Session|Cache)\s*\(/.test(code) ||
    /['"`]@aziontech\/presets\/astro\/(?:session|cache)['"`]/.test(code)
  );
}

/** Bucket access the project in the current directory needs, read from its Astro config. */
export function getStorageAccess(source = readAstroConfigSource() ?? ''): StorageAccess {
  return usesWritableStorage(source) ? 'read_write' : 'read_only';
}

/** Name of another deploy adapter imported by the Astro config, if any (`@astrojs/node`, `@astrojs/cloudflare`, ...). */
export function findOtherAdapter(source: string): string | undefined {
  const match = /['"`](@astrojs\/(?:node|cloudflare|vercel|netlify))(?:\/[^'"`]*)?['"`]/.exec(stripComments(source));
  return match?.[1];
}

/** Literal `outDir` of an Astro config. Supports outDir: 'path', outDir:"path" and outDir: `path`. */
export function parseOutDir(source: string): string {
  const match = /outDir\s*:\s*['"`]([^'"`]+)['"`]/.exec(stripComments(source));
  const outDir = match?.[1].trim().replace(/^\.\//, '').replace(/\/+$/, '');
  return outDir || DEFAULT_OUT_DIR;
}

/**
 * Whether the project in the current directory renders pages on demand on Azion,
 * which is the case when its Astro config uses the `@aziontech/presets/astro` adapter.
 *
 * It is read from the config file, not from the build output: the bundler needs the answer
 * to write azion.config, before the project is built.
 */
export function isAstroSsrProject(): boolean {
  const source = readAstroConfigSource();
  return source !== undefined && usesAzionAdapter(source);
}

export interface AstroSsrPaths {
  /** `outDir` of the Astro config, relative to the project root. */
  outDir: string;
  /** Server entry written by the adapter: the entry of the Azion Function. */
  serverEntry: string;
  /** Static files, public files and prerendered pages: what goes to Object Storage. */
  clientDir: string;
}

/** Where the adapter writes the build, for an `outDir`. The adapter fixes the layout inside it. */
export function getAstroSsrPaths(outDir = parseOutDir(readAstroConfigSource() ?? '')): AstroSsrPaths {
  return {
    outDir,
    serverEntry: posix.join(outDir, 'server', SERVER_ENTRY_FILE),
    clientDir: `./${posix.join(outDir, 'client')}`,
  };
}

/** Config files of the Azion CLI, in the project root. */
const AZION_CONFIG_FILES = [
  'azion.config.js',
  'azion.config.mjs',
  'azion.config.cjs',
  'azion.config.ts',
  'azion.config.mts',
  'azion.config.cts',
] as const;

const normalizeDir = (dir: string) => dir.replace(/^\.\//, '').replace(/\/+$/, '');

/** Source of the azion.config of the project, if it has one. */
function readAzionConfigSource(): string | undefined {
  for (const file of AZION_CONFIG_FILES) {
    if (!existsSync(file)) continue;
    try {
      return readFileSync(file, 'utf-8');
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** `workloadsAccess` of the first storage declared in the azion.config of the project, if it says. */
export function readAzionConfigStorageAccess(): string | undefined {
  const match = /storage\s*:\s*\[\s*\{[^}]*?\bworkloadsAccess\s*:\s*['"`]([^'"`]+)['"`]/.exec(
    readAzionConfigSource() ?? '',
  );
  return match?.[1];
}

/** File the adapter writes in `outDir` with what the project needs from the platform. */
export const ADAPTER_BUILD_INFO_FILE = 'azion-adapter.json';

export interface AdapterBuildInfo {
  session?: boolean;
  cache?: boolean;
  storageAccess?: StorageAccess;
}

/** What the adapter recorded in the last build, if anything. Adapters before sessions and cache write no file. */
export function readAdapterBuildInfo(outDir: string): AdapterBuildInfo | undefined {
  try {
    return JSON.parse(readFileSync(posix.join(outDir, ADAPTER_BUILD_INFO_FILE), 'utf-8')) as AdapterBuildInfo;
  } catch {
    return undefined;
  }
}

/**
 * Fails when the build stores sessions or the route cache in Object Storage and azion.config gives the function
 * no write access to the bucket. azion.config is generated once, so a project that turns these features on later
 * still has the read-only storage it started with.
 */
export function assertAzionConfigAllowsWrites(outDir: string): void {
  const info = readAdapterBuildInfo(outDir);
  if (info?.storageAccess !== 'read_write') return;
  if (readAzionConfigStorageAccess() !== 'read_only') return;

  const features = [info.session && 'sessions', info.cache && 'the route cache'].filter(Boolean).join(' and ');
  throw new Error(
    `The project keeps ${features || 'data'} in Object Storage, but the storage of azion.config has ` +
      `workloadsAccess: 'read_only'. Set it to 'read_write' and run the build again.`,
  );
}

/** `dir` of the first storage declared in the azion.config of the project, if there is one. */
export function readAzionConfigStorageDir(): string | undefined {
  const match = /storage\s*:\s*\[\s*\{[^}]*?\bdir\s*:\s*['"`]([^'"`]+)['"`]/.exec(readAzionConfigSource() ?? '');
  return match ? normalizeDir(match[1]) : undefined;
}

/**
 * Fails when azion.config was generated for the other mode of the preset.
 *
 * azion.config is written on the first build and kept afterwards. If the adapter is added or removed later,
 * the file still describes the old mode. The worst case is a project that gained the adapter: the stale
 * config would upload the whole `outDir`, server code included, to Object Storage and run no function.
 */
export function assertAzionConfigMatchesMode(mode: 'ssr' | 'static', outDir: string): void {
  const storageDir = readAzionConfigStorageDir();
  if (storageDir === undefined) return;

  const staticDir = normalizeDir(outDir);
  const ssrDir = normalizeDir(getAstroSsrPaths(outDir).clientDir);
  const fix = 'Delete azion.config and run the build again to generate it for this mode.';

  if (mode === 'ssr' && storageDir === staticDir) {
    throw new Error(
      `astro.config uses ${AZION_ADAPTER}, but azion.config was generated for a static site: its storage is ` +
        `"${storageDir}", and the adapter writes the static files to "${ssrDir}". ${fix}`,
    );
  }
  if (mode === 'static' && storageDir === ssrDir) {
    throw new Error(
      `azion.config was generated for the SSR mode (its storage is "${storageDir}"), but astro.config does not ` +
        `use ${AZION_ADAPTER}. ${fix}`,
    );
  }
}
