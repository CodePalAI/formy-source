import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'renovation-project-scoping-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('renovation project scoping template defaults', () => {
  it('captures the scope area by area rather than as one description', () => {
    expect(byId['rn-areas']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('rn-areas')).toContain('מטבח')
    expect(optionNames('rn-areas')).toContain('שירותים או מקלחת')
    expect(byId['rn-areas'].help).toMatch(/לחללים שלא סומנו לא נרשמה עבודה כלשהי/)
    // Each of the two most scope-defining rooms has its own free-text field,
    // and the remaining areas share one required field.
    expect(byId['rn-work-kitchen']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['rn-work-bathroom']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['rn-work-other-areas']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['rn-work-other-areas'].help).toMatch(/זהו החלק שקובע את היקף העבודה בפועל/)
  })

  it('records what stays in place as a required statement of its own', () => {
    expect(byId['rn-retained-items']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['rn-retained-items'].help).toMatch(/אם אין כאלה כתבו זאת במפורש/)
    expect(body).toMatch(/מונע פירוק מיותר/)
  })

  it('keeps an unknown permit and an unknown measurement unknown', () => {
    // Both fields open on "not known", so silence is never upgraded into an
    // approval or a measured figure.
    expect(byId['rn-permit-status']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rn-permit-status')[0]).toBe('לא ידוע אם נדרש היתר או אישור')
    expect(optionNames('rn-permit-status')).toContain('ידוע שנדרש היתר, טרם הוגשה בקשה')
    expect(byId['rn-permit-status'].help).toMatch(/אינו קובע אם נדרש היתר/)
    expect(byId['rn-permit-status'].help).toMatch(/אינו מחליף בירור מול הרשות/)
    expect(byId['rn-measurements']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rn-measurements')).toEqual([
      'אין מדידות ואין תוכניות',
      'יש מידות משוערות בלבד, לא נמדדו',
      'יש תוכנית ישנה שלא עודכנה',
      'יש תוכנית מעודכנת',
      'יש מדידה של מודד או אדריכל/ית',
    ])
    expect(byId['rn-measurements'].help).toMatch(/אינו מודד ואינו מאמת שטח/)
    expect(byId['rn-property-age'].help).toMatch(/ניחוש כאן מזיק יותר משדה ריק/)
  })

  it('asks for a professional review without giving hazardous instructions', () => {
    expect(byId['rn-structural-review']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rn-structural-review')[0]).toBe('לא ידוע, נדרשת בדיקה לפני החלטה')
    for (const option of ['ייתכן שנדרשת בדיקה קונסטרוקטיבית', 'ייתכן שנדרשת בדיקת חשמל', 'ייתכן שנדרשת בדיקת אינסטלציה']) {
      expect(optionNames('rn-structural-review')).toContain(option)
    }
    expect(byId['rn-structural-review'].help).toMatch(/סימון כאן הוא בקשה לבדיקה, לא קביעה מקצועית/)
    expect(byId['rn-structural-review'].help).toMatch(/אינו מאשר פתיחת קיר/)
    expect(body).toMatch(/אינו מסביר איך לפתוח קיר/)
    expect(body).toMatch(/מי שאינו מוסמך לא אמור לבצע את העבודות האלה/)
    // Nothing anywhere in the template explains how to perform the work.
    for (const field of properties) {
      expect(`${field.name} ${field.help ?? ''}`).not.toMatch(/כיצד לנתק|איך לנתק|שלבי הביצוע|נתקו את הזרם/)
    }
  })

  it('treats the budget as an allocation and never as a computed estimate', () => {
    expect(byId['rn-budget-range']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rn-budget-range')[0]).toBe('עדיין לא נקבע תקציב')
    expect(optionNames('rn-budget-range')).toContain('מעדיף/ה לא לציין בשלב זה')
    expect(byId['rn-budget-range'].help).toMatch(/אינו מחשב עלות ואינו מציע מחיר/)
    expect(body).toMatch(/אין בטופס מחשבון אומדן/)
    // No field is a price, a rate or a line item: pricing is a later document.
    expect(properties.filter(field => /price|rate|estimate|quote|total|vat/i.test(field.id))).toHaveLength(0)
  })

  it('records occupancy and access as constraints rather than preferences', () => {
    expect(byId['rn-occupancy']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rn-occupancy')).toContain('הנכס מאוכלס, נשארים לגור בו')
    expect(optionNames('rn-occupancy')).toContain('הנכס מאוכלס בשוכר/ת')
    expect(byId['rn-access-hours']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rn-access-hours')).toContain('שעות מוגבלות לפי תקנון הבית המשותף')
    expect(byId['rn-access-hours'].help).toMatch(/אילוץ מחייב, לא העדפה/)
    expect(byId['rn-access-hours'].help).toMatch(/אינו קובע לוח זמנים/)
    expect(byId['rn-access-constraints']).toMatchObject({ type: 'text', required: false })
    expect(byId['rn-timing'].help).toMatch(/אין בטופס לוח זמנים אוטומטי ואין הבטחת מועד/)
    expect(optionNames('rn-timing')).toContain('תלוי בקבלת אישורים או היתר')
  })

  it('keeps open selections and open decisions visible', () => {
    expect(byId['rn-selection-status']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rn-selection-status')[0]).toBe('טרם נבחר דבר')
    expect(byId['rn-selection-notes'].required).toBe(false)
    expect(byId['rn-open-decisions']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['rn-open-decisions'].help).toMatch(/אם אין החלטות פתוחות כתבו זאת במפורש/)
  })

  it('says on the success screen what was recorded and what was not', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/השמירה אינה הצעת מחיר/)
    expect(submitted).toMatch(/לא חושב אומדן/)
    expect(submitted).toMatch(/לא נקבע לוח זמנים/)
    expect(submitted).toMatch(/לא הוזמן ביקור באתר/)
    expect(submitted).toMatch(/אינו קובע אם נדרש היתר/)
    expect(submitted).toMatch(/אינו מתחייב לעמידה ברגולציה/)
    expect(submitted).toMatch(/מה שסומן כלא ידוע נשאר לא ידוע עד בדיקה מקצועית/)
    // Every claim above is denied in the copy, so the lookbehind keeps the
    // denial itself from matching and only the affirmative promise is forbidden.
    expect(submitted).not.toMatch(/(?<!ולא |לא )(ההצעה נשלחה|העבודה אושרה|נקבע מועד|ההיתר אושר)/)
    expect(byId['rn-intro'].content).toMatch(/אינו הצעת מחיר, אינו אומדן ואינו קובע אם נדרש היתר/)
    expect(properties.indexOf(byId['rn-intro'])).toBe(0)
    expect(byId['rn-intro'].required).toBeUndefined()
  })

  it('records one project per submission because there is no repeating section', () => {
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('אפיון לפרויקט נוסף')
    expect(fallback.structure.submit_button_text).toBe('שליחת האפיון')
    expect(fallback.structure.submitted_text).toMatch(/לפרויקט נוסף מלאו טופס נפרד/)
  })

  it('leaves a complete free, unsigned, upload-free path', () => {
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(byId['rn-photos']).toMatchObject({ type: 'files', required: false })
    expect(byId['rn-photos'].help).toMatch(/דורשת חבילת Lite ומעלה/)
    expect(byId['rn-photos'].help).toMatch(/צלמו חללים ולא אנשים/)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'rn-project-reference', 'rn-contact-name', 'rn-contact-phone', 'rn-role',
      'rn-property-address', 'rn-property-type', 'rn-scope-type', 'rn-areas',
      'rn-work-other-areas', 'rn-retained-items', 'rn-structural-review',
      'rn-permit-status', 'rn-measurements', 'rn-selection-status',
      'rn-open-decisions', 'rn-occupancy', 'rn-access-hours', 'rn-timing',
      'rn-budget-range',
    ])
    expect(byId['rn-notes'].help).toMatch(/אל תכתבו כאן מספרי זהות, פרטי חשבון בנק או מידע על השכנים/)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'email', 'phone_number', 'files'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('rn-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(3)
        for (const option of options) {
          expect(option.id).toMatch(/^rn-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(29)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['questionnaire_templates', 'checklist_forms'])
    expect(fallback.industries).toEqual(['construction_forms', 'real_estate_forms'])
    expect(fallback.related_templates).toEqual([
      'price-quote-form-template',
      'work-log-form-template',
      'client-inquiry-service-request-form-template',
      'rental-property-condition-inspection-form-template',
    ])
    expect(body).toMatch(/בלי היקף לפי חלל ובלי אילוצי אתר/)
    expect(body).toMatch(/היא כבר המסמך המתומחר/)
    expect(body).toMatch(/מתעד ימי עבודה שכבר בוצעו/)
    expect(body).toMatch(/עוסק בשלב שלפני התמחור בלבד/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(29)
    expect(localized.structure.properties.map(field => field.id)).toContain('rn-structural-review')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.h1).toBe('אפיון שיפוץ: היקף העבודה לפי חלל, אילוצי אתר והחלטות שטרם נסגרו')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
