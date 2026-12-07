import { validateConfig } from '.';
import { validateManifest } from '../validateManifest';

describe('v4 error messages name the right field', () => {
  describe('config', () => {
    it('names workloadsAccess in the storage', () => {
      expect(() =>
        validateConfig({ storage: [{ name: 'my-bucket', dir: './dist', prefix: 'p', workloadsAccess: 'x' }] }),
      ).toThrow("The 'workloadsAccess' field must be one of: read_only, read_write, restricted.");
    });

    it('names functionsInstances in the application', () => {
      expect(() => validateConfig({ applications: [{ name: 'my-app', functionsInstances: 'x' }] })).toThrow(
        "The 'functionsInstances' field must be an array of function instance objects",
      );
    });

    it('names tieredCache in the cache', () => {
      const cache = (tieredCache: Record<string, unknown>) => ({
        applications: [{ name: 'my-app', cache: [{ name: 'my-cache', tieredCache }] }],
      });
      expect(() => validateConfig(cache({ enabled: true }))).toThrow(
        "When 'enabled' is true, 'topology' is required in the 'tieredCache' object.",
      );
      expect(() => validateConfig(cache({ enabled: true, topology: 'us-east-1', extra: 1 }))).toThrow(
        "No additional properties are allowed in the 'tieredCache' object.",
      );
    });

    it('quotes each purge field', () => {
      expect(() => validateConfig({ purge: [{}] })).toThrow(
        "The 'type' and 'items' fields are required in each purge item.",
      );
    });
  });

  describe('manifest', () => {
    const base = { build: {}, applications: [{ name: 'my-app' }], workloads: [], workload_deployments: [{}] };

    it('names the required fields of the WAF', () => {
      expect(() => validateManifest({ ...base, waf: [{}] })).toThrow(
        "The 'name' and 'engine_settings' fields are required in each waf item.",
      );
    });

    it('names the required field of the application', () => {
      expect(() => validateManifest({ ...base, applications: [{}] })).toThrow(
        "The 'name' field is required in each application item.",
      );
    });

    it('names the workloads field', () => {
      expect(() => validateManifest({ ...base, workloads: 'x' })).toThrow(
        "The 'workloads' field must be an array of workloads items.",
      );
    });

    it('describes the firewall rule item', () => {
      expect(() =>
        validateManifest({ ...base, firewall: [{ main_settings: { name: 'fw' }, rules_engine: ['x'] }] }),
      ).toThrow('Each firewall rule must be an object');
    });
  });
});
