import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'remote-work-request-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('remote work request template defaults', () => {
  it('distinguishes a one-off request from a recurring arrangement', () => {
    expect(byId['rw-request-type']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rw-request-type')).toEqual([
      'יום בודד',
      'תקופה מוגדרת עם תאריך סיום',
      'הסדר שבועי חוזר (היברידי)',
      'עבודה מרחוק מלאה לתקופה מוגדרת',
    ])
    // A one-day request needs neither an end date nor a review date, so both
    // stay optional and it is a complete record rather than an incomplete one.
    expect(byId['rw-end-date']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['rw-end-date'].help).toMatch(/בהסדר שבועי חוזר השאירו ריק וקבעו מועד סקירה/)
    expect(byId['rw-review-date']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['rw-review-date'].help).toMatch(/תכנון בלבד ואינו תזכורת, התראה או סיום אוטומטי/)
    expect(body).toMatch(/בקשה ליום בודד היא רשומה שלמה ולא רשומה חסרה/)
  })

  it('keeps the decision unmade until a manager records one', () => {
    expect(byId['rw-decision']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rw-decision')).toEqual([
      'טרם נבחנה בידי מנהל/ת',
      'בבחינה',
      'אושרה כפי שהוגשה',
      'אושרה בשינויים',
      'לא אושרה',
      'בוטלה בהסכמה',
    ])
    expect(byId['rw-decision'].help).toMatch(/שליחת הבקשה אינה משנה את המצב הזה/)
    expect(byId['rw-decision-date']).toMatchObject({ type: 'date', required: false })
    expect(byId['rw-decision-date'].help).toMatch(/תאריך ריק פירושו שהבקשה עדיין פתוחה/)
    expect(byId['rw-decision-owner'].required).toBe(false)
  })

  it('records a modified approval as its own answer', () => {
    expect(byId['rw-proposed-days']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['rw-proposed-days'].help).toMatch(/וייתכן שהמנהל\/ת יאשר\/תאשר ימים אחרים/)
    expect(byId['rw-approved-days']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['rw-approved-days'].help).toMatch(/שדה ריק אינו אישור/)
    expect(byId['rw-revision-reference'].help).toMatch(/אין מנגנון היסטוריה בתוך רשומה אחת/)
    expect(body).toMatch(/הבקשה המקורית נשארת קריאה/)
  })

  it('never confirms permission on submission', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/השמירה אינה אישור לעבודה מרחוק/)
    expect(submitted).toMatch(/ההסדר אינו מאושר עד שמנהל\/ת מוסמך\/ת רושם\/ת החלטה/)
    expect(submitted).toMatch(/בקשה שטרם נבחנה נשמרה כטרם נבחנה/)
    expect(submitted).not.toMatch(/הבקשה אושרה|העבודה מהבית אושרה|ההסדר אושר/)
    expect(fallback.structure.submit_button_text).toBe('שליחת הבקשה לבחינת מנהל/ת')
  })

  it('claims no calendar, provisioning, entitlement or monitoring', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אינו מעדכן יומן עבודה/)
    expect(submitted).toMatch(/אינו מקצה ציוד/)
    expect(submitted).toMatch(/אינו פותח הרשאות גישה מרחוק/)
    expect(submitted).toMatch(/אינו קובע זכאות לפי חוק או הסכם/)
    expect(submitted).toMatch(/אינו עוקב אחרי שעות או פעילות/)
    expect(byId['rw-availability'].help).toMatch(/הטופס אינו מודד שעות ואינו עוקב אחרי פעילות/)
    expect(byId['rw-equipment-need'].help).toMatch(/אינו מקצה ציוד ואינו פותח הרשאות/)
    expect(byId['rw-policy-reference'].help).toMatch(/אינו קובע זכאות לפיו/)
    expect(body).toMatch(/אינו מנטר פעילות במחשב/)
  })

  it('asks for no medical, family or otherwise sensitive reason', () => {
    const forbidden = /סיבה רפואית|מצב רפואי|היריון|טיפול|מחלה|בן\/בת זוג|ילדים/
    for (const field of properties) {
      expect(field.name).not.toMatch(forbidden)
      if (field.placeholder) expect(field.placeholder).not.toMatch(forbidden)
    }
    // There is no reason field at all: a request is judged on days, availability
    // and coverage, not on why the employee wants it.
    expect(properties.filter(field => /reason|סיבה/.test(`${field.id} ${field.name}`))).toHaveLength(0)
    expect(byId['rw-employee'].help).toMatch(/אל תרשמו כאן מספר תעודת זהות, כתובת מגורים, סיבות רפואיות או נסיבות משפחתיות/)
    expect(byId['rw-notes'].help).toMatch(/אל תרשמו כאן מידע רפואי, נסיבות משפחתיות או פרטים אישיים רגישים/)
    expect(byId['rw-attachments'].help).toMatch(/אל תעלו מסמכים רפואיים או אישיים/)
    expect(byId['rw-work-location'].help).toMatch(/אל תרשמו כתובת מגורים מלאה/)
  })

  it('makes the practical coverage the required part of the request', () => {
    expect(byId['rw-coverage']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['rw-coverage'].help).toMatch(/זה החלק שהמנהל\/ת באמת בוחן\/ת/)
    expect(byId['rw-onsite-days']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['rw-availability']).toMatchObject({ type: 'text', required: true })
    expect(byId['rw-equipment-need']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('rw-equipment-need')[0]).toBe('טרם נבדק')
    expect(optionNames('rw-equipment-need')).toContain('הוגשה בקשה נפרדת וממתינה')
    expect(byId['rw-equipment-reference'].help).toMatch(/שומר מזהה בלבד ואינו מאמת את מצבה/)
  })

  it('leaves a complete unsigned, attachment-free path on the free plan', () => {
    expect(byId['rw-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['rw-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['rw-signature'].help).toMatch(/ואינה אישור ההסדר/)
    expect(byId['rw-attachments']).toMatchObject({ type: 'files', required: false })
    expect(byId['rw-attachments'].help).toMatch(/דורשת Lite ומעלה/)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'rw-reference', 'rw-employee', 'rw-manager', 'rw-request-type',
      'rw-start-date', 'rw-proposed-days', 'rw-availability', 'rw-coverage',
      'rw-equipment-need', 'rw-decision',
    ])
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('rw-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(4)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^rw-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(25)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    // Every sample that names a person, a reference or a place is visibly
    // fictional, so no published example reads as a real employee's request.
    for (const id of ['rw-reference', 'rw-employee', 'rw-manager', 'rw-work-location', 'rw-equipment-reference']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
    // The day and availability samples describe a schedule and name nobody, so
    // they carry no identifier-shaped token either.
    expect(byId['rw-proposed-days'].placeholder).not.toMatch(/@|בע"מ|בע״מ/)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['request_forms', 'telecommuting_forms'])
    expect(fallback.industries).toEqual(['human_resources_forms'])
    expect(fallback.related_templates).toEqual([
      'leave-request-form-template',
      'travel-request-form-template',
      'employee-equipment-handover-form-template',
    ])
    expect(body).toMatch(/בקשת חופשה עוסק בהיעדרות מעבודה/)
    expect(body).toMatch(/נסיעת עבודה עוסק ביעד, בתאריכים ובעלויות/)
    expect(body).toMatch(/אישור מדיניות הוא הצהרה שקראתם מסמך/)
    expect(body).toMatch(/העובד\/ת עובד\/ת במלוא ההיקף, רק ממקום אחר/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(25)
    expect(localized.structure.properties.map(field => field.id)).toContain('rw-decision')
  })

  it('keeps the public page copy usable and honest', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.h1).toBe('בקשה לעבודה מהבית: ימים מבוקשים, כיסוי משימות והחלטת מנהל/ת')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
