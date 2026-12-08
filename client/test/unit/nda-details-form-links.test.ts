import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The NDA template is a form that collects the details for an agreement: no
// agreement wording and no signature field. A template page that links it says
// so, and does not offer it as the agreement itself
// (docs/seo/decision-log/2026-12-02-nda-template-lines.md).

const contentDir = resolve(__dirname, '../../data/templates/content')
const read = (slug: string) => JSON.parse(readFileSync(resolve(contentDir, `${slug}.json`), 'utf8'))
const NDA_SLUG = 'non-disclosure-agreement-nda-request-template'
const NDA_LABEL = 'טופס פרטים להסכם סודיות (NDA)'
const ndaLink = new RegExp(`<a href="/templates/${NDA_SLUG}"[^>]*>([^<]*)</a>`, 'g')

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach(item => strings(item, out))
  else if (value && typeof value === 'object') Object.values(value).forEach(item => strings(item, out))
  return out
}

describe('links to the NDA details form', () => {
  // The field types live in the template's API row; its Hebrew overlay names
  // the fields. On 2026-12-01 the live page served nine fields and a text
  // block, none a signature. A signature field added here fails this test,
  // and the labels below are read again.
  it('names no signature among its fields', () => {
    const fields = read(NDA_SLUG).he.structure.properties
    expect(fields.length).toBeGreaterThan(0)
    expect(fields.map((field: { name: string }) => field.name).join(' ')).not.toContain('חתימה')
  })

  it('names it the NDA details form on every template page that links it', () => {
    const texts: [string, string][] = []
    for (const file of readdirSync(contentDir).filter(name => name.endsWith('.json'))) {
      const slug = file.replace(/\.json$/, '')
      if (slug === NDA_SLUG) continue
      for (const text of strings(read(slug))) {
        for (const match of text.matchAll(ndaLink)) texts.push([slug, match[1]])
      }
    }
    expect(texts.map(([slug]) => slug)).toEqual(expect.arrayContaining([
      'employee-onboarding-form-template', 'two-party-agreement-form-template',
    ]))
    for (const [slug, text] of texts) expect(text, slug).toBe(NDA_LABEL)
  })

  it('keeps the onboarding advice, and links the details form for what it is', () => {
    // A Formy-owned template: its page renders from the file's own record.
    const { description } = read('employee-onboarding-form-template').template
    expect(description).toContain(`וכשהעובד נחשף למידע רגיש, גם הסכם סודיות, שאת הפרטים שלו אוספים ב<a href="/templates/${NDA_SLUG}">${NDA_LABEL}</a>.`)
  })

  it('leaves it out of the two-party page\'s specific agreements, and says an NDA can be written there', () => {
    const data = read('two-party-agreement-form-template')
    for (const record of [data.he, data.fallback]) {
      const section = record.description.split('<h2 id="two-party-agreement-specific">')[1].split('<h2')[0]
      const list = section.split('<ul>')[1].split('</ul>')[0]
      expect(list).not.toContain(NDA_SLUG)
      expect(section).toContain(`<p>להסכם סודיות (NDA) על מידע שאתם מוסרים לצד השני ורוצים שיישאר אצלו, אפשר להשתמש בתבנית הזו. <a href="/templates/${NDA_SLUG}">${NDA_LABEL}</a> אוסף רק את פרטי המבקש, את מטרת ההסכם ואת התקופה המבוקשת, בלי נוסח ההסכם ובלי שדה חתימה.</p>`)
    }
  })
})
