---
'@aziontech/presets': patch
---

Fix the geolocation headers of the Next.js preset. When the runtime has `request.cf`, the `x-vercel-ip-*` headers held the text `request.cf.city`, `request.cf.country` and so on instead of the location of the client.
