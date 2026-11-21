import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import blockTypes from '../../data/blocks_types.json'
import { ALIGNABLE_BLOCK_TYPES, resolveBlockAlignClass } from '../../lib/forms/blockAlignment.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { readTemplateContent } from '../../lib/templates/template-content-files.mjs'
import { localizeTemplate } from '../../lib/templates/template-localization.js'

// Every template's Hebrew title and intro starts on the right, as its page and
// the forms made from it render them. A text block's alignment comes from its
// Hebrew overlay or, when the overlay states none, from the source record
// under it: the local fallback here, or the API's row, which this repository
// cannot see. So each overlay is also checked over the worst source an API
// row could be: every block set "left", as an English source's are.

const content = readTemplateContent()
const HEBREW = /[\u0590-\u05FF]/
const textOf = (html: unknown) => String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

type Property = { id?: string, type?: string, align?: string, content?: string }
type Structure = { layout_rtl?: boolean, properties?: Property[] }

// A source with every block left-aligned: a block with Hebrew copy is a text
// block, the only kind whose overlay carries `content`.
function leftAlignedSource(slug: string, he: { structure?: Structure }) {
  const properties = (he.structure?.properties || []).map(property => ({
    ...(property?.id ? { id: property.id } : {}),
    type: property?.type ?? (typeof property?.content === 'string' ? 'nf-text' : undefined),
    align: 'left',
  }))
  return { slug, structure: { properties } }
}

// The structures each template's page can render, by where its source comes from.
function renderedStructures() {
  const cases: { slug: string, source: string, structure: Structure }[] = []
  for (const [slug, he] of Object.entries(content.he) as [string, { structure?: Structure }][]) {
    const entry = content.files.get(slug)
    if (isFormyOwned(entry)) {
      if (he.structure) cases.push({ slug, source: 'its own record', structure: he.structure })
      continue
    }
    if (entry?.fallback) {
      const structure = localizeTemplate(entry.fallback, he)?.structure
      if (structure) cases.push({ slug, source: 'its local fallback', structure })
    }
    if (he.structure) {
      const structure = localizeTemplate(leftAlignedSource(slug, he), he)?.structure
      if (structure) cases.push({ slug, source: 'a left-aligned source row', structure })
    }
  }
  return cases
}

describe('template Hebrew alignment', () => {
  const cases = renderedStructures()

  it('reads the structure of every template with Hebrew content', () => {
    expect(cases.length).toBeGreaterThan(150)
  })

  it('renders every Hebrew structure right to left', () => {
    const problems = cases
      .filter(({ structure }) => structure.layout_rtl !== true)
      .map(({ slug, source }) => `${slug} (over ${source})`)
    expect(problems).toEqual([])
  })

  it('never sets a Hebrew title or intro flush left', () => {
    const problems: string[] = []
    for (const { slug, source, structure } of cases) {
      for (const [index, property] of (structure.properties || []).entries()) {
        if (!ALIGNABLE_BLOCK_TYPES.includes(property?.type as string)) continue
        const text = textOf(property.content)
        if (!HEBREW.test(text)) continue
        if (resolveBlockAlignClass(property, 'rtl') === 'text-left') {
          problems.push(`${slug} block ${index} (over ${source}): "${text.slice(0, 40)}" is flush left; give it "align": "right" in the Hebrew overlay, or none`)
        }
        if (/\bdir\s*=\s*["']?ltr|text-align\s*:\s*left/i.test(String(property.content))) {
          problems.push(`${slug} block ${index} (over ${source}): its Hebrew HTML sets a left-to-right direction or a left alignment`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('drops an English source\'s "left" only where the Hebrew overlay states no alignment', () => {
    const source = { slug: 'example', structure: { properties: [
      { id: 'a', type: 'nf-text', align: 'left', content: '<h1>Title</h1>' },
      { id: 'b', type: 'nf-text', align: 'left', content: '<p>Intro</p>' },
      { id: 'c', type: 'nf-text', align: 'center', content: '<p>Note</p>' },
      { id: 'd', type: 'text', align: 'left', name: 'Name' },
    ] } }
    const he = { name: 'דוגמה', structure: { properties: [
      { id: 'a', content: '<h1>כותרת</h1>' },
      { id: 'b', align: 'left', content: '<p>פתיח</p>' },
      { id: 'c', content: '<p>הערה</p>' },
      { id: 'd', name: 'שם' },
    ] } }
    const [title, intro, note, field] = localizeTemplate(source, he).structure.properties
    expect(title.align).toBeUndefined()
    expect(resolveBlockAlignClass(title, 'rtl')).toBe('text-right')
    expect(intro.align).toBe('left')
    expect(note.align).toBe('center')
    expect(field.align).toBe('left')
  })

  // template-localization.js keeps its own copy of the alignable block types
  // (FORMY-PUBLIC-FORM-39): importing lib/forms/blockAlignment.js cost the
  // public form one more JavaScript file.
  it('drops the source\'s "left" on exactly the blocks an author can align', () => {
    for (const type of Object.keys(blockTypes)) {
      const source = { slug: 'example', structure: { properties: [{ id: 'a', type, align: 'left' }] } }
      const he = { name: 'דוגמה', structure: { properties: [{ id: 'a' }] } }
      const [block] = localizeTemplate(source, he).structure.properties
      expect(block.align, type).toBe(ALIGNABLE_BLOCK_TYPES.includes(type) ? undefined : 'left')
    }
  })

  it('does not import the public form\'s alignment module', () => {
    const code = readFileSync(fileURLToPath(new URL('../../lib/templates/template-localization.js', import.meta.url)), 'utf8')
    expect(code).not.toMatch(/from\s+['"][^'"]*forms\/blockAlignment/)
  })
})
