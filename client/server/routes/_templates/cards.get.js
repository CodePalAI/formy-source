/**
 * The cards of a few public templates, for the "related templates" section of
 * /templates/<slug>.
 *
 * The page renders those cards on the server so crawlers and visitors get them
 * as plain links. Before this route the browser downloaded the whole public
 * catalog (~230 KB of JSON) on every template page view to show about five
 * cards, and the server rendered none of them.
 *
 * `/_templates/` sits beside the other first-party Nitro routes (`/_manifest`,
 * `/_font-proxy`, `/_e`), outside every path the ingress hands to Laravel
 * (`/api/*`, ...), and cannot shadow a `/templates/<slug>` page. The catalog
 * comes from the same public endpoint the gallery reads, cached in memory per
 * server and refreshed in the background, so a page render costs no API call.
 */
import { getQuery, setResponseHeader } from 'h3'
import { createTemplateCardCatalog, parseTemplateCardSlugs } from '~/lib/templates/template-card-catalog.js'

let catalog = null

function templateCardCatalog() {
  if (catalog) return catalog
  catalog = createTemplateCardCatalog({
    fetchCatalog: () => {
      const config = useRuntimeConfig()
      const apiBase = String(config.privateApiBase || config.public?.apiBase || '').trim().replace(/\/+$/, '')
      if (!apiBase) return Promise.resolve([])
      const headers = { accept: 'application/json' }
      if (config.apiSecret) headers['x-api-secret'] = config.apiSecret
      const endpoint = new URL(`${apiBase}/templates`, config.public?.appUrl || 'http://localhost')
      return $fetch(endpoint.toString(), {
        headers,
        query: { summary: true, public_only: true },
        timeout: 5000,
        retry: 1,
      })
    },
    onError: (error) => {
      console.error('[template-cards] catalog unavailable', error?.message || error)
    },
  })
  return catalog
}

export default defineEventHandler((event) => {
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  const slugs = parseTemplateCardSlugs(getQuery(event).slugs)
  if (!slugs.length) return { cards: [], complete: true }
  return templateCardCatalog().cards(slugs).then((result) => {
    // An answer from a catalog that has not loaded yet must not stick.
    if (!result.complete) setResponseHeader(event, 'Cache-Control', 'no-store')
    return result
  })
})
