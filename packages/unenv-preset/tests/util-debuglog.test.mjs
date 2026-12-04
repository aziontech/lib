import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import util, { debug, debuglog } from '../src/polyfills/node/util.js';

// unenv's debuglog is always enabled, so readable-stream@3 (winston) printed "[stream] ..." on every request.
// In Node.js it is off unless the section is listed in NODE_DEBUG.
describe('util: debuglog follows NODE_DEBUG', () => {
  const original = process.env.NODE_DEBUG;

  afterEach(() => {
    if (original === undefined) delete process.env.NODE_DEBUG;
    else process.env.NODE_DEBUG = original;
    mock.restoreAll();
  });

  const output = (section) => {
    const calls = mock.method(console, 'debug', () => {});
    debuglog(section)('message %s', 'param');
    return calls.mock.calls.map((call) => call.arguments);
  };

  it('is disabled when NODE_DEBUG is not set', () => {
    delete process.env.NODE_DEBUG;
    assert.equal(debuglog('stream').enabled, false);
    assert.deepEqual(output('stream'), []);
  });

  it('is enabled for the sections listed in NODE_DEBUG', () => {
    process.env.NODE_DEBUG = 'http, stream';
    assert.equal(debuglog('stream').enabled, true);
    assert.equal(debuglog('http').enabled, true);
    assert.equal(debuglog('fs').enabled, false);
    assert.deepEqual(output('stream'), [['[stream] message %s', 'param']]);
  });

  it('matches case-insensitively and with wildcards', () => {
    process.env.NODE_DEBUG = 'STREAM,http*';
    assert.equal(debuglog('stream').enabled, true);
    assert.equal(debuglog('http2').enabled, true);
    assert.equal(debuglog('net').enabled, false);
  });

  it('does not treat the section as a regular expression', () => {
    process.env.NODE_DEBUG = 'a.c';
    assert.equal(debuglog('a.c').enabled, true);
    assert.equal(debuglog('abc').enabled, false);
  });

  it('reads NODE_DEBUG when it is called, not when the function is created', () => {
    delete process.env.NODE_DEBUG;
    const fn = debuglog('stream');
    process.env.NODE_DEBUG = 'stream';
    assert.equal(fn.enabled, true);
  });

  it('is also exposed as util.debug and in the default export', () => {
    assert.equal(debug, debuglog);
    assert.equal(util.debuglog, debuglog);
    assert.equal(util.debug, debuglog);
  });
});
