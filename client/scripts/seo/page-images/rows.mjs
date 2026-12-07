// The template rows a content refresh writes, as the API serves them once
// written, so a template page's images can be drawn before the release that
// writes them (docs/seo/images/README.md, "Rendering ahead of a template
// refresh").
//
// A refresh file (api/resources/data/forms/templates/content-refresh-*.json)
// lists templates by slug, each with the columns a migration writes through
// `formy:apply-template-content` (api/app/Console/Commands/Formy/
// ApplyTemplateContentCommand.php). The command writes them raw, past the
// model's setters, so no Purify, and leaves the timestamps alone. It writes
// only a row that no user owns and nobody edited since seeding. The API then
// serves each column through the model's `array` cast: Postgres keeps
// `structure` and `questions` as jsonb, and PHP decodes them to arrays and
// encodes them again, so an empty object comes back as [] and an object
// keyed "0" to "n-1" as a list. Everything else in an answer stays as the
// API gave it.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { templateRenderHash } from '../../../lib/seo/template-page-images.js'
import { isFormyOwned } from '../../../lib/templates/formy-owned.js'
import { templateContentEntry } from '../../../lib/templates/template-content-files.mjs'
import { resolveTemplateDetail, templatePageTransform } from '../../../lib/templates/template-detail.js'

export const PRODUCTION_API = 'https://formy.co.il/api'
export const ROW_COLUMNS = Object.freeze(['name', 'short_description', 'description', 'questions', 'structure'])
const JSON_COLUMNS = new Set(['questions', 'structure'])
const USER_AGENT = 'FormyPageImages/1'

// What the migration does to the template the API serves for a slug in the
// file (rowClass). Only a `row` shows the file's columns.
export const ROW_CLASSES = Object.freeze({
  row: 'the row the migration writes',
  owned: 'the API serves its content file, not the row',
  upstream: 'served from the upstream catalog: there is no row to write',
  missing: 'the API has no template by this slug',
  user: 'a user\'s template, which the migration leaves alone',
  edited: 'edited after seeding, which the migration leaves alone',
})

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
// PHP's trim() strips these characters only.
const phpTrim = text => text.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '')

// The command decodes the whole file with json_decode(..., false, 512),
// which takes at most 511 levels of objects and lists.
const PHP_JSON_MAX_LEVELS = 511

/**
 * Why PHP's json_decode refuses what JSON.parse read from a file, or null.
 * It refuses a file nested deeper than PHP_JSON_MAX_LEVELS, an unpaired
 * UTF-16 surrogate in any text (\ud800 alone), and, since the command
 * decodes objects as objects, a key that begins with U+0000.
 */
function phpDecodeProblem(payload) {
  const walk = (value, level) => {
    if (typeof value === 'string') return value.isWellFormed() ? null : 'an unpaired UTF-16 surrogate'
    if (value === null || typeof value !== 'object') return null
    if (level > PHP_JSON_MAX_LEVELS) return `more than ${PHP_JSON_MAX_LEVELS} levels of objects and lists`
    if (!Array.isArray(value)) {
      for (const key of Object.keys(value)) {
        if (!key.isWellFormed()) return 'an unpaired UTF-16 surrogate'
        if (key.startsWith('\u0000')) return 'a key that begins with U+0000'
      }
    }
    for (const child of Object.values(value)) {
      const problem = walk(child, level + 1)
      if (problem) return problem
    }
    return null
  }
  return walk(payload, 1)
}

/**
 * Why the migration cannot write a column's value, or null: Postgres keeps no
 * U+0000 in text or jsonb, and the command encodes a JSON column again
 * (json_encode with JSON_THROW_ON_ERROR), which refuses a number too large
 * for a double (1e999 decodes to INF).
 */
