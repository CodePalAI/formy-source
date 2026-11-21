import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'
import { fieldAsksForPassword } from '../../lib/forms/card-data-fields.js'

// A form keeps every answer, so a template must never ask for a password: the
// account holder sets it in the service's own secure flow. Until 2026-10-23
// three public templates did (mobile banking enrollment, new account
// application, gaming community registration). Each became a Formy-owned file
// with a note in the password's place, and all three retired on 2026-11-05
// (410, docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md).
// Every field of every layer of every content file, and of the reviewed copy
// that writes the API rows, counts.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const rowsDir = resolve(clientRoot, '../api/resources/data/forms/templates')
const FIELD_LISTS = new Set(['properties', 'fields', 'children'])

function passwordFields(source: string, value: unknown, at = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => passwordFields(source, item, `${at}[${index}]`))
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, child]) => {
    const path = at ? `${at}.${key}` : key
    const own = FIELD_LISTS.has(key) && Array.isArray(child)
      ? child.flatMap((field, index) => (fieldAsksForPassword(field) ? [`${source} ${path}[${index}]: ${field.name ?? field.type}`] : []))
      : []
    return [...own, ...passwordFields(source, child, path)]
  })
}

const contentFiles = readTemplateContentFiles()
const rowFiles = readdirSync(rowsDir).filter(name => /^content-.*\.json$/.test(name))

describe('password fields in templates', () => {
  it('reads a password field the way a form builder means it', () => {
    for (const field of [
      { type: 'password', name: 'Password' },
      { type: 'text', name: 'סיסמה' },
      { type: 'text', name: 'אימות סיסמה' },
      { type: 'text', name: 'Choose a passcode' },
    ]) {
      expect(fieldAsksForPassword(field), field.name).toBe(true)
    }
    for (const field of [
      { type: 'nf-text', name: 'הגדרת פרטי הכניסה', content: '<p>את הסיסמה תגדירו בעצמכם בקישור מאובטח</p>' },
      { type: 'text', name: 'שם משתמש מבוקש' },
      { type: 'text', name: 'Passenger name' },
      { type: 'text', name: 'Passport number' },
      { type: 'text', name: 'פעולות שכבר בוצעו', placeholder: 'למשל: ניתוק מהרשת, החלפת סיסמה' },
      null,
    ]) {
      expect(fieldAsksForPassword(field), String(field?.name)).toBe(false)
    }
  })

  it('asks for no password in any template field', () => {
    expect(contentFiles.size).toBeGreaterThan(150)
    const found = [
      ...[...contentFiles].flatMap(([slug, file]) => passwordFields(`content/${slug}.json`, file)),
      ...rowFiles.flatMap(name => passwordFields(name, JSON.parse(readFileSync(join(rowsDir, name), 'utf8')))),
    ]

    expect(found, 'the account holder sets a password in the service\'s own secure flow, never in a form').toEqual([])
  })
})
