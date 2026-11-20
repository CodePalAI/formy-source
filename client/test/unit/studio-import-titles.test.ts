import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { keepDashWithWord } from '~/lib/studio/format'

/**
 * «כותרות מקובץ קיים»: a library title's dash stays with the word before it,
 * so a wrapped title never starts a line with it (FR3-12).
 */
const SHEET = readFileSync(resolve(__dirname, '../../components/studio/templates/QuickImportSheet.vue'), 'utf8')

const NBSP = '\u00A0'

describe('headers from an existing file: a title kept with its dash', () => {
  it('binds an en dash to the word before it, and leaves the break after it', () => {
    expect(keepDashWithWord('בקשה לבדיקת חוב – למעסיק')).toBe(`בקשה לבדיקת חוב${NBSP}– למעסיק`)
  })

  it('binds an em dash and a spaced hyphen the same way', () => {
    expect(keepDashWithWord('טופס פרטי תובע — למעסיק')).toBe(`טופס פרטי תובע${NBSP}— למעסיק`)
    expect(keepDashWithWord('טופס פרטי עובד - מקוצר')).toBe(`טופס פרטי עובד${NBSP}- מקוצר`)
  })

  it('binds every dash in a title, and spaces doubled before one come out as one', () => {
    expect(keepDashWithWord('תבנית – הטכניון  – בוחנים')).toBe(`תבנית${NBSP}– הטכניון${NBSP}– בוחנים`)
  })

  it('leaves a hyphen inside a word, a code or a number alone', () => {
    expect(keepDashWithWord('בל/100-ב')).toBe('בל/100-ב')
    expect(keepDashWithWord('02-welfare-social-workers')).toBe('02-welfare-social-workers')
    expect(keepDashWithWord('תבנית הביטוח הלאומי.pdf')).toBe('תבנית הביטוח הלאומי.pdf')
  })

  it('is idempotent and safe on an empty or missing title', () => {
    const once = keepDashWithWord('הצהרת סטודנט — מקוצר')
    expect(keepDashWithWord(once)).toBe(once)
    expect(keepDashWithWord('')).toBe('')
    expect(keepDashWithWord(null)).toBe('')
    expect(keepDashWithWord(undefined)).toBe('')
  })

  it('is how the sheet shows a library card, the chosen file and the file being read', () => {
    const template = SHEET
    expect(template).toContain('{{ keepDashWithWord(doc.title) }}')
    expect(template).toContain('{{ keepDashWithWord(analysis.name) }}')
    expect(template).toContain('{{ keepDashWithWord(workingName) }}')
  })
})
