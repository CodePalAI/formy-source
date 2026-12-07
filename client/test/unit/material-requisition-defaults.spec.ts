import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getTemplatePageFallback, localizeTemplateForLocale } from '../support/template-content.js'

const slug = 'material-requisition-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)

describe('material requisition template defaults', () => {
  it('captures a fulfillable request: what, how much, in which unit, by when and where', () => {
    // The exit criterion. A request missing any of these cannot be acted on.
    expect(byId['req-material']).toMatchObject({ type: 'text', required: true })
    expect(byId['req-quantity']).toMatchObject({ type: 'number', required: true })
    expect(byId['req-unit']).toMatchObject({ type: 'select', required: true })
    expect(byId['req-needed-by']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['req-location']).toMatchObject({ type: 'text', required: true })
    expect(byId['req-project']).toMatchObject({ type: 'text', required: true })
    expect(optionNames('req-unit')).toEqual([
      'יחידות', 'מטרים', 'מטרים רבועים', 'קילוגרם', 'ליטר', 'שקים', 'אריזות',
    ])
    expect(byId['req-unit'].help).toMatch(/בלי יחידה מפורשת המספר אינו ניתן לפירוש/)
    expect(byId['req-location'].help).toMatch(/בלי יעד מפורש דרישה מאושרת אינה ניתנת לביצוע/)
  })

  it('never lets a pending or rejected request read as issued material', () => {
    // Decision and fulfilment are two required, separate fields, so an approval
    // can never be mistaken for material that actually left the store.
    expect(byId['req-decision']).toMatchObject({ type: 'select', required: true })
    expect(byId['req-fulfillment-status']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('req-decision')).toEqual([
      'ממתינה להחלטה',
      'אושרה לניפוק מהמלאי',
      'אושרה לרכש מספק',
      'אושרה בשינוי כמות או מועד',
      'נדחתה',
    ])
    expect(optionNames('req-fulfillment-status')).toEqual([
      'טרם נופק', 'נופק חלקית', 'נופק במלואו מהמלאי', 'הוזמן מספק, טרם התקבל',
    ])
    // A new request starts pending and unfulfilled: neither list has a value
    // that both approves and delivers in one step.
    expect(optionNames('req-decision')[0]).toBe('ממתינה להחלטה')
    expect(optionNames('req-fulfillment-status')[0]).toBe('טרם נופק')
    expect(byId['req-fulfillment-status'].help).toMatch(/אישור, ניפוק וקבלה הם אירועים נפרדים/)
  })

  it('records a fulfilment reference as evidence of an event, never as an action', () => {
    expect(byId['req-fulfillment-reference']).toMatchObject({ type: 'text', required: false })
    expect(byId['req-fulfillment-reference'].help).toMatch(/ואינו יוצר ניפוק או הזמנה/)
    expect(byId['req-decision'].help).toMatch(/ההחלטה עצמה נרשמת ברשומה נוספת עם אותה אסמכתה/)
    expect(byId['req-reference']).toMatchObject({ type: 'text', required: true })
  })

  it('decides up front whether an equivalent substitute may be supplied', () => {
    expect(byId['req-substitute']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('req-substitute')).toEqual([
      'תחליף שווה ערך מאושר',
      'רק הפריט המדויק שצוין',
      'תחליף רק לאחר אישור המבקש',
    ])
    // Describing substitution limits is optional and decides nothing.
    expect(byId['req-substitute-notes'].required).toBe(false)
    expect(byId['req-substitute-notes'].help).toMatch(/אינו מאשר תחליף בפני עצמו/)
  })

  it('keeps a changed quantity or date visible instead of overwriting the request', () => {
    expect(byId['req-decision-notes']).toMatchObject({ type: 'text', required: false })
    expect(byId['req-decision-notes'].help).toMatch(/הכמות המקורית ברשומה אינה משתנה/)
    expect(optionNames('req-decision')).toContain('אושרה בשינוי כמות או מועד')
  })

  it('promises one record per item rather than an unsupported line-item table', () => {
    expect(byId['req-material'].help).toMatch(/פריט אחד לכל רשומה/)
    const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
    expect(body).toMatch(/אין בטופס טבלת שורות מתרחבת/)
  })

  it('does not let the success screen imply an order, a reservation or an issue', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/השמירה מתעדת בקשה בלבד/)
    expect(submitted).toMatch(/אין בה הזמנה מספק/)
    expect(submitted).toMatch(/שריון או הפחתת מלאי/)
    expect(submitted).toMatch(/אישור תקציבי/)
    for (const claim of ['ההזמנה בוצעה', 'החומר נופק', 'המלאי עודכן', 'אושר תקציב']) {
      expect(submitted).not.toContain(claim)
    }
  })

  it('states the boundaries this template must not overstep', () => {
    const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
    expect(body).toMatch(/אינה שומרת או משריינת מלאי/)
    expect(body).toMatch(/אינה מפחיתה מלאי/)
    expect(body).toMatch(/אינה מאשרת תקציב/)
    expect(body).toMatch(/אין ניתוב אוטומטי לפי סכום/)
    expect(body).toMatch(/ERP/)
    expect(body).toMatch(/אין מחירים או תנאי תשלום/)
  })

  it('keeps the form settings within what the API accepts on creation', () => {
    expect(['classic', 'focused']).toContain(fallback.structure.presentation_style)
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.language).toBe('he')
    expect(fallback.structure.submit_button_text).toBeTruthy()
  })

  it('gives every field a unique id and a supported type', () => {
    expect(properties).toHaveLength(23)
    expect(new Set(properties.map(field => field.id)).size).toBe(23)
    expect(properties.every(field => field.id.startsWith('req-'))).toBe(true)
    for (const field of properties) {
      expect(['text', 'date', 'select', 'number', 'files']).toContain(field.type)
      expect(field.name).toBeTruthy()
      if (field.type === 'select') {
        const options = field.select.options
        expect(options.length).toBeGreaterThan(1)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        expect(new Set(options.map(option => option.name)).size).toBe(options.length)
        expect(options.every(option => option.id && option.name)).toBe(true)
      }
    }
    expect(properties.filter(field => field.required)).toHaveLength(14)
  })

  it('keeps a free unsigned path and labels the one optional upload honestly', () => {
    expect(properties.some(field => field.type === 'signature')).toBe(false)
    const uploads = properties.filter(field => field.type === 'files')
    expect(uploads).toHaveLength(1)
    expect(uploads[0].required).toBe(false)
    expect(uploads[0].help).toMatch(/Lite ומעלה/)
  })

  it('asks for no personal data and carries no contact-shaped sample values', () => {
    const copy = [
      fallback.short_description, fallback.description, fallback.seo_description,
      ...fallback.questions.flatMap(entry => [entry.question, entry.answer]),
      ...properties.flatMap(field => [field.name, field.help, field.placeholder]),
    ].filter(Boolean).join(' ')
    expect(copy).not.toMatch(/0[0-9]{1,2}-?[0-9]{7}/)
    expect(copy).not.toMatch(/@[a-z0-9.-]+\.[a-z]{2,}/i)
    // The requester and the approver are internal roles; no field collects a
    // respondent's contact details.
    expect(properties.some(field => /אימייל|טלפון|דוא"ל/.test(field.name))).toBe(false)
    expect(byId['req-spec-file'].help).toMatch(/אל תעלו מסמכים שכוללים פרטים מזהים/)
  })

  it('is registered with taxonomy that exists and with neighbours of a different intent', () => {
    const dir = resolve(__dirname, '../../data/forms/templates')
    const types = JSON.parse(readFileSync(resolve(dir, 'types.json'), 'utf8'))
    const industries = JSON.parse(readFileSync(resolve(dir, 'industries.json'), 'utf8'))
    for (const key of fallback.types) expect(Object.keys(types)).toContain(key)
    for (const key of fallback.industries) expect(Object.keys(industries)).toContain(key)
    expect(fallback.types).toEqual(['request_forms', 'order_forms'])
    expect(fallback.industries).toEqual(['construction_forms', 'manufacturing_forms'])
    expect(fallback.related_templates).not.toContain(slug)
    expect(new Set(fallback.related_templates).size).toBe(fallback.related_templates.length)
    expect(fallback.publicly_listed).toBe(true)
    // The neighbours are named with their distinct intent, so the page does not
    // read as a synonym of the outward purchase order or of goods receipt.
    expect(fallback.description).toMatch(/הזמנת רכש היא מסמך מחייב מול ספק/)
    expect(fallback.description).toMatch(/קליטת סחורה למחסן מתעדת מה התקבל בפועל/)
    expect(fallback.description).toMatch(/ציוד מחשוב ותוכנה/)
  })

  it('serves the same localized entry through the runtime override layer', () => {
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.name).toBe(fallback.name)
    expect(localized.structure.properties.map(field => field.id)).toEqual(properties.map(field => field.id))
    expect(localized.structure.properties.find(field => field.id === 'req-decision').select.options)
      .toEqual(byId['req-decision'].select.options)
  })
})
