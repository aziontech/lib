import { describe, expect, it, jest } from '@jest/globals';
import { getRuntime, waitUntil } from '../src/fetch';
import { asRequest } from './helpers';

describe('getRuntime', () => {
  it('is the runtime of the request being handled', async () => {
    const { result, context } = await asRequest(async () => {
      // an await in between: the context must follow the request, not the call stack
      await Promise.resolve();
      return getRuntime();
    });
    expect(result).toBe(context.runtime);
  });

  it('keeps concurrent requests apart', async () => {
    const [first, second] = await Promise.all([
      asRequest(async () => getRuntime()),
      asRequest(async () => getRuntime()),
    ]);
    expect(first.result).toBe(first.context.runtime);
    expect(second.result).toBe(second.context.runtime);
    expect(first.result).not.toBe(second.result);
  });

  it('has a local stand-in outside a request, as in astro dev', () => {
    const runtime = getRuntime();
    expect(runtime.env).toBe(process.env);
    expect(runtime.metadata).toEqual({});
    expect(() => runtime.ctx.waitUntil(Promise.resolve())).not.toThrow();
  });
});

describe('waitUntil', () => {
  it('hands the promise to the execution context of the request', async () => {
    const spy = jest.fn();
    const promise = Promise.resolve();
    await asRequest(async () => {
      getRuntime().ctx.waitUntil = spy;
      waitUntil(promise);
    });
    expect(spy).toHaveBeenCalledWith(promise);
  });
});