function unwritableValue(value) {
  if (typeof value === 'string') return value.includes('\u0000') ? 'U+0000, which Postgres does not store' : null
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'a number too large to encode again'
  if (value === null || typeof value !== 'object') return null
  for (const [key, child] of Object.entries(value)) {
    const problem = (!Array.isArray(value) && unwritableValue(key)) || unwritableValue(child)
    if (problem) return problem
  }
  return null
}

function validColumnValue(column, value) {
  switch (column) {
    case 'name': return typeof value === 'string' && phpTrim(value) !== '' && [...value].length <= 255
    case 'short_description': return typeof value === 'string' || value === null
    case 'description': return typeof value === 'string'
    case 'questions': return Array.isArray(value)
    case 'structure': return isPlainObject(value) && Array.isArray(value.properties)
    default: return false
  }
}

/**
 * The rows of a refresh file, checked as the command checks them: a Map from
 * each slug to the columns written for it. Throws on a file the command
 * would refuse, or whose rows the migration could not write.
 */
export function parseRows(text, label = 'the rows file') {
  let payload
  try {
    payload = JSON.parse(text)
  } catch (error) {
    throw new Error(`${label}: ${error.message}`)
  }
  const decodeProblem = phpDecodeProblem(payload)
  if (decodeProblem) throw new Error(`${label}: PHP's json_decode refuses ${decodeProblem}`)
  if (!isPlainObject(payload) || !Array.isArray(payload.templates)) throw new Error(`${label}: expected an object with a "templates" list`)
  const rows = new Map()
  payload.templates.forEach((template, index) => {
    const slug = isPlainObject(template) ? template.slug : undefined
    const columns = isPlainObject(template) ? template.columns : undefined
    if (typeof slug !== 'string' || slug === '' || !isPlainObject(columns)) throw new Error(`${label}: entry ${index} needs a slug and a columns object`)
    if (rows.has(slug)) throw new Error(`${label}: ${slug} appears more than once`)
    const names = Object.keys(columns)
    if (!names.length || names.some(name => !ROW_COLUMNS.includes(name))) throw new Error(`${label}: ${slug}: columns must be a non-empty subset of ${ROW_COLUMNS.join(', ')}`)
    for (const name of names) {
      if (!validColumnValue(name, columns[name])) throw new Error(`${label}: ${slug}: invalid value for ${name}`)
    }
    for (const name of names) {
      const problem = unwritableValue(columns[name])
      if (problem) throw new Error(`${label}: ${slug}: the migration cannot write ${name}: it holds ${problem}`)
    }
    rows.set(slug, columns)
  })
  return rows
}

/**
 * A refresh file's rows (parseRows), and the SHA-256 of its bytes. Bytes
 * that are not UTF-8, or that begin with a byte order mark, are refused, as
 * PHP's json_decode refuses them.
 */
export function readRows(path) {
  const bytes = readFileSync(path)
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error(`${path}: not UTF-8, which PHP's json_decode refuses`)
  }
  return { rows: parseRows(text, path), sha256: createHash('sha256').update(bytes).digest('hex') }
}

// jsonb keeps an object's keys shorter first, then in byte order.
function jsonbKeyOrder(left, right) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length - b.length || Buffer.compare(a, b)
}

/**
 * A JSON column's value as the API serves it once written: kept as jsonb,
 * decoded by PHP to an array and encoded again. An object with no keys, or
 * keyed "0" to "n-1", is a PHP list, so it comes back as a JSON list.
 */
export function servedJson(value) {
  if (Array.isArray(value)) return value.map(servedJson)
  if (!isPlainObject(value)) return value
  const keys = Object.keys(value).sort(jsonbKeyOrder)
  if (keys.every((key, index) => key === String(index))) return keys.map(key => servedJson(value[key]))
  return Object.fromEntries(keys.map(key => [key, servedJson(value[key])]))
}

/** A column's value as the API serves it once the migration writes it. */
export const servedColumn = (column, value) => (JSON_COLUMNS.has(column) ? servedJson(value) : value)

