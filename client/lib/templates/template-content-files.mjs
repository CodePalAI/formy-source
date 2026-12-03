/**
 * The template content files, read synchronously from disk for Node: the XML
 * sitemap, the build plugin that generates the card index, scripts and tests.
 *
 * The app never imports this (it needs `node:fs`, so it could not be bundled
 * for the browser anyway). It loads the same files one template at a time
 * through template-content-registry.js.
 *
 * One file per template, data/templates/content/<slug>.json:
 *   { "schema": 1, "he": {...}, "fallback": {...}, "local_order": 17 }
 * - `he`: the template's Hebrew page content, which replaces the API's English;
 * - `fallback` and `local_order`: only for a template authored here rather
 *   than in the API (a "local" template). `fallback` is its whole record, and
 *   `local_order` places its card after the API's in the gallery.
 * An owned template's file holds its whole definition instead (formy-owned.js):
 *   { "schema": 1, "origin": "formy", "replaced": "...", "revamped_at": "...",
 *     "template": {...}, "local_order": 17 }
 * Its record counts as a local template and as its own Hebrew content, and
 * takes its image_url from covers/<slug>.json (template-cover.js).
 * See data/templates/README.md.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FORMY_ORIGIN, FORMY_REPLACED_KINDS, formyOwnedRecord, isFormyOwned } from './formy-owned.js'
import { TEMPLATE_CONTENT_ALIASES, withTemplateContentAliases } from './template-content-aliases.js'
import { ownedPageOverrideProblems } from './template-page-override.js'

export const TEMPLATE_CONTENT_SCHEMA = 1
// Not `new URL('../../…', import.meta.url)`: Vite rewrites that pattern into
// an asset URL when it transforms a module for the browser, which is how the
// nuxt test environment loads this one.
const TEMPLATES_DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../data/templates')
export const TEMPLATE_CONTENT_DIR = join(TEMPLATES_DATA_DIR, 'content/')
export const TEMPLATE_PAGES_DIR = join(TEMPLATES_DATA_DIR, 'pages/')
export const TEMPLATE_COVERS_DIR = join(TEMPLATES_DATA_DIR, 'covers/')
export const TEMPLATE_VIDEOS_DIR = join(TEMPLATES_DATA_DIR, 'videos/')
export const TEMPLATE_FIELD_FALLBACKS_FILE = join(TEMPLATES_DATA_DIR, 'field-fallbacks.json')

export const TEMPLATE_CONTENT_SLUG = /^[a-z0-9][a-z0-9-]*$/

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isText = value => typeof value === 'string' && value.trim() !== ''
const isTextList = value => Array.isArray(value) && value.every(isText)

const OWNED_FILE_KEYS = ['schema', 'origin', 'replaced', 'revamped_at', 'template', 'local_order']
const OWNED_REQUIRED_TEXT = ['name', 'short_description', 'description']
const OWNED_REQUIRED_LISTS = ['types', 'industries', 'related_templates']
const OWNED_OPTIONAL_TEXT = ['h1', 'seo_title', 'seo_description', 'fill_cta_label', 'fill_cta_url', 'download_label', 'download_url']
// Every key an owned template may carry, so a typo fails here instead of
// silently dropping copy, and nothing an upstream record had rides along.
export const OWNED_TEMPLATE_KEYS = Object.freeze([
  'slug', ...OWNED_REQUIRED_TEXT, ...OWNED_REQUIRED_LISTS, 'questions', 'structure',
  ...OWNED_OPTIONAL_TEXT, 'seo_keywords', 'taxonomy', 'publicly_listed', 'id', 'creator_id', 'from_prod',
])
// Readers derive these from the template's cover (template-cover.js).
const OWNED_DERIVED_IMAGE_KEYS = ['image_url', 'cover_image_url']
// A key naming a record elsewhere, such as the upstream template a definition came from.
const FOREIGN_ID_KEY = /^(?:upstream|opnform|original|source)_(?:template_)?id$/i

function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/**
 * Why a parsed content file is unusable for `slug`, or null when it is valid.
 */
