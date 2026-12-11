import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { BuildConfiguration, BuildContext } from '@aziontech/config';
import { existsSync } from 'fs';
import { createTempProject } from '../__helpers__/tempProject';
import prebuild from './prebuild';

const skipCtx = { skipFrameworkBuild: true } as BuildContext;
const buildConfig = {} as BuildConfiguration;

const SSR_CONFIG = `import { defineConfig } from 'astro/config';
import azion from '@aziontech/presets/astro';

export default defineConfig({ output: 'server', adapter: azion() });
`;

describe('astro prebuild with skipFrameworkBuild', () => {
  let project: ReturnType<typeof createTempProject>;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
    jest.restoreAllMocks();
  });

  describe('static mode', () => {
    it('creates the dist folder when there is no previous build', async () => {
      await prebuild(buildConfig, skipCtx);

      expect(existsSync('dist')).toBe(true);
    });

    it('creates a custom outDir', async () => {
      project.write({ 'astro.config.mjs': "export default { outDir: './public_html' };" });

      await prebuild(buildConfig, skipCtx);

      expect(existsSync('public_html')).toBe(true);
      expect(existsSync('dist')).toBe(false);
    });

    it('warns when the project uses the adapter of another platform', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      project.write({
        'astro.config.mjs': "import node from '@astrojs/node';\nexport default { output: 'server', adapter: node() };",
      });

      await prebuild(buildConfig, skipCtx);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('@astrojs/node');
      expect(String(warn.mock.calls[0][0])).toContain('@aziontech/presets/astro');
    });

    it('fails when azion.config was generated for the SSR mode', async () => {
      project.write({
        'astro.config.mjs': 'export default {};',
        'azion.config.mjs': "export default { storage: [{ name: 'site', prefix: '1', dir: './dist/client' }] };",
      });

      await expect(prebuild(buildConfig, skipCtx)).rejects.toThrow(
        'azion.config was generated for the SSR mode (its storage is "dist/client"), but astro.config does not use ' +
          '@aziontech/presets/astro. Delete azion.config and run the build again',
      );
    });

    it('accepts an azion.config that stores another folder', async () => {
      project.write({
        'astro.config.mjs': "export default { outDir: './public_html' };",
        'azion.config.mjs': "export default { storage: [{ name: 'site', prefix: '1', dir: './public_html' }] };",
      });

      await expect(prebuild(buildConfig, skipCtx)).resolves.toBeUndefined();
    });

    it('does not warn for a plain static project', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      project.write({ 'astro.config.mjs': 'export default {};' });

      await prebuild(buildConfig, skipCtx);

      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('SSR mode', () => {
    it('accepts the build the adapter wrote', async () => {
      project.write({
        'astro.config.mjs': SSR_CONFIG,
        'dist/server/entry.mjs': 'export default { fetch() {} };',
        'dist/client/_astro/app.js': 'console.log(1)',
      });

      await expect(prebuild(buildConfig, skipCtx)).resolves.toBeUndefined();
    });

    it('does not create an empty dist: a missing server build is an error', async () => {
      project.write({ 'astro.config.mjs': SSR_CONFIG });

      await expect(prebuild(buildConfig, skipCtx)).rejects.toThrow(
        'Astro server build not found at "dist/server/entry.mjs". Run the build without --skip-framework-build first.',
      );
      expect(existsSync('dist')).toBe(false);
    });

    it('fails when the client folder is missing', async () => {
      project.write({ 'astro.config.mjs': SSR_CONFIG, 'dist/server/entry.mjs': 'export default {};' });

      await expect(prebuild(buildConfig, skipCtx)).rejects.toThrow('Astro client build not found at "./dist/client".');
    });

    it('fails when azion.config was generated for the static mode', async () => {
      project.write({
        'astro.config.mjs': SSR_CONFIG,
        'azion.config.mjs': "export default { storage: [{ name: 'site', prefix: '1', dir: './dist' }] };",
        'dist/server/entry.mjs': 'export default {};',
        'dist/client/robots.txt': '',
      });

      await expect(prebuild(buildConfig, skipCtx)).rejects.toThrow(
        'azion.config was generated for a static site: its storage is "dist", and the adapter writes the static ' +
          'files to "dist/client". Delete azion.config and run the build again',
      );
    });

    it('accepts the azion.config generated for the SSR mode', async () => {
      project.write({
        'astro.config.mjs': SSR_CONFIG,
        'azion.config.mjs': "export default { storage: [{ name: 'site', prefix: '1', dir: './dist/client' }] };",
        'dist/server/entry.mjs': 'export default {};',
        'dist/client/robots.txt': '',
      });

      await expect(prebuild(buildConfig, skipCtx)).resolves.toBeUndefined();
    });

    it('fails when the build keeps sessions in Object Storage and azion.config has a read-only bucket', async () => {
      project.write({
        'astro.config.mjs': SSR_CONFIG,
        'azion.config.mjs':
          "export default { storage: [{ name: 'site', prefix: '1', dir: './dist/client', workloadsAccess: 'read_only' }] };",
        'dist/server/entry.mjs': 'export default {};',
        'dist/client/robots.txt': '',
        'dist/azion-adapter.json': JSON.stringify({ session: true, cache: false, storageAccess: 'read_write' }),
      });

      await expect(prebuild(buildConfig, skipCtx)).rejects.toThrow(
        'The project keeps sessions in Object Storage, but the storage of azion.config has workloadsAccess: ' +
          "'read_only'. Set it to 'read_write' and run the build again.",
      );
    });

    it('accepts a writable bucket, and a read-only one when nothing is written to it', async () => {
      const build = {
        'astro.config.mjs': SSR_CONFIG,
        'dist/server/entry.mjs': 'export default {};',
        'dist/client/robots.txt': '',
      };
      const azionConfig = (access: string) =>
        `export default { storage: [{ name: 'site', prefix: '1', dir: './dist/client', workloadsAccess: '${access}' }] };`;

      project.write({
        ...build,
        'azion.config.mjs': azionConfig('read_write'),
        'dist/azion-adapter.json': JSON.stringify({ session: true, cache: true, storageAccess: 'read_write' }),
      });
      await expect(prebuild(buildConfig, skipCtx)).resolves.toBeUndefined();

      project.write({
        ...build,
        'azion.config.mjs': azionConfig('read_only'),
        'dist/azion-adapter.json': JSON.stringify({ session: false, cache: true, storageAccess: 'read_only' }),
      });
      await expect(prebuild(buildConfig, skipCtx)).resolves.toBeUndefined();
    });

    it('looks for the build inside a custom outDir', async () => {
      project.write({
        'astro.config.mjs': SSR_CONFIG.replace("output: 'server'", "output: 'server', outDir: 'build'"),
        'build/server/entry.mjs': 'export default {};',
        'build/client/robots.txt': '',
      });

      await expect(prebuild(buildConfig, skipCtx)).resolves.toBeUndefined();
    });
  });
});
