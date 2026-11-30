---
'@aziontech/builder': patch
'@aziontech/presets': patch
---

Drop workspace dependencies that the source never imports: `@aziontech/presets` and `@aziontech/types` from the builder, and `@aziontech/unenv-preset` from the presets. They were only listed as `dependencies` and as rollup `external` entries, so installing the builder or the presets no longer pulls these packages in.
