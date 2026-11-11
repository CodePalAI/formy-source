import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTemplateContentFiles, TEMPLATE_PAGES_DIR } from '../../lib/templates/template-content-files.mjs'

// A template page renders two kinds of ids side by side: the guide's section
// anchors (`<h2 id="…">`, the targets of its in-text links and quick-navigation
// chips) and the form preview, which renders every field as `div#<field id>`
// inside `div#block-<field id>` (inputs take `:id="id ? id : name"` in
// components/forms/core). A field whose id equals an anchor duplicates the id,
// and the links land on the field instead of the section (form-116 jumped
// 5,436 px short on desktop). The fix is always to rename the field and keep the
// anchor, which links and structured data already point at.
//
// The page renders fields from any layer of the content file (the owned record,
// or the local record under its Hebrew overlay) or from the API row, whose
// reviewed copy ships in the content hotfix and refresh files; and anchors from
// the content file, the page override or that reviewed copy. So every layer of
// all of them counts, which also covers the rows the seed and those files write.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const hotfixDir = resolve(clientRoot, '../api/resources/data/forms/templates')

// Field ids still on an anchor, each waiting on a rename already approved.
// The rename's owner deletes the entry with it; the last test fails until then.
const PENDING: Record<string, string[]> = {}

type Ids = { anchors: Set<string>, fields: Set<string> }

const pages = new Map<string, Ids>()
const idsOf = (slug: string): Ids => {
  if (!pages.has(slug)) pages.set(slug, { anchors: new Set(), fields: new Set() })
  return pages.get(slug)!
}

// An id attribute follows whitespace, as lib/seo/jump-links.js reads it; this
// keeps `mention-field-id="…"` (a rich-text reference to a field) out.
const collectAnchors = (value: unknown, anchors: Set<string>) => {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/(?<=\s)id=(?:"([^"]*)"|'([^']*)')/g)) {
      const id = match[1] ?? match[2]
      if (id) anchors.add(id)
    }
  }
  else if (Array.isArray(value)) value.forEach(item => collectAnchors(item, anchors))
  else if (value && typeof value === 'object') Object.values(value).forEach(item => collectAnchors(item, anchors))
}

const collectFields = (value: unknown, fields: Set<string>) => {
  if (Array.isArray(value)) value.forEach(item => collectFields(item, fields))
  else if (value && typeof value === 'object') {
    const properties = (value as { properties?: unknown }).properties
    if (Array.isArray(properties)) {
      for (const field of properties) {
        if (typeof field?.id === 'string' && field.id) fields.add(field.id)
      }
    }
    Object.values(value).forEach(item => collectFields(item, fields))
  }
}

const collect = (slug: string, source: unknown) => {
  const ids = idsOf(slug)
  collectAnchors(source, ids.anchors)
  collectFields(source, ids.fields)
}

const jsonFiles = (dir: string, pattern = /\.json$/) => (
  existsSync(dir) ? readdirSync(dir).filter(name => pattern.test(name)) : []
)

const contentFiles = [...readTemplateContentFiles()]
for (const [slug, file] of contentFiles) collect(slug, file)

for (const name of jsonFiles(TEMPLATE_PAGES_DIR)) {
  collect(name.slice(0, -'.json'.length), JSON.parse(readFileSync(join(TEMPLATE_PAGES_DIR, name), 'utf8')))
}

const hotfixFiles = jsonFiles(hotfixDir, /^content-(hotfix|refresh)-.*\.json$/)
for (const name of hotfixFiles) {
  for (const entry of JSON.parse(readFileSync(join(hotfixDir, name), 'utf8')).templates ?? []) {
    if (typeof entry?.slug === 'string') collect(entry.slug, entry.columns)
  }
}

const collisions: Record<string, string[]> = Object.fromEntries([...pages]
  .map(([slug, { anchors, fields }]) => [
    slug,
    [...fields].filter(id => anchors.has(id) || anchors.has(`block-${id}`)).sort(),
  ] as const)
  .filter(([, ids]) => ids.length))

describe('template field ids', () => {
  it('compares the fields and anchors of every template page', () => {
    const counted = [...pages.values()]

    expect(contentFiles.length).toBeGreaterThan(150)
    expect(hotfixFiles.length).toBeGreaterThan(0)
    expect(counted.filter(ids => ids.anchors.size).length).toBeGreaterThan(50)
    expect(counted.filter(ids => ids.fields.size).length).toBeGreaterThan(100)
    expect(counted.reduce((total, ids) => total + ids.fields.size, 0)).toBeGreaterThan(2000)
  })

  it('gives no field the id of an anchor on its page', () => {
    const unexpected = Object.fromEntries(Object.entries(collisions)
      .map(([slug, ids]) => [slug, ids.filter(id => !PENDING[slug]?.includes(id))] as const)
      .filter(([, ids]) => ids.length))

    expect(unexpected, 'rename the field (e.g. form-116-attachments -> form-116-attachment-files), never the anchor').toEqual({})
  })

  it('allowlists only collisions that still exist', () => {
    const fixed = Object.entries(PENDING)
      .flatMap(([slug, ids]) => ids.filter(id => !collisions[slug]?.includes(id)).map(id => `${slug}: ${id}`))

    expect(fixed, 'renamed: delete these from PENDING').toEqual([])
  })
})
