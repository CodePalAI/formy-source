// Where the app finds one template's content file,
// client/data/templates/content/<slug>.json, and its cover,
// client/data/templates/covers/<slug>.json (see data/templates/README.md).
//
// The globs are lazy, so every file becomes its own chunk and a template page
// downloads only its own. This module is itself imported lazily, by
// useTemplates().detail, so a page that hydrates from its payload downloads
// neither it nor any content.

import { formyOwnedRecord, isFormyOwned } from './formy-owned.js'
import { TEMPLATE_CONTENT_ALIASES } from './template-content-aliases.js'

const contentFiles = import.meta.glob('../../data/templates/content/*.json', { import: 'default' })
const coverFiles = import.meta.glob('../../data/templates/covers/*.json', { import: 'default' })

const slugOfPath = path => path.slice(path.lastIndexOf('/') + 1, -'.json'.length)
const loadersOf = files => new Map(Object.entries(files).map(([path, load]) => [slugOfPath(path), load]))
const loaders = loadersOf(contentFiles)
const coverLoaders = loadersOf(coverFiles)
const loaded = new Map()

const aliasSourceOf = slug => (Object.hasOwn(TEMPLATE_CONTENT_ALIASES, slug) ? TEMPLATE_CONTENT_ALIASES[slug] : null)

/**
 * The template's parsed covers/<slug>.json, or null when it has none.
 */
export function loadTemplateCover(slug) {
  const key = String(slug || '')
  return coverLoaders.has(key) ? coverLoaders.get(key)() : Promise.resolve(null)
}

async function read(slug) {
  const [own, cover] = await Promise.all([loaders.has(slug) ? loaders.get(slug)() : null, loadTemplateCover(slug)])
  // An owned file is the whole template, already Hebrew: no overlay applies.
  if (isFormyOwned(own)) return { he: null, fallback: formyOwnedRecord(own, cover) }
  const aliasSource = own?.he ? null : aliasSourceOf(slug)
  const source = aliasSource && loaders.has(aliasSource) ? await loaders.get(aliasSource)() : null
  const he = own?.he || source?.he || null
  const fallback = own?.fallback || null
  return he || fallback ? { he, fallback } : null
}

export function hasTemplateContent(slug) {
  return loaders.has(slug) || loaders.has(aliasSourceOf(slug))
}

/**
 * { he, fallback } for the slug: its Hebrew content (its own, or its alias
 * source's) and its local record, either possibly null. An owned template's
 * record comes as `fallback`, with no `he`. Null when the slug has neither.
 */
export function loadTemplateContent(slug) {
  const key = String(slug || '')
  if (!hasTemplateContent(key)) return Promise.resolve(null)
  if (!loaded.has(key)) {
    loaded.set(key, read(key).catch((error) => {
      loaded.delete(key)
      throw error
    }))
  }
  return loaded.get(key)
}
