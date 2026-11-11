import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'catering-order-request-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('catering order request template defaults', () => {
  it('asks for quantities together with the basis they were counted on', () => {
    // Quantities without a basis are the ambiguity this template exists to remove.
    expect(byId['ct-menu-items']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['ct-menu-items'].help).toMatch(/שורה לכל פריט, עם כמות ויחידה/)
    expect(byId['ct-quantity-basis']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('ct-quantity-basis')).toEqual([
      'הכמויות שציינתי הן ליחידות או למגשים',
      'הכמויות שציינתי הן מנות לאדם',
      'ציינתי רק מספר סועדים, אשמח להצעת כמויות',
    ])
    expect(byId['ct-quantity-basis'].help).toMatch(/אינו ממיר בין הבסיסים ואינו מחשב כמות מומלצת/)
    expect(byId['ct-guest-count']).toMatchObject({ type: 'number', required: true })
    expect(byId['ct-menu-package']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('ct-menu-package')).toContain('עדיין לא ידוע, מבקש/ת המלצה')
  })

  it('never prices, charges or reserves anything', () => {
    expect(properties.filter(field => /price|cost|payment|invoice|total|vat|deposit/i.test(field.id))).toHaveLength(0)
    for (const field of properties) {
      expect(`${field.name} ${field.help ?? ''}`).not.toMatch(/מחיר למנה|סה"כ לתשלום|לתשלום עכשיו/)
    }
    expect(body).toMatch(/אין בטופס מחירון, אין מחשבון עלות/)
    expect(body).toMatch(/אינו שומר כמות במלאי ואינו תופס מועד ביומן/)
    expect(byId['ct-event-date'].help).toMatch(/סימון תאריך אינו שומר אותו ואינו מאשר שהוא פנוי/)
  })

  it('keeps dietary information optional, purpose-limited and free of identified people', () => {
    expect(byId['ct-dietary-needs']).toMatchObject({ type: 'multi_select', required: false })
    expect(optionNames('ct-dietary-needs')).toContain('ללא גלוטן')
    expect(optionNames('ct-dietary-needs')).toContain('אין אילוצים מיוחדים')
    expect(byId['ct-dietary-needs'].help).toMatch(/אין לרשום כאן מידע רפואי או שמות של אורחים/)
    expect(byId['ct-dietary-count']).toMatchObject({ type: 'text', required: false })
    expect(byId['ct-dietary-count'].help).toMatch(/בלי לציין מי הסועד\/ת/)
    // The allergy field is an operational instruction, not a medical record,
    // and it is never treated as an accepted guarantee.
    expect(byId['ct-allergy-instruction']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['ct-allergy-instruction'].help).toMatch(/בלי אבחנות רפואיות, בלי שמות ובלי תיאור מצב בריאותי/)
    expect(byId['ct-allergy-instruction'].help).toMatch(/יאשר או ידחה כל הוראה כזו במפורש/)
    expect(byId['ct-allergy-instruction'].help).toMatch(/אינו מתחייב למזון נטול אלרגן/)
    expect(body).toMatch(/צריך אישור ישיר מהמטבח ולא הסתמכות על שדה בטופס/)
  })

  it('reports a kosher request without certifying anything', () => {
    expect(byId['ct-kosher-request']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('ct-kosher-request')[0]).toBe('אין דרישת כשרות')
    expect(optionNames('ct-kosher-request')).toContain('עדיין לא ידוע')
    expect(byId['ct-kosher-request'].help).toMatch(/אינו מנפיק תעודת כשרות/)
    expect(byId['ct-kosher-request'].help).toMatch(/אינו קובע עמידה בדרישה כלשהי/)
    expect(body).toMatch(/מתעד בקשה כפי שנמסרה בלבד/)
  })

  it('requires an address only when delivery was actually chosen', () => {
    expect(byId['ct-fulfilment']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('ct-fulfilment')).toEqual([
      'איסוף עצמי מהמטבח',
      'מסירה לכתובת שאציין',
    ])
    expect(byId['ct-delivery-address']).toMatchObject({ type: 'text', required: false })
    expect(byId['ct-delivery-address'].help).toMatch(/באיסוף עצמי השאירו ריק/)
    expect(byId['ct-delivery-access']).toMatchObject({ type: 'text', required: false })
    // Ready-by time is required for both paths but promises nothing.
    expect(byId['ct-ready-by-time']).toMatchObject({ type: 'text', required: true })
    expect(byId['ct-ready-by-time'].help).toMatch(/אינו מתחייב לשעה ואינו מבטיח מסירה במועד/)
    expect(body).toMatch(/בקשת איסוף היא בקשה מלאה ותקפה גם בלי כתובת כלל/)
  })

  it('records serving needs as an explicit checklist', () => {
    expect(byId['ct-serving-needs']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('ct-serving-needs')).toContain('צוות מלצרות במקום')
    expect(optionNames('ct-serving-needs')).toContain('לא נדרש דבר מעבר לאוכל')
    expect(byId['ct-serving-needs'].help).toMatch(/מה שלא סומן לא נרשם כמבוקש/)
    expect(byId['ct-serving-needs'].help).toMatch(/כפופה לזמינות ולאישור נפרד/)
    expect(byId['ct-serving-style']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('ct-serving-style')).toContain('עדיין לא הוחלט')
  })

  it('makes the acknowledgement an unchecked statement of understanding', () => {
    expect(byId['ct-confirmation-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['ct-confirmation-ack'].name).toMatch(/הבנתי שזו בקשה בלבד/)
    expect(byId['ct-confirmation-ack'].help).toMatch(/אין בסימון הזמנה/)
    expect(byId['ct-confirmation-ack'].help).toMatch(/התיבה אינה מסומנת מראש/)
    expect(byId['ct-confirmation-ack'].value).toBeUndefined()
  })

  it('says on the success screen that a request was received, not accepted', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/הבקשה התקבלה ונשמרה/)
    expect(submitted).toMatch(/לא אושרה זמינות/)
    expect(submitted).toMatch(/לא נקבע מחיר/)
    expect(submitted).toMatch(/לא בוצע תשלום/)
    expect(submitted).toMatch(/לא נשמרה כמות במלאי/)
    expect(submitted).toMatch(/לא הובטח מועד מסירה/)
    expect(submitted).toMatch(/טעונות אישור אנושי מפורש/)
    // The copy denies each promise explicitly, so the lookbehind lets the
    // denial stand while the affirmative claim stays forbidden.
    expect(submitted).not.toMatch(/(?<!ולא |לא )(ההזמנה אושרה|התשלום התקבל|הזמינות אושרה|המועד נשמר)/)
    expect(byId['ct-intro'].content).toMatch(/אינה הזמנה מאושרת, אינה הצעת מחיר ואינה שמירת זמינות/)
    expect(properties.indexOf(byId['ct-intro'])).toBe(0)
    expect(byId['ct-intro'].required).toBeUndefined()
  })

  it('records one event per submission because there is no repeating section', () => {
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('בקשה לאירוע נוסף')
    expect(fallback.structure.submit_button_text).toBe('שליחת הבקשה')
    expect(fallback.structure.submitted_text).toMatch(/לאירוע נוסף מלאו טופס נפרד/)
    expect(body).toMatch(/אין בטופס מנגנון של סעיפים חוזרים/)
  })

  it('leaves a complete free, unsigned, upload-free path', () => {
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(properties.filter(field => field.type === 'files')).toHaveLength(0)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'ct-contact-name', 'ct-contact-phone', 'ct-preferred-contact', 'ct-customer-type',
      'ct-event-date', 'ct-event-type', 'ct-guest-count', 'ct-menu-package',
      'ct-menu-items', 'ct-quantity-basis', 'ct-serving-style', 'ct-kosher-request',
      'ct-fulfilment', 'ct-ready-by-time', 'ct-serving-needs', 'ct-confirmation-ack',
    ])
    expect(byId['ct-contact-email'].required).toBe(false)
    expect(byId['ct-notes'].help).toMatch(/אל תכתבו כאן פרטי אשראי, מספרי זהות או מידע רפואי מזוהה/)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'email', 'phone_number', 'number', 'date', 'checkbox'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('ct-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(2)
        for (const option of options) {
          expect(option.id).toMatch(/^ct-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(25)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['order_forms', 'request_forms'])
    expect(fallback.industries).toEqual(['food_and_beverage_forms', 'event_planning_forms'])
    expect(fallback.related_templates).toEqual([
      'product-inquiry-and-quote-request-form-template',
      'business-event-registration-form-template',
      'venue-rental-request-form-template',
    ])
    expect(body).toMatch(/בלי תפריט, סועדים או הגשה/)
    expect(body).toMatch(/גם בפנייה סיטונאית לרכש מלאי/)
    expect(body).toMatch(/רושם משתתפים ולא אוכל/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(25)
    expect(localized.structure.properties.map(field => field.id)).toContain('ct-quantity-basis')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.h1).toBe('בקשת הזמנת קייטרינג: כמויות, אילוצי תזונה ולוגיסטיקת מסירה')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toBe('/img/templates/photo-1571867424488-4565932edb41.jpg')
    expect(fallback.publicly_listed).toBe(true)
  })
})
