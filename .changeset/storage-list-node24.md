---
'@aziontech/builder': patch
---

Fix `Storage.list()` in the local runtime on Node 24, where it returned file names without their folders: `Dirent.path` was removed, and the polyfill now reads `Dirent.parentPath`.
