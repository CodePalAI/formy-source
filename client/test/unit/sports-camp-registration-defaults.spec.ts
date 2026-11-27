import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback } from '../support/template-content.js'

const slug = 'sports-camp-registration-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const marketing = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('sports camp registration template defaults', () => {
  it('never presents a saved request as a confirmed place', () => {
    // The dangerous misreading is a guardian believing the place is booked.
    // Every surface denies it in its own words, in the affirmative.
    expect(fallback.structure.submitted_text).toContain('<strong>זו בקשה ולא מקום מאושר.</strong>')
    expect(byId['sc-intro'].content).toMatch(/הבקשה אינה מקום מאושר/)
    expect(byId['sc-scope-note'].content).toMatch(/תפוסה בפועל, זכאות לפי גיל/)
    expect(body).toMatch(/נשמרת בקשה, ולא מקום מאושר/)
    // "מקום מאושר" and "שריון מקום" never appear un-negated in marketing copy.
    for (const phrase of ['מקום מאושר', 'שריון מקום']) {
      expect(marketing).not.toMatch(
        new RegExp(`(?<!אינה |אינו |ואינה |ואינו |אין |ללא |ולא |לא )${phrase}`),
      )
    }
  })

  it('checks no capacity and reserves nothing', () => {
    expect(byId['sc-sessions'].help).toMatch(/סימון מחזור אינו שריון מקום בו/)
    expect(byId['sc-session-alternative'].help).toMatch(
      /הטופס עצמו אינו מעביר מחזור ואינו מנהל רשימת המתנה/,
    )
    expect(body).toMatch(/הטופס אינו בודק כמה מקומות פנויים במחזור, אינו סוגר מקום/)
    expect(body).toMatch(/אינו מנהל רשימת המתנה ואינו שולח הודעה כשמתפנה מקום/)
  })

  it('asks for an age band and never for a full date of birth or an identity document', () => {
    expect(byId['sc-age-band'].type).toBe('select')
    expect(optionNames('sc-age-band')).toEqual([
      '6-8', '9-11', '12-14', '15-17', 'מתחת ל־6', 'לא בטוח/ה — נשמח לבדוק מולכם',
    ])
    expect(byId['sc-age-band'].help).toMatch(/אל תכתבו תאריך לידה מלא ואל תצרפו תעודה מזהה/)
    // Nothing in the whole form collects a birth date, an ID or a photo.
    expect(properties.some(field => /birth|dob|id-number|photo/.test(field.id))).toBe(false)
    expect(byId['sc-privacy-note'].content).toMatch(
      /צילום של המשתתף\/ת, צילום תעודת זהות או מסמך מזהה, תאריך לידה מלא, היסטוריה רפואית/,
    )
  })

  it('ships no upload, signature, payment or number field at all', () => {
    // A number on a camp form becomes a score or a price the moment two rows
    // sit side by side; the absence is asserted, not merely promised in copy.
    for (const type of ['files', 'signature', 'payment', 'number', 'rating', 'scale']) {
      expect(properties.some(field => field.type === type)).toBe(false)
    }
    expect(body).toMatch(/אינה כוללת שדה חתימה ואינה כוללת שדה העלאת קבצים/)
    expect(body).toMatch(/בתוכנית החינמית העלאת קבצים כבויה/)
  })

  it('offers declining first and keeps every logistics field optional', () => {
    const decision = optionNames('sc-participation-decision')
    expect(decision[0]).toBe('איננו נרשמים בשלב זה')
    expect(byId['sc-participation-decision'].required).toBe(true)
    // A guardian who is not registering must be able to send a complete record
    // without inventing sessions, a schedule, transport or an emergency contact.
    for (const id of [
      'sc-sessions', 'sc-session-alternative', 'sc-experience', 'sc-group-preference',
      'sc-attendance', 'sc-attendance-days', 'sc-arrival-mode', 'sc-pickup-mode',
      'sc-emergency-name', 'sc-emergency-phone', 'sc-emergency-relationship',
      'sc-support-instruction', 'sc-decline-reason', 'sc-contact-pref', 'sc-notes',
    ]) {
      expect(byId[id].required).toBe(false)
    }
    expect(body).toMatch(/וזו תשובה מלאה ולא טופס נטוש/)
  })

  it('requires only the minimum that identifies the request and who is answerable for it', () => {
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'sc-program',
      'sc-participant-name',
      'sc-age-band',
      'sc-guardian-name',
      'sc-guardian-relationship',
      'sc-guardian-phone',
      'sc-guardian-email',
      'sc-policy-version',
      'sc-policy-read',
      'sc-participation-decision',
      'sc-request-date',
    ])
  })

  it('states plainly that the emergency contact is a condition of confirmation, not of sending', () => {
    expect(byId['sc-emergency-name'].required).toBe(false)
    expect(byId['sc-emergency-name'].help).toMatch(
      /<strong>מפעיל המחנה לא יאשר מקום בלי איש קשר לחירום<\/strong>/,
    )
    expect(byId['sc-emergency-phone'].help).toMatch(/רשות בשלב הבקשה, ונדרש לאישור מקום/)
    expect(fallback.structure.submitted_text).toMatch(/ישלים איתכם איש קשר לחירום/)
    // The platform has no conditional requiredness, and the copy refuses to
    // imply a capability that does not exist.
    expect(body).toMatch(/הפלטפורמה אינה תומכת בשדה חובה מותנה/)
  })

  it('describes arrival and collection without becoming a pickup authorization', () => {
    expect(optionNames('sc-arrival-mode')).toContain('בהסעה מאורגנת של המחנה')
    expect(optionNames('sc-pickup-mode')).toContain('נאסף/ת בידי הורה או אפוטרופוס')
    expect(byId['sc-pickup-mode'].help).toMatch(
      /אישור לאדם אחר לאסוף את המשתתף\/ת אינו נעשה בטופס הזה/,
    )
    expect(byId['sc-pickup-note'].content).toMatch(/הרשאה לאדם מסוים לאסוף את המשתתף\/ת היא רשומה נפרדת/)
    expect(byId['sc-pickup-note'].content).toMatch(/אל תכתבו כאן פרטים של מלווים/)
  })

  it('keeps the practical instruction free of medical history', () => {
    expect(byId['sc-support-instruction'].help).toMatch(
      /הוראה קצרה שעוזרת ביום־יום — ולא מידע רפואי/,
    )
    expect(byId['sc-support-instruction'].multi_lines).toBe(true)
    expect(byId['sc-notes'].help).toMatch(/אין לכתוב כאן מידע רפואי או פרטי אנשים אחרים/)
    expect(body).toMatch(/לא לכתוב היסטוריה רפואית, אבחנות, תרופות או מסמכים רפואיים/)
  })

  it('claims no eligibility, medical clearance, payment or verified guardianship', () => {
    expect(byId['sc-experience'].help).toMatch(
      /הטופס אינו קובע זכאות ואינו פוסל השתתפות על סמך התשובה הזו/,
    )
    expect(byId['sc-guardian-relationship'].help).toMatch(
      /הטופס אינו מאמת אפוטרופסות ואינו בודק רישום משפטי/,
    )
    expect(byId['sc-policy-read'].help).toMatch(/אינו מהווה חתימה עליו/)
    expect(fallback.structure.submitted_text).toMatch(
      /לא בדק תפוסה, לא שריין מקום, לא אישר גיל, לא גבה תשלום ולא אישר התאמה רפואית להשתתפות/,
    )
  })

  it('never prefills the request date', () => {
    expect(byId['sc-request-date'].type).toBe('date')
    expect(byId['sc-request-date'].required).toBe(true)
    expect(byId['sc-request-date'].prefill_today).toBe(false)
    expect(byId['sc-request-date'].help).toMatch(/הטופס אינו ממלא אותו עבורכם/)
  })

  it('uses a plain-text phone input so an Israeli number can be written the way people write it', () => {
    for (const id of ['sc-guardian-phone', 'sc-emergency-phone']) {
      expect(byId[id].type).toBe('phone_number')
      expect(byId[id].use_simple_text_input).toBe(true)
    }
    expect(byId['sc-guardian-phone'].required).toBe(true)
    expect(byId['sc-guardian-email'].type).toBe('email')
    expect(byId['sc-guardian-email'].required).toBe(true)
  })

  it('lets a guardian ask for more than one session and say what happens if one is full', () => {
    expect(byId['sc-sessions'].type).toBe('multi_select')
    expect(optionNames('sc-sessions')).toContain('כל המחזורים שיתאפשרו')
    expect(optionNames('sc-session-alternative')).toEqual([
      'להמתין למקום שיתפנה באותו מחזור',
      'לעבור למחזור חלופי לפי מה שפנוי',
      'לעבור למחזור חלופי רק אחרי אישור טלפוני שלנו',
      'לבטל את הבקשה',
    ])
  })

  it('gives every field a stable id, a supported type and complete nested options', () => {
    const ids = properties.map(field => field.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('sc-'))).toBe(true)
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'date', 'checkbox', 'email', 'phone_number'])
    for (const field of properties) {
      expect(supported.has(field.type)).toBe(true)
      const choice = field.select ?? field.multi_select
      if (!choice) continue
      expect(choice.id).toBe(field.id)
      expect(choice.options.length).toBeGreaterThan(1)
      for (const option of choice.options) {
        expect(option.id.startsWith(`${field.id}-`)).toBe(true)
        expect(option.name.length).toBeGreaterThan(0)
      }
      expect(new Set(choice.options.map(option => option.id)).size).toBe(choice.options.length)
    }
  })

  it('carries a complete structure and a success screen that describes what was recorded', () => {
    expect(Object.keys(fallback.structure).sort()).toEqual([
      'layout_rtl', 'presentation_style', 'properties', 're_fill_button_text',
      're_fillable', 'submit_button_text', 'submitted_text', 'title',
    ])
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שליחת הבקשה')
    expect(fallback.structure.submitted_text).toMatch(/נשמרו המחזורים שביקשתם, טווח הגיל/)
    expect(fallback.structure.submitted_text).toMatch(
      /אם סימנתם שאינכם נרשמים בשלב זה, נשמרה בדיוק ההודעה הזו ולא נרשמה השתתפות/,
    )
  })

  it('keeps taxonomy, neighbours and page content inside the intended scope', () => {
    expect(fallback.types).toEqual(['registration_forms', 'consent_forms'])
    expect(fallback.industries).toEqual(['summer_camps_forms', 'sports_forms'])
    expect(fallback.related_templates).toEqual([
      'student-enrollment-application-form-template',
      'field-trip-permission-slip-form-template',
      'gaming-tournament-registration-form-template',
      'annual-activity-registration-form-template',
    ])
    expect(fallback.slug).toBe(slug)
    expect((fallback.description.match(/<h2>/g) ?? []).length).toBe(9)
    expect(fallback.questions).toHaveLength(9)
    // A field trip permission slip authorises one outing; this asks for sessions.
    expect(body).toMatch(/אישור הורים לטיול מאשר <strong>יציאה אחת<\/strong>/)
  })

  it('stays inside the desktop SERP budgets', () => {
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.short_description.length).toBeLessThanOrEqual(160)
    expect(allHelp).not.toMatch(/lorem|TODO|FIXME/i)
  })
})
