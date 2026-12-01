---
'@aziontech/presets': patch
---

Emit the Nitro preset server as a single file by setting `inlineDynamicImports: true`. With code splitting enabled, the entry exported helpers shared with the other chunks (`export { x as default, ... }`), which made the entry impossible to import in Node and not recognizable as an ES Modules handler by the bundler. `azion dev` then ran the file as a plain script and failed with `SyntaxError: Unexpected token 'export'`.
