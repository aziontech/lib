# @aziontech/config

## 1.2.4

### Patch Changes

- [#523](https://github.com/aziontech/lib/pull/523) [`10da7b7`](https://github.com/aziontech/lib/commit/10da7b786e0d8889e691802f68e0344e4b9eb3f0) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - Fix the v4 manifest schema of the firewall, which still described the old format (`main_settings`, behaviors as `name`/`target`, criteria variable without `${}`) and rejected the manifest generated from the config. It now matches what the config produces and what the API expects (`modules`, behaviors as `type`/`attributes`, limits of the rules). `set_waf` accepts in `waf_id` the ID of an existing WAF or the name of a WAF declared in `waf`, and `wafId` in the config now rejects decimal numbers.

## 1.2.3

### Patch Changes

- [#521](https://github.com/aziontech/lib/pull/521) [`d7d25e4`](https://github.com/aziontech/lib/commit/d7d25e4103e2acbece613ce6c96e8257877a4177) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - fix: name the right fields in the v4 validation messages. The WAF messages listed the v3 fields ("name, active and mode") instead of `name` and `engineSettings` (`engine_settings` in the manifest). Other messages named a field that does not exist in that schema: `workloads_access` for `workloadsAccess`, `functions` for `functionsInstances`, `tiered_cache` for `tieredCache`, `workload` for `workloads`, and an unquoted `'type and items'` in the purge. Extra spaces in some messages were removed.

## 1.2.2

### Patch Changes

- [#517](https://github.com/aziontech/lib/pull/517) [`d4831a1`](https://github.com/aziontech/lib/commit/d4831a1c98ab45ed08d174e21ae86e03b65a1b05) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - fix: align the v4 firewall rules with the API
  
  The `set_waf` mode of the v4 firewall is now `logging | blocking` (it was `learning | blocking`). The rule limits also follow the API: names up to 100 characters, descriptions up to 1000, up to 10 criteria, `argument` optional for the `exists` and `does_not_exist` operators, `type` and `maximumBurstSize` optional in `set_rate_limit`, and `contentType` (255) and `contentBody` (500) limited and optional in `set_custom_response`.

## 1.2.1

### Patch Changes

- [#500](https://github.com/aziontech/lib/pull/500) [`02eb4af`](https://github.com/aziontech/lib/commit/02eb4aff9d356f9319825061f7ef5e90a8066047) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - Stop writing `build.preset.config` and `build.preset.configs` to the manifest when `build.preset` is an object. They are inputs of the build, not part of the manifest, and the manifest ended up with the whole preset config for every API version. `build.preset.metadata` is still written, and a preset set by name is not changed.

- [#500](https://github.com/aziontech/lib/pull/500) [`02eb4af`](https://github.com/aziontech/lib/commit/02eb4aff9d356f9319825061f7ef5e90a8066047) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - Fix the validation of a `build.preset` object that carries `configs`, such as `preset: { ...javascript }` in an `azion.config` with `version: 3`. The schema did not know the `configs` property of the preset, so it failed with "No additional properties are allowed in preset". `preset.config` is the config of the default API version, which can differ from the version of the file (a v4 `config` in a v3 file was rejected), so it is now only checked against the schema of the file version when the preset has no `configs`. The `build` schema of the v3 config now comes from the shared schema, as it already did for v4 and v6, which also makes it accept `build.worker`.

- [#500](https://github.com/aziontech/lib/pull/500) [`02eb4af`](https://github.com/aziontech/lib/commit/02eb4aff9d356f9319825061f7ef5e90a8066047) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - Add `dir` to the `origin` of the v3 config. For an `object_storage` origin it is the local directory with the static files, which the build copies to `.edge/storage`. Before, the v3 config had no `storage` section, so the bundler had to read the directory from the v4 config of the preset, and a preset or an `azion.config` that only has the v3 config could not tell which directory to copy. The `dir` is only used by the build and is not written to the manifest.

## 1.2.0

### Minor Changes

- [#490](https://github.com/aziontech/lib/pull/490) [`40d1833`](https://github.com/aziontech/lib/commit/40d1833f00b49760cf2622fc8095e809784e1d4e) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - Support the Azion API v6 config in the same packages.
  
  - `@aziontech/config`: a config with `version: 6` is now validated and processed into a v6 manifest. v3 and v4 are unchanged, and a config without `version` is still the v4 one. v6 changes the publishing model: Save creates a Draft version and publishing is a separate step, so the config declares `environments` and `deployments` (the environment and deployment policies are required) and workloads with `bindings` (a binding references an environment and a deployment by name). Adds the build, applications (rules, cache settings, function instances and device groups), functions (with bindings), purge, storage, connectors, firewall, WAF, network lists and custom pages. `validateConfig`, `processConfig`, `validateManifest` and `convertJsonConfigToObject` accept v6, and `defineConfig` types the config as `AzionConfigV6`. The v3 and v4 manifests now carry the API version. The v6 API has no `active` in its resources, so the v6 config and manifest do not have it, and the `createSPARules` and `createMPARules` helpers no longer write `active: true` (it is the default of the v4 and v3 rules).
  - `@aziontech/presets`: every preset now provides its v6 config in `configs[6]` (`nitro` has no v3 config, as it did not exist on v3). `config` remains the default (v4) config.

## 1.1.0

### Minor Changes

- [#476](https://github.com/aziontech/lib/pull/476) [`9b4e3cc`](https://github.com/aziontech/lib/commit/9b4e3cc6b7468e18338aceca466872770f59e92f) Thanks [@jose-filho-azion](https://github.com/jose-filho-azion)! - Support multiple Azion API config versions (3 and 4) in the same packages.
  
  - `@aziontech/config`: configs can declare `version`. When omitted the default version (4) is used, so existing configs keep working. `processConfig`, `validateConfig`, `validateManifest` and `convertJsonConfigToObject` dispatch to the implementation of the declared version. New exports: `resolveApiVersion`, `resolvePresetConfig`, `getPresetApiVersions`, `getVersionModule`, the accessors `getApplicationName`, `getStorage` and `getFirewallReplacedKeys` (for data that each version keeps in a different place), `DEFAULT_API_VERSION`, `SUPPORTED_API_VERSIONS` and the `AzionConfigV3`, `AnyAzionConfig`, `ConfigByVersion`, `V3`, `ApiVersion` types. `defineConfig` is typed by the declared version.
  - `@aziontech/presets`: every preset that existed on the v3 line now also provides its v3 config in `configs[3]`. `config` remains the default (v4) config.

## 1.0.2

### Patch Changes

- [#457](https://github.com/aziontech/lib/pull/457) [`e238045`](https://github.com/aziontech/lib/commit/e238045f140735db285a3efd7b4ffcff28e62b0c) Thanks [@jcbsfilho](https://github.com/jcbsfilho)! - security(deps): remediate pnpm audit vulnerabilities
  - bump vite to ^7.3.6, fixing high-severity dev-server path traversal
    and arbitrary file read advisories (GHSA-v2wj-q39q-566r, GHSA-p9ff-h696-f583)
  - add pnpm.overrides forcing patched versions of transitive deps flagged
    by pnpm audit: undici, lodash, postcss, fast-uri, qs, esbuild,
    brace-expansion, js-yaml, @babel/core and
    @babel/plugin-transform-modules-systemjs
  - bump direct deps lodash-es and tmp to their patched releases in
    builder/config packages
  - drop unused crypto-browserify polyfill dependency from unenv-preset
  - replace ip-cidr with ipaddr.js for CIDR matching in the network-list
    polyfill
  - replace @fastly/http-compute-js with fetch-to-node (same API, zero
    dependencies) in the Next.js 12.3.x custom server preset, removing
    @fastly/js-compute and the unfixed decompress vulnerability pulled in
    transitively via @bytecodealliance/weval

## 1.0.1

### Patch Changes

- [#439](https://github.com/aziontech/lib/pull/439) [`02193f2`](https://github.com/aziontech/lib/commit/02193f22e7d19bd673de0f94bebd12a0ae8e0f93) Thanks [@jcbsfilho](https://github.com/jcbsfilho)! - refactor(config): reorganize schemas and normalize firewall behavior shape
  - move schema files from helpers/ to a dedicated schemas/ directory
  - split monolithic schema into per-feature modules
  - rename set_waf_ruleset behavior to set_waf and update docs

## 1.0.0

### Major Changes

- [#427](https://github.com/aziontech/lib/pull/427) [`4ea507d`](https://github.com/aziontech/lib/commit/4ea507de946e0439e3554366155958040791129e) Thanks [@jcbsfilho](https://github.com/jcbsfilho)! - ci: first release

### Patch Changes

- Updated dependencies [[`4ea507d`](https://github.com/aziontech/lib/commit/4ea507de946e0439e3554366155958040791129e)]:
  - @aziontech/types@1.0.0
