import { validateConfig } from '.';

describe('validateConfig (v4) firewall', () => {
  const rule = (extra: Record<string, unknown> = {}) => ({
    firewall: [
      {
        name: 'my-firewall',
        rules: [
          {
            name: 'rule',
            criteria: [{ variable: 'request_uri', conditional: 'if', operator: 'starts_with', argument: '/admin' }],
            behaviors: [{ type: 'deny' }],
            ...extra,
          },
        ],
      },
    ],
  });
  const behavior = (value: Record<string, unknown>) => rule({ behaviors: [value] });

  describe('set_waf', () => {
    it('accepts the logging and blocking modes', () => {
      ['logging', 'blocking'].forEach((mode) =>
        expect(() => validateConfig(behavior({ type: 'set_waf', attributes: { mode, wafId: 1 } }))).not.toThrow(),
      );
    });

    it('accepts the id or the name of a WAF in wafId', () => {
      [1, 'my-waf'].forEach((wafId) =>
        expect(() =>
          validateConfig(behavior({ type: 'set_waf', attributes: { mode: 'blocking', wafId } })),
        ).not.toThrow(),
      );
    });

    it('rejects a wafId that is not an integer or a string', () => {
      [1.5, true].forEach((wafId) =>
        expect(() => validateConfig(behavior({ type: 'set_waf', attributes: { mode: 'blocking', wafId } }))).toThrow(
          'The wafId must be a string (name of a WAF in the config) or an integer (WAF id)',
        ),
      );
    });

    it('rejects the learning mode', () => {
      expect(() => validateConfig(behavior({ type: 'set_waf', attributes: { mode: 'learning', wafId: 1 } }))).toThrow(
        'The mode must be one of: logging, blocking',
      );
    });
  });

  describe('set_rate_limit', () => {
    it('requires only limitBy and averageRateLimit', () => {
      expect(() =>
        validateConfig(
          behavior({ type: 'set_rate_limit', attributes: { limitBy: 'client_ip', averageRateLimit: '10' } }),
        ),
      ).not.toThrow();
      expect(() => validateConfig(behavior({ type: 'set_rate_limit', attributes: { limitBy: 'client_ip' } }))).toThrow(
        "The 'limitBy' and 'averageRateLimit' fields are required",
      );
    });
  });

  describe('set_custom_response', () => {
    it('requires only the statusCode and limits the content', () => {
      expect(() =>
        validateConfig(behavior({ type: 'set_custom_response', attributes: { statusCode: 403 } })),
      ).not.toThrow();
      expect(() =>
        validateConfig(
          behavior({
            type: 'set_custom_response',
            attributes: { statusCode: 403, contentType: 'a'.repeat(256), contentBody: 'ok' },
          }),
        ),
      ).toThrow('The contentType must be a string of at most 255 characters');
      expect(() =>
        validateConfig(
          behavior({
            type: 'set_custom_response',
            attributes: { statusCode: 403, contentType: 'text/plain', contentBody: 'a'.repeat(501) },
          }),
        ),
      ).toThrow('The contentBody must be a string of at most 500 characters');
    });
  });

  describe('rule', () => {
    it('limits the name to 100 characters and the description to 1000', () => {
      expect(() => validateConfig(rule({ name: 'a'.repeat(100) }))).not.toThrow();
      expect(() => validateConfig(rule({ name: 'a'.repeat(101) }))).toThrow();
      expect(() => validateConfig(rule({ description: 'a'.repeat(1000) }))).not.toThrow();
      expect(() => validateConfig(rule({ description: 'a'.repeat(1001) }))).toThrow();
    });

    it('accepts up to 10 criteria', () => {
      const criterion = { variable: 'host', conditional: 'and', operator: 'is_equal', argument: 'a.com' };
      expect(() => validateConfig(rule({ criteria: Array(10).fill(criterion) }))).not.toThrow();
      expect(() => validateConfig(rule({ criteria: Array(11).fill(criterion) }))).toThrow();
    });

    it('requires the argument unless the operator is exists or does_not_exist', () => {
      ['exists', 'does_not_exist'].forEach((operator) =>
        expect(() =>
          validateConfig(rule({ criteria: [{ variable: 'request_args', conditional: 'if', operator }] })),
        ).not.toThrow(),
      );
      expect(() =>
        validateConfig(rule({ criteria: [{ variable: 'host', conditional: 'if', operator: 'is_equal' }] })),
      ).toThrow("The 'argument' field is required unless the operator is 'exists' or 'does_not_exist'");
    });
  });
});
