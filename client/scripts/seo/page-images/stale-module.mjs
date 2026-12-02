// A Nuxt module (nuxt.config.ts) that hides the in-content images showing an
// older version of what they show. It never fails a build: when it cannot
// tell, it hides nothing, except the template card thumbnails, which are
// then all left out (a card without one shows its placeholder), and the
// template pages' figures in the image sitemap, which it then leaves out too.
//
// - A page's own covers and figures drawn before the page changed
//   (stale.mjs): it lists those pages in runtimeConfig.public.pageImagesStale,
//   which usePageImages, the blog's list and the image sitemap leave out.
//   A figure inside a post's text that no longer matches its entry or the
//   post's words is listed alone, as `<path>#<id>`, and only it hides.
// - The template card thumbnails (stale.mjs, templateThumbForms()): it gives
//   the server what it needs to build each template's form as its page does,
//   as the server-only module #template-thumb-forms, which /_templates/thumbs
//   reads. A Formy-owned template whose figure shows an older form gets none.
// - The figures of each template page that show only while the page renders
//   the form they picture (stale.mjs, templateFormFigures()), as the
//   server-only module #template-form-figures: the image sitemap leaves them
//   out unless the template's card may show its thumbnail
//   (server/plugins/sitemap-images.js).
// - The copies of a product capture that changed since they were made
//   (capture-records.mjs): it lists those captures in
//   runtimeConfig.public.captureCopiesStale, and pages show the capture
//   itself without them (composables/useCaptureSources.js).
//
// It prints how to make each one again.
export default async function pageImagesStale(_options, nuxt) {
  let stale = []
  let forms = null
  let formFigures = null
  try {
    const { rerenderCommand, staleImageLists } = await import('./stale.mjs')
    const lists = staleImageLists()
    stale = lists.figures
    forms = lists.templateThumbs.forms
    formFigures = lists.templateFigures
    const bodyFigures = new Map(lists.bodyFigures.map(figure => [figure.key, figure]))
    for (const path of stale) {
      const figure = bodyFigures.get(path)
      if (figure) console.warn(`[page-images] ${path}: ${figure.reason}, so the post hides this figure; ${figure.fix}`)
      else console.warn(`[page-images] ${path}: its images show an older version of the page, so it shows none; run \`${rerenderCommand(path)}\``)
    }
    for (const slug of lists.templateThumbs.older) {
      console.warn(`[page-images] /templates/${slug}: its phone figure shows an older form, so neither its page nor its cards show it; run \`${rerenderCommand(`/templates/${slug}`)}\``)
    }
  } catch (error) {
    console.warn(`[page-images] could not tell which in-content images are stale, so none are hidden, the template cards show no thumbnails, and the image sitemap lists no template page's figures: ${error?.message || error}`)
  }
  nuxt.options.runtimeConfig.public.pageImagesStale = stale
  const thumbForms = `export default ${JSON.stringify(forms)}\n`
  const templateFigures = `export default ${JSON.stringify(formFigures)}\n`
  nuxt.options.nitro.virtual ||= {}
  nuxt.options.nitro.virtual['#template-thumb-forms'] = () => thumbForms
  nuxt.options.nitro.virtual['#template-form-figures'] = () => templateFigures

  let captures = []
  try {
    const { CAPTURES_COMMAND, staleCaptures } = await import('./capture-records.mjs')
    captures = staleCaptures()
    for (const path of captures) {
      console.warn(`[captures] ${path}: changed or gone since its smaller copies were made, so pages show it without them; run \`${CAPTURES_COMMAND}\``)
    }
  } catch (error) {
    console.warn(`[captures] could not tell which capture copies are stale, so none are hidden: ${error?.message || error}`)
  }
  nuxt.options.runtimeConfig.public.captureCopiesStale = captures
}
