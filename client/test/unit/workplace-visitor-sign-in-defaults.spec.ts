import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'workplace-visitor-sign-in-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('workplace visitor sign-in template defaults', () => {
  it('records a declared visit with a responsible host', () => {
    // The exit criterion starts here: the host is required, so every record
    // names someone in the organisation who is responsible for the visit.
    expect(byId['vis-host']).toMatchObject({ type: 'text', required: true })
    expect(byId['vis-host'].help).toMatch(/רישום לביקור עם אחראי/)
    expect(byId['vis-visitor-name']).toMatchObject({ type: 'text', required: true })
    expect(byId['vis-site']).toMatchObject({ type: 'text', required: true })
    expect(byId['vis-purpose']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('vis-purpose')).toContain('משלוח או איסוף')
    expect(byId['vis-event-time']).toMatchObject({ type: 'date', required: true, with_time: true, prefill_today: false })
  })

  it('collects no identity documents or photos by default', () => {
    // No file field exists at all, so no ID scan or face photo can be the
    // default ask of a public reception form.
    expect(properties.filter(field => field.type === 'files')).toHaveLength(0)
    expect(byId['vis-visitor-name'].help).toMatch(/אינו מאמת זהות ואינו מבקש תעודה/)
    // Company and contact details stay optional: a private visit needs neither.
    expect(byId['vis-company']).toMatchObject({ type: 'text', required: false })
    expect(byId['vis-contact']).toMatchObject({ type: 'text', required: false })
    expect(byId['vis-contact'].help).toMatch(/אספו רק אם אתם באמת צריכים/)
    expect(byId['vis-notes'].help).toMatch(/אל תרשמו כאן פרטי תעודות/)
    expect(body).toMatch(/אינו מבקש כברירת מחדל מספר תעודת זהות/)
  })

  it('never calls a saved record permission to enter', () => {
    expect(byId['vis-host-approval']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('vis-host-approval')).toEqual([
      'הביקור תואם מראש מול המארח/ת',
      'ממתין לאישור המארח/ת בקבלה',
      'המארח/ת אישר/ה עכשיו בקבלה',
      'הביקור לא אושר, המבקר/ת לא נכנס/ה',
      'אזור פתוח לקהל, לא נדרש אישור',
    ])
    expect(byId['vis-host-approval'].help).toMatch(/רשומה שנשמרה אינה אישור כניסה/)
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אינה אישור כניסה/)
    expect(submitted).toMatch(/אינה פותחת דלת או מנפיקה תג/)
    expect(submitted).not.toMatch(/הכניסה אושרה|התג הונפק|הדלת נפתחה/)
    expect(body).toMatch(/אין בו פתיחת דלת או שער/)
    expect(body).toMatch(/אין בו בדיקת רקע|אין בדיקת רקע/)
  })

  it('never claims to be an evacuation roll call', () => {
    expect(body).toMatch(/אין בו מפקד נוכחות אמין לשעת חירום/)
    expect(body).toMatch(/רשומת כניסה בלי רשומת יציאה אינה אומרת שהאדם עדיין בבניין/)
    expect(fallback.structure.submitted_text).toMatch(/אינה ראיה שמישהו נמצא בבניין או שכולם יצאו/)
    expect(fallback.seo_description).toMatch(/אינו מפקד נוכחות/)
  })

  it('keeps check-in and check-out as two separate linked records', () => {
    expect(byId['vis-direction']).toMatchObject({ type: 'select', required: true, without_dropdown: true })
    expect(optionNames('vis-direction')).toEqual(['כניסה לאתר', 'יציאה מהאתר'])
    expect(properties[0].id).toBe('vis-direction')
    expect(byId['vis-reference']).toMatchObject({ type: 'text', required: false })
    expect(byId['vis-reference'].help).toMatch(/אותה אסמכתה בשתי הרשומות/)
    expect(byId['vis-direction'].help).toMatch(/אין בטופס מנגנון שסוגר רשומת כניסה קיימת/)
  })

  it('records an access need and leaves the host review to the organisation', () => {
    expect(byId['vis-assistance']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('vis-assistance')[0]).toBe('אין צורך בליווי או בסיוע')
    expect(optionNames('vis-assistance')).toContain('נדרשת התאמת נגישות')
    // The host review is filled by staff after the fact, so it stays optional
    // and its unfilled state is not a verification.
    expect(byId['vis-host-review']).toMatchObject({ type: 'select', required: false })
    expect(optionNames('vis-host-review')[0]).toBe('טרם נבדק בידי המארח/ת')
    expect(byId['vis-host-review'].help).toMatch(/הרשומה אינה נחשבת מאומתת/)
  })

  it('keeps the policy acknowledgment optional and scoped', () => {
    expect(byId['vis-policy-version']).toMatchObject({ type: 'text', required: false })
    expect(byId['vis-policy-version'].help).toMatch(/אינו מצרף את הנוהל עצמו/)
    expect(byId['vis-policy-ack']).toMatchObject({ type: 'select', required: false })
    expect(optionNames('vis-policy-ack')).toContain('לא הוצג נוהל ברישום זה')
    expect(byId['vis-policy-ack'].help).toMatch(/למה שנרשם ברשומה הזו בלבד/)
  })

  it('leaves a complete unsigned path on the free plan', () => {
    expect(byId['vis-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['vis-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['vis-signature'].help).toMatch(/ואינה אישור כניסה ואינה אימות זהות/)
    const required = properties.filter(field => field.required).map(field => field.id)
    expect(required).not.toContain('vis-signature')
    expect(required).toEqual([
      'vis-direction', 'vis-site', 'vis-visitor-name', 'vis-host',
      'vis-purpose', 'vis-event-time', 'vis-host-approval', 'vis-assistance',
    ])
  })

  it('says what to do with the records afterwards', () => {
    expect(body).toMatch(/להגביל את הגישה לתשובות/)
    expect(body).toMatch(/מדיניות שמירה/)
    expect(body).toMatch(/הטופס עצמו אינו מוחק רשומות בשבילכם/)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('vis-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(2)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^vis-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(17)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שמירת רישום הביקור')
    // Sample values are visibly fictional, so no published example reads as a
    // real visitor or a real host.
    for (const id of ['vis-site', 'vis-reference', 'vis-visitor-name', 'vis-host']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
  })

  it('sits in the existing taxonomy and stays the single canonical for sign-in', () => {
    expect(fallback.types).toEqual(['registration_forms', 'tracking_forms'])
    expect(fallback.industries).toEqual([])
    expect(fallback.related_templates).toEqual([
      'business-event-registration-form-template',
      'membership-registration-template',
      'employee-equipment-handover-form-template',
    ])
    // Offices, factories and schools are one template, not keyword clones.
    expect(body).toMatch(/בלי עמודים נפרדים לכל סוג אתר/)
    // The neighbours are described by their distinct intent.
    expect(body).toMatch(/נפתח לפני אירוע מאורגן/)
    expect(body).toMatch(/הצטרפות ארוכת טווח לארגון/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(17)
    expect(localized.structure.properties.map(field => field.id)).toContain('vis-host-approval')
  })

  it('keeps the public page copy usable and honest', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_description.length).toBeLessThanOrEqual(320)
    expect(fallback.h1).toBe('טופס רישום מבקרים בכניסה')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
