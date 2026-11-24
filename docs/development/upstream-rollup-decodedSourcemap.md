# Upstream draft: Rollup keeps a decoded copy of every transform source map

> **DRAFT, not filed. Filing is Tomer's decision.** This is a ready-to-file
> rollup/rollup issue, kept next to the Rollup patch it would let us remove.
> Do not post it without his go-ahead.

## Why this is here

`client/patches/rollup+4.62.4.patch` has two parts. One of them makes Rollup
keep each transform source map once, encoded. Without it, the client build kept
about 450 MiB of decoded mappings it no longer read, and builds ran out of
their heap (see "Client build performance" in `infra/README.md`). `PATCHES.md`
says when each part of the patch can be removed. This page is the upstream
report for that part. On 2026-11-03 rollup/rollup had no issue or pull request
for it.

To file it, re-run the reproduction on the latest Rollup and update the
numbers. Then copy everything from "Title" to the end of "Suggested fix" into a
new issue at github.com/rollup/rollup.

---

**Title:** `Module.setSource` decodes every transform source map, and keeps the
decoded copy on the first wrapper

### Rollup version

4.62.4 and 4.67.4, which was the latest release and matched `master` on
2026-11-03. Node 24.20.0 on macOS arm64.

### What happens

`transform()` in `src/utils/transform.ts` wraps every map a plugin returns in
`decodedSourcemap()`. The wrapper keeps `mappings` encoded behind a lazy getter
(#5075, #5087). `Module.setSource()` in `src/Module.ts` then calls
`decodedSourcemap()` again on each of those wrappers:

```ts
this.originalSourcemap = decodedSourcemap(originalSourcemap);
this.sourcemapChain = sourcemapChain.map(mapOrMissing =>
  mapOrMissing.missing ? mapOrMissing : decodedSourcemap(mapOrMissing)
);
resetSourcemapCache(this.originalSourcemap, this.sourcemapChain);
```

`decodedSourcemap(map)` reads `map.mappings`, both to check it is not empty and
to copy it. On a wrapper, that read is the lazy getter. It decodes the mappings
and caches the decoded arrays in the first wrapper's cache. The new wrapper gets
a cache of its own. `resetSourcemapCache` then re-encodes the new wrapper's
cache, but not the first wrapper's. As a result:

1. `setSource` decodes and then re-encodes every transform map, which undoes the
   lazy decoding for all of them.
2. The decoded arrays stay in memory for as long as anything references the
   first wrapper. A transform hook's plugin context does: its
   `getCombinedSourcemap` closure holds the `sourcemapChain` array of first
   wrappers.

We hit this in a Nuxt 3 and Vite 7 production client build of about 6,200
modules. A sampling heap profile at `buildEnd` attributed 450 MiB to `decode`,
called from `get mappings`, from `decodedSourcemap`, from `setSource`. The
build was running out of a 5.5 GiB heap.

### Reproduction

```js
import { rollup } from 'rollup';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc');
const live = () => (gc(), gc(), process.memoryUsage().heapUsed);

const mappings = `AAAA${',CAAC'.repeat(999_999)}`; // ~5 MB encoded
const contexts = [];
const before = live();
const bundle = await rollup({
  input: 'entry',
  plugins: [
    {
      name: 'mapped',
      resolveId: id => (id === 'entry' ? id : null),
      load: id => (id === 'entry' ? 'export default 1\n' : null),
      transform: code => ({ code: `${code}\n`, map: { version: 3, sources: ['entry'], names: [], mappings } })
    },
    { name: 'holder', transform() { contexts.push(this); return null; } }
  ]
});
console.log(`held after build: ${Math.round((live() - before) / 2 ** 20)} MiB`);
await bundle.close();
```

Save it as `repro.mjs` next to an installed `rollup` and run `node repro.mjs`.
The `holder` plugin keeps its transform context, as long-lived plugins do.

| Rollup | As released | With fix 1 | With fix 2 |
| --- | --- | --- | --- |
| 4.62.4 | 96 MiB | 0 MiB | 10 MiB |
| 4.67.4 | 96 MiB | 0 MiB | 10 MiB |

With either fix, `bundle.generate({ sourcemap: true })` returns a map identical
to the released version's.

### Suggested fix

1. In `decodedSourcemap`, return a map unchanged when it is already a wrapper.
   That skips both the decode and the second wrapper:

   ```ts
   export function decodedSourcemap(map: Input): ExistingDecodedSourceMap | null {
     if (!map) return null;
     if (typeof map === 'object' && sourceMapCache.has(map as ExistingDecodedSourceMap)) {
       return map as ExistingDecodedSourceMap;
     }
     // ...unchanged
   }
   ```

2. A smaller change: let the new wrapper reuse the first wrapper's cache
   (`const cache = sourceMapCache.get(map) ?? { ... }`), so that
   `resetSourcemapCache` releases the decoded copy too. Each map is still
   decoded and re-encoded once.

We ship fix 2 as a local patch.

### Related

- #5075 and #5087 introduced the lazy decoding that this undoes.
- #6536 (open on 2026-11-03) changes the module cache check for maps returned
  by `load`, and touches `src/utils/decodedSourcemap.ts`, but not this.

---

## Notes for whoever files it

- Formy's patch is fix 2, in `client/patches/rollup+4.62.4.patch`.
  `client/test/unit/rollup-sourcemap-cache.test.ts` is the reproduction above
  as a test. It holds under 20 MiB with the patch and about 100 MiB without it.
- Once a Rollup release has fix 1 or fix 2, upgrade to it, drop that hunk from
  the patch, and keep the test: it must pass on the upgraded Rollup without the
  hunk.
- The search that found nothing (2026-11-03): rollup/rollup issues and pull
  requests for `decodedSourcemap`, `sourceMapCache`, `resetSourcemapCache`,
  `sourcemapChain` and "sourcemap memory".
- The other part of the patch, `getIncludedDependencies` for `manualChunks`, is
  a feature request rather than a defect, and is not part of this draft.
