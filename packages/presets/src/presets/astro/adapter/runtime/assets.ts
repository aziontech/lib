/** `Cache-Control` of the files Astro content-hashes: their name changes whenever their content does. */
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
/** `Cache-Control` of every other file of the client build: public files and prerendered pages. */
export const REVALIDATE_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

/** Decodes a URL pathname, keeping it as it is when it holds an invalid escape sequence. */
export function decodePathname(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/**
 * Finds the file of the client build that answers a request path.
 *
 * `assets` is `app.manifest.assets`: every file of the client build, as the URL path it is served at
 * (with the `base` of the project). A path is answered by, in order:
 * 1. the file with that exact path (`/robots.txt`, `/_astro/app.B1fY.js`);
 * 2. its `index.html`, for a page prerendered with `build.format: 'directory'` (`/about` and `/about/`);
 * 3. its `.html`, for a page prerendered with `build.format: 'file'` (`/about` and `/about/`).
 */
export function resolveAssetPath(pathname: string, assets: ReadonlySet<string>): string | null {
  if (assets.has(pathname)) return pathname;

  const withoutSlash = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;

  const index = `${withoutSlash}/index.html`;
  if (assets.has(index)) return index;

  // "/" has no ".html" sibling: its page is always "/index.html"
  if (withoutSlash) {
    const html = `${withoutSlash}.html`;
    if (assets.has(html)) return html;
  }

  return null;
}

/** Removes the `base` of the project from a URL path: files are stored without it. */
export function removeBase(pathname: string, base: string): string {
  const normalizedBase = base.endsWith('/') ? base.slice(0, -1) : base;
  if (!normalizedBase) return pathname;
  if (pathname === normalizedBase) return '/';
  return pathname.startsWith(`${normalizedBase}/`) ? pathname.slice(normalizedBase.length) : pathname;
}

/**
 * Whether a path in storage (without `base`) is inside the folder of content-hashed files (`build.assets`).
 * A path with `..` is never one: it could leave the folder.
 */
export function isHashedAsset(storagePath: string, assetsDir: string): boolean {
  return storagePath.startsWith(`/${assetsDir}/`) && !storagePath.split('/').includes('..');
}

/** `Cache-Control` for a file of the client build, from its path in storage (without `base`). */
export function cacheControlFor(storagePath: string, assetsDir: string): string {
  return isHashedAsset(storagePath, assetsDir) ? IMMUTABLE_CACHE_CONTROL : REVALIDATE_CACHE_CONTROL;
}
