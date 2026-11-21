import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback } from '../support/template-content.js'

const slug = 'childcare-incident-record-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const marketing = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('childcare incident record template defaults', () => {
  it('never presents a saved record as a notification to anyone', () => {
    // The dangerous misreading is a setting believing the submit button told
    // the guardian. Every surface denies it in the affirmative.
    expect(fallback.structure.submitted_text).toContain('<strong>הטופס לא הודיע לאיש.</strong>')
    expect(fallback.structure.submitted_text).toMatch(
      /הוא לא התקשר להורה, לא שלח הודעה, לא הזעיק גורם רפואי ולא דיווח לרשות/,
    )
    expect(byId['ci-intro'].content).toMatch(/הרשומה אינה מודיעה לאיש ואינה דוח רשמי/)
    expect(byId['ci-contact-note'].content).toMatch(/הטופס עצמו אינו יוצר קשר עם איש/)
    expect(body).toMatch(/<strong>הטופס שומר רשומה פנימית בלבד ואינו מודיע לאיש\.<\/strong>/)
    for (const phrase of ['הודעה להורה', 'דוח רשמי']) {
      expect(marketing).not.toMatch(
        new RegExp(`(?<!אינה |אינו |ואינה |ואינו |אין |ללא |ולא |לא )${phrase}`),
      )
    }
  })

  it('keeps an unanswered contact attempt distinguishable from a notified guardian', () => {
    // This is the single guarantee that makes the template safe to publish.
    expect(byId['ci-guardian-contact-status'].required).toBe(true)
    expect(optionNames('ci-guardian-contact-status')).toEqual([
      'שוחחנו והמידע נמסר במלואו',
      'ההורה נכח/ה במקום ועודכן/ה פנים אל פנים',
      'הושארה הודעה וטרם התקבל מענה',
      'ניסינו ולא הצלחנו להשיג',
      'טרם ניסינו ליצור קשר',
      'ההורה יעודכן/תעודכן במסירת סוף היום',
    ])
    // Four of the six outcomes are explicitly not a completed notification, and
    // none of them can be read as one.
    const notNotified = optionNames('ci-guardian-contact-status').slice(2)
    expect(notNotified).toHaveLength(4)
    for (const option of notNotified) {
      expect(option).not.toMatch(/נמסר במלואו|עודכן\/ה פנים אל פנים/)
    }
    expect(fallback.structure.submitted_text).toMatch(
      /ניסיון שלא הושלם, ולא הורה שעודכן/,
    )
    expect(byId['ci-contact-note'].content).toMatch(/ניסיון ליצור קשר אינו יידוע שבוצע/)
    expect(body).toMatch(/ניסיון ליצור קשר אינו הורה שעודכן/)
  })

  it('refuses to let the conversation field be filled when no conversation happened', () => {
    expect(byId['ci-guardian-response'].required).toBe(false)
    expect(byId['ci-guardian-response'].help).toMatch(
      /אם לא התקיימה שיחה, השאירו ריק — אין למלא כאן מה שהייתם אומרים/,
    )
    // The follow-up owner is required precisely because an attempt can be open.
    expect(byId['ci-followup-owner'].required).toBe(true)
    expect(optionNames('ci-followup-status')).toContain('נותרה השלמת יידוע להורה')
    expect(byId['ci-next-attempt'].help).toMatch(/שדה זה אינו קובע תזכורת ואינו מפעיל דבר/)
  })

  it('separates what was observed from what a third party reported', () => {
    expect(byId['ci-knowledge-source'].required).toBe(true)
    expect(optionNames('ci-knowledge-source')).toEqual([
      'ראיתי במו עיניי מתחילתו',
      'ראיתי חלק מהאירוע',
      'הגעתי מיד אחרי והתרשמתי מהמצב',
      'דווח לי בידי איש/אשת צוות אחר/ת',
      'דווח לי בידי הילד/ה',
      'דווח לי בידי אדם אחר',
    ])
    // The account of another staff member lives in its own field, never merged
    // into the reporter's factual description.
    expect(byId['ci-witness-account'].id).not.toBe(byId['ci-description'].id)
    expect(byId['ci-witness-account'].help).toMatch(/מופרד מהתיאור שלכם/)
    expect(byId['ci-source-note'].content).toMatch(/מה ראיתם ומה סיפרו לכם — שני דברים שונים/)
    expect(body).toMatch(/רשומה שמערבבת תצפית ישירה עם שמועה/)
  })

  it('separates the action taken from the observation and from the contact outcome', () => {
    for (const id of ['ci-description', 'ci-observed-outcome', 'ci-actions-taken', 'ci-guardian-contact-status']) {
      expect(byId[id]).toBeDefined()
    }
    expect(byId['ci-actions-taken'].required).toBe(true)
    expect(byId['ci-actions-taken'].help).toMatch(/אם לא נדרשה פעולה מעבר להשגחה, כתבו זאת במפורש/)
    expect(byId['ci-action-note'].content).toMatch(/פעולות שבוצעו, לא פעולות שהומלצו/)
    expect(byId['ci-actions-by'].required).toBe(false)
  })

  it('records an observation rather than a medical diagnosis', () => {
    expect(byId['ci-observed-outcome'].type).toBe('select')
    expect(optionNames('ci-observed-outcome')).toEqual([
      'ללא סימן נראה לעין',
      'אדמומיות או שריטה שטחית',
      'נפיחות או חבורה',
      'בכי או מצוקה שנרגעו תוך זמן קצר',
      'מצוקה שנמשכה מעבר לזמן קצר',
      'לא ניתן היה להעריך',
    ])
    expect(byId['ci-observed-outcome'].help).toMatch(/תיאור תצפיתי בלבד של מה שנראה, ולא הערכה רפואית/)
    expect(byId['ci-description'].help).toMatch(/הימנעו מאבחנה רפואית, מהאשמה ומהערכת אשם/)
    expect(byId['ci-first-aid'].help).toMatch(/הטופס אינו נותן הנחיה רפואית/)
    expect(properties.some(field => /diagnos|severity|injury-grade/.test(field.id))).toBe(false)
    expect(body).toMatch(/אבחנה שנרשמה בטעות מלווה את התיק/)
  })

  it('says the safeguarding procedure comes first and never waits on a submission', () => {
    expect(byId['ci-intro'].content).toMatch(/<strong>קודם הנוהל, אחר כך הטופס\.<\/strong>/)
    expect(byId['ci-intro'].content).toMatch(/אין כאן שום הוראה דחופה שממתינה לשליחה/)
    expect(byId['ci-procedure-confirm'].type).toBe('checkbox')
    expect(byId['ci-procedure-confirm'].required).toBe(true)
    expect(byId['ci-procedure-confirm'].help).toMatch(/הסימון הוא הצהרה של הממלא\/ת, והטופס אינו בודק אותו/)
    expect(body).toMatch(/אין מצב שבו אי־מילוי הטופס מעכב טיפול/)
  })

  it('claims no statutory report, no dispatch and no assignment of blame', () => {
    expect(byId['ci-followup-note'].content).toMatch(
      /אינה דוח סטטוטורי, אינה ממלאת חובת דיווח, אינה קובעת אשם או ממצא רפואי ואינה מודיעה לאיש/,
    )
    expect(byId['ci-external-help'].help).toMatch(/הטופס עצמו אינו מזעיק אף גורם/)
    expect(body).toMatch(/אינה ממלאת חובת דיווח למפקח\/ת, לרשות מקומית, למשרד ממשלתי או למבטח/)
  })

  it('never invites a photograph of a child and ships no upload field', () => {
    for (const type of ['files', 'signature', 'payment', 'number', 'rating', 'scale']) {
      expect(properties.some(field => field.type === type)).toBe(false)
    }
    expect(body).toMatch(/אין בתבנית שדה העלאת קבצים/)
    expect(body).toMatch(/צילום גופו של ילד\/ה הוא מידע רגיש במיוחד/)
    expect(body).toMatch(/בתוכנית החינמית שבה העלאת קבצים כבויה/)
  })

  it('never asks for the identity of another child', () => {
    expect(optionNames('ci-other-children')).toEqual([
      'לא', 'כן, ותועדו ברשומה נפרדת', 'כן, וטרם תועדו ברשומה נפרדת', 'לא ידוע',
    ])
    expect(byId['ci-other-children'].help).toMatch(/בלי לזהות אף ילד\/ה אחר\/ת/)
    expect(byId['ci-child-reference'].help).toMatch(/אין לרשום כאן שמות של ילדים אחרים/)
    expect(byId['ci-reported-by'].help).toMatch(/אין לרשום שם של ילד\/ה אחר\/ת/)
    expect(byId['ci-notes'].help).toMatch(/אין לכתוב כאן אבחנה רפואית, הערכת אשם או פרטים מזהים של ילדים אחרים/)
  })

  it('prefers an internal child identifier over a full name', () => {
    expect(byId['ci-child-reference'].required).toBe(true)
    expect(byId['ci-child-reference'].help).toMatch(
      /אם יש לכם מספר ילד\/ה פנימי, עדיף להשתמש בו על פני שם מלא/,
    )
    expect(properties.some(field => /child-id-number|child-dob|birth/.test(field.id))).toBe(false)
  })

  it('requires only the minimum that makes the record a record', () => {
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'ci-program',
      'ci-child-reference',
      'ci-event-date',
      'ci-event-location',
      'ci-reporting-staff-name',
      'ci-knowledge-source',
      'ci-description',
      'ci-observed-outcome',
      'ci-actions-taken',
      'ci-guardian-contact-status',
      'ci-followup-owner',
      'ci-procedure-confirm',
      'ci-record-date',
    ])
  })

  it('keeps every escalation detail optional so a minor event needs no invention', () => {
    // A child who tripped, cried for a moment and carried on must produce a
    // complete, honest record without first aid or an outside referral.
    for (const id of [
      'ci-child-group', 'ci-event-time', 'ci-reporting-staff-role', 'ci-reported-by',
      'ci-other-children', 'ci-first-aid', 'ci-external-help', 'ci-witness-staff',
      'ci-witness-account', 'ci-guardian-contact-time', 'ci-guardian-contact-method',
      'ci-guardian-response', 'ci-next-attempt', 'ci-followup-status', 'ci-notes',
    ]) {
      expect(byId[id].required).toBe(false)
    }
    expect(optionNames('ci-first-aid')[0]).toBe('לא נדרשה ולא ניתנה')
    expect(optionNames('ci-external-help')[0]).toBe('לא נדרשה פנייה')
    // The platform does support conditional "required" (logic action
    // `require-answer`); this template simply does not use it.
    expect(body).toMatch(/התבנית אינה משתמשת בחובה מותנית/)
    expect(body).not.toMatch(/הפלטפורמה אינה תומכת בחובה מותנית/)
  })

  it('keeps the event date and the recording date apart and prefills neither', () => {
    for (const id of ['ci-event-date', 'ci-record-date']) {
      expect(byId[id].type).toBe('date')
      expect(byId[id].required).toBe(true)
      expect(byId[id].prefill_today).toBe(false)
    }
    expect(byId['ci-event-date'].help).toMatch(/ולא התאריך שבו אתם ממלאים את הטופס/)
    expect(byId['ci-record-date'].help).toMatch(/הטופס אינו ממלא אותו עבורכם/)
    // Time of the event is free text so an uncertain hour can stay uncertain.
    expect(byId['ci-event-time'].type).toBe('text')
    expect(byId['ci-event-time'].help).toMatch(/במקום לנחש שעה מדויקת/)
  })

  it('gives every field a stable id, a supported type and complete nested options', () => {
    const ids = properties.map(field => field.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('ci-'))).toBe(true)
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
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שמירת הרשומה')
    expect(fallback.structure.submitted_text).toMatch(/מקור הידיעה, תיאור העובדות, מה שנצפה בפועל/)
  })

  it('keeps taxonomy, neighbours and page content inside the intended scope', () => {
    expect(fallback.types).toEqual(['incident_report_forms', 'report_forms'])
    expect(fallback.industries).toEqual(['education_forms'])
    expect(fallback.related_templates).toEqual([
      'child-pickup-authorization-form-template',
      'student-absence-reporting-form-template',
      'shift-handover-report-form-template',
    ])
    expect(fallback.slug).toBe(slug)
    expect((fallback.description.match(/<h2>/g) ?? []).length).toBe(10)
    expect(fallback.questions).toHaveLength(9)
  })

  it('demands restricted access and a privacy review before publication', () => {
    expect(byId['ci-followup-note'].content).toMatch(
      /הגבילו את הגישה לתשובות ואת משך שמירתן/,
    )
    expect(body).toMatch(/אל תפרסמו את הטופס בקישור ציבורי פתוח כמסלול קבע/)
    expect(body).toMatch(/בדיקה של גורם מוסמך בפרטיות ובעבודה עם קטינים/)
  })

  it('stays inside the desktop SERP budgets', () => {
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.short_description.length).toBeLessThanOrEqual(160)
    expect(allHelp).not.toMatch(/lorem|TODO|FIXME/i)
  })
})