export function templateContentFileError(entry, slug) {
  if (!TEMPLATE_CONTENT_SLUG.test(slug)) return `"${slug}" is not a template slug`
  if (!isPlainObject(entry)) return 'the file is not a JSON object'
  if (entry.schema !== TEMPLATE_CONTENT_SCHEMA) return `"schema" must be ${TEMPLATE_CONTENT_SCHEMA}`
  if ('origin' in entry) return ownedTemplateFileError(entry, slug)
  const unknown = Object.keys(entry).filter(key => !['schema', 'he', 'fallback', 'local_order'].includes(key))
  if (unknown.length) return `unknown keys: ${unknown.join(', ')}`
  if ('he' in entry && !isPlainObject(entry.he)) return '"he" must be an object'
  if (!('he' in entry) && !('fallback' in entry)) return 'the file has neither "he" nor "fallback"'
  if ('fallback' in entry) {
    if (!isPlainObject(entry.fallback)) return '"fallback" must be an object'
    // Either key would make the record look owned to the app (isFormyOwned),
    // while the API, which reads the file's top-level "origin", serves the
    // slug as before: the page and the API would disagree.
    const ownedKeys = ['provenance', 'origin'].filter(key => key in entry.fallback)
    if (ownedKeys.length) {
      return `"fallback" carries ${ownedKeys.join(' and ')}, which only an owned file states: { "schema": 1, "origin": "${FORMY_ORIGIN}", "replaced", "revamped_at", "template" } (data/templates/README.md, "Owned templates")`
    }
    if (entry.fallback.slug !== slug) return `"fallback.slug" must be "${slug}"`
    if (!Number.isInteger(entry.local_order)) return 'a file with "fallback" needs an integer "local_order"'
  }
  else if ('local_order' in entry) {
    return '"local_order" belongs to a file with "fallback"'
  }
  return null
}

function ownedTemplateFileError(entry, slug) {
  if (entry.origin !== FORMY_ORIGIN) return `"origin" must be "${FORMY_ORIGIN}"`
  for (const key of ['he', 'fallback']) {
    if (key in entry) return `an owned file keeps the whole template in "template", so it has no "${key}"`
  }
  const unknown = Object.keys(entry).filter(key => !OWNED_FILE_KEYS.includes(key))
  if (unknown.length) return `unknown keys: ${unknown.join(', ')}`
  if (!FORMY_REPLACED_KINDS.includes(entry.replaced)) return `"replaced" must be one of: ${FORMY_REPLACED_KINDS.join(', ')}`
  if (!isCalendarDate(entry.revamped_at)) return '"revamped_at" must be a date, YYYY-MM-DD'
  if ('local_order' in entry && !Number.isInteger(entry.local_order)) return '"local_order" must be an integer'
  return ownedTemplateError(entry.template, slug) || upstreamTraceError(entry, '')
}

function ownedTemplateError(template, slug) {
  if (!isPlainObject(template)) return '"template" must be an object'
  const derived = OWNED_DERIVED_IMAGE_KEYS.filter(key => key in template)
  if (derived.length) {
    return `"template" sets ${derived.join(' and ')}: an owned template's image comes from covers/${slug}.json alone`
  }
  const unknown = Object.keys(template).filter(key => !OWNED_TEMPLATE_KEYS.includes(key))
  if (unknown.length) return `"template" has keys an owned template does not carry: ${unknown.join(', ')}`
  if (template.slug !== slug) return `"template.slug" must be "${slug}"`
  if ('id' in template && template.id !== `fallback-${slug}`) {
    return `"template.id" must be absent or "fallback-${slug}": an owned template keeps no upstream or database id`
  }
  if (template.creator_id != null) return '"template.creator_id" must be null or absent'
  if ('from_prod' in template && template.from_prod !== false) return '"template.from_prod" must be false or absent'
  if ('publicly_listed' in template && typeof template.publicly_listed !== 'boolean') return '"template.publicly_listed" must be true or false'
  for (const field of OWNED_REQUIRED_TEXT) {
    if (!isText(template[field])) return `"template.${field}" must be a non-empty string`
  }
  for (const field of OWNED_OPTIONAL_TEXT) {
    if (field in template && !isText(template[field])) return `"template.${field}" must be a non-empty string when present`
  }
  for (const field of [...OWNED_REQUIRED_LISTS, ...('seo_keywords' in template ? ['seo_keywords'] : [])]) {
    if (!isTextList(template[field])) return `"template.${field}" must be a list of strings`
  }
  if ('taxonomy' in template) {
    const { taxonomy } = template
    if (!isPlainObject(taxonomy) || Object.entries(taxonomy).some(([key, value]) => !['types', 'industries'].includes(key) || !isTextList(value))) {
      return '"template.taxonomy" must be { "types": [...], "industries": [...] }'
    }
  }
  if (!Array.isArray(template.questions)) return '"template.questions" must be a list'
  for (const [index, item] of template.questions.entries()) {
    if (!isPlainObject(item) || Object.keys(item).length !== 2 || !isText(item.question) || !isText(item.answer)) {
      return `"template.questions[${index}]" must be { "question": "...", "answer": "..." }`
    }
  }
  return ownedStructureError(template.structure)
}

