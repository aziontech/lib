import { describe, expect, it } from '@jest/globals';
import { getClientAddress, getRequestMetadata, LOCAL_CLIENT_ADDRESS } from '../src/runtime/request';

function requestWith(metadata?: Record<string, string>, headers?: Record<string, string>): Request {
  const request = new Request('https://example.com/', { headers });
  if (metadata) Object.assign(request, { metadata });
  return request;
}

describe('getRequestMetadata', () => {
  it('returns the metadata Azion attached to the request', () => {
    expect(getRequestMetadata(requestWith({ geoip_city: 'Porto Alegre' }))).toEqual({ geoip_city: 'Porto Alegre' });
  });

  it('returns an empty object when the runtime attached none', () => {
    expect(getRequestMetadata(requestWith())).toEqual({});
  });
});

describe('getClientAddress', () => {
  it('uses the address set by the platform', () => {
    expect(getClientAddress(requestWith({ remote_addr: '203.0.113.7' }))).toBe('203.0.113.7');
  });

  it('prefers the platform address over a header the client can forge', () => {
    const request = requestWith({ remote_addr: '203.0.113.7' }, { 'x-forwarded-for': '198.51.100.1' });
    expect(getClientAddress(request)).toBe('203.0.113.7');
  });

  it('falls back to the first address of X-Forwarded-For', () => {
    expect(getClientAddress(requestWith(undefined, { 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }))).toBe(
      '198.51.100.1',
    );
  });

  it('falls back to the loopback address in the local runtime', () => {
    expect(getClientAddress(requestWith())).toBe(LOCAL_CLIENT_ADDRESS);
  });
});
