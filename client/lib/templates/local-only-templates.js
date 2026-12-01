import { isFormyOwned } from './formy-owned.js'

// Some templates only exist as locally authored catalog entries (the
// `fallback` record of `data/templates/content/<slug>.json`) and were never
// seeded into the API catalog. Their `/templates/<slug>` pages render from that base and are
// advertised in the sitemap, but the gallery, the type hubs and the in-app
// picker all read the API list — so those pages ended up orphaned: users could
// not find them and Google saw almost no internal links to them.
//
// Merging the local catalog into the list query fixes both. Dedupe is by slug,
// so importing a template into the API later replaces the local card instead of
// producing a duplicate.
//
// A Formy-owned template goes the other way: its content file is the template,
// so its local record takes the place of whatever the API lists under its slug,
// keeping the API's position in the list.
export function mergeLocalOnlyTemplates(templates, localTemplates = [], params = {}) {
  if (!Array.isArray(templates)) {
    return templates
  }

  // `onlymy` asks for the caller's own templates. Local catalog entries belong
  // to nobody and must never leak into that list.
  if (params.onlymy) {
    return templates
  }

  const locals = (Array.isArray(localTemplates) ? localTemplates : []).filter(template => template?.slug)
  const owned = new Map(locals.filter(isFormyOwned).map(template => [template.slug, template]))
  const listed = owned.size > 0
    ? templates.map(template => owned.get(template?.slug) ?? template)
    : templates

  const apiSlugs = new Set(
    listed.map(template => template?.slug).filter(Boolean),
  )

  const localOnly = locals.filter(template => !apiSlugs.has(template.slug))

  const merged = [...listed, ...localOnly].filter(
    template => !params.public_only || template?.publicly_listed !== false,
  )

  // Respect a server-side page size so callers asking for a short slice (the
  // welcome slider asks for 10) keep the length they requested.
  return Number.isFinite(params.limit) && params.limit > 0 ? merged.slice(0, params.limit) : merged
}
