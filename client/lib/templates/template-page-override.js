// The per-template page override: client/data/templates/pages/<slug>.json,
// written only by that template's worker. It is merged last, over every
// localized source of the page (the API's or the `fallback` record and the
// `he` content of data/templates/content/<slug>.json), and only the fields it
// contains change anything. An absent file leaves the page exactly as it was.
//
// Fields that exist on a localized template (seo_title, h1, description,
// questions, download_url, ...) merge into it, so every place the page
// already reads them follows. The rest are page additions the page reads from
// the override itself: intro, sources, keywords, last_reviewed,
// official_source and online_service. Contract: client/data/templates/README.md.

export const TEMPLATE_PAGE_OVERRIDE_SCHEMA = 1

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// Override fields that replace the localized template field of the same name.
export const TEMPLATE_FIELD_OVERRIDES = Object.freeze([
  'seo_title',
  'seo_description',
  'h1',
  'short_description',
  'description',
  'questions',
  'related_templates',
  'download_url',
  'download_label',
])

// An owned template's record is its content file's "template", which the API
// serves too, so its page override sets none of the fields above: the page
// and the API would disagree. One problem for each field the override sets.
// The validator reports these for an owned page, and the owned templates'
// check reports them for every owned page file (template-content-files.mjs).
export function ownedPageOverrideProblems(override, { slug } = {}) {
  const home = `content/${slug ?? override?.slug ?? '<slug>'}.json → template`
  return TEMPLATE_FIELD_OVERRIDES
    .filter(field => override?.[field] !== undefined)
    .map(field => `${field} is a template field, and this template is owned: this lives in ${home}`)
}

// A government publisher, by the host of the page it publishes.
export function isGovernmentUrl(value) {
  try {
    const host = new URL(value).hostname
    return host === 'gov.il' || host.endsWith('.gov.il')
  }
  catch {
    return false
  }
}

// The localized template with the override's template fields on top. The
// same object comes back when there is nothing to apply, so a page without
// an override file computes exactly what it computed before.
export function applyTemplatePageOverride(template, override) {
  if (!template || !override || template.slug !== override.slug) return template
  const patch = {}
  for (const field of TEMPLATE_FIELD_OVERRIDES) {
    if (override[field] !== undefined) patch[field] = override[field]
  }
  return Object.keys(patch).length ? { ...template, ...patch } : template
}

const organization = (name, url) => ({
  '@type': isGovernmentUrl(url) ? 'GovernmentOrganization' : 'Organization',
  name,
})

