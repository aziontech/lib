import type { AzionRequestMetadata } from '../types';

/** Address reported when the runtime gives none, which only happens in the local runtime (`azion dev`). */
export const LOCAL_CLIENT_ADDRESS = '127.0.0.1';

/** Request data Azion attaches to the incoming `Request` (GeoIP, TLS, client address). Empty in `azion dev`. */
export function getRequestMetadata(request: Request): AzionRequestMetadata {
  return (request as Request & { metadata?: AzionRequestMetadata }).metadata ?? {};
}

/**
 * Address of the client, for `Astro.clientAddress`.
 *
 * In production it is `request.metadata.remote_addr`, set by the platform. `X-Forwarded-For` is only a fallback:
 * a client can send any value in it.
 */
export function getClientAddress(request: Request): string {
  const remoteAddress = getRequestMetadata(request).remote_addr;
  if (remoteAddress) return remoteAddress;

  const forwardedFor = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwardedFor || LOCAL_CLIENT_ADDRESS;
}
