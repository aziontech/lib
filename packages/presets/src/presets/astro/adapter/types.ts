/**
 * Data Azion attaches to an incoming request as `request.metadata`.
 * The listed keys are the ones seen in production; the platform may add others.
 */
export interface AzionRequestMetadata {
  remote_addr?: string;
  remote_port?: string;
  request_id?: string;
  server_protocol?: string;
  ssl_protocol?: string;
  ssl_cipher?: string;
  geoip_asn?: string;
  geoip_city?: string;
  geoip_city_continent_code?: string;
  geoip_city_country_code?: string;
  geoip_city_country_name?: string;
  geoip_continent_code?: string;
  geoip_country_code?: string;
  geoip_country_name?: string;
  geoip_region?: string;
  geoip_region_name?: string;
  [key: string]: string | null | undefined;
}

/** Execution context of an Azion Function. */
export interface AzionExecutionContext {
  /** Keeps the function alive until the promise settles, without delaying the response. */
  waitUntil(promise: Promise<unknown>): void;
  [key: string]: unknown;
}

/** What the adapter exposes to pages, endpoints and middleware as `Astro.locals.azion`. */
export interface AzionRuntime<Env = Record<string, unknown>> {
  /** Environment of the function: the second argument of its `fetch` handler. */
  env: Env;
  /** Execution context of the function: the third argument of its `fetch` handler. */
  ctx: AzionExecutionContext;
  /** Request metadata set by the platform. Empty in `astro dev` and `azion dev`. */
  metadata: AzionRequestMetadata;
}

/**
 * Shape of `Astro.locals` under this adapter. Extend `App.Locals` with it in `src/env.d.ts`:
 *
 * ```ts
 * type AzionLocals = import('@aziontech/presets/astro').AzionLocals;
 * declare namespace App {
 *   interface Locals extends AzionLocals {}
 * }
 * ```
 */
export interface AzionLocals<Env = Record<string, unknown>> {
  azion: AzionRuntime<Env>;
}
