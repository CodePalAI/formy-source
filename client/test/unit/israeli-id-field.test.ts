import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ISRAELI_ID_MASK, isIsraeliIdField, israeliIdNeedsCheck } from '~/lib/forms/israeli-id-field.js'

const root = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

describe('Israeli ID check digit on a public form', () => {
  it('recognises a text field that asks for an Israeli ID', () => {
    for (const name of ['תעודת זהות', 'מספר תעודת זהות', 'מספר זהות של ההורה', "מס' זהות", 'ת.ז.', 'ת"ז', 'ת״ז המבקש', 'Teudat Zehut', 'Israeli ID']) {
      expect(isIsraeliIdField({ type: 'text', name }), name).toBe(true)
    }
    expect(isIsraeliIdField({ type: 'text', name: 'קוד עובד', input_mask: ISRAELI_ID_MASK })).toBe(true)
  })

  it('leaves other fields alone', () => {
    expect(isIsraeliIdField({ type: 'text', name: 'תעודת זהות או דרכון' })).toBe(false)
    expect(isIsraeliIdField({ type: 'text', name: 'ID or passport number', input_mask: ISRAELI_ID_MASK })).toBe(false)
    expect(isIsraeliIdField({ type: 'files', name: 'צילום תעודת זהות' })).toBe(false)
    expect(isIsraeliIdField({ type: 'text', name: 'תעודת זהות', multi_lines: true })).toBe(false)
    expect(isIsraeliIdField({ type: 'text', name: 'שם מלא' })).toBe(false)
    expect(isIsraeliIdField({ type: 'text', name: 'תזכורת' })).toBe(false)
    expect(isIsraeliIdField({ type: 'number', name: 'מספר זהות' })).toBe(false)
    expect(isIsraeliIdField(null)).toBe(false)
  })

  it('notes only a complete nine-digit number whose check digit fails', () => {
    expect(israeliIdNeedsCheck('123456782')).toBe(false)
    expect(israeliIdNeedsCheck('000000018')).toBe(false)
    expect(israeliIdNeedsCheck('123-456-782')).toBe(false)
    expect(israeliIdNeedsCheck('123456789')).toBe(true)
    expect(israeliIdNeedsCheck('123 456 789')).toBe(true)
    expect(israeliIdNeedsCheck(123456789)).toBe(true)
    // Still typing, a passport number or nothing at all: no note.
    expect(israeliIdNeedsCheck('12345678')).toBe(false)
    expect(israeliIdNeedsCheck('A1234567')).toBe(false)
    expect(israeliIdNeedsCheck('1234567890')).toBe(false)
    expect(israeliIdNeedsCheck('')).toBe(false)
    expect(israeliIdNeedsCheck(null)).toBe(false)
  })

  it('renders the note under the field without blocking the submission', () => {
    const renderer = read('components/open/forms/BlockRenderer.vue')
    expect(renderer).toMatch(/<IsraeliIdHint\s+v-if="isIdField"/)
    const hint = read('components/open/forms/components/IsraeliIdHint.vue')
    expect(hint).toContain('role="status"')
    expect(hint).not.toMatch(/aria-invalid|role="alert"|setError|errors\./)
  })

  it('words the note warmly in Hebrew and English', () => {
    const he = JSON.parse(read('i18n/lang/he.json')).forms.israeli_id_hint
    const en = JSON.parse(read('i18n/lang/en.json')).forms.israeli_id_hint
    expect(he).toContain('אפשר להמשיך')
    expect(en).toContain('carry on')
    for (const text of [he, en]) {
      expect(text).not.toMatch(/[\u00AB\u00BB\u2014]/)
    }
  })
})
