---
'@aziontech/unenv-preset': patch
---

fix(unenv-preset): enable `util.debuglog()` only for the sections listed in `NODE_DEBUG`

`util.debuglog()` of unenv is always enabled, so libraries that call it printed their debug output on every request, e.g. `readable-stream@3` (used by `winston`) logged `[stream] ...` lines. It now follows Node.js: it is off unless the section is listed in `NODE_DEBUG` (comma or space separated, case-insensitive, `*` is a wildcard). `util.debug` is the same function.
