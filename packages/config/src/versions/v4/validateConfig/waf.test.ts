import { validateConfig } from '.';

describe('validateConfig (v4) waf', () => {
  const engineSettings = {
    engineVersion: '2021-Q3',
    type: 'score',
    attributes: { rulesets: [1], thresholds: [{ threat: 'sql_injection', sensitivity: 'high' }] },
  };

  it('accepts a WAF with a name and engineSettings', () => {
    expect(() => validateConfig({ waf: [{ name: 'my-waf', engineSettings }] })).not.toThrow();
  });

  it.each([
    ['name', { engineSettings }],
    ['engineSettings', { name: 'my-waf' }],
  ])('names the required fields when the %s is missing', (_field, waf) => {
    expect(() => validateConfig({ waf: [waf] })).toThrow(
      "The 'name' and 'engineSettings' fields are required in the WAF object",
    );
  });
});