// The visible "מקורות" list as schema.org citations.
export function templateSourceCitations(sources) {
  if (!Array.isArray(sources)) return []
  return sources.map((source) => ({
    '@type': /\.pdf(?:$|[?#])/i.test(source.url) ? 'DigitalDocument' : 'WebPage',
    name: source.title,
    url: source.url,
    ...(source.publisher ? { publisher: organization(source.publisher, source.url) } : {}),
  }))
}

// The override's sources first, then any citation the page already declared,
// once per URL.
export function mergeCitations(first, existing) {
  const list = [
    ...(Array.isArray(first) ? first : []),
    ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
  ]
  const seen = new Set()
  return list.filter((item) => {
    const key = typeof item === 'string' ? item : item?.url || item?.['@id'] || JSON.stringify(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// The official source of a page: the gov-form-sources registry entry for the
// slug with the override's official_source on top, field by field.
export function resolveOfficialSource(registryEntry, override) {
  if (!override) return registryEntry || null
  const base = registryEntry || {}
  return {
    ...base,
    authority: override.publisher || base.authority || null,
    officialUrl: override.url || base.officialUrl || null,
    name: override.name || null,
    dateModified: override.date_modified || null,
  }
}

// The registry URLs a page override replaces, for rewriting the page's
// JSON-LD: the official page (official_source.url) and the official file
// (download_url).
export function officialSourceUrlRemap(registryEntry, override) {
  const map = {}
  const replace = (from, to) => {
    if (from && to && from !== to) map[from] = to
  }
  replace(registryEntry?.officialUrl, override?.official_source?.url)
  replace(registryEntry?.pdfUrl, override?.download_url)
  return Object.keys(map).length ? map : null
}

// What the template is based on: the official form or service it reproduces.
export function officialSourceIsBasedOn(source) {
  if (!source?.officialUrl) return null
  return {
    '@type': 'WebPage',
    name: source.name || source.authority || source.officialUrl,
    url: source.officialUrl,
    ...(source.authority ? { publisher: organization(source.authority, source.officialUrl) } : {}),
    ...(source.dateModified ? { dateModified: source.dateModified } : {}),
  }
}

// A copy of a JSON-LD value with every string that equals a key of `map`
// replaced by its value. Exact matches only: a URL inside prose is left alone.
export function remapJsonLdStrings(value, map) {
  if (!map) return value
  if (typeof value === 'string') return Object.prototype.hasOwnProperty.call(map, value) ? map[value] : value
  if (Array.isArray(value)) return value.map((item) => remapJsonLdStrings(item, map))
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, remapJsonLdStrings(item, map)]))
  }
  return value
}

// ------------------------------------------------------------ the page blocks
// quick_facts, page_sections, howto and glossary replace blocks that a
// special-cased template in pages/templates/[slug].vue already has: its quick
// facts, its section navigation (the jump links, the WebPage hasPart sections
// and the page-sections ItemList), its visible steps with their HowTo, and its
// DefinedTermSet. A template without the block gets no new one, and each
// helper hands back its input itself when there is nothing to apply, so a page
// without these fields renders exactly as it did. An owned template has none
// of those blocks, so its fields are its blocks (the owned* builders below).

export const TEMPLATE_PAGE_BLOCK_FIELDS = Object.freeze(['quick_facts', 'page_sections', 'howto', 'glossary'])

const hasEntries = (value) => Array.isArray(value) && value.length > 0
const plain = (value) => String(value).trim()

// One entry of each block, as the page and its structured data show it.
const factOf = (fact) => ({ label: plain(fact.label), value: plain(fact.value) })
const jumpLinkOf = (section) => ({ label: plain(section.name), href: `#${section.id}` })
const pageSectionOf = (section) => ({
  name: plain(section.name),
  id: `#${section.id}`,
  description: plain(section.description),
})
const sectionItemsOf = (sections, canonicalUrl) => sections.map((section, index) => ({
  '@type': 'ListItem',
  position: index + 1,
  name: plain(section.name),
  url: `${canonicalUrl}#${section.id}`,
  description: plain(section.description),
}))
// A step links to the description section it names, or else to its own place
// in the visible list.
const howToStepsOf = (steps, canonicalUrl) => steps.map((step, index) => ({
  '@type': 'HowToStep',
  name: plain(step.name),
  text: plain(step.text),
  url: `${canonicalUrl}#${step.section || `howto-step-${index + 1}`}`,
}))
const definedTermsOf = (glossary, setId) => glossary.map((entry, index) => ({
  '@type': 'DefinedTerm',
  // One fragment: the template's own terms append a second "#".
  '@id': `${setId}-term-${index + 1}`,
  name: plain(entry.term),
  description: plain(entry.definition),
  inDefinedTermSet: setId,
}))

// The page's quick facts and section navigation (its enhancedTemplateConfig).
export function applyEnhancedConfigOverride(config, override) {
  if (!config || !override) return config
  const patch = {}
  if (hasEntries(override.quick_facts) && hasEntries(config.facts)) {
    patch.facts = override.quick_facts.map(factOf)
  }
  if (hasEntries(override.page_sections)) {
    if (hasEntries(config.jumpLinks)) patch.jumpLinks = override.page_sections.map(jumpLinkOf)
    if (hasEntries(config.pageSections)) patch.pageSections = override.page_sections.map(pageSectionOf)
  }
  return Object.keys(patch).length ? { ...config, ...patch } : config
}

// The page's HowTo, which it also shows as its steps. The override's name and
// description replace the template's when it has them; the @id, totalTime,
// supply and tool stay the template's.
export function applyHowToOverride(howTo, override, canonicalUrl) {
  if (!howTo || !hasEntries(howTo.step) || !hasEntries(override?.howto?.steps)) return howTo
  const { name, description, steps } = override.howto
  return {
    ...howTo,
    ...(name ? { name: plain(name) } : {}),
    ...(description ? { description: plain(description) } : {}),
    step: howToStepsOf(steps, canonicalUrl),
  }
}

// One JSON-LD node of the page with the override's blocks in it: the
// page-sections ItemList (<canonical>#sections), the HowTo the page shows (by
// its @id) and the DefinedTermSet. Any other node comes back as it was.
export function applyStructuredDataOverride(schema, override, { canonicalUrl, howToId = null } = {}) {
  if (!isObject(schema) || !override) return schema
  const type = schema['@type']
  if (type === 'ItemList' && hasEntries(override.page_sections) && schema['@id'] === `${canonicalUrl}#sections`) {
    const itemListElement = sectionItemsOf(override.page_sections, canonicalUrl)
    return { ...schema, numberOfItems: itemListElement.length, itemListElement }
  }
  if (type === 'HowTo' && howToId && schema['@id'] === howToId) {
    return applyHowToOverride(schema, override, canonicalUrl)
  }
  if (type === 'DefinedTermSet' && hasEntries(override.glossary) && schema['@id']) {
    return { ...schema, hasDefinedTerm: definedTermsOf(override.glossary, schema['@id']) }
  }
  return schema
}

// -------------------------------------------- an owned template's page blocks
// An owned template's page has none of the blocks above, which [slug].vue
// keeps only for templates that are not owned (legacy-template-package.js).
// There the page override's fields are the blocks, titled from the template's
// name, and a field the file leaves out makes nothing: no block and no empty
// structured data node.

// The facts box and the section navigation (the page's
// enhancedTemplateConfig), or null when the file has neither.
export function ownedEnhancedConfig(override, { name } = {}) {
  const facts = hasEntries(override?.quick_facts) ? override.quick_facts : []
  const sections = hasEntries(override?.page_sections) ? override.page_sections : []
  if (!facts.length && !sections.length) return null
  const title = plain(name ?? '')
  return {
    title: `${title} בקצרה`,
    ariaId: 'template-quick-facts-title',
    jumpLabel: `${title} - ניווט מהיר`,
    facts: facts.map(factOf),
    jumpLinks: sections.map(jumpLinkOf),
    pageSections: sections.map(pageSectionOf),
  }
}

// The page's one HowTo, which it also shows as its steps, or null without
// steps. The validator requires its name and description on an owned page.
export function ownedHowTo(override, { canonicalUrl, name } = {}) {
  const howto = override?.howto
  if (!canonicalUrl || !hasEntries(howto?.steps)) return null
  return {
    '@type': 'HowTo',
    '@id': `${canonicalUrl}#howto`,
    name: plain(howto.name || name || ''),
    ...(howto.description ? { description: plain(howto.description) } : {}),
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${canonicalUrl}#webpage` },
    step: howToStepsOf(howto.steps, canonicalUrl),
  }
}

// The page's sections as an ItemList (<canonical>#sections), or null.
export function ownedSectionsItemList(override, { canonicalUrl, name } = {}) {
  if (!canonicalUrl || !hasEntries(override?.page_sections)) return null
  const itemListElement = sectionItemsOf(override.page_sections, canonicalUrl)
  return {
    '@type': 'ItemList',
    '@id': `${canonicalUrl}#sections`,
    name: `נושאי המדריך - ${plain(name ?? '')}`,
    numberOfItems: itemListElement.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement,
  }
}

// The glossary as a DefinedTermSet (<canonical>#glossary), or null.
export function ownedDefinedTermSet(override, { canonicalUrl, name } = {}) {
  if (!canonicalUrl || !hasEntries(override?.glossary)) return null
  const setId = `${canonicalUrl}#glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': setId,
    name: `מילון מונחים - ${plain(name ?? '')}`,
    inLanguage: 'he-IL',
    hasDefinedTerm: definedTermsOf(override.glossary, setId),
  }
}