// The record bypasses localization, which is what sets these on every other
// Hebrew structure, so the file states them itself.
function ownedStructureError(structure) {
  if (!isPlainObject(structure)) return '"template.structure" must be an object'
  if (structure.language !== 'he') return '"template.structure.language" must be "he"'
  if (structure.layout_rtl !== true) return '"template.structure.layout_rtl" must be true'
  const { properties } = structure
  if (!Array.isArray(properties) || !properties.length) return '"template.structure.properties" must be a non-empty list'
  const ids = new Set()
  for (const [index, property] of properties.entries()) {
    const at = `template.structure.properties[${index}]`
    if (!isPlainObject(property)) return `"${at}" must be an object`
    if (!isText(property.id)) return `"${at}.id" must be a non-empty string`
    if (ids.has(property.id)) return `"${at}.id" repeats "${property.id}"`
    ids.add(property.id)
    if (!isText(property.type)) return `"${at}.type" must be a non-empty string`
  }
  return null
}

// OpnForm content, or a reference to a record elsewhere, anywhere in the file.
function upstreamTraceError(value, path) {
  if (typeof value === 'string') {
    return /opnform/i.test(value) ? `"${path}" mentions OpnForm: an owned file carries no upstream content` : null
  }
  const entries = Array.isArray(value)
    ? value.map((item, index) => [`${path}[${index}]`, item, null])
    : isPlainObject(value) ? Object.entries(value).map(([key, item]) => [path ? `${path}.${key}` : key, item, key]) : []
  for (const [at, item, key] of entries) {
    if (key !== null && (/opnform/i.test(key) || FOREIGN_ID_KEY.test(key))) {
      return `"${at}" refers to an upstream record: an owned file carries none`
    }
    const problem = upstreamTraceError(item, at)
    if (problem) return problem
  }
  return null
}

/**
 * Every content file, slug → parsed file, in slug order. Throws on a file the
 * app could not use, naming it. `aliases` stands in for
 * TEMPLATE_CONTENT_ALIASES.
 */
export function readTemplateContentFiles({ dir = TEMPLATE_CONTENT_DIR, aliases = TEMPLATE_CONTENT_ALIASES } = {}) {
  const files = new Map()
  const fileNames = readdirSync(dir).filter(fileName => fileName.endsWith('.json')).sort()
  for (const fileName of fileNames) {
    const slug = fileName.slice(0, -'.json'.length)
    let entry
    try {
      entry = JSON.parse(readFileSync(join(dir, fileName), 'utf8'))
    }
    catch (error) {
      throw new Error(`data/templates/content/${fileName}: ${error.message}`)
    }
    const problem = templateContentFileError(entry, slug)
    if (problem) throw new Error(`data/templates/content/${fileName}: ${problem}`)
    files.set(slug, entry)
  }
  for (const [alias, source] of Object.entries(aliases)) {
    const aliasEntry = files.get(alias)
    if (isFormyOwned(files.get(source)) && !aliasEntry?.he && !isFormyOwned(aliasEntry)) {
      throw new Error(`data/templates/content/${source}.json is owned, and ${alias} takes its Hebrew content from it: give ${alias} a file of its own`)
    }
  }
  return files
}

/**
 * The template's parsed covers/<slug>.json, or null when it has none. What a
 * cover must hold is the cover validator's business; template-cover.js uses
 * only what names its files.
 */
export function readTemplateCover(slug, { dir = TEMPLATE_COVERS_DIR } = {}) {
  let text
  try {
    text = readFileSync(join(dir, `${slug}.json`), 'utf8')
  }
  catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  try {
    return JSON.parse(text)
  }
  catch (error) {
    throw new Error(`data/templates/covers/${slug}.json: ${error.message}`)
  }
}

// Every cover, slug → parsed file.
export function readTemplateCoverFiles({ dir = TEMPLATE_COVERS_DIR } = {}) {
  let fileNames
  try {
    fileNames = readdirSync(dir).filter(fileName => fileName.endsWith('.json')).sort()
  }
  catch (error) {
    if (error.code === 'ENOENT') return new Map()
    throw error
  }
  return new Map(fileNames.map((fileName) => {
    const slug = fileName.slice(0, -'.json'.length)
    return [slug, readTemplateCover(slug, { dir })]
  }))
}

