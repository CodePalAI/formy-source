// What the gallery search (TemplatesList) matches a template's description
// against: the descriptions of every template's Hebrew content, about 1.5 MB.
// Loaded only once someone searches, or for a page rendered with ?search=.

import { resolveInheritedProse } from './localized-template-prose.js'

let searchTextLoad = null

export function loadTemplateSearchText() {
  searchTextLoad ||= import('virtual:template-search-text')
    .then(({ default: searchText }) => searchText)
    .catch((error) => {
      searchTextLoad = null
      throw error
    })
  return searchTextLoad
}

const ownValue = (object, key) => (typeof key === 'string' && Object.hasOwn(object, key) ? object[key] : undefined)

/**
 * The description localizeTemplate() gives the card's template. A card from
 * the API list inherits nothing: the list is a summary without descriptions.
 * A card built from a local record (`local_only`) inherits the record's.
 */
export function templateSearchDescription(card, searchText) {
  return resolveInheritedProse(
    ownValue(searchText.he, card?.slug),
    card?.local_only ? ownValue(searchText.inherit, card.slug) : undefined,
  )
}
