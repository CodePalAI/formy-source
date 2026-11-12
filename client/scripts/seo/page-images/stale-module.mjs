// A Nuxt module (nuxt.config.ts) that hides the in-content images showing an
// older version of what they show. It never fails a build: when it cannot
// tell, it hides nothing.
//
// - A page's own covers and figures drawn before the page changed
//   (stale.mjs): it lists those pages in runtimeConfig.public.pageImagesStale,
//   which usePageImages, the blog's list and the image sitemap leave out.
// - The copies of a product capture that changed since they were made
//   (capture-records.mjs): it lists those captures in
//   runtimeConfig.public.captureCopiesStale, and pages show the capture
//   itself without them (composables/useCaptureSources.js).
//
// It prints how to make each one again.
export default async function pageImagesStale(_options, nuxt) {
  let stale = []
  try {
    const { rerenderCommand, stalePageFigures } = await import('./stale.mjs')
    stale = stalePageFigures()
    for (const path of stale) {
      console.warn(`[page-images] ${path}: its images show an older version of the page, so it shows none; run \`${rerenderCommand(path)}\``)
    }
  } catch (error) {
    console.warn(`[page-images] could not tell which in-content images are stale, so none are hidden: ${error?.message || error}`)
  }
  nuxt.options.runtimeConfig.public.pageImagesStale = stale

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
