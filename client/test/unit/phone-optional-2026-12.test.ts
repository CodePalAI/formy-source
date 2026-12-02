import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PHONE_OPTIONAL_2026_12 as note } from '../../data/legal/phone-optional-2026-12.js'

/**
 * The policy promises 14 days' notice of a material change (privacy §16), so
 * the note that the phone becomes optional at sign-up is published at least 14
 * days before FORMY_REGISTRATION_PHONE=optional goes on.
 */
const root = resolve(__dirname, '../..')
const policy = readFileSync(resolve(root, 'pages/privacy-policy.vue'), 'utf8')
const DAY = 24 * 60 * 60 * 1000
const days = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY
const HEBREW_MONTHS = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר']
const hebrewDate = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ${HEBREW_MONTHS[month - 1]} ${year}`
}

describe('phone optional at sign-up: the privacy note', () => {
  it('takes effect at least 14 days after it is published', () => {
    expect(days(note.publishedIso, note.effectiveIso)).toBeGreaterThanOrEqual(14)
  })

  it('writes the same dates in Hebrew as in ISO', () => {
    expect(note.publishedHe).toBe(hebrewDate(note.publishedIso))
    expect(note.effectiveHe).toBe(hebrewDate(note.effectiveIso))
  })

  it('dates the policy no earlier than the note and keeps the old wording until the note takes effect', () => {
    // Dated no earlier than the note; later revisions move it forward.
    const lastUpdated = policy.match(/const lastUpdatedIso = '(\d{4}-\d{2}-\d{2})'/)?.[1] ?? ''
    expect(lastUpdated >= note.publishedIso).toBe(true)
    const phone = policy.match(/<h3 id="phone"[\s\S]*?<\/ul>/)?.[0] ?? ''
    expect(phone).toContain('data-testid="phone-optional-note"')
    expect(phone).toContain('{{ phoneOptional.effectiveHe }}')
    expect(phone).toContain('"(לא חובה)"')
    expect(phone).toContain('עד {{ phoneOptional.effectiveHe }} המספר דרוש לפתיחת חשבון')
    expect(policy).toContain('מספר טלפון נייד בהרשמה\n עד {{ phoneOptional.effectiveHe }}')
  })
})
