/* eslint-disable no-undef */
import { describe } from '@jest/globals';
import {
  adjustRequestForVercel,
  applyHeaders,
  applySearchParams,
  createRouteRequest,
  isUrl,
  parseAcceptLanguage,
} from './http.js';

describe('applyHeaders', () => {
  test('applies headers from normal object', () => {
    const headers = new Headers({ foo: 'bar' });
    applyHeaders(headers, { other: 'value' }, '');

    // Convert Headers to plain object for easier comparison
    const headersObject = {};
    headers.forEach((value, key) => {
      headersObject[key] = value;
    });

    expect(headersObject).toEqual({
      foo: 'bar',
      other: 'value',
    });
  });

  test('applies headers from object with pcre match', () => {
    const headers = new Headers({ foo: 'bar' });
    const pcreMatch = {
      match: ['localhost/index.html', 'index.html'],
      captureGroupKeys: ['path'],
    };
    applyHeaders(headers, { other: 'path/to/$path' }, pcreMatch);

    // Convert Headers to plain object for easier comparison
    const headersObject = {};
    headers.forEach((value, key) => {
      headersObject[key] = value;
    });

    expect(headersObject).toEqual({
      foo: 'bar',
      other: 'path/to/index.html',
    });
  });

  test('appends `set-cookie` headers instead of overriding', () => {
    const headers = new Headers({ 'set-cookie': 'first-value' });
    applyHeaders(headers, { 'set-cookie': 'second-value' });
    expect([...headers.entries()]).toEqual([
      ['set-cookie', 'first-value'],
      ['set-cookie', 'second-value'],
    ]);
  });
});

describe('isUrl', () => {
  test('returns true for valid url', () => {
    expect(isUrl('https://test.com')).toEqual(true);
  });

  test('returns false for invalid url', () => {
    expect(isUrl('test.com')).toEqual(false);
  });
});

describe('applySearchParams', () => {
  test('merges search params onto target', () => {
    const source = new URL('http://localhost/page?foo=bar');
    const target = new URL('http://localhost/page?other=value');

    expect([...source.searchParams.entries()].length).toEqual(1);
    expect([...target.searchParams.entries()].length).toEqual(1);

    applySearchParams(target.searchParams, source.searchParams);

    expect([...source.searchParams.entries()].length).toEqual(1);
    expect([...target.searchParams.entries()].length).toEqual(2);

    expect(target.toString()).toEqual('http://localhost/page?other=value&foo=bar');
  });
});

describe('createRouteRequest', () => {
  test('creates new request with the new path', () => {
    const prevReq = new Request('http://localhost/test');
    const request = createRouteRequest(prevReq, '/new-path');

    expect(new URL(request.url).pathname).toEqual('/new-path');
  });
});

describe('parseAcceptLanguage', () => {
  test('extract the locales and sort by quality when present', () => {
    [
      { header: '', expected: [] },
      { header: 'en', expected: ['en'] },
      { header: 'en-US,en', expected: ['en-US', 'en'] },
      { header: 'en-US,en;q=0.9,es;q=0.8', expected: ['en-US', 'en', 'es'] },
      {
        header: 'en-US,fr;q=0.7,en;q=0.9,es;q=0.8',
        expected: ['en-US', 'en', 'es', 'fr'],
      },
      {
        header: 'fr;q=0.7,en;q=0.9,en-US,es;q=0.8',
        expected: ['en-US', 'en', 'es', 'fr'],
      },
      {
        header: 'fr;q = 0.7,en;q =0.9,en-US,es;q= 0.8',
        expected: ['en-US', 'en', 'es', 'fr'],
      },
    ].forEach(({ header, expected }) => {
      const result = parseAcceptLanguage(header);
      expect(result).toEqual(expected);
    });
  });
});

describe('adjustRequestForVercel', () => {
  const adjusted = (cf, headers = {}) => {
    const request = Object.assign(new Request('http://localhost/test', { headers }), { cf });
    return Object.fromEntries(adjustRequestForVercel(request).headers);
  };

  test('gives the location of the client in the headers of Vercel', () => {
    const cf = {
      city: 'Porto Alegre',
      country: 'BR',
      region: 'Rio Grande do Sul',
      regionCode: 'RS',
      latitude: '-30.03283',
      longitude: '-51.23019',
    };

    expect(adjusted(cf, { foo: 'bar' })).toEqual({
      foo: 'bar',
      'x-vercel-ip-city': 'Porto%20Alegre',
      'x-vercel-ip-country': 'BR',
      'x-vercel-ip-country-region': 'RS',
      'x-vercel-ip-latitude': '-30.03283',
      'x-vercel-ip-longitude': '-51.23019',
    });
  });

  test('encodes a city that a header cannot hold', () => {
    const city = 'Łódź';

    expect(decodeURIComponent(adjusted({ city })['x-vercel-ip-city'])).toBe(city);
  });

  test('leaves out what the runtime does not know', () => {
    expect(adjusted({ country: 'BR' })).toEqual({ 'x-vercel-ip-country': 'BR' });
    expect(adjusted({})).toEqual({});
    expect(adjusted(undefined, { foo: 'bar' })).toEqual({ foo: 'bar' });
  });

  test('replaces a location the client sent', () => {
    expect(adjusted({ country: 'BR' }, { 'x-vercel-ip-country': 'US' })).toEqual({ 'x-vercel-ip-country': 'BR' });
  });
});
