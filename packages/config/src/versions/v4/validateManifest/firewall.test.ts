import { processConfig } from '../../../configProcessor';
import { validateManifest } from '.';

const config = (behaviors: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
  waf: [
    {
      name: 'my-waf',
      engineSettings: {
        engineVersion: '2021-Q3',
        type: 'score',
        attributes: { rulesets: [1], thresholds: [{ threat: 'sql_injection', sensitivity: 'low' }] },
      },
    },
  ],
  firewall: [
    {
      name: 'my-firewall',
      functions: true,
      networkProtection: true,
      waf: true,
      functionsInstances: [{ name: 'my-instance', ref: 'my-function' }],
      rules: [
        {
          name: 'rule',
          criteria: [{ variable: 'request_uri', conditional: 'if', operator: 'starts_with', argument: '/admin' }],
          behaviors,
          ...extra,
        },
      ],
    },
  ],
  functions: [{ name: 'my-function', path: './function.js' }],
  applications: [{ name: 'my-app' }],
});

// The root of the manifest requires build, workloads and workload deployments; the firewall is what the tests are about.
// The root of the manifest requires these resources; the firewall is what the tests are about.
const manifestOf = (behaviors: Record<string, unknown>[]) => ({
  ...(processConfig(config(behaviors) as never) as Record<string, unknown>),
  build: {},
  workloads: [],
  workload_deployments: [{ name: 'deployment', strategy: { type: 'default', attributes: { application: 'my-app' } } }],
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const withBehaviors = (behaviors: any[]) => {
  const manifest = JSON.parse(JSON.stringify(manifestOf([{ type: 'deny' }])));
  manifest.firewall[0].rules_engine[0].behaviors = behaviors;
  return manifest;
};

describe('validateManifest (v4) firewall', () => {
  it('accepts the firewall generated from the config', () => {
    [
      [{ type: 'deny' }],
      [{ type: 'drop' }],
      [{ type: 'run_function', attributes: { value: 'my-instance' } }],
      [{ type: 'set_waf', attributes: { mode: 'blocking', wafId: 'my-waf' } }],
      [{ type: 'set_waf', attributes: { mode: 'logging', wafId: 7 } }],
      [{ type: 'set_rate_limit', attributes: { limitBy: 'client_ip', averageRateLimit: '10' } }],
      [{ type: 'set_custom_response', attributes: { statusCode: 403 } }],
    ].forEach((behaviors) => expect(() => validateManifest(manifestOf(behaviors))).not.toThrow());
  });

  describe('set_waf', () => {
    const setWaf = (wafId: unknown) =>
      withBehaviors([{ type: 'set_waf', attributes: { mode: 'blocking', waf_id: wafId } }]);

    it('accepts the name or the id of the WAF in waf_id', () => {
      expect(() => validateManifest(setWaf('my-waf'))).not.toThrow();
      expect(() => validateManifest(setWaf(1))).not.toThrow();
    });

    it('rejects a waf_id that is not an integer or a string', () => {
      [1.5, 0, '', true].forEach((wafId) =>
        expect(() => validateManifest(setWaf(wafId))).toThrow('The waf_id must be an integer'),
      );
    });

    it('rejects the learning mode', () => {
      expect(() =>
        validateManifest(withBehaviors([{ type: 'set_waf', attributes: { mode: 'learning', waf_id: 1 } }])),
      ).toThrow('The mode must be one of: logging, blocking');
    });
  });

  describe('behaviors', () => {
    it('rejects the old name/target format', () => {
      expect(() => validateManifest(withBehaviors([{ name: 'deny', target: null }]))).toThrow();
    });

    it('rejects an unknown behavior type', () => {
      expect(() => validateManifest(withBehaviors([{ type: 'bypass' }]))).toThrow(
        "The 'type' field must be a valid firewall behavior type.",
      );
    });

    it('requires the attributes of the behaviors that have them', () => {
      expect(() => validateManifest(withBehaviors([{ type: 'set_waf' }]))).toThrow(
        "The 'type' and 'attributes' fields are required in the set_waf behavior.",
      );
    });

    it('accepts the id or the name of the function instance in run_function', () => {
      [3, 'my-instance'].forEach((value) =>
        expect(() => validateManifest(withBehaviors([{ type: 'run_function', attributes: { value } }]))).not.toThrow(),
      );
    });
  });

  describe('firewall', () => {
    it('rejects the old main_settings format', () => {
      expect(() => validateManifest({ firewall: [{ main_settings: { name: 'fw' } }] })).toThrow(
        'No additional properties are allowed in firewall object.',
      );
    });

    it('requires the criteria variable wrapped in ${}', () => {
      const manifest = JSON.parse(JSON.stringify(manifestOf([{ type: 'deny' }])));
      manifest.firewall[0].rules_engine[0].criteria[0][0].variable = 'request_uri';
      expect(() => validateManifest(manifest)).toThrow("The 'variable' field must be a valid firewall variable");
    });
  });
});
