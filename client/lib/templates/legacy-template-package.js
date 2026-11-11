import { isFormyOwned } from './formy-owned.js'

// pages/templates/[slug].vue and its footer still hold per-template packages
// written before a template had files of its own: quick facts and a jump bar,
// HowTo steps, ItemList and CreativeWork structured data,
// keywords, footer copy, and the official-source, share-card and image
// registries, each selected by the template's slug. A Formy-owned template is
// its content file (data/templates/README.md, "Owned templates"), so its page
// renders from its own files alone, and none of those packages applies to it
// whatever its slug.

/**
 * The slug the page selects its per-template packages by: the template's
 * slug, or `routeSlug` while there is no template, and null for a
 * Formy-owned template.
 */
export function legacyPackageSlug(template, routeSlug = null) {
  if (isFormyOwned(template)) return null
  return template?.slug || routeSlug || null
}
