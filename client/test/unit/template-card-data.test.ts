import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTemplateContentFiles, TEMPLATE_PAGES_DIR } from '../../lib/templates/template-content-files.mjs'
import { cardDataKinds, showsCardNumberExample } from '../../lib/forms/card-data-fields.js'

// A public template that asks for a full card number, its expiry, the security
// code (CVV) or the PIN teaches businesses to collect what PCI DSS forbids them
// to keep once a payment is authorized, and what the terms forbid in a form
// field. Until 2026-10-23 two did: the bill payment authorization (card number,
// expiry and CVV, with a 4580… example) and the ATM card activation (card
// number, PIN, expiry and CVV, with copy recommending them). Both became
// Formy-owned files, which the page, "use this template" and the API all serve.
// The ATM card activation retired on 2026-11-05
// (docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md):
// with its file gone, nothing serves it.
//
// Every field of every layer of every content file counts (an overlay's fields
// are the page's whole list: localizeTemplate() renders its items, not the
// API's), and so does the reviewed copy that writes the API rows.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const rowsDir = resolve(clientRoot, '../api/resources/data/forms/templates')

const FIELD_LISTS = new Set(['properties', 'fields', 'children'])

type Problem = { source: string, at: string, label: string, kinds: string[] }

function fieldProblems(source: string, value: unknown, at = ''): Problem[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => fieldProblems(source, item, `${at}[${index}]`))
  if (!value || typeof value !== 'object') return []
  const problems: Problem[] = []
  for (const [key, child] of Object.entries(value)) {
    const path = at ? `${at}.${key}` : key
    if (FIELD_LISTS.has(key) && Array.isArray(child)) {
      child.forEach((field, index) => {
        if (!field || typeof field !== 'object') return
        const { name, placeholder } = field as { name?: unknown, placeholder?: unknown }
        const kinds = [...cardDataKinds(name), ...cardDataKinds(placeholder)]
        if (showsCardNumberExample(placeholder)) kinds.push('card_number_example')
        if (kinds.length) problems.push({ source, at: `${path}[${index}]`, label: String(name ?? placeholder), kinds: [...new Set(kinds)] })
      })
    }
    problems.push(...fieldProblems(source, child, path))
  }
  return problems
}

const contentFiles = readTemplateContentFiles()
const rowFiles = readdirSync(rowsDir).filter(name => /^content-.*\.json$/.test(name))
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

const ownedTemplate = (slug: string) => {
  const file = contentFiles.get(slug)
  expect(file?.origin, `${slug} is served from its own file`).toBe('formy')
  return file.template
}
const fieldsById = (template: any) => Object.fromEntries(template.structure.properties.map((field: any) => [field.id, field]))
const textOf = (value: unknown) => JSON.stringify(value)