/**
 * The API's answer for one template, as it reads once its row's columns are
 * written: each column the answer carries, as served from the file (a summary
 * carries name and short_description only); every other key as the API
 * answered.
 */
export function withRowColumns(answer, columns) {
  if (!isPlainObject(answer)) return answer
  const next = { ...answer }
  for (const [column, value] of Object.entries(columns)) {
    if (Object.hasOwn(next, column)) next[column] = servedColumn(column, value)
  }
  return next
}

/**
 * What the migration's write does to the template the API serves for `slug`
 * (ROW_CLASSES), from the API's full answer for it (null for none) and
 * whether a Formy-owned content file serves the slug instead. The API drops
 * `share_url` from an upstream record only, so among the answers for a slug
 * that is not owned, `share_url` marks a row of the templates table. (A
 * Formy-owned record carries it too, which is why owned comes first.)
 */
export function rowClass(slug, answer, { owned = false } = {}) {
  if (owned) return 'owned'
  if (!isPlainObject(answer) || answer.slug !== slug) return 'missing'
  if (!Object.hasOwn(answer, 'share_url')) return 'upstream'
  if (answer.creator_id != null) return 'user'
  if (String(answer.updated_at) !== String(answer.created_at)) return 'edited'
  return 'row'
}

/**
 * The API's full answer for one template (null for a 404), asked once per
 * slug.
 */
export function templateAnswers(api = PRODUCTION_API, { fetch: get = globalThis.fetch } = {}) {
  const answers = new Map()
  const ask = async (slug) => {
    const url = `${api}/templates/${encodeURIComponent(slug)}`
    const response = await get(url, { headers: { 'accept': 'application/json', 'user-agent': USER_AGENT } })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
    return response.json()
  }
  return (slug) => {
    if (!answers.has(slug)) answers.set(slug, ask(slug))
    return answers.get(slug)
  }
}

async function eachLimited(items, limit, work) {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const item = items[next]
      next += 1
      await work(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/**
 * The class of each slug in `rows` (rowClass), from the API's answers now and
 * this checkout's content files (`files`, readTemplateContentFiles()).
 */
export async function classifyRows(rows, { files, answer, concurrency = 6 }) {
  const classes = new Map()
  await eachLimited([...rows.keys()], concurrency, async (slug) => {
    const owned = isFormyOwned(templateContentEntry(files, slug)?.fallback)
    classes.set(slug, rowClass(slug, owned ? null : await answer(slug), { owned }))
  })
  return new Map([...rows.keys()].map(slug => [slug, classes.get(slug)]))
}

/**
 * For each template slug, the hash of the form its page will render once the
 * rows are written (templateRenderHash, which the page and its thumbnail
 * compare with the capture's): the API's answer now, with the file's columns
 * where they reach it (`classes`, classifyRows), and this checkout's content
 * file, the way the page builds it (fetchTemplateDetail in
 * composables/query/useTemplates.js). A Formy-owned template is its content
 * file alone, so the API is not asked for it. A Map from slug to
 * `{ hash, row }`; `row` says whether the file's columns changed the answer.
 */
export async function forecastTemplateForms(slugs, { rows, classes, files, answer, concurrency = 6 }) {
  const forecast = new Map()
  await eachLimited([...slugs], concurrency, async (slug) => {
    const content = templateContentEntry(files, slug)
    const owned = isFormyOwned(content?.fallback)
    const now = owned ? null : await answer(slug)
    const row = classes.get(slug) === 'row'
    const served = row ? withRowColumns(now, rows.get(slug)) : now
    // An answer that is not a record of this template counts as none.
    const record = isPlainObject(served) && served.slug === slug ? served : null
    const template = resolveTemplateDetail(slug, record, content, { transform: templatePageTransform })
    forecast.set(slug, { hash: templateRenderHash(template?.structure) ?? null, row })
  })
  return new Map([...slugs].map(slug => [slug, forecast.get(slug)]))
}
