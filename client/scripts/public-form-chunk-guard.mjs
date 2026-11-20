// How many JavaScript files a respondent's browser must fetch before a public
// form (/forms/<slug>) can mount, checked on every production client build.
//
// Each of those files is one more request that a lossy network can drop, and a
// dropped one leaves the respondent without a form (FORMY-PHP-35: one gov
// network lost a different module of the form's 93 on almost every visit). The
// bundling in nuxt.config.ts keeps the count low; this guard keeps it low as
// the code grows, by failing the build instead of letting the count creep back
// up one shared component at a time.
//
// It counts what the form needs before a respondent can use it: the app
// entry, the page's whole static import closure, which the browser fetches
// together, and the parts the page renders through Nuxt's lazy registration,
// which hydration waits for (PUBLIC_FORM_HYDRATION_PARTS). Lazy parts the page
// imports itself are not counted: they render only on some forms, and a failed
// one is recovered by plugins/0.error-handler.client.js.
export const PUBLIC_FORM_PAGE = /(^|\/)pages\/forms\/\[slug\]\/index\.vue$/

// Parts of the public form that no import reaches, so they are not in the
// page's static closure, yet hydration fetches them:
//   - its layout, named in the page's definePageMeta and loaded by Nuxt's
//     layout registry;
//   - the form's inputs. components/forms/core is registered globally, and
//     Nuxt registers global components lazily, one file each; BlockRenderer
//     picks an input by name and the inputs use each other by name too.
// Which inputs a form uses depends on its fields, so all of them count: the
// guard bounds the form with every kind of field, and the bundling plans them
// with the page.
export const PUBLIC_FORM_HYDRATION_PARTS = Object.freeze([
  /(^|\/)layouts\/empty\.vue$/,
  /(^|\/)components\/forms\/core\/.+\.vue$/,
])

export const isPublicFormHydrationPart = (id, parts = PUBLIC_FORM_HYDRATION_PARTS) =>
  parts.some((part) => part.test(id))

export function publicFormFiles(bundle, { page = PUBLIC_FORM_PAGE, parts = PUBLIC_FORM_HYDRATION_PARTS } = {}) {
  const chunks = Object.values(bundle).filter((output) => output.type === 'chunk')
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const entries = chunks.filter((chunk) => chunk.isEntry)
  const pageChunk = chunks.find((chunk) => chunk.facadeModuleId && page.test(chunk.facadeModuleId))
  if (!entries.length || !pageChunk) return null

  // A part found nowhere means a pattern went stale, and the count with it.
  const missingParts = parts.filter((part) => !chunks.some((chunk) => (chunk.moduleIds ?? []).some((id) => part.test(id))))
  const partChunks = chunks.filter((chunk) => (chunk.moduleIds ?? []).some((id) => isPublicFormHydrationPart(id, parts)))

  const files = new Set()
  const pending = [...entries, pageChunk, ...partChunks]
  while (pending.length) {
    const chunk = pending.pop()
    if (!chunk || files.has(chunk.fileName)) continue
    files.add(chunk.fileName)
    for (const fileName of chunk.imports) pending.push(byFile.get(fileName))
  }
  return { files: [...files], missingParts }
}

export function publicFormChunkGuard({ maxFiles }) {
  let clientBuild = false
  return {
    name: 'formy:public-form-chunk-guard',
    apply: 'build',
    configResolved(config) {
      clientBuild = !config.build.ssr
    },
    generateBundle(_options, bundle) {
      if (!clientBuild) return
      const found = publicFormFiles(bundle)
      if (!found) {
        this.error(
          'public-form chunk guard: the client bundle has no entry or no chunk for pages/forms/[slug]/index.vue. '
          + 'If the public form page moved, update PUBLIC_FORM_PAGE in scripts/public-form-chunk-guard.mjs.',
        )
      }
      if (found.missingParts.length) {
        this.error(
          `public-form chunk guard: no module in the client bundle matches ${found.missingParts.join(', ')}. `
          + 'If the public form\'s layout or inputs moved, update PUBLIC_FORM_HYDRATION_PARTS in '
          + 'scripts/public-form-chunk-guard.mjs, or the count leaves out files the form needs.',
        )
      }
      const { files } = found
      if (files.length > maxFiles) {
        this.error(
          `public-form chunk guard: a public form now needs ${files.length} JavaScript files before it can be used; `
          + `the cap is ${maxFiles}. Every file is one more request a lossy network can drop (FORMY-PHP-35). `
          + 'Find the new shared module the form page pulls in and keep it in the existing public-form chunks '
          + '(scripts/public-form-chunks.mjs) rather than raising the cap.',
        )
      }
      this.info(`public form needs ${files.length} JavaScript files before it can be used (cap ${maxFiles})`)
    },
  }
}
