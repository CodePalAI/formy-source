// The public template catalog reduced to what a template card shows, held in
// memory by /_templates/cards (server/routes/_templates/cards.get.js) for the
// related-template cards of /templates/<slug>.

import { isRetiredTemplateSlug } from '../seo/internal-ref.js'

// What components/pages/templates/SingleTemplate.vue and TemplateTags.vue
// read. The page localizes name and description from the bundled content, so
// these mostly decide which cards exist and carry their image and tags.
export const TEMPLATE_CARD_FIELDS = Object.freeze([
  'slug',
  'name',
  'short_description',
  'image_url',
  'is_new',
  'types',
  'industries',
])

// A template lists a handful of related templates; anything past this is not
// a page asking for its cards.
export const MAX_TEMPLATE_CARD_SLUGS = 24

const TEMPLATE_SLUG = /^[a-z0-9][a-z0-9-]{0,190}$/

// `?slugs=a,b,c` as a list of distinct, well-formed slugs, in request order.
export function parseTemplateCardSlugs(value) {
  const raw = Array.isArray(value) ? value.join(',') : typeof value === 'string' ? value : ''
  const slugs = []
  for (const part of raw.split(',')) {
    const slug = part.trim()
    if (TEMPLATE_SLUG.test(slug) && !slugs.includes(slug)) slugs.push(slug)
    if (slugs.length === MAX_TEMPLATE_CARD_SLUGS) break
  }
  return slugs
}

const present = (value) => value !== undefined && value !== null && value !== ''

// One public catalog entry as a card: the card's fields only, empty ones left
// out. The card shows the cover when a template has no thumbnail, as the
// gallery does. Unlisted and retired templates have no card.
export function templateCard(template) {
  if (!template || typeof template !== 'object' || typeof template.slug !== 'string' || !template.slug) return null
  if (template.publicly_listed === false || isRetiredTemplateSlug(template.slug)) return null
  const card = {}
  for (const field of TEMPLATE_CARD_FIELDS) {
    if (present(template[field])) card[field] = template[field]
  }
  if (!present(card.image_url) && present(template.cover_image_url)) card.image_url = template.cover_image_url
  return card
}

const catalogList = (response) => {
  if (Array.isArray(response)) return response
  if (Array.isArray(response?.data)) return response.data
  throw new Error('Invalid template catalog response')
}

// The cached catalog. A fresh copy answers at once; a stale one answers at
// once too and is refreshed in the background; only the first request after a
// server starts waits for the API, and for no longer than `waitMs`, so a slow
// API never holds a page render. A failed fetch is not retried for `retryMs`:
// an API outage costs one request per server every half minute, not one per
// page.
export function createTemplateCardCatalog({
  fetchCatalog,
  ttlMs = 10 * 60_000,
  retryMs = 30_000,
  waitMs = 2_000,
  now = Date.now,
  onError = () => {},
}) {
  let cards = null
  let fetchedAt = -Infinity
  let failedAt = -Infinity
  let pending = null

  const refresh = () => {
    if (pending) return pending
    pending = Promise.resolve()
      .then(fetchCatalog)
      .then((response) => {
        const next = new Map()
        for (const template of catalogList(response)) {
          const card = templateCard(template)
          if (card) next.set(card.slug, card)
        }
        cards = next
        fetchedAt = now()
      })
      .catch((error) => {
        failedAt = now()
        onError(error)
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  const ready = () => {
    if (cards && now() - fetchedAt < ttlMs) return Promise.resolve()
    if (now() - failedAt < retryMs) return Promise.resolve()
    if (cards) {
      refresh()
      return Promise.resolve()
    }
    let timer
    return Promise.race([
      refresh(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, waitMs)
      }),
    ]).finally(() => clearTimeout(timer))
  }

  return {
    // The cards of the given slugs that exist, in the order asked. `complete`
    // is false while the catalog is unavailable, so a caller can tell "none
    // of these are public" from "not known yet" and ask again later.
    cards: (slugs) => ready().then(() => ({
      cards: slugs.map((slug) => cards?.get(slug)).filter(Boolean),
      complete: Boolean(cards),
    })),
  }
}
