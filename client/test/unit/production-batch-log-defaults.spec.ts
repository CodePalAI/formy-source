import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getTemplatePageFallback, localizeTemplateForLocale } from '../support/template-content.js'

const slug = 'production-batch-log-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)

describe('production batch log template defaults', () => {
  it('keeps the consumed lots and the produced lot as two separate fields', () => {
    // The exit criterion. One free-text field holding both ids would make the
    // record unusable the moment anyone tries to find what a lot was made from.
    expect(byId['batch-output-lot']).toMatchObject({ type: 'text', required: true })
    expect(byId['batch-input-lots']).toMatchObject({ type: 'text', required: false })
    expect(byId['batch-output-lot'].id).not.toBe(byId['batch-input-lots'].id)
    expect(byId['batch-output-lot'].help).toMatch(/שדה נפרד מאצוות החומר שנכנס/)
    // Input lots stay optional and explicitly non-transactional: nothing is
    // deducted, exploded from a BOM or traced onward.
    expect(byId['batch-input-lots'].help).toMatch(/אין פירוק עץ מוצר/)
    expect(byId['batch-input-lots'].help).toMatch(/אין ניכוי מלאי/)
  })

  it('makes a quantity uninterpretable without its unit, so the unit is mandatory', () => {
    expect(byId['batch-unit']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('batch-unit')).toEqual(['יחידות', 'קילוגרם', 'ליטר', 'מטרים', 'אריזות'])
    expect(byId['batch-unit'].help).toMatch(/בלי יחידה מפורשת מספר תפוקה אינו ניתן לפירוש/)
    for (const id of ['batch-planned-quantity', 'batch-good-quantity', 'batch-reject-quantity']) {
      expect(byId[id].type).toBe('number')
      expect(byId[id].help).toMatch(/יחידה/)
    }
  })

  it('never lets an empty quantity be read as a counted zero', () => {
    // The quantities are deliberately optional; the count status is what says
    // whether anything was counted at all.
    expect(byId['batch-good-quantity'].required).toBe(false)
    expect(byId['batch-reject-quantity'].required).toBe(false)
    expect(byId['batch-count-status']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('batch-count-status')).toEqual([
      'נספרה במלואה',
      'ספירה חלקית בלבד',
      'טרם נספרה',
    ])
    expect(byId['batch-count-status'].help).toMatch(/שדה כמות ריק אינו נקרא כאפס/)
    expect(byId['batch-good-quantity'].help).toMatch(/השאירו ריק/)
  })

  it('lets an unfinished run stay unfinished instead of inventing an end time', () => {
    expect(byId['batch-start-time']).toMatchObject({ type: 'date', required: true, with_time: true })
    expect(byId['batch-end-time']).toMatchObject({ type: 'date', required: false, with_time: true })
    expect(byId['batch-end-time'].help).toMatch(/השאירו ריק/)
    expect(byId['batch-end-time'].help).toMatch(/במקום להזין מועד משוער/)
    expect(optionNames('batch-run-status')).toEqual([
      'הסתיימה',
      'ממתינה להמשך במשמרת הבאה',
      'נעצרה לפני סיום',
    ])
    expect(byId['batch-run-status'].required).toBe(true)
    expect(byId['batch-run-status'].help).toMatch(/אינה נקראת כהרצה שהסתיימה עם תפוקה נמוכה/)
    // A back-dated record of yesterday's shift must stay accurate.
    expect(byId['batch-production-date']).toMatchObject({ type: 'date', required: true, prefill_today: false })
  })

  it('keeps the review status short of any release, approval or certification', () => {
    expect(optionNames('batch-review-status')).toEqual([
      'טרם נבדק על ידי אחראי',
      'הרישום נבדק על ידי אחראי משמרת',
      'הרישום נבדק ונדרשת השלמה',
    ])
    // Every option talks about the record, never about the product.
    expect(optionNames('batch-review-status').every(name => !/שוחרר|מאושר לשיווק|תקין/.test(name))).toBe(true)
    expect(byId['batch-review-status'].help).toMatch(/אין בכך אישור איכות, שחרור מוצר או אישור רגולטורי/)
  })

  it('treats a correction as a new record that leaves the original untouched', () => {
    expect(byId['batch-correction-of']).toMatchObject({ type: 'text', required: false })
    expect(byId['batch-correction-of'].help).toMatch(/הרשומה הקודמת אינה משתנה/)
    expect(byId['batch-run-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['batch-run-reference'].help).toMatch(/אותה אסמכתה/)
  })

  it('does not let the success screen imply output was calculated or released', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/הכמויות הן ספירת המפעיל ולא יתרת מלאי/)
    expect(submitted).toMatch(/אין בשמירה חישוב תפוקה/)
    expect(submitted).toMatch(/שחרור המוצר/)
    for (const claim of ['המלאי עודכן', 'נשלח ל-ERP', 'אושר לשחרור', 'תפוקה חושבה']) {
      expect(submitted).not.toContain(claim)
    }
  })

  it('states the boundaries this template must not overstep', () => {
    const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
    expect(body).toMatch(/OEE/)
    expect(body).toMatch(/עץ מוצר/)
    expect(body).toMatch(/ERP/)
    expect(body).toMatch(/מעקב שרשרת מלא/)
    expect(body).toMatch(/רשומת אצווה אלקטרונית/)
    expect(body).toMatch(/אישור רגולטורי|רגולציה/)
  })

  it('keeps the form settings within what the API accepts on creation', () => {
    expect(['classic', 'focused']).toContain(fallback.structure.presentation_style)
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.language).toBe('he')
    expect(fallback.structure.submit_button_text).toBeTruthy()
  })

  it('gives every field a unique id and a supported type', () => {
    expect(properties).toHaveLength(22)
    expect(new Set(properties.map(field => field.id)).size).toBe(22)
    expect(properties.every(field => field.id.startsWith('batch-'))).toBe(true)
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
    expect(properties.filter(field => field.required)).toHaveLength(11)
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
    expect(properties.some(field => /אימייל|טלפון|דוא"ל/.test(field.name))).toBe(false)
    // The operator is a named role on the line, so the upload field says what
    // must not be attached.
    expect(byId['batch-evidence'].help).toMatch(/אל תעלו מסמכים שכוללים פרטים מזהים/)
  })

  it('is registered with taxonomy that exists and with neighbours of a different intent', () => {
    const dir = resolve(__dirname, '../../data/forms/templates')
    const types = JSON.parse(readFileSync(resolve(dir, 'types.json'), 'utf8'))
    const industries = JSON.parse(readFileSync(resolve(dir, 'industries.json'), 'utf8'))
    for (const key of fallback.types) expect(Object.keys(types)).toContain(key)
    for (const key of fallback.industries) expect(Object.keys(industries)).toContain(key)
    expect(fallback.types).toEqual(['report_forms', 'tracking_forms'])
    expect(fallback.industries).toEqual(['manufacturing_forms'])
    expect(fallback.related_templates).not.toContain(slug)
    expect(new Set(fallback.related_templates).size).toBe(fallback.related_templates.length)
    expect(fallback.publicly_listed).toBe(true)
  })

  it('serves the same localized entry through the runtime override layer', () => {
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.name).toBe(fallback.name)
    expect(localized.structure.properties.map(field => field.id)).toEqual(properties.map(field => field.id))
    expect(localized.structure.properties.find(field => field.id === 'batch-count-status').select.options)
      .toEqual(byId['batch-count-status'].select.options)
  })
})
