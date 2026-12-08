import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'tenant-maintenance-request-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const intro = byId['tm-emergency-notice'].content
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('tenant maintenance request template defaults', () => {
  it('identifies the unit in its own field, not inside free text', () => {
    expect(byId['tm-property-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['tm-unit']).toMatchObject({ type: 'text', required: true })
    expect(byId['tm-unit'].help).toMatch(/בקשות מכמה דירות באותו בניין לא יתערבבו/)
    expect(byId['tm-property-address']).toMatchObject({ type: 'text', required: false })
    expect(body).toMatch(/שני שדות חובה נפרדים, ולא שורה אחת בטקסט חופשי/)
  })

  it('states the separate emergency path before anything is filled in', () => {
    expect(byId['tm-emergency-notice'].type).toBe('nf-text')
    expect(intro).toMatch(/אם יש סכנה מיידית אל תמלאו את הטופס/)
    expect(intro).toMatch(/דליפת גז, שריפה, הצפה פעילה/)
    expect(intro).toMatch(/דרך החירום הנפרדת שבעל\/ת הנכס או חברת הניהול מסרו לכם/)
    expect(intro).toMatch(/אף אחד אינו מנטר אותן ברציפות/)
    // The notice is a display block, so it must not be a question that
    // could be left blank or answered.
    expect(byId['tm-emergency-notice'].required).toBeUndefined()
    expect(properties.indexOf(byId['tm-emergency-notice'])).toBe(0)
  })

  it('requires an explicit acknowledgement that this is not an emergency channel', () => {
    expect(byId['tm-emergency-ack']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('tm-emergency-ack')).toEqual([
      'אין סכנה מיידית, וקראתי שהטופס אינו ערוץ חירום',
      'יש סכנה, וכבר פניתי בדרך החירום הנפרדת; זה תיעוד בלבד',
    ])
    // Neither answer lets the form stand in for the emergency route: the
    // second one asserts the separate route was already used.
    expect(optionNames('tm-emergency-ack').every(name => /אינו ערוץ חירום|כבר פניתי בדרך החירום/.test(name))).toBe(true)
    expect(byId['tm-emergency-ack'].help).toMatch(/אל תשלחו את הטופס ופנו עכשיו לגורמי החירום/)
  })

  it('grants no entry by default and keeps the choice as chosen', () => {
    expect(byId['tm-entry-permission']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('tm-entry-permission')).toEqual([
      'רק בנוכחותי, ללא כניסה כשאיני בבית',
      'רק אחרי תיאום טלפוני מראש איתי',
      'מותרת כניסה בליווי נציג/ת הבניין בלבד',
      'מותרת כניסה גם ללא נוכחותי, בתנאים שכתבתי',
      'טרם החלטתי, נא לתאם איתי לפני כל כניסה',
    ])
    // The first option is the restrictive one, so an unconsidered pick is
    // never the permissive one.
    expect(optionNames('tm-entry-permission')[0]).toBe('רק בנוכחותי, ללא כניסה כשאיני בבית')
    expect(byId['tm-entry-permission'].help).toMatch(/אין בו ברירת מחדל מרשה/)
    expect(byId['tm-entry-permission'].help).toMatch(/ואינה משתנה בגלל דחיפות/)
    expect(byId['tm-entry-permission'].help).toMatch(/אינה מסירת מפתח/)
    expect(byId['tm-entry-conditions']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['tm-entry-conditions'].help).toMatch(/אל תכתבו כאן קוד כניסה, סיסמה או מיקום מפתח/)
  })

  it('separates urgency from an appointment, a dispatch or an SLA', () => {
    expect(byId['tm-urgency']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('tm-urgency')).toEqual([
      'אפשר להמשיך להשתמש בדירה כרגיל',
      'מפריע לשימוש יומיומי אך אפשרי',
      'מונע שימוש בשירות חיוני בדירה',
    ])
    // The categories describe impact on living in the unit; none of them
    // names a response time, which would read as a promise.
    for (const name of optionNames('tm-urgency')) {
      expect(name).not.toMatch(/שעות|ימים|מיידי|תוך/)
    }
    expect(byId['tm-urgency'].help).toMatch(/אינן זמן תגובה מובטח, אינן קובעות תור ואינן מזמינות בעל מקצוע/)
    expect(byId['tm-visit-window-1']).toMatchObject({ type: 'select', required: true })
    expect(byId['tm-visit-window-1'].help).toMatch(/אינו סוגר תור/)
    expect(byId['tm-visit-window-2']).toMatchObject({ type: 'select', required: false })
    expect(optionNames('tm-visit-window-2')[0]).toBe('אין חלופה, רק החלון המועדף')
  })

  it('describes only what was recorded on the success screen', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/הרשאת הכניסה בדיוק כפי שנבחרה/)
    expect(submitted).toMatch(/השמירה היא קבלה של הבקשה בלבד/)
    expect(submitted).toMatch(/אינה תור שנקבע/)
    expect(submitted).toMatch(/אינה זמן תיקון מובטח/)
    expect(submitted).toMatch(/אינה הזמנת בעל מקצוע/)
    expect(submitted).toMatch(/אינה הרשאת כניסה מעבר למה שסימנתם/)
    expect(submitted).toMatch(/הטופס אינו מוקד חירום מנוטר/)
    // The copy denies each of these, so only the affirmative promise is
    // forbidden.
    expect(submitted).not.toMatch(/הבקשה אושרה|נקבע תור|בעל מקצוע יגיע|התיקון יבוצע עד|נשלח טכנאי/)
  })

  it('lets a tenant finish without photos and labels the upload plan honestly', () => {
    expect(byId['tm-photos']).toMatchObject({ type: 'files', required: false })
    expect(byId['tm-photos'].help).toMatch(/דורשת חבילת Lite ומעלה/)
    expect(byId['tm-photos'].help).toMatch(/אל תיכנסו למקום מסוכן כדי לצלם/)
    expect(properties.filter(field => field.type === 'files' && field.required)).toHaveLength(0)
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'tm-property-reference', 'tm-unit', 'tm-tenant-name', 'tm-tenant-phone',
      'tm-contact-method', 'tm-contact-window', 'tm-area', 'tm-system',
      'tm-issue-description', 'tm-noticed-date', 'tm-urgency', 'tm-emergency-ack',
      'tm-entry-permission', 'tm-visit-window-1',
    ])
  })

  it('captures the problem, the date it started and a prior request', () => {
    expect(byId['tm-issue-description']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['tm-noticed-date']).toMatchObject({ type: 'date', required: true })
    expect(byId['tm-noticed-date'].help).toMatch(/תקלה שהתחילה אתמול לבין תקלה שנמשכת חודש/)
    expect(byId['tm-pattern']).toMatchObject({ type: 'select', required: false })
    expect(byId['tm-prior-request']).toMatchObject({ type: 'text', required: false })
    expect(byId['tm-prior-request'].help).toMatch(/אין כאן שליפה אוטומטית של ההיסטוריה/)
    expect(optionNames('tm-repeat')).toContain('דווחה בעבר ועדיין לא טופלה')
    expect(byId['tm-area'].select.options).toHaveLength(8)
    expect(byId['tm-system'].select.options.length).toBeGreaterThanOrEqual(8)
  })

  it('asks for a real contact route without demanding a written channel', () => {
    expect(byId['tm-tenant-name']).toMatchObject({ type: 'text', required: true })
    expect(byId['tm-tenant-phone']).toMatchObject({ type: 'phone_number', required: true })
    expect(byId['tm-tenant-email']).toMatchObject({ type: 'email', required: false })
    expect(byId['tm-tenant-email'].help).toMatch(/אין כאן הבטחה שתישלח תשובה באימייל/)
    expect(byId['tm-contact-method']).toMatchObject({ type: 'select', required: true })
    expect(byId['tm-contact-window']).toMatchObject({ type: 'select', required: true })
    // The contact window is not the visit window, and the help says so,
    // because conflating them produces visits nobody agreed to.
    expect(byId['tm-contact-window'].help).toMatch(/זה לא חלון הביקור/)
    expect(byId['tm-unavailable']).toMatchObject({ type: 'text', required: false })
  })

  it('collects no security detail, cost claim or personal blame', () => {
    expect(byId['tm-property-address'].help).toMatch(/אל תכתבו כאן קוד כניסה לבניין, מספר תיבת מפתחות או פרטי אבטחה/)
    expect(byId['tm-notes'].help).toMatch(/אל תכתבו כאן דרישת פיצוי, הערכת עלות או האשמה אישית/)
    expect(byId['tm-issue-description'].help).toMatch(/אל תכתבו כאן פרטי תשלום או מספרי כרטיס/)
    const forbidden = ['קוד כניסה', 'סיסמ', 'תעודת זהות', 'פיצוי', 'עלות התיקון']
    for (const field of properties) {
      for (const term of forbidden) {
        // Anchored on non-Hebrew edges so a term never matches as a
        // substring of an unrelated legitimate word.
        const pattern = new RegExp(`(?:^|[^\\u0590-\\u05FF])${term}(?![\\u0590-\\u05FF])`)
        expect(pattern.test(field.name)).toBe(false)
      }
      if (field.placeholder) expect(field.placeholder).not.toMatch(/קוד|סיסמ|₪/)
    }
    expect(properties.filter(field => /price|cost|payment|deposit|compensation/i.test(field.id))).toHaveLength(0)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'date', 'files', 'email', 'phone_number'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('tm-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(2)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^tm-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(25)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('בקשה נוספת')
    expect(fallback.structure.submit_button_text).toBe('שליחת בקשת התיקון')
    for (const id of ['tm-property-reference', 'tm-unit', 'tm-tenant-name', 'tm-prior-request']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO|^למשל: \d+$/)
    }
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['request_forms', 'maintenance_forms'])
    expect(fallback.industries).toEqual(['real_estate_forms'])
    expect(fallback.related_templates).toEqual([
      'equipment-maintenance-request-form-template',
      'rental-agreement-form-template',
      'rental-property-condition-inspection-form-template',
      'client-inquiry-service-request-form-template',
    ])
    expect(body).toMatch(/בלי זהות יחידה, בלי דייר\/ת ובלי הרשאת כניסה/)
    expect(body).toMatch(/מבקש שירות מסחרי חדש וכולל תקציב/)
    expect(body).toMatch(/מתעדת את מצב הנכס בכניסה ובהחזרה, ולא תקלה נקודתית/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(25)
    expect(localized.structure.properties.map(field => field.id)).toContain('tm-entry-permission')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.h1).toBe('בקשת תיקון בדירה: תקלה, זמינות והרשאת כניסה מפורשת')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
