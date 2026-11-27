import { describe, expect, it } from 'vitest'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

// A phone, email or URL field shows its placeholder in a box that has no room
// for Hebrew. The email and URL boxes run left to right, so "לדוגמה: name@..."
// puts the word on the left and its colon on the wrong side. The phone box
// shares its row with the +972 picker and fits the number alone, so a Hebrew
// lead-in pushes the number out of sight. The placeholder is the example value
// alone, as in "050-123-4567" and "name@example.com"; the label says what the
// field is for.
const CONTACT_TYPES = new Set(['phone_number', 'email', 'url'])
const STRUCTURE_KEYS = ['he', 'fallback', 'template'] as const
const HEBREW = /[\u0590-\u05FF]/
const EXAMPLE_LEAD_IN = /^\s*(?:לדוגמה|לדוגמא|למשל)\s*:\s*/
const CONTACT_VALUE = [
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  /^(?:https?:\/\/|www\.)\S*$/i,
  /^(?:\+972[\s-]?\d[\d\s-]{7,}|0\d{1,2}-\d{3}-?\d{4}|0\d{1,2}-\d{7})$/,
]

type Field = { type?: string, name?: string, placeholder?: unknown }
type Structure = { properties?: Field[] }
type ContentFile = Partial<Record<(typeof STRUCTURE_KEYS)[number], { structure?: Structure }>>

/** "לדוגמה: 050-123-4567": a Hebrew lead-in before a phone, email or URL alone. */
function hasHebrewLeadInOnContactValue(placeholder: unknown): boolean {
  if (typeof placeholder !== 'string' || !EXAMPLE_LEAD_IN.test(placeholder)) return false
  const value = placeholder.replace(EXAMPLE_LEAD_IN, '').trim()
  return CONTACT_VALUE.some(pattern => pattern.test(value))
}

function contactPlaceholderProblems(files: Map<string, ContentFile>): string[] {
  const problems: string[] = []
  for (const [slug, file] of files) {
    for (const key of STRUCTURE_KEYS) {
      const properties = file[key]?.structure?.properties
      if (!Array.isArray(properties)) continue
      properties.forEach((field, index) => {
        if (!field || typeof field.placeholder !== 'string') return
        const where = `${slug}.json ${key}.structure.properties[${index}] (${field.name ?? 'unnamed'})`
        // A typed field: no Hebrew at all in a phone, email or URL placeholder.
        if (field.type && CONTACT_TYPES.has(field.type) && HEBREW.test(field.placeholder)) {
          problems.push(`${where}: ${field.type} placeholder "${field.placeholder}" has Hebrew; keep the example value alone`)
        }
        // A Hebrew overlay field has no type here (the API template gives it),
        // so its lead-in is found by the value that follows it.
        if (!field.type && hasHebrewLeadInOnContactValue(field.placeholder)) {
          problems.push(`${where}: placeholder "${field.placeholder}" puts a Hebrew lead-in before a phone, email or URL; keep the example value alone`)
        }
      })
    }
  }
  return problems
}

describe('phone, email and URL placeholders in template content files', () => {
  it('finds the lead-ins it is meant to catch', () => {
    expect(hasHebrewLeadInOnContactValue('לדוגמה: 050-123-4567')).toBe(true)
    expect(hasHebrewLeadInOnContactValue('למשל: 050-1234567')).toBe(true)
    expect(hasHebrewLeadInOnContactValue('לדוגמה: coach@example.co.il')).toBe(true)
    expect(hasHebrewLeadInOnContactValue('למשל: https://www.example.com')).toBe(true)
    // A text field may name a person and a number, or show an ID number.
    expect(hasHebrewLeadInOnContactValue('למשל: דנה כהן, 050-123-4567')).toBe(false)
    expect(hasHebrewLeadInOnContactValue('לדוגמה: 012345678')).toBe(false)
    expect(hasHebrewLeadInOnContactValue('למשל: 5')).toBe(false)
    expect(hasHebrewLeadInOnContactValue('050-123-4567')).toBe(false)
  })

  it('keep the example value alone', () => {
    const files = readTemplateContentFiles() as Map<string, ContentFile>
    expect(files.size).toBeGreaterThan(100)
    expect(contactPlaceholderProblems(files)).toEqual([])
  })

  it('reports a Hebrew placeholder on a typed field and a lead-in on an overlay field', () => {
    const files = new Map<string, ContentFile>([
      ['sample', {
        he: { structure: { properties: [
          { name: 'טלפון', placeholder: 'לדוגמה: 050-123-4567' },
          { name: 'הערות', placeholder: 'למשל: דנה כהן, 050-123-4567' },
        ] } },
        fallback: { structure: { properties: [
          { type: 'phone_number', name: 'טלפון', placeholder: 'מספר הטלפון שלכם' },
          { type: 'email', name: 'אימייל', placeholder: 'name@example.com' },
          { type: 'number', name: 'כמות', placeholder: 'למשל: 5' },
        ] } },
      }],
    ])
    expect(contactPlaceholderProblems(files)).toEqual([
      'sample.json he.structure.properties[0] (טלפון): placeholder "לדוגמה: 050-123-4567" puts a Hebrew lead-in before a phone, email or URL; keep the example value alone',
      'sample.json fallback.structure.properties[0] (טלפון): phone_number placeholder "מספר הטלפון שלכם" has Hebrew; keep the example value alone',
    ])
  })
})
