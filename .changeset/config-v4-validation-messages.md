---
'@aziontech/config': patch
---

fix: name the right fields in the v4 validation messages. The WAF messages listed the v3 fields ("name, active and mode") instead of `name` and `engineSettings` (`engine_settings` in the manifest). Other messages named a field that does not exist in that schema: `workloads_access` for `workloadsAccess`, `functions` for `functionsInstances`, `tiered_cache` for `tieredCache`, `workload` for `workloads`, and an unquoted `'type and items'` in the purge. Extra spaces in some messages were removed.
