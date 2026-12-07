---
'@aziontech/config': patch
---

Fix the v4 manifest schema of the firewall, which still described the old format (`main_settings`, behaviors as `name`/`target`, criteria variable without `${}`) and rejected the manifest generated from the config. It now matches what the config produces and what the API expects (`modules`, behaviors as `type`/`attributes`, limits of the rules). `set_waf` accepts in `waf_id` the ID of an existing WAF or the name of a WAF declared in `waf`, and `wafId` in the config now rejects decimal numbers.
