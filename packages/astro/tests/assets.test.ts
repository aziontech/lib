import { describe, expect, it } from '@jest/globals';
import {
  cacheControlFor,
  isHashedAsset,
  decodePathname,
  IMMUTABLE_CACHE_CONTROL,
  removeBase,
  resolveAssetPath,
  REVALIDATE_CACHE_CONTROL,
} from '../src/runtime/assets';

describe('resolveAssetPath', () => {
  const directoryFormat = new Set([
    '/robots.txt',
    '/_astro/app.B1fY.js',
    '/index.html',
    '/about/index.html',
    '/404.html',
  ]);
  const fileFormat = new Set(['/index.html', '/about.html', '/blog/post.html']);

  it('returns a file requested by its exact path', () => {
    expect(resolveAssetPath('/robots.txt', directoryFormat)).toBe('/robots.txt');
    expect(resolveAssetPath('/_astro/app.B1fY.js', directoryFormat)).toBe('/_astro/app.B1fY.js');
  });

  it('maps a prerendered page to its index.html, with and without trailing slash', () => {
    expect(resolveAssetPath('/about', directoryFormat)).toBe('/about/index.html');
    expect(resolveAssetPath('/about/', directoryFormat)).toBe('/about/index.html');
  });

  it('maps the root to /index.html', () => {
    expect(resolveAssetPath('/', directoryFormat)).toBe('/index.html');
    expect(resolveAssetPath('/', fileFormat)).toBe('/index.html');
  });

  it('maps a page built with build.format "file" to its .html, with and without trailing slash', () => {
    expect(resolveAssetPath('/about', fileFormat)).toBe('/about.html');
    expect(resolveAssetPath('/about/', fileFormat)).toBe('/about.html');
    expect(resolveAssetPath('/blog/post', fileFormat)).toBe('/blog/post.html');
  });

  it('returns null for a path that is not a file of the client build', () => {
    expect(resolveAssetPath('/api/echo', directoryFormat)).toBeNull();
    expect(resolveAssetPath('/dashboard', directoryFormat)).toBeNull();
    // the prerendered 404 page is served by Astro with status 404, not as the page "/404"
    expect(resolveAssetPath('/nope', directoryFormat)).toBeNull();
  });

  it('never resolves "/" to "/.html"', () => {
    expect(resolveAssetPath('/', new Set(['/.html']))).toBeNull();
  });

  it('matches paths that carry the base of the project', () => {
    const withBase = new Set(['/docs/index.html', '/docs/guide/index.html', '/docs/_astro/app.js']);
    expect(resolveAssetPath('/docs', withBase)).toBe('/docs/index.html');
    expect(resolveAssetPath('/docs/', withBase)).toBe('/docs/index.html');
    expect(resolveAssetPath('/docs/guide', withBase)).toBe('/docs/guide/index.html');
    expect(resolveAssetPath('/guide', withBase)).toBeNull();
  });
});

describe('removeBase', () => {
  it('keeps the path when there is no base', () => {
    expect(removeBase('/about/index.html', '/')).toBe('/about/index.html');
    expect(removeBase('/about/index.html', '')).toBe('/about/index.html');
  });

  it('removes the base, written with or without trailing slash', () => {
    expect(removeBase('/docs/about/index.html', '/docs')).toBe('/about/index.html');
    expect(removeBase('/docs/about/index.html', '/docs/')).toBe('/about/index.html');
    expect(removeBase('/docs', '/docs')).toBe('/');
  });

  it('does not touch a path that only starts with the same letters as the base', () => {
    expect(removeBase('/docs-old/page.html', '/docs')).toBe('/docs-old/page.html');
  });
});

describe('cacheControlFor', () => {
  it('marks the hashed assets as immutable', () => {
    expect(cacheControlFor('/_astro/app.B1fY.js', '_astro')).toBe(IMMUTABLE_CACHE_CONTROL);
    expect(cacheControlFor('/static/app.B1fY.js', 'static')).toBe(IMMUTABLE_CACHE_CONTROL);
  });

  it('asks browsers to revalidate pages and public files', () => {
    expect(cacheControlFor('/about/index.html', '_astro')).toBe(REVALIDATE_CACHE_CONTROL);
    expect(cacheControlFor('/robots.txt', '_astro')).toBe(REVALIDATE_CACHE_CONTROL);
    expect(cacheControlFor('/_astro-notes/page.html', '_astro')).toBe(REVALIDATE_CACHE_CONTROL);
  });
});

describe('decodePathname', () => {
  it('decodes escaped characters', () => {
    expect(decodePathname('/caf%C3%A9/menu.pdf')).toBe('/café/menu.pdf');
  });

  it('keeps a path with an invalid escape sequence', () => {
    expect(decodePathname('/100%/off')).toBe('/100%/off');
  });
});

describe('isHashedAsset', () => {
  it('is true for anything inside the folder of hashed assets', () => {
    expect(isHashedAsset('/_astro/photo.DFQh_1KiQA2.webp', '_astro')).toBe(true);
    expect(isHashedAsset('/static/nested/app.js', 'static')).toBe(true);
  });

  it('is false outside the folder, and for a path that tries to leave it', () => {
    expect(isHashedAsset('/about/index.html', '_astro')).toBe(false);
    expect(isHashedAsset('/_astro', '_astro')).toBe(false);
    expect(isHashedAsset('/_astro/../../astro-sessions/x/head', '_astro')).toBe(false);
  });
});
