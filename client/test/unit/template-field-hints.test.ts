import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'
import { isHebrewStructure } from '../../lib/templates/template-localization.js'

// In a form on a 390 px phone a single-line text box shows about 30 Hebrew
// characters of placeholder. 91 fields showed a sentence there and cut it, on
// the page and in the form's picture. Each one now has one short example, or its instruction in
// the help text under the field, or a multi-line box when the question asks for
// a paragraph. The record lists them, and where each lives: a template can carry
// the same field in its Hebrew overlay (`he`), in its local record (`fallback`)
// and, when Formy owns it, in `template`. These cases keep every copy of a field
// saying the same thing, so the page, a form made from the template and a fresh
// environment's catalog never disagree.
const RECORD_PATH = 'docs/seo/images/template-field-hints-2026-11.json'
const RECORD_FILE = new URL(`../../../${RECORD_PATH}`, import.meta.url)
const INSTRUCTION = /^\s*(?:תארו|כתבו|ספרו|פרטו|הזינו|ציינו|שתפו|אם יש)/
// The longest example that fits, with room to spare. The capture guard
// (scripts/seo/page-images/capture.mjs) measures the pixels; this only stops
// a sentence from coming back.
const MAX_SINGLE_LINE_PLACEHOLDER = 34

type Location = { in: 'he' | 'fallback' | 'template', id?: string, name?: string, language: 'he' | 'en' }
type Hint = { placeholder: string | null, help: string | null, multi_lines: boolean }
type RecordField = { slug: string, label: string, where: Location[], before: Hint, after: Hint }
type Field = { id?: string, name?: string, placeholder?: string, help?: string, multi_lines?: boolean }
type ContentFile = Partial<Record<Location['in'], { structure?: { properties?: Field[] } }>>

const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { fields: RecordField[] }
const files = readTemplateContentFiles() as Map<string, ContentFile>
// The fields of templates retired or merged since (2026-11-26) stay in the
// record as history; only the templates still on the site are checked.
const liveFields = record.fields.filter(field => files.has(field.slug))

function find(slug: string, location: Location): Field | undefined {
  const properties = files.get(slug)?.[location.in]?.structure?.properties ?? []
  return properties.find(field => (location.id ? field?.id === location.id : field?.name === location.name))
}

function hintOf(field: Field): Hint {
  return {
    placeholder: field.placeholder || null,
    help: field.help || null,
    multi_lines: Boolean(field.multi_lines),
  }
}

function describeField(field: RecordField): string {
  return `${field.slug} "${field.label}"`
}

