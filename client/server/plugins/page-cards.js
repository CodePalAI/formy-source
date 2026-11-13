import { PAGE_CARDS } from '~/data/seo/page-images.generated.js'
import { createPageCardLookup } from '~/lib/seo/page-images.js'

// Hands every request the lookup of the pages' own share cards
// (lib/seo/page-images.js). useOpnSeoMeta asks it for the card of the page it
// renders, and the payload carries the answer to the browser, so the map
// itself stays on the server.
const lookupPageCard = createPageCardLookup(PAGE_CARDS)

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    event.context.formyPageCard = lookupPageCard
  })
})
