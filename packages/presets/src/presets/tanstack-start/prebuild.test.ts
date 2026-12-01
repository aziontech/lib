import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { BuildConfiguration, BuildContext } from '@aziontech/config';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { createTempProject } from '../__helpers__/tempProject';
import config from './config';
import configV6 from './config.v6';
import prebuild from './prebuild';
import { extendEsbuildConfig } from './rules';

const skipCtx = { skipFrameworkBuild: true } as BuildContext;

const VITE_CONFIG = `import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import { defineConfig } from 'vite';
export default defineConfig({ plugins: [tanstackStart()] });
`;

// A stand-in for Start's dist/server/server.js: echoes what it received.
const FAKE_SERVER = `export default {
  async fetch(request, opts) {
    return new Response('ssr:' + new URL(request.url).pathname, {
      headers: { 'x-has-context': String(Boolean(opts?.context?.azion)) },
    });
  },
};
`;

const createBuildConfig = () =>
  ({
    preset: {
      config: { build: { ...config.build } },
      configs: { 4: { build: { ...config.build } }, 6: { build: { ...configV6.build } } },
    },
  }) as unknown as BuildConfiguration;

describe('tanstack-start prebuild', () => {
  let project: ReturnType<typeof createTempProject>;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
    jest.restoreAllMocks();
  });

  it('writes dist/azion/index.js importing the server build and listing the client files', async () => {
    project.write({
      'vite.config.ts': VITE_CONFIG,
      'dist/server/server.js': FAKE_SERVER,
      'dist/client/favicon.svg': '<svg/>',
      'dist/client/assets/main-abc123.js': 'console.log(1)',
      'dist/client/about/index.html': '<html>about</html>',
    });

    const result = await prebuild(createBuildConfig(), skipCtx);

    const worker = readFileSync(join(project.root, 'dist/azion/index.js'), 'utf-8');
    expect(worker).toContain('import server from "./../server/server.js"');
    expect(worker).toContain('["/about/index.html","/assets/main-abc123.js","/favicon.svg"]');
    expect(result?.bundler.defineVars['process.env.NODE_ENV']).toBe('"production"');
  });

  it('fails with the fix when the server build is missing', async () => {
    project.write({ 'vite.config.ts': VITE_CONFIG, 'dist/client/favicon.svg': '<svg/>' });

    await expect(prebuild(createBuildConfig(), skipCtx)).rejects.toThrow(
      'Run the build without --skip-framework-build first.',
    );
  });

  it('points to the nitro preset when the project builds through Nitro', async () => {
    project.write({ 'vite.config.ts': `import { nitro } from 'nitro/vite';\n${VITE_CONFIG}` });

    await expect(prebuild(createBuildConfig(), skipCtx)).rejects.toThrow('use the "nitro" preset');
  });

  it('rejects the Cloudflare Vite plugin', async () => {
    project.write({ 'vite.config.ts': `import { cloudflare } from '@cloudflare/vite-plugin';\n${VITE_CONFIG}` });

    await expect(prebuild(createBuildConfig(), skipCtx)).rejects.toThrow('Remove cloudflare()');
  });

  it('follows a custom build.outDir', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    project.write({
      'vite.config.ts': `export default { build: { outDir: 'out' } };\n`,
      'out/server/server.js': FAKE_SERVER,
      'out/client/favicon.svg': '<svg/>',
    });
    const buildConfig = createBuildConfig();

    await prebuild(buildConfig, skipCtx);

    expect(project.list('out/azion')).toEqual(['index.js']);
    expect(buildConfig.preset.config.build?.entry).toBe(join('out', 'azion', 'index.js'));
    expect(buildConfig.preset.configs?.[6]?.build?.entry).toBe(join('out', 'azion', 'index.js'));
  });

  describe('generated worker', () => {
    const storage: Record<string, string> = {
      '/favicon.svg': '<svg/>',
      '/assets/main-abc123.js': 'console.log(1)',
      '/about/index.html': '<html>about</html>',
    };

    const loadWorker = async () => {
      project.write({
        'vite.config.ts': VITE_CONFIG,
        'dist/server/server.js': FAKE_SERVER,
        ...Object.fromEntries(Object.entries(storage).map(([path, body]) => [`dist/client${path}`, body])),
      });
      await prebuild(createBuildConfig(), skipCtx);

      // Object Storage is read through file:// URLs in the Azion runtime
      jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const { pathname } = new URL(String(input));
        return pathname in storage ? new Response(storage[pathname]) : new Response('missing', { status: 404 });
      });

      const url = `${pathToFileURL(join(project.root, 'dist/azion/index.js')).href}?t=${Date.now()}`;
      return (await import(url)).default as {
        fetch: (request: Request, env?: unknown, ctx?: unknown) => Promise<Response>;
      };
    };

    it('serves client files from storage with cache headers by path', async () => {
      const worker = await loadWorker();

      const hashed = await worker.fetch(new Request('https://app.test/assets/main-abc123.js'));
      expect(await hashed.text()).toBe('console.log(1)');
      expect(hashed.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
      expect(hashed.headers.get('cache-control')).toContain('immutable');

      const publicFile = await worker.fetch(new Request('https://app.test/favicon.svg'));
      expect(publicFile.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    });

    it('serves prerendered pages for their directory path', async () => {
      const worker = await loadWorker();

      for (const path of ['/about', '/about/']) {
        const response = await worker.fetch(new Request(`https://app.test${path}`));
        expect(await response.text()).toBe('<html>about</html>');
      }
    });

    it('hands everything else to Start with the Azion context', async () => {
      const worker = await loadWorker();

      for (const [method, path] of [
        ['GET', '/products?q=waf'],
        ['GET', '/_serverFn/abc'],
        ['POST', '/favicon.svg'],
      ]) {
        const response = await worker.fetch(new Request(`https://app.test${path}`, { method }), {}, {});
        expect(await response.text()).toBe(`ssr:${path.split('?')[0]}`);
        expect(response.headers.get('x-has-context')).toBe('true');
      }
    });
  });
});

describe('tanstack-start esbuild extend', () => {
  it('adds the worker condition and the React edge alias in place', () => {
    const esbuildConfig: { conditions?: string[]; alias?: Record<string, string> } = {};

    expect(extendEsbuildConfig(esbuildConfig)).toBe(esbuildConfig);
    expect(esbuildConfig.conditions).toEqual(['module', 'worker']);
    expect(esbuildConfig.alias).toEqual({ 'react-dom/server': 'react-dom/server.edge' });
  });

  it('keeps conditions and aliases already set', () => {
    const esbuildConfig = { conditions: ['worker', 'custom'], alias: { 'react-dom/server': './mine.js' } };

    extendEsbuildConfig(esbuildConfig);

    expect(esbuildConfig).toEqual({ conditions: ['worker', 'custom'], alias: { 'react-dom/server': './mine.js' } });
  });

  it('survives being copied into azion.config as source', () => {
    // The bundler writes functions of the preset config into azion.config with Function#toString.
    const copied = new Function(`return (${extendEsbuildConfig.toString()})`)() as typeof extendEsbuildConfig;
    const esbuildConfig: { conditions?: string[] } = {};

    copied(esbuildConfig);

    expect(esbuildConfig.conditions).toEqual(['module', 'worker']);
  });
});
