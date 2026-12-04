import { describe, expect, it } from '@jest/globals';
import { build } from 'esbuild';
import path from 'node:path';
import nodeStream from 'node:stream';
import { inherits } from 'node:util';

const polyfillPath = new URL('./stream.polyfills.js', import.meta.url).pathname;

type StreamPolyfill = typeof nodeStream & { call(thisArg: unknown, ...args: unknown[]): unknown };
type LegacyReadable = { readable: boolean; on: unknown; pipe: unknown };

// Same use as readable-stream@3 (winston, ...): `module.exports = require('stream')`, then `Stream.call(this)`
// and `inherits(Readable, Stream)`.
function expectCallableLikeNodeStream(Stream: StreamPolyfill) {
  expect(typeof Stream).toBe('function');
  expect(Stream.Readable).toBe(nodeStream.Readable);
  expect(Stream.Duplex).toBe(nodeStream.Duplex);
  expect(Stream.Transform).toBe(nodeStream.Transform);
  expect(Stream.PassThrough).toBe(nodeStream.PassThrough);
  expect(Stream.Writable).toBe(nodeStream.Writable);
  expect(Stream.Stream).toBe(nodeStream.Stream);
  expect(Stream.pipeline).toBe(nodeStream.pipeline);
  expect(Stream.prototype).toBe(nodeStream.prototype);

  function LegacyReadableCtor(this: LegacyReadable) {
    Stream.call(this);
    this.readable = true;
  }
  inherits(LegacyReadableCtor, Stream as unknown as typeof nodeStream.Stream);

  const instance = new (LegacyReadableCtor as unknown as new () => LegacyReadable)();
  expect(instance.readable).toBe(true);
  expect(instance).toBeInstanceOf(nodeStream.Stream);
  expect(typeof instance.on).toBe('function');
  expect(typeof instance.pipe).toBe('function');
}

describe('stream polyfill (context)', () => {
  it('is callable and keeps the node:stream exports', async () => {
    const { default: Stream } = await import('./context/stream.context.js');
    expectCallableLikeNodeStream(Stream as unknown as StreamPolyfill);
  });
});

describe('stream polyfill (dev server)', () => {
  // Bundles the polyfill like the dev build does: `stream` resolves to the polyfill file, which reads the real
  // node:stream of the host from STREAM_CONTEXT (defined by runtime.env.js on the local server).
  async function bundleAndRun(entry: string): Promise<Record<string, unknown>> {
    const result = await build({
      stdin: { contents: entry, resolveDir: path.dirname(polyfillPath), loader: 'js' },
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      logLevel: 'silent',
      plugins: [
        {
          name: 'stream-polyfill',
          setup(b) {
            b.onResolve({ filter: /^(node:)?stream$/ }, () => ({ path: polyfillPath }));
          },
        },
      ],
    });
    const module = { exports: {} as Record<string, unknown> };
    new Function('module', 'exports', 'STREAM_CONTEXT', result.outputFiles[0].text)(module, module.exports, nodeStream);
    return module.exports;
  }

  it('require("stream") returns a callable Stream with the node:stream exports', async () => {
    const exported = await bundleAndRun(`module.exports = { Stream: require('stream') };`);
    expectCallableLikeNodeStream(exported.Stream as StreamPolyfill);
  });

  it('keeps the default and named imports', async () => {
    const exported = await bundleAndRun(`
      import stream, { Readable, Duplex, pipeline } from 'stream';
      module.exports = { stream, Readable, Duplex, pipeline };
    `);
    expect(typeof exported.stream).toBe('function');
    expect(exported.Readable).toBe(nodeStream.Readable);
    expect(exported.Duplex).toBe(nodeStream.Duplex);
    expect(exported.pipeline).toBe(nodeStream.pipeline);
  });

  it('keeps the pipeline and the promises API', async () => {
    const exported = await bundleAndRun(`module.exports = { Stream: require('stream') };`);
    const Stream = exported.Stream as StreamPolyfill;
    expect(Stream.promises).toBe(nodeStream.promises);
    expect(Stream.finished).toBe(nodeStream.finished);
  });
});