// Every tutorial video file, slug → parsed file, in slug order. Whether a file
// is usable is the video validator's business (template-page-validation.js).
export function readTemplateVideoFiles({ dir = TEMPLATE_VIDEOS_DIR } = {}) {
  let fileNames
  try {
    fileNames = readdirSync(dir).filter(fileName => fileName.endsWith('.json')).sort()
  }
  catch (error) {
    if (error.code === 'ENOENT') return new Map()
    throw error
  }
  return new Map(fileNames.map((fileName) => {
    const slug = fileName.slice(0, -'.json'.length)
    try {
      return [slug, JSON.parse(readFileSync(join(dir, fileName), 'utf8'))]
    }
    catch (error) {
      throw new Error(`data/templates/videos/${fileName}: ${error.message}`)
    }
  }))
}

// An owned file's record. `covers` (slug → parsed cover) stands in for the
// covers directory, which is otherwise read for the owned templates only.
const ownedRecordOf = (slug, entry, covers) =>
  formyOwnedRecord(entry, covers ? covers.get(slug) ?? null : readTemplateCover(slug))

/**
 * `{ he, fallback }` for the slug, as template-content-registry.js's
 * loadTemplateContent() answers in the app: an owned template's record as
 * `fallback`, with no `he`; otherwise its Hebrew content (its own, or its
 * alias source's) and its local record. Null when the slug has neither.
 */
export function templateContentEntry(files, slug, { covers, aliases = TEMPLATE_CONTENT_ALIASES } = {}) {
  const own = files.get(slug) ?? null
  if (isFormyOwned(own)) return { he: null, fallback: ownedRecordOf(slug, own, covers) }
  const source = own?.he || !Object.hasOwn(aliases, slug) ? null : files.get(aliases[slug]) ?? null
  const he = own?.he || source?.he || null
  const fallback = own?.fallback || null
  return he || fallback ? { he, fallback } : null
}

/**
 * slug → Hebrew content, as the app resolves it: a template's own `he`, or
 * the `he` of the slug it is an alias of (template-content-aliases.js).
 */
export function templateHeContent(files, { covers } = {}) {
  return withTemplateContentAliases(ownTemplateHeContent(files, { covers }))
}

// slug → the template's own Hebrew entry, without aliases. An owned
// template's record is Hebrew already, so it is its own entry.
export function ownTemplateHeContent(files, { covers } = {}) {
  const he = {}
  for (const [slug, entry] of files) {
    if (entry.he) he[slug] = entry.he
    else if (isFormyOwned(entry)) he[slug] = ownedRecordOf(slug, entry, covers)
  }
  return he
}

const localOrderOf = entry => entry.local_order ?? Number.MAX_SAFE_INTEGER

/**
 * The local templates' records in gallery order: by `local_order`, then by
 * slug, so two templates added with the same number still sort the same way
 * on every machine. Owned templates are local templates too; one without a
 * `local_order` comes after every numbered one.
 */
export function localTemplateRecords(files, { covers } = {}) {
  return [...files.entries()]
    .filter(([, entry]) => entry.fallback || isFormyOwned(entry))
    .sort(([slugA, a], [slugB, b]) => (localOrderOf(a) - localOrderOf(b)) || (slugA < slugB ? -1 : slugA > slugB ? 1 : 0))
    .map(([slug, entry]) => (isFormyOwned(entry) ? ownedRecordOf(slug, entry, covers) : entry.fallback))
}

export function readTemplateFieldFallbacks(path = TEMPLATE_FIELD_FALLBACKS_FILE) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * Owned templates whose page override sets a template field. The API serves
 * an owned template from its content file alone, so such a field would make
 * the page and the API disagree: it belongs in the file's "template". Page
 * additions (intro, sources, keywords, ...) stay in pages/<slug>.json. The
 * rule is ownedPageOverrideProblems, which the page validator applies too.
 */
export function ownedTemplatePageOverrideProblems(files, { dir = TEMPLATE_PAGES_DIR } = {}) {
  let fileNames
  try {
    fileNames = readdirSync(dir).filter(fileName => fileName.endsWith('.json')).sort()
  }
  catch {
    return []
  }
  const problems = []
  for (const fileName of fileNames) {
    const slug = fileName.slice(0, -'.json'.length)
    if (!isFormyOwned(files.get(slug))) continue
    const page = JSON.parse(readFileSync(join(dir, fileName), 'utf8'))
    for (const problem of ownedPageOverrideProblems(page, { slug })) {
      problems.push(`data/templates/pages/${fileName}: ${problem}`)
    }
  }
  return problems
}

/**
 * The whole catalog at once: the files, the Hebrew content map and the local
 * template records.
 */
export function readTemplateContent({ dir = TEMPLATE_CONTENT_DIR, covers } = {}) {
  const files = readTemplateContentFiles({ dir })
  return {
    files,
    he: templateHeContent(files, { covers }),
    localTemplates: localTemplateRecords(files, { covers }),
  }
}
