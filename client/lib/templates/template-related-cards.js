// The related template cards of a /templates/{slug} page, as the page renders
// them. The API cards come from the cached first-party route
// (server/routes/_templates/cards.get.js); the local templates join them
// exactly as they join the gallery, and every card is localized here, so the
// page's payload carries only the final cards.

import { prepareTemplateCatalog } from '~/composables/query/useTemplates'
import { loadTemplateCardIndex, localizeTemplateCards } from './template-card-index.js'

const requestCards = query => $fetch('/_templates/cards', { query: { slugs: query } })
  .then(result => ({ cards: Array.isArray(result?.cards) ? result.cards : [], complete: result?.complete === true }))
  .catch(() => ({ cards: [], complete: false }))

/**
 * { query, cards, complete } for `query`, the related slugs joined by commas
 * in the order the template lists them. `complete` is false when the API
 * cards could not all be loaded; the page then asks again once mounted.
 * Never rejects.
 */
export function loadRelatedTemplateCards(query) {
  const slugs = String(query || '').split(',').filter(Boolean)
  return Promise.all([requestCards(query), loadTemplateCardIndex()])
    .then(([{ cards, complete }, index]) => {
      const apiCards = cards.filter(card => typeof card?.slug === 'string' && card.slug)
      const catalog = new Map(prepareTemplateCatalog(apiCards, { summary: true, public_only: true }, index.local)
        .map(item => [item.slug, item]))
      const related = slugs.map(slug => catalog.get(slug)).filter(Boolean)
      return { query, cards: localizeTemplateCards(related, index), complete }
    })
    .catch((error) => {
      console.error('[template-related-cards]', error)
      return { query, cards: [], complete: false }
    })
}
