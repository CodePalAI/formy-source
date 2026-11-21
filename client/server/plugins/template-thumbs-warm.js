import { templateFormHashes } from '../utils/templateFormHashes.js'

// How often to ask: well inside the 10 minutes after which the hashes are
// read again and the 30 after which they are dropped
// (lib/templates/template-thumbs.js, createTemplateFormHashes). A read is the
// catalog plus the templates it leaves out; those the API has no record of
// are asked for again only every six hours.
const KEEP_WARM_MS = 5 * 60_000

// Reads the API for the template thumbnails as the server boots, and keeps
// that read current while nobody asks, so a page rendered after a quiet night
// is not served without its thumbnails (composables/useTemplateThumbs.js).
// Never holds the boot or a request: each read runs in the background,
// bounded by its own request timeouts, and a failure only means the next
// request reads it again.
function warm(reason) {
  const startedAt = Date.now()
  return Promise.resolve()
    .then(() => templateFormHashes()?.hashes())
    .then((result) => {
      if (result && reason === 'boot') console.info(`[template-thumbs] boot warm-up answered in ${Date.now() - startedAt}ms (complete: ${result.complete})`)
    })
    .catch((error) => {
      console.error(`[template-thumbs] ${reason} warm-up failed`, error?.message || error)
    })
}

export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) return
  warm('boot')
  const timer = setInterval(() => warm('keep'), KEEP_WARM_MS)
  timer.unref?.()
  nitroApp.hooks.hook('close', () => clearInterval(timer))
})
