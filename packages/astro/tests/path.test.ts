import { describe, expect, it } from '@jest/globals';
import { trimLeadingSlashes, trimSlashes } from '../src/runtime/path';

describe('trimSlashes', () => {
  it('removes the slashes at both ends and keeps the ones inside', () => {
    expect(trimSlashes('/astro-sessions/')).toBe('astro-sessions');
    expect(trimSlashes('///a/b//')).toBe('a/b');
    expect(trimSlashes('plain')).toBe('plain');
    expect(trimSlashes('////')).toBe('');
    expect(trimSlashes('')).toBe('');
  });

  it('takes linear time on a long run of slashes', () => {
    const started = performance.now();
    expect(trimSlashes(`${'/'.repeat(200_000)}x${'/'.repeat(200_000)}`)).toBe('x');
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('trimLeadingSlashes', () => {
  it('removes the slashes at the start only', () => {
    expect(trimLeadingSlashes('//a/b/')).toBe('a/b/');
    expect(trimLeadingSlashes('a')).toBe('a');
    expect(trimLeadingSlashes('///')).toBe('');
  });
});
