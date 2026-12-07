// No bidi mark reaches the head text a machine reads. Every ld+json block, and the description, og:description and
// twitter:description tags, lose their LRM, RLM, embedding, override and isolate characters as the head resolves, on
// the server and in the browser, whichever page or plugin set them. The page keeps its marks on screen, where they
// hold each Latin run in place (the coordinator's rulings of 20 Nov 2026, 12:11, 14:15 item 4 and 18:47).
import { injectHead } from '#app'
import { stripHeadBidiMarks } from '~/lib/seo/head-bidi.js'

export default defineNuxtPlugin({
  name: 'seo-head-bidi-strip',
  // After every other plugin, so a hook that adds to the JSON-LD (owner-review-jsonld.js) has run first.
  enforce: 'post',
  setup(nuxtApp) {
    const head = injectHead(nuxtApp)
    if (!head?.hooks) return
    head.hooks.hook('tags:resolve', (ctx) => {
      // Invisible marks never cost a page its head: if the strip fails, the marks stay and the nightly smoke reports
      // them.
      try {
        stripHeadBidiMarks(ctx.tags)
      }
      catch (error) {
        if (import.meta.dev) console.warn('[seo-head-bidi-strip]', error)
      }
    })
  },
})
