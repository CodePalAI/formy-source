import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'employee-equipment-handover-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('employee equipment handover template defaults', () => {
  it('records an actual custody transfer, not a request to borrow', () => {
    // The direction is the first decision: issue and return are two records
    // that share one asset reference.
    expect(byId['eq-direction']).toMatchObject({ type: 'select', required: true, without_dropdown: true })
    expect(optionNames('eq-direction')).toEqual(['מסירת ציוד לעובד/ת', 'החזרת ציוד מהעובד/ת'])
    expect(properties[0].id).toBe('eq-direction')
    expect(byId['eq-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['eq-reference'].help).toMatch(/השתמשו באותה אסמכתה בשתיהן/)
    // A specific asset, not a category wish: the internal tag is required.
    expect(byId['eq-asset-tag']).toMatchObject({ type: 'text', required: true })
    expect(byId['eq-asset-type']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('eq-asset-type').length).toBeGreaterThanOrEqual(6)
  })

  it('never lets an expected return date stand in for a returned status', () => {
    // The exit criterion. The plan is optional and explicitly not a state; the
    // state is required and says what actually happened.
    expect(byId['eq-expected-return']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['eq-expected-return'].help).toMatch(/הוא אינו מצב החזרה/)
    expect(byId['eq-expected-return'].help).toMatch(/תאריך שעבר אינו הופך את הפריט למוחזר/)
    expect(byId['eq-return-state']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('eq-return-state')).toEqual([
      'טרם הוחזר, זו רשומת מסירה',
      'הוחזר במלואו, כולל האביזרים',
      'הוחזר, אך חסר אביזר או חלק',
      'הוחזר עם נזק חדש',
      'הוחזר עם חוסר וגם עם נזק',
      'לא הוחזר, הפריט אבד או לא אותר',
    ])
    expect(body).toMatch(/תאריך שעבר אינו הופך פריט למוחזר/)
  })

  it('keeps a saved record from looking cleared before anyone checked it', () => {
    expect(byId['eq-custodian-check']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('eq-custodian-check')[0]).toBe('טרם נבדק בידי האחראי/ת')
    expect(byId['eq-custodian-check'].help).toMatch(/רשומה שנשמרה אינה בדיקה/)
  })

  it('documents condition on both ends so new damage stays distinguishable', () => {
    expect(byId['eq-condition']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('eq-condition')).toContain('נזק קוסמטי קיים שתועד')
    expect(optionNames('eq-condition')).toContain('לא נבדק במעמד האירוע')
    expect(byId['eq-condition'].help).toMatch(/להבחין בין נזק קיים לנזק חדש/)
    expect(byId['eq-known-damage']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['eq-accessories']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['eq-accessories'].help).toMatch(/לזהות אביזר חסר בהחזרה/)
    expect(byId['eq-discrepancies']).toMatchObject({ type: 'text', required: false, multi_lines: true })
  })

  it('separates the employee acknowledgment from the custodian record', () => {
    expect(byId['eq-acknowledgment']).toMatchObject({ type: 'select', required: true })
    const names = optionNames('eq-acknowledgment')
    expect(names).toContain('העובד/ת לא נכח/ה, הרשומה נרשמה בידי האחראי/ת')
    expect(names).toContain('העובד/ת סירב/ה לאשר את מה שנרשם')
    expect(byId['eq-acknowledgment'].help).toMatch(/אינו הרשאה לניכוי בשכר/)
    expect(byId['eq-custodian']).toMatchObject({ type: 'text', required: true })
    expect(byId['eq-custodian'].help).toMatch(/ולא העובד\/ת/)
  })

  it('leaves a complete unsigned and upload-free path', () => {
    expect(byId['eq-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['eq-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['eq-signature'].help).toMatch(/ואינה הרשאה לניכוי בשכר או לחיוב על אובדן/)
    expect(byId['eq-photos']).toMatchObject({ type: 'files', required: false })
    expect(byId['eq-photos'].help).toMatch(/דורשת מסלול לייט ומעלה/)
    const required = properties.filter(field => field.required).map(field => field.id)
    expect(required).not.toContain('eq-signature')
    expect(required).not.toContain('eq-photos')
    expect(required).toHaveLength(11)
  })

  it('takes a loan request as an optional first step of a handover', () => {
    // The loan request page was merged into this template: what was asked
    // for, for how long and why, shown only on an issue record and never
    // required, so a handover without a request stays as short as before.
    expect(properties.slice(1, 4).map(field => field.id)).toEqual(['eq-loan-equipment', 'eq-loan-days', 'eq-loan-purpose'])
    for (const id of ['eq-loan-equipment', 'eq-loan-days', 'eq-loan-purpose']) {
      expect(byId[id]).toMatchObject({ required: false, hidden: true })
      const [condition] = byId[id].logic.conditions.children
      expect(condition.identifier).toBe('eq-direction')
      expect(condition.value.value).toBe('מסירת ציוד לעובד/ת')
      expect(byId[id].logic.actions).toEqual(['show-block'])
    }
    expect(byId['eq-loan-equipment'].help).toMatch(/כל פריט שנמסר נרשם ברשומה משלו/)
    expect(byId['eq-loan-days'].help).toMatch(/בצפי ההחזרה/)
    expect(body).toMatch(/טופס השאלת ציוד/)
    expect(fallback.questions.map(entry => entry.question)).toContain('אפשר להשתמש בטופס כטופס השאלת ציוד?')
  })

  it('asks for no device credentials and publishes no real serial numbers', () => {
    expect(byId['eq-asset-tag'].help).toMatch(/אל תרשמו כאן סיסמאות, קודי נעילה או פרטי גישה/)
    expect(byId['eq-serial']).toMatchObject({ type: 'text', required: false })
    expect(byId['eq-serial'].help).toMatch(/אל תפרסמו מספרים סידוריים אמיתיים/)
    // Every identifier-shaped sample is visibly fictional, so no published
    // example can be mistaken for a real asset tag or serial number.
    for (const id of ['eq-reference', 'eq-asset-tag', 'eq-employee']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
    expect(byId['eq-serial'].placeholder ?? '').toBe('')
    // No identity-number collection is implied by the optional employee id.
    expect(byId['eq-employee-id'].help).toMatch(/אין צורך במספר תעודת זהות/)
  })

  it('uses one record per event because no rolling item history exists', () => {
    expect(byId['eq-asset-type'].help).toMatch(/פריט אחד לכל רשומה/)
    expect(body).toMatch(/אין בטופס היסטוריה מתגלגלת של פריט/)
    expect(body).toMatch(/רשומת המסירה לא השתנתה/)
    expect(byId['eq-event-date']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['eq-event-date'].help).toMatch(/אינו חותמת זמן מאומתת/)
  })

  it('states the provisioning, availability and payroll boundaries', () => {
    for (const claim of [
      /אין בו הקצאה או שלילה של גישה למערכות/,
      /אין הבטחה שפריט זמין במלאי/,
      /אין הרשאה לניכוי בשכר/,
      /אין חיוב אוטומטי על אובדן או נזק/,
    ]) {
      expect(body).toMatch(claim)
    }
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אינה מקצה או חוסמת גישה למערכות/)
    expect(submitted).toMatch(/אינה מאשרת ניכוי בשכר/)
    // The success screen describes the saved record, not an approval.
    expect(submitted).not.toMatch(/אושר הניכוי|הגישה הוקצתה|הציוד שוריין/)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'number', 'select', 'multi_select', 'date', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('eq-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select' || field.type === 'multi_select') {
        expect(field[field.type].options.length).toBeGreaterThanOrEqual(2)
        for (const option of field[field.type].options) {
          expect(option.id).toMatch(/^eq-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(26)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שמירת רשומת הציוד')
  })

  it('sits in the existing taxonomy and stays the single canonical for issued equipment', () => {
    expect(fallback.types).toEqual(['tracking_forms', 'authorization_forms'])
    expect(fallback.industries).toEqual(['human_resources_forms', 'it_forms'])
    expect(fallback.related_templates).toEqual([
      'equipment-maintenance-request-form-template',
      'employee-onboarding-form-template',
    ])
    // Laptops, phones and tools are categories inside one template, not
    // separate keyword pages.
    expect(optionNames('eq-asset-type')).toEqual(expect.arrayContaining(['מחשב נייד', 'טלפון נייד', 'כלי עבודה או ציוד שטח']))
    expect(body).toMatch(/בלי עמודים נפרדים לכל סוג מכשיר/)
    expect(body).toMatch(/מבקשים ציוד, בלי מספר נכס/)
    expect(body).toMatch(/מדווח על תקלה בפריט קיים/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(26)
    expect(localized.structure.properties.map(field => field.id)).toContain('eq-return-state')
  })

  it('keeps the public page copy usable and honest', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_description.length).toBeLessThanOrEqual(320)
    expect(fallback.h1).toBe('טופס מסירת ציוד לעובד/ת והחזרתו')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    // An owned template's image is its cover's 1280 JPG (data/templates/README.md).
    expect(fallback.image_url).toMatch(/^https:\/\/assets\.formy\.co\.il\/.+\.jpg$/)
  })
})
