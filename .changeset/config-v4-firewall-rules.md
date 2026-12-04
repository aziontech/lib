---
'@aziontech/config': patch
---

fix: align the v4 firewall rules with the API

The `set_waf` mode of the v4 firewall is now `logging | blocking` (it was `learning | blocking`). The rule limits also follow the API: names up to 100 characters, descriptions up to 1000, up to 10 criteria, `argument` optional for the `exists` and `does_not_exist` operators, `type` and `maximumBurstSize` optional in `set_rate_limit`, and `contentType` (255) and `contentBody` (500) limited and optional in `set_custom_response`.
