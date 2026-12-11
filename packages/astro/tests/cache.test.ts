/* eslint-disable @typescript-eslint/no-explicit-any -- the provider is called with a partial context, not the full Astro types */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanupOldCacheEntries, createCacheProvider, type CacheProviderOptions } from '../src/cache';
import {
  decodeEntry,
  encodeEntry,
  getCacheKey,
  normalizeQueryOptions,
  type CacheEntry,
} from '../src/runtime/cache-entry';
import { createMemoryObjectStore, type ObjectStore } from '../src/runtime/object-store';

const DEPLOY = '20261211085139';

/** One isolate: a provider with its own memory, on a store that may be shared with others. */
function isolate(store: ObjectStore | undefined, options: CacheProviderOptions = {}, caches?: CacheStorage) {
  const provider = createCacheProvider(options, () => ({ store, caches, deployId: DEPLOY }));
  let renders = 0;

  async function get(
    url: string,
    init: { headers?: Record<string, string>; method?: string; response?: () => Response } = {},
  ) {
    const background: Promise<unknown>[] = [];
    const request = new Request(url, { method: init.method ?? 'GET', headers: init.headers });
    const response = await provider.onRequest!(
      {
        request,
        url: new URL(url),
        waitUntil: (promise: Promise<unknown>) => void background.push(promise),
        logger: { info() {}, warn() {}, error() {} },
      } as any,
      async () => {
        renders += 1;
        return (
          init.response?.() ??
          new Response(`render ${renders}`, {
            headers: { 'CDN-Cache-Control': 'max-age=60, stale-while-revalidate=30', 'Cache-Tag': 'products' },
          })
        );
      },
    );
    // Everything left for after the response, including what those tasks schedule in turn
    for (let index = 0; index < background.length; index += 1) await background[index];
    return { state: response.headers.get('X-Astro-Cache'), body: await response.text(), response };
  }

  return { provider, get, renders: () => renders };
}

const URL_A = 'https://example.com/products';

function advance(seconds: number) {
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + seconds * 1000);
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('cache entries', () => {
  it('survive encoding, body included', () => {
    const entry: CacheEntry = {
      status: 200,
      headers: [['content-type', 'text/html']],
      body: new Uint8Array([0, 255, 104, 105, 200]),
      storedAt: 1,
      maxAge: 60,
      swr: 0,
      tags: ['a'],
      path: '/x',
    };
    expect(decodeEntry(encodeEntry(entry))).toEqual(entry);
    expect(decodeEntry('not json')).toBeUndefined();
    expect(decodeEntry(undefined)).toBeUndefined();
  });

  it('are keyed without tracking parameters and without regard to parameter order', () => {
    const query = normalizeQueryOptions(undefined);
    expect(getCacheKey(new URL('https://a.com/p?b=2&utm_source=x&a=1&fbclid=9'), query)).toBe(
      'https://a.com/p?a=1&b=2',
    );
    expect(getCacheKey(new URL('https://a.com/p?b=2&a=1'), normalizeQueryOptions({ include: ['a'] }))).toBe(
      'https://a.com/p?a=1',
    );
    expect(getCacheKey(new URL('https://a.com/p?utm_source=x'), normalizeQueryOptions({ exclude: [] }))).toBe(
      'https://a.com/p?utm_source=x',
    );
    expect(() => normalizeQueryOptions({ include: ['a'], exclude: ['b'] })).toThrow('cannot be used together');
  });
});

