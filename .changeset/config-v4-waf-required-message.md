---
'@aziontech/config': patch
---

fix: name the right required fields in the v4 WAF validation message. It said "name, active and mode" (the v3 fields), but the v4 WAF requires `name` and `engineSettings`.
