---
'@aziontech/builder': patch
---

fix(builder): make `require('stream')` return a callable `Stream` in `azion dev`, like in Node.js

The `stream` polyfill of `azion dev` (`aziondev:stream`) was an ES module, so a CommonJS `require('stream')` returned the module namespace object. Libraries that call it as a function failed when loaded, e.g. `winston` with `TypeError: Stream2.call is not a function`: `readable-stream@3` does `module.exports = require('stream')` and then `Stream.call(this)`. The polyfill is now CommonJS and exports a function that forwards to the real `Stream`, with `Duplex`, `Readable`, `Transform`, `PassThrough`, `Writable`, `pipeline`, `finished` and `promises` as properties. Named and default imports keep working.
