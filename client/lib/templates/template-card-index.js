// The template card index (scripts/templates/template-catalog-vite-plugin.mjs):
// the card fields of every template's Hebrew content and every local
// template's card. A dynamic import, so only a list that renders loads it,
// once; a page hydrating from its payload never does.

import { withTemplateContentAliases } from './template-content-aliases.js'
import { localizeTemplateCard } from './template-localization.js'

let indexLoad = null

/**
 * { he, ownHe, local }: `he` is slug → card fields with the aliases filled in,
 * as a card renders; `ownHe` the same without aliases, as /sitemap lists
 * templates; `local` the local templates' cards in gallery order.
 */
export function loadTemplateCardIndex() {
  indexLoad ||= import('virtual:template-card-index')
    .then(({ default: index }) => ({
      he: withTemplateContentAliases(index.he),
      ownHe: index.he,
      local: index.local,
    }))
    .catch((error) => {
      indexLoad = null
      throw error
    })
  return indexLoad
}

const ownValue = (object, key) => (typeof key === 'string' && Object.hasOwn(object, key) ? object[key] : undefined)

/**
 * A template list as Hebrew cards: localizeTemplateCard() of each template,
 * without the ones that have no Hebrew content. A card built from one of the
 * index's local records is marked `local_only`, which only the gallery search
 * reads (template-search-text.js).
 */
export function localizeTemplateCards(templates, index) {
  const localRecords = new Set(index.local)
  return templates.map((template) => {
    const card = localizeTemplateCard(template, ownValue(index.he, template?.slug))
    if (card && localRecords.has(template)) card.local_only = true
    return card
  }).filter(Boolean)
}