describe('the template field hints rewritten for a phone screen', () => {
  it('lists 91 fields, each still where the record says', () => {
    expect(record.fields).toHaveLength(91)
    expect(liveFields.length).toBeGreaterThanOrEqual(80)
    const missing = liveFields.flatMap(field => field.where
      .filter(location => !find(field.slug, location))
      .map(location => `${describeField(field)} is gone from ${field.slug}.json ${location.in}; update ${RECORD_PATH} if that is deliberate`))
    expect(missing).toEqual([])
  })

  it('says the same thing in every copy of a field', () => {
    const problems: string[] = []
    for (const field of liveFields) {
      const copies = field.where
        .map(location => ({ location, field: find(field.slug, location) }))
        .filter((copy): copy is { location: Location, field: Field } => Boolean(copy.field))
      const hebrew = copies.filter(copy => copy.location.language === 'he')
      const [first] = hebrew
      for (const copy of hebrew.slice(1)) {
        if (JSON.stringify(hintOf(copy.field)) !== JSON.stringify(hintOf(first.field))) {
          problems.push(`${describeField(field)}: ${copy.location.in} says ${JSON.stringify(hintOf(copy.field))}, ${first.location.in} says ${JSON.stringify(hintOf(first.field))}`)
        }
      }
      // An English record carries no Hebrew copy, but the box is the same box.
      for (const copy of copies.filter(c => c.location.language === 'en')) {
        if (first && Boolean(copy.field.multi_lines) !== Boolean(first.field.multi_lines)) {
          problems.push(`${describeField(field)}: ${copy.location.in} is ${copy.field.multi_lines ? 'multi-line' : 'single-line'}, ${first.location.in} is not`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('keeps a single-line placeholder to a short example, with any instruction in the help', () => {
    const problems: string[] = []
    for (const field of liveFields) {
      for (const location of field.where.filter(l => l.language === 'he')) {
        const found = find(field.slug, location)
        if (!found || found.multi_lines || !found.placeholder) continue
        if (found.placeholder.length > MAX_SINGLE_LINE_PLACEHOLDER) {
          problems.push(`${describeField(field)} (${location.in}): "${found.placeholder}" is ${found.placeholder.length} characters; a single-line box shows about 30`)
        }
        if (INSTRUCTION.test(found.placeholder)) {
          problems.push(`${describeField(field)} (${location.in}): "${found.placeholder}" is an instruction; move it into the help text`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('gives the questions that ask for a paragraph a multi-line box', () => {
    const switched = liveFields.filter(field => field.after.multi_lines && !field.before.multi_lines)
    expect(switched.length).toBeGreaterThan(0)
    const singleLine = switched.flatMap(field => field.where
      .filter(location => find(field.slug, location)?.multi_lines !== true)
      .map(location => `${describeField(field)} (${location.in})`))
    expect(singleLine).toEqual([])
  })
})

// The same holds for every field, not only the 91 the hints record lists. A
// page lays `he` over the template's record field by field, as
// localizeTemplate does: by id when the Hebrew field has one, otherwise by
// position. It takes placeholder and help only from `he`, and multi_lines from
// `he` whenever `he` sets it. So a Hebrew local record (`fallback`) that says
// something else there keeps copy that no page shows, and a new environment's
// catalog is seeded from it. Older records had kept hints the page had since
// replaced, one of them a help text promising an emailed copy that the
// template does not set up. The 38 differences in the official-forms lane's
// five forms are left to that lane, which owns those forms; the list is
// docs/seo/images/template-he-fallback-differences-2026-11.md. A record is
// Hebrew when the page would judge its form Hebrew (isHebrewStructure), so a
// field named "Email" in a Hebrew record is held to the rule too.
const LEFT_TO_THEIR_LANE = new Set(['form-101', 'form-116', 'form-119', 'form-250', 'form-5329'])
// About 1,860 fields are compared today. Far fewer means the case has stopped
// finding the records, not that they agree.
const MIN_COMPARED_FIELDS = 1500

describe('a template\'s Hebrew local record', () => {
  it('gives each field the placeholder, help and box the page shows', () => {
    const problems: string[] = []
    let compared = 0
    for (const [slug, file] of files) {
      if (LEFT_TO_THEIR_LANE.has(slug) || !isHebrewStructure(file.fallback?.structure)) continue
      const local = file.fallback?.structure?.properties ?? []
      for (const [index, field] of (file.he?.structure?.properties ?? []).entries()) {
        const kept = field?.id ? local.find(candidate => candidate?.id === field.id) : local[index]
        if (!field || !kept) continue
        compared += 1
        const where = `${slug}.json fallback "${kept.name}" (${kept.id ?? `field ${index + 1}`})`
        for (const hint of ['placeholder', 'help'] as const) {
          const shown = field[hint] || null
          if ((kept[hint] || null) !== shown) {
            problems.push(`${where}: ${hint} ${JSON.stringify(kept[hint] || null)}, but the page shows ${JSON.stringify(shown)}`)
          }
        }
        if (Object.hasOwn(field, 'multi_lines') && Boolean(kept.multi_lines) !== Boolean(field.multi_lines)) {
          problems.push(`${where}: a ${kept.multi_lines ? 'multi-line' : 'single-line'} box, but the page shows a ${field.multi_lines ? 'multi-line' : 'single-line'} one`)
        }
      }
    }
    expect(problems).toEqual([])
    expect(compared).toBeGreaterThanOrEqual(MIN_COMPARED_FIELDS)
  })
})
