// The template content for tests, read synchronously from
// data/templates/content/ (client/data/templates/README.md). The app loads one
// template's file at a time (lib/templates/template-content-registry.js); a
// test that checks every template, or one template's localized page, reads
// them all here instead. The names are those of the modules the files
// replaced, and each behaves as its namesake did.
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { ownTemplateHeContent, readTemplateContent } from '../../lib/templates/template-content-files.mjs'
import { localizeTemplate } from '../../lib/templates/template-localization.js'

export { getTemplateFieldFallback } from '../../lib/templates/template-field-fallbacks.js'

const content = readTemplateContent()

// slug → the template's Hebrew content as its page applies it, aliases included.
export const templateContentHe = content.he

// slug → the template's own Hebrew content, without the aliases: what the card
// index's `ownHe` and /sitemap list. An owned template's record is its own.
export const ownTemplateContentHe = ownTemplateHeContent(content.files)

// slug → local template record, in the gallery's order.
export const templatePageFallbacks = Object.fromEntries(content.localTemplates.map(record => [record.slug, record]))

export const getTemplatePageFallback = slug => templatePageFallbacks[slug] || null

export const getLocalTemplates = () => Object.values(templatePageFallbacks)

// The columns a `templates` row takes from a local template's record
// (LOCAL_RECORD_COLUMNS in api/app/Service/Templates/TemplateContentFiles.php).
const LOCAL_CATALOG_COLUMNS = [
  'name',
  'slug',
  'description',
  'short_description',
  'image_url',
  'structure',
  'questions',
  'industries',
  'types',
  'related_templates',
]

// Template records on the columns of a `templates` row: a missing column is
// null, and the rows are in slug order.
export const localCatalogRows = templates => templates
  .map(record => Object.fromEntries(LOCAL_CATALOG_COLUMNS.map(column => [column, record[column] ?? null])))
  .sort((a, b) => a.slug.localeCompare(b.slug))

// What the API serves for every template the repository defines, on the
// columns of its row: each local template's record, as
// `formy:seed-local-templates` seeds it, and each owned template's, as the API
// serves it from its file (test/unit/template-catalog-golden.test.ts and its
// Pest twin hold the two readers to one fixture). A fresh copy on every call,
// so a test can change it.
export const localCatalogRecords = () => structuredClone(localCatalogRows(getLocalTemplates()))

export const getLocalTemplatesForIndustry = industrySlug => getLocalTemplates().filter(
  template => Array.isArray(template?.industries) && template.industries.includes(industrySlug),
)

const ownedSlugs = new Set([...content.files].filter(([, entry]) => isFormyOwned(entry)).map(([slug]) => slug))

// The template as its Hebrew page renders it (the site is Hebrew-only, so the
// locale argument is accepted and ignored, as it always was). An owned
// template's page renders its file's record and none of the API's row
// (fetchTemplateDetail in composables/query/useTemplates.js), so that record,
// a fresh copy, is the answer whatever the argument holds.
export const localizeTemplateForLocale = (template) => {
  const slug = template?.slug
  if (slug && ownedSlugs.has(slug)) return structuredClone(templateContentHe[slug])
  return localizeTemplate(template, slug ? templateContentHe[slug] : undefined)
}

export const localizeTemplateCatalog = templates => (
  Array.isArray(templates) ? templates.map(template => localizeTemplateForLocale(template)).filter(Boolean) : []
)

/**
 * Loads what useTemplates() loads lazily on first use: the content registry
 * with the given templates' files, and with `cards` the card index. Call it
 * from beforeAll() in a spec whose queries wait with vi.waitFor() (1 s by
 * default), so the first query does not spend that on Vite transforming those
 * modules on a busy machine. The specifiers are the app's own, so the spec
 * and the app share one registry, and with it the files already loaded.
 *
 * @param {string|string[]} slugs
 * @param {{ cards?: boolean }} [options]
 */
export function warmTemplateQueries(slugs, { cards = false } = {}) {
  return Promise.all([
    import('~/lib/templates/template-content-registry.js')
      .then(registry => Promise.all([slugs].flat().map(slug => registry.loadTemplateContent(slug)))),
    cards ? import('~/lib/templates/template-card-index.js').then(index => index.loadTemplateCardIndex()) : null,
  ])
}

export default templatePageFallbacks