describe('cache provider', () => {
  it('renders once and then answers from the cache', async () => {
    const site = isolate(createMemoryObjectStore());

    expect(await site.get(URL_A)).toMatchObject({ state: 'MISS', body: 'render 1' });
    expect(await site.get(URL_A)).toMatchObject({ state: 'HIT', body: 'render 1' });
    expect(await site.get(`${URL_A}?utm_campaign=x`)).toMatchObject({ state: 'HIT' });
    expect(site.renders()).toBe(1);
  });

  it('caches only GET requests, and only responses that ask for it', async () => {
    const site = isolate(createMemoryObjectStore());

    expect((await site.get(URL_A, { method: 'POST' })).state).toBeNull();
    expect((await site.get(URL_A, { method: 'POST' })).state).toBeNull();

    const plain = { response: () => new Response('no directives') };
    expect((await site.get('https://example.com/plain', plain)).state).toBeNull();
    expect((await site.get('https://example.com/plain', plain)).state).toBeNull();
    expect(site.renders()).toBe(4);
  });

  it('does not cache a response that sets a cookie or varies on the cookie', async () => {
    const site = isolate(createMemoryObjectStore());
    const withCookie = {
      response: () => new Response('x', { headers: { 'CDN-Cache-Control': 'max-age=60', 'Set-Cookie': 'a=1' } }),
    };
    const astroCookie = {
      response: () => {
        const response = new Response('x', { headers: { 'CDN-Cache-Control': 'max-age=60' } });
        Reflect.set(response, Symbol.for('astro.cookies'), { headers: () => ['a=1'][Symbol.iterator]() });
        return response;
      },
    };
    const varyCookie = {
      response: () => new Response('x', { headers: { 'CDN-Cache-Control': 'max-age=60', Vary: 'Cookie' } }),
    };

    for (const [path, init] of Object.entries({ '/a': withCookie, '/b': astroCookie, '/c': varyCookie })) {
      await site.get(`https://example.com${path}`, init);
      expect((await site.get(`https://example.com${path}`, init)).state).toBeNull();
    }
  });

  it('keeps one variant per URL and never serves it to a request that varies', async () => {
    const site = isolate(createMemoryObjectStore());
    const localized = (language: string) => ({
      headers: { 'accept-language': language },
      response: () =>
        new Response(language, { headers: { 'CDN-Cache-Control': 'max-age=60', Vary: 'Accept-Language' } }),
    });

    expect(await site.get(URL_A, localized('pt'))).toMatchObject({ state: 'MISS', body: 'pt' });
    expect(await site.get(URL_A, localized('pt'))).toMatchObject({ state: 'HIT', body: 'pt' });
    expect(await site.get(URL_A, localized('en'))).toMatchObject({ state: 'MISS', body: 'en' });
  });

  it('shares entries with other isolates through Object Storage', async () => {
    const store = createMemoryObjectStore();
    const first = isolate(store);
    const second = isolate(store);

    await first.get(URL_A);
    expect(await second.get(URL_A)).toMatchObject({ state: 'HIT', body: 'render 1' });
    expect(second.renders()).toBe(0);
  });

  it('stores entries and invalidations under the prefix of the deploy', async () => {
    const objects = new Map<string, string>();
    const site = isolate(createMemoryObjectStore(objects));
    await site.get(URL_A);
    await site.provider.invalidate({ tags: 'products' });

    const keys = [...objects.keys()];
    expect(keys).toHaveLength(2);
    expect(keys.some((key) => /^astro-cache\/20261211085139\/entries\/[0-9a-f]{64}\.json$/.test(key))).toBe(true);
    expect(keys.some((key) => /^astro-cache\/20261211085139\/invalidations\/[0-9a-f]{64}\.json$/.test(key))).toBe(true);
  });

  it('works in memory alone when there is no bucket or storage is off', async () => {
    const objects = new Map<string, string>();
    for (const site of [isolate(undefined), isolate(createMemoryObjectStore(objects), { storage: false })]) {
      await site.get(URL_A);
      expect((await site.get(URL_A)).state).toBe('HIT');
    }
    expect(objects.size).toBe(0);
  });

  it('leaves large bodies out of Object Storage', async () => {
    const objects = new Map<string, string>();
    const site = isolate(createMemoryObjectStore(objects), { maxStoredSize: 4 });
    await site.get(URL_A);

    expect(objects.size).toBe(0);
    expect((await site.get(URL_A)).state).toBe('HIT');
  });

  it('keeps serving from memory when Object Storage refuses writes', async () => {
    const store = createMemoryObjectStore();
    store.put = async () => {
      throw new Error('Access Denied to the bucket, review bucket policy');
    };
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const site = isolate(store);

    await site.get(URL_A);
    expect((await site.get(URL_A)).state).toBe('HIT');
  });

  it('asks the shared tiers once for a URL that is not cached, then leaves them alone for a while', async () => {
    const store = createMemoryObjectStore();
    const get = jest.spyOn(store, 'get');
    const site = isolate(store);
    const plain = { response: () => new Response('no directives') };

    await site.get('https://example.com/cart', plain);
    expect(get).toHaveBeenCalledTimes(1);
    await site.get('https://example.com/cart', plain);
    await site.get('https://example.com/cart', plain);
    expect(get).toHaveBeenCalledTimes(1);

    // The route may have gained a cache policy in the meantime: ask again after five minutes
    advance(301);
    await site.get('https://example.com/cart', plain);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('never asks the shared tiers for server islands and actions', async () => {
    const store = createMemoryObjectStore();
    const get = jest.spyOn(store, 'get');
    const put = jest.spyOn(store, 'put');
    const site = isolate(store);

    await site.get('https://example.com/_server-islands/Cart?p=abc', { response: () => new Response('island') });
    expect(get).not.toHaveBeenCalled();

    // An island that does set a cache policy is cached in memory only.
    // Its tags are still checked against the invalidations other isolates made.
    expect((await site.get('https://example.com/_server-islands/Price?p=abc')).state).toBe('MISS');
    expect((await site.get('https://example.com/_server-islands/Price?p=abc')).state).toBe('HIT');
    expect(get.mock.calls.every(([key]) => key.includes('/invalidations/'))).toBe(true);
    expect(put).not.toHaveBeenCalled();
  });

  it('serves a stale entry while it renders a new one', async () => {
    const site = isolate(createMemoryObjectStore());
    await site.get(URL_A);

    advance(70);
    expect(await site.get(URL_A)).toMatchObject({ state: 'STALE', body: 'render 1' });
    expect(await site.get(URL_A)).toMatchObject({ state: 'HIT', body: 'render 2' });
  });

  it('renders again once the entry is past its stale window', async () => {
    const site = isolate(createMemoryObjectStore());
    await site.get(URL_A);

    advance(100);
    expect(await site.get(URL_A)).toMatchObject({ state: 'MISS', body: 'render 2' });
  });

  it('invalidates by tag and by path', async () => {
    const site = isolate(createMemoryObjectStore());

    await site.get(URL_A);
    await site.provider.invalidate({ tags: ['products'] });
    advance(2);
    expect(await site.get(URL_A)).toMatchObject({ state: 'MISS', body: 'render 2' });
    expect((await site.get(URL_A)).state).toBe('HIT');

    await site.provider.invalidate({ path: '/products?page=2' });
    advance(4);
    expect(await site.get(URL_A)).toMatchObject({ state: 'MISS', body: 'render 3' });

    await site.provider.invalidate({ path: '/other', tags: 'unrelated' });
    expect((await site.get(URL_A)).state).toBe('HIT');
  });

  it('makes an invalidation reach the other isolates', async () => {
    const store = createMemoryObjectStore();
    const first = isolate(store, { invalidationTtl: 5 });
    const second = isolate(store, { invalidationTtl: 5 });

    await first.get(URL_A);
    expect((await second.get(URL_A)).state).toBe('HIT');

    await first.provider.invalidate({ tags: 'products' });
    // The second isolate asked moments ago: it trusts what it knows until the TTL passes...
    expect((await second.get(URL_A)).state).toBe('HIT');
    // ...then answers once more from what it knows while it asks again, and after that it knows
    advance(6);
    await second.get(URL_A);
    expect(await second.get(URL_A)).toMatchObject({ state: 'MISS' });
  });

  it('uses the Cache API of the node between memory and Object Storage', async () => {
    const stored = new Map<string, string>();
    const caches = {
      open: async () => ({
        match: async (request: Request) =>
          stored.has(request.url) ? new Response(stored.get(request.url)) : undefined,
        put: async (request: Request, response: Response) => void stored.set(request.url, await response.text()),
      }),
    } as unknown as CacheStorage;

    const first = isolate(undefined, {}, caches);
    await first.get(URL_A);
    expect(stored.size).toBe(1);

    // A new isolate of the same node has an empty memory and no bucket
    const second = isolate(undefined, {}, caches);
    expect(await second.get(URL_A)).toMatchObject({ state: 'HIT', body: 'render 1' });

    const third = isolate(undefined, { cacheApi: false }, caches);
    expect((await third.get(URL_A)).state).toBe('MISS');
  });
});

describe('cleanupOldCacheEntries', () => {
  it('deletes what earlier deploys stored and keeps the current deploy and everything else', async () => {
    const objects = new Map<string, string>([
      ['astro-cache/20261101000000/entries/a.json', '{}'],
      ['astro-cache/20261101000000/invalidations/b.json', '{}'],
      [`astro-cache/${DEPLOY}/entries/c.json`, '{}'],
      ['astro-sessions/some-session/head', '{}'],
      [`${DEPLOY}/index.html`, '<html>'],
    ]);
    const store = createMemoryObjectStore(objects);

    expect(await cleanupOldCacheEntries({}, { store, deployId: DEPLOY })).toEqual({
      scanned: 3,
      deleted: 2,
      remaining: 0,
    });
    expect([...objects.keys()]).toEqual([
      `astro-cache/${DEPLOY}/entries/c.json`,
      'astro-sessions/some-session/head',
      `${DEPLOY}/index.html`,
    ]);
  });

  it('stops at the limit, and does nothing without a bucket', async () => {
    const objects = new Map<string, string>();
    for (let index = 0; index < 4; index += 1) objects.set(`astro-cache/old/entries/${index}.json`, '{}');

    expect(
      await cleanupOldCacheEntries({ limit: 3 }, { store: createMemoryObjectStore(objects), deployId: DEPLOY }),
    ).toEqual({ scanned: 4, deleted: 3, remaining: 1 });
    expect(await cleanupOldCacheEntries({}, { store: undefined, deployId: DEPLOY })).toEqual({
      scanned: 0,
      deleted: 0,
      remaining: 0,
    });
  });
});
