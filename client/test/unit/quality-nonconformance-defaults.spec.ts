import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getTemplatePageFallback, localizeTemplateForLocale } from '../support/template-content.js'

const slug = 'quality-nonconformance-report-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)

describe('quality nonconformance template defaults', () => {
  it('keeps the requirement, the deviation, the containment and the review status distinguishable', () => {
    // The exit criterion. Four separate fields, so none of them can be read off
    // another: what was required, what was actually seen, what was done
    // immediately, and what the responsible reviewer decided.
    expect(byId['ncr-requirement']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['ncr-deviation']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['ncr-containment']).toMatchObject({ type: 'select', required: true })
    expect(byId['ncr-review-status']).toMatchObject({ type: 'select', required: true })
    expect(byId['ncr-requirement'].id).not.toBe(byId['ncr-deviation'].id)
  })

  it('never lets a described fix count as a verified correction', () => {
    // Describing containment or a proposed treatment is optional and does not
    // decide anything; only the reviewer's status field can say "verified".
    expect(byId['ncr-containment-detail'].required).toBe(false)
    expect(byId['ncr-containment-detail'].help).toMatch(/אינו מסמן/)
    const statuses = optionNames('ncr-review-status')
    expect(statuses).toEqual([
      'ממתין לבדיקת הגורם האחראי',
      'בבדיקה, ההיקף עדיין נבחן',
      'הוחלט על טיפול, האימות טרם בוצע',
      'נבדק ואומת על ידי הגורם האחראי',
      'נבדק ונמצא שאין אי התאמה',
    ])
    // A decided treatment and a completed verification are different values.
    expect(statuses.filter(status => status.includes('אומת'))).toHaveLength(1)
    expect(byId['ncr-review-status'].help).toMatch(/רק אחרי שהאימות בוצע בפועל/)
  })

  it('records an uncertain scope instead of forcing a number that reads as final', () => {
    expect(byId['ncr-affected-scope'].required).toBe(true)
    expect(optionNames('ncr-scope-certainty')).toEqual([
      'היקף ידוע ותחום',
      'היקף משוער, נדרשת בדיקה נוספת',
      'היקף לא ידוע בשלב הזה',
    ])
    expect(byId['ncr-scope-certainty'].required).toBe(true)
    // The lot id helps find the rest of the batch but cannot be mandatory: a
    // process deviation may have no lot at all.
    expect(byId['ncr-lot'].required).toBe(false)
  })

  it('treats verification as a new dated record rather than an edit of the old one', () => {
    expect(byId['ncr-linked-report']).toMatchObject({ type: 'text', required: false })
    expect(byId['ncr-linked-report'].help).toMatch(/הרשומה הקודמת אינה משתנה/)
    expect(byId['ncr-report-date']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['ncr-follow-up-date']).toMatchObject({ type: 'date', required: false })
    expect(byId['ncr-follow-up-date'].help).toMatch(/אינו משנה את הסטטוס/)
  })

  it('does not let the success screen imply the deviation was resolved or compliant', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אין בשמירה קביעה שאי ההתאמה טופלה/)
    expect(submitted).toMatch(/אין אישור תקינות או התאמה לתקן/)
    expect(submitted).toMatch(/אימות נרשם כרשומה נפרדת/)
    for (const claim of ['אושר', 'נסגר', 'תקין ומאושר', 'הועבר לטיפול אוטומטי']) {
      expect(submitted).not.toContain(claim)
    }
  })

  it('states the boundaries this template must not overstep', () => {
    const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
    // No root-cause diagnosis, CAPA suite, certification, regulatory
    // notification or recall.
    expect(body).toMatch(/אינו מערכת לניהול פעולות מתקנות|אינה מערכת CAPA|אינו מערכת CAPA/)
    expect(body).toMatch(/ניתוח שורש/)
    expect(body).toMatch(/רשות רגולטורית/)
    expect(body).toMatch(/ריקול/)
    expect(body).toMatch(/אינה אישור תקינות/)
  })

  it('keeps the form settings within what the API accepts on creation', () => {
    expect(['classic', 'focused']).toContain(fallback.structure.presentation_style)
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.language).toBe('he')
    expect(fallback.structure.submit_button_text).toBeTruthy()
  })

  it('gives every field a unique id and a supported type', () => {
    expect(properties).toHaveLength(18)
    expect(new Set(properties.map(field => field.id)).size).toBe(18)
    expect(properties.every(field => field.id.startsWith('ncr-'))).toBe(true)
    for (const field of properties) {
      expect(['text', 'date', 'select', 'files']).toContain(field.type)
      expect(field.name).toBeTruthy()
      if (field.type === 'select') {
        const options = field.select.options
        expect(options.length).toBeGreaterThan(1)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        expect(new Set(options.map(option => option.name)).size).toBe(options.length)
        expect(options.every(option => option.id && option.name)).toBe(true)
      }
    }
    expect(properties.filter(field => field.required)).toHaveLength(12)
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
    expect(copy).not.toMatch(/[0-9]{7,}/)
    expect(copy).not.toMatch(/0[0-9]{1,2}-?[0-9]{7}/)
    expect(copy).not.toMatch(/@[a-z0-9.-]+\.[a-z]{2,}/i)
    // The reporter and reviewer are named roles inside the organisation, not
    // customers, and no field collects a respondent's contact details.
    expect(properties.some(field => /אימייל|טלפון|דוא"ל/.test(field.name))).toBe(false)
    expect(fallback.description).toMatch(/אל תזינו פרטים מזהים/)
  })

  it('is registered with taxonomy that exists and with neighbours of a different intent', () => {
    const dir = resolve(__dirname, '../../data/forms/templates')
    const types = JSON.parse(readFileSync(resolve(dir, 'types.json'), 'utf8'))
    const industries = JSON.parse(readFileSync(resolve(dir, 'industries.json'), 'utf8'))
    for (const key of fallback.types) expect(Object.keys(types)).toContain(key)
    for (const key of fallback.industries) expect(Object.keys(industries)).toContain(key)
    expect(fallback.types).toEqual(['report_forms', 'audit_forms'])
    expect(fallback.industries).toEqual(['manufacturing_forms'])
    expect(fallback.related_templates).not.toContain(slug)
    expect(new Set(fallback.related_templates).size).toBe(fallback.related_templates.length)
    expect(fallback.publicly_listed).toBe(true)
  })

  it('serves the same localized entry through the runtime override layer', () => {
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.name).toBe(fallback.name)
    expect(localized.structure.properties.map(field => field.id)).toEqual(properties.map(field => field.id))
    expect(localized.structure.properties.find(field => field.id === 'ncr-review-status').select.options)
      .toEqual(byId['ncr-review-status'].select.options)
  })
})