describe('card data in templates', () => {
  it('reads the label patterns the way a form builder means them', () => {
    // The fields the two templates asked for.
    expect(cardDataKinds('מספר כרטיס')).toEqual(['card_number'])
    expect(cardDataKinds('תוקף הכרטיס')).toEqual(['expiry'])
    expect(cardDataKinds('קוד אבטחה (CVV)')).toEqual(['security_code'])
    expect(cardDataKinds('קוד סודי (PIN)')).toEqual(['pin'])
    expect(cardDataKinds('Card Number')).toEqual(['card_number'])
    expect(cardDataKinds('CVV')).toEqual(['security_code'])
    expect(cardDataKinds('PIN')).toEqual(['pin'])
    expect(cardDataKinds('מספר כרטיס האשראי שלכם')).toEqual(['card_number'])
    expect(cardDataKinds('תוקף (MM/YY)')).toEqual(['expiry'])
    expect(cardDataKinds('3 הספרות שבגב הכרטיס')).toEqual(['security_code'])
    expect(cardDataKinds('CAV2')).toEqual(['security_code'])
    expect(cardDataKinds('Card security code')).toEqual(['security_code'])
    expect(cardDataKinds('Primary Account Number')).toEqual(['card_number'])
    expect(cardDataKinds('מספר הכרטיס המלא, לא רק 4 הספרות האחרונות')).toEqual(['card_number'])

    // Labels that only look alike.
    for (const label of [
      'מספר כרטיסים', 'מספר כרטיס חבר', 'מספר כרטיס מועדון', '4 הספרות האחרונות של הכרטיס',
      '4 הספרות האחרונות של מספר הכרטיס', 'סוג הכרטיס', 'תאריך תפוגה', 'רישיון נהיגה בתוקף',
      'Expiration Date', 'Membership card number', 'תאריך לידה (DD/MM/YYYY)', 'קוד הנחה',
      'Alarm security code', 'חודש דיווח (MM/YYYY)', '4 הספרות האחרונות של מספר הכרטיס, למלא רק אם צריך',
    ]) {
      expect(cardDataKinds(label), label).toEqual([])
    }

    expect(showsCardNumberExample('למשל: 4580123412341234')).toBe(true)
    expect(showsCardNumberExample('4580 1234 1234 1234')).toBe(true)
    expect(showsCardNumberExample('למשל 1234')).toBe(false)
    expect(showsCardNumberExample('054-1234567')).toBe(false)
    // Barcodes: EAN-13 and GTIN-14.
    expect(showsCardNumberExample('7290000000001')).toBe(false)
    expect(showsCardNumberExample('17290000000008')).toBe(false)
  })

  it('asks for no card number, expiry, CVV or PIN in any template field', () => {
    expect(contentFiles.size).toBeGreaterThan(150)
    expect(rowFiles.length).toBeGreaterThan(0)

    const problems = [
      ...[...contentFiles].flatMap(([slug, file]) => fieldProblems(`content/${slug}.json`, file)),
      ...rowFiles.flatMap(name => fieldProblems(name, readJson(join(rowsDir, name)))),
    ]

    expect(problems, 'collect card payments outside the form: a terminal or a secure payment page; at most the last 4 digits and the card type').toEqual([])
  })

  it('keeps the bill payment authorization page and asks only for what a business may keep', () => {
    const template = ownedTemplate('bill-payment-authorization-form-template')
    const fields = fieldsById(template)

    // What search and the internal links know the page by.
    expect(template.name).toBe('תבנית לטופס הרשאה לתשלום חשבונות')
    expect(template.short_description).toBe('הרשאה מראש לחיוב בכרטיס אשראי: הלקוח מאשר סכום, תדירות ותאריך התחלה וחותם, ואת פרטי הכרטיס מזינים בדף התשלום של חברת הסליקה או במסוף, לא בטופס.')
    expect(template.h1).toBe('טופס הרשאה לחיוב בכרטיס אשראי, בלי פרטי הכרטיס')
    expect(template.types).toEqual(['payment_forms', 'authorization_forms'])
    expect(template.industries).toEqual(['banking_forms', 'real_estate_forms'])
    expect(template.description).toMatch(/^<h1>טופס הרשאה לתשלום חשבונות<\/h1>/)
    for (const heading of ['מתי ולמה להשתמש בתבנית', 'למי התבנית מתאימה', 'למה כדאי לבנות את הטופס הזה ב-Formy']) {
      expect(template.description).toContain(`>${heading}</h2>`)
    }
    const questions = template.questions.map((item: any) => item.question)
    for (const question of [
      'מתי כדאי להשתמש בטופס הרשאה לתשלום חשבונות?',
      'למה חשוב לאסוף הרשאת תשלום בטופס מסודר?',
      'למי התבנית הזו מתאימה במיוחד?',
      'אילו פרטים אפשר לאסוף באמצעות הטופס?',
      'האם מותר לבקש בטופס את קוד האבטחה (CVV) של הכרטיס?',
      'איך גובים בכרטיס אשראי בלי לאסוף את פרטי הכרטיס בטופס?',
    ]) {
      expect(questions).toContain(question)
    }

    // Payer, bill, amount, frequency and start, consent, signature and date.
    expect(Object.keys(fields)).toEqual(expect.arrayContaining([
      'bpa-payer-name', 'bpa-payer-phone', 'bpa-customer-number', 'bpa-bill-for', 'bpa-amount',
      'bpa-frequency', 'bpa-start-date', 'bpa-consent', 'bpa-signature', 'bpa-sign-date',
    ]))
    for (const id of ['bpa-payer-name', 'bpa-customer-number', 'bpa-amount', 'bpa-frequency', 'bpa-start-date', 'bpa-consent', 'bpa-signature', 'bpa-sign-date']) {
      expect(fields[id].required, id).toBe(true)
    }
    expect(fields['bpa-signature'].type).toBe('signature')
    expect(fields['bpa-consent'].type).toBe('checkbox')
    // At most the card's last 4 digits and its type, both optional. The mask takes exactly 4 digits
    // where input masks are on (production); the length cap holds where they are not.
    expect(fields['bpa-card-last4']).toMatchObject({ type: 'text', required: false, input_mask: '9999', max_char_limit: 4 })
    expect(fields['bpa-card-type']).toMatchObject({ type: 'select', required: false })
    expect(fields['bpa-intro'].content).toContain('אל תכתבו בטופס מספר כרטיס מלא, תוקף או קוד אבטחה (CVV).')
    expect(fields['bpa-intro'].content).toContain('מסוף הסליקה')
    expect(fields['bpa-intro'].content).toContain('דף תשלום מאובטח')
  })

  it('drops the copy that recommended collecting card data', () => {
    const retired = [
      '4580',
      'פרטי הבנק או הכרטיס',
      'ופרטי כרטיס במידת הצורך',
      'מספר ניתוב',
      'מספר כרטיס, קוד סודי, תאריך תפוגה, קוד אבטחה',
      'מספר חשבון, מספר כרטיס',
    ]
    const text = textOf(contentFiles.get('bill-payment-authorization-form-template'))
    for (const phrase of retired) {
      expect(text, phrase).not.toContain(phrase)
    }
  })

  it('cites the PCI SSC for what the page says about the CVV and the PIN', () => {
    const page = readJson(join(TEMPLATE_PAGES_DIR, 'bill-payment-authorization-form-template.json'))
    expect(page.sources.map((source: any) => source.url)).toEqual(expect.arrayContaining([
      'https://www.pcisecuritystandards.org/faqs/1280/',
      'https://www.pcisecuritystandards.org/glossary/sensitive-authentication-data/',
    ]))
  })
})
