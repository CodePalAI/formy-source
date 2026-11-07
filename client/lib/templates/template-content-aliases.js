// A slug whose page renders another slug's Hebrew content because it has none
// of its own. The page keeps its own local record, if any; only `he` is shared.
// None today: the last alias's slug has Hebrew content of its own.
export const TEMPLATE_CONTENT_ALIASES = Object.freeze({})

/**
 * slug → Hebrew entry with the aliases filled in: an alias gets its source's
 * entry only when it has none of its own. Returns a new object.
 */
export function withTemplateContentAliases(heBySlug) {
  const he = { ...heBySlug }
  for (const [slug, source] of Object.entries(TEMPLATE_CONTENT_ALIASES)) {
    if (!he[slug] && he[source]) he[slug] = he[source]
  }
  return he
}
