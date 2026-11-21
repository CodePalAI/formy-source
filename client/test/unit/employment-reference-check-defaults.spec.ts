import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'employment-reference-check-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const marketing = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('employment reference check template defaults', () => {
  it('never presents a saved response as a verified background report', () => {
    // The dangerous misreading here is treating one person's impression as a
    // checked fact. Every surface denies it in its own words.
    expect(fallback.structure.submitted_text).toContain(
      '<strong>זו חוות דעת אישית שנשמרה, ולא בדיקת רקע, לא אימות עובדות ולא קביעה שהמועמד/ת מתאים/ה או אינו/ה מתאים/ה.</strong>',
    )
    expect(byId['rf-intro'].content).toContain(
      '<strong>הרשומה היא התרשמות אישית ולא דוח עובדתי מאומת.</strong>',
    )
    expect(byId['rf-limits-note'].content).toMatch(
      /הטופס אינו בודק רקע פלילי או אשראי, אינו מאמת זהות, תפקיד או תאריכים/,
    )
    expect(body).toMatch(/נשמרת חוות דעת אישית של אדם אחד, ולא דוח מאומת/)
    // The affirmative form of each claim never appears un-negated in marketing copy.
    for (const phrase of ['בדיקת רקע', 'אימות עובדות', 'דוח מאומת']) {
      expect(marketing).not.toMatch(
        new RegExp(`(?<!אינו |אינה |ואינו |ואינה |אין |ללא |ולא |לא )${phrase}`),
      )
    }
  })

  it('verifies nothing about the referee and says so where it matters', () => {
    expect(byId['rf-referee-email'].help).toMatch(
      /הטופס אינו מאמת את הכתובת ואינו מוכיח את זהותכם/,
    )
    expect(byId['rf-worked-from'].help).toMatch(/הטופס אינו מאמת את התאריך מול אף מקור/)
    expect(body).toMatch(/הוא אינו מאמת את זהות הממליץ/)
    expect(body).toMatch(/כל אדם עם הקישור יכול למלא אותו, וכתובת דואר אלקטרוני שהוזנה אינה הוכחת זהות/)
  })

  it('computes no score and screens nobody out', () => {
    expect(properties.filter(field => field.type === 'computed')).toHaveLength(0)
    expect(properties.filter(field => /score|rating|rank|fit-level/i.test(field.id))).toHaveLength(0)
    // No numeric field exists at all: a number invites being read as a grade.
    expect(properties.filter(field => field.type === 'number')).toHaveLength(0)
    expect(byId['rf-would-work-again'].help).toContain(
      'שאלה זו אינה מייצרת ציון ואינה משפיעה על שום חישוב',
    )
    expect(fallback.structure.submitted_text).toContain(
      '<strong>הטופס אינו מחשב ציון, אינו מדרג מועמדים, אינו מסנן ואינו מודיע דבר למועמד/ת.</strong>',
    )
    expect(body).toMatch(/<strong>הטופס אינו מחשב ציון, אינו מדרג ממליצים או מועמדים ואינו מסנן אף אחד\.<\/strong>/)
  })

  it('makes declining a first-class, complete answer', () => {
    expect(byId['rf-response-choice']).toMatchObject({ type: 'select', required: true })
    // Declining is offered first, not buried under the cooperative answers.
    expect(optionNames('rf-response-choice')).toEqual([
      'בוחר/ת שלא להשיב לגופו של עניין',
      'משיב/ה רק על נתוני ההעסקה שאני יודע/ת בוודאות',
      'משיב/ה על השאלון במלואו, בגבולות ידיעתי',
    ])
    expect(byId['rf-limited-reason']).toMatchObject({ type: 'text', required: false })
    expect(byId['rf-scope-note'].content).toContain(
      '<strong>כל שדות הדוגמאות וההתרשמות אינם שדות חובה, ואפשר לשלוח את השאלון גם בלי אף אחד מהם.</strong>',
    )
    expect(byId['rf-scope-note'].content).toContain(
      '<strong>הטופס אינו מפעיל עליכם לחץ להשיב, אינו מסמן מענה חלקי כחסר ואינו מדווח למועמד/ת מה כתבתם.</strong>',
    )
    expect(fallback.structure.submitted_text).toMatch(
      /אם נבחר היקף מענה מוגבל או שנבחרה האפשרות שלא להשיב לגופו של עניין, הרשומה נשמרת במלואה בדיוק כך ואינה נחשבת חסרה/,
    )
    expect(body).toContain('<strong>שאלון שנשלח בלי תשובות תוכן הוא הגשה תקינה ולא טיוטה חסרה.</strong>')
  })

  it('keeps every substantive answer optional so the decline path really works', () => {
    // If any of these were required, the decline path would be a dead end and
    // the copy above would be false.
    for (const id of [
      'rf-limited-reason',
      'rf-responsibilities',
      'rf-example-strength',
      'rf-example-difficulty',
      'rf-collaboration',
      'rf-would-work-again',
      'rf-further-contact',
      'rf-worked-to',
      'rf-referee-phone',
      'rf-contact-frequency',
    ]) {
      expect(byId[id].required).toBe(false)
    }
  })

  it('captures the professional relationship and its period', () => {
    expect(byId['rf-relationship']).toMatchObject({ type: 'select', required: true })
    const relations = optionNames('rf-relationship')
    expect(relations).toHaveLength(6)
    expect(relations[0]).toBe('הייתי המנהל/ת הישיר/ה שלו/ה')
    expect(relations).toContain('המועמד/ת היה/הייתה המנהל/ת שלי')
    expect(relations[relations.length - 1]).toBe('קשר מקצועי אחר')
    expect(byId['rf-relationship'].help).toMatch(/הקשר קובע על מה אתם יכולים להעיד/)
    expect(byId['rf-referee-role']).toMatchObject({ type: 'text', required: true })
    expect(byId['rf-referee-role'].help).toMatch(/התפקיד שמילאתם אז, לא התפקיד שלכם היום/)
    expect(byId['rf-referee-org']).toMatchObject({ type: 'text', required: true })
    // The start of the shared period is required; the end is optional because
    // the two may still work together.
    expect(byId['rf-worked-from']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['rf-worked-to']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['rf-worked-to'].help).toMatch(/השאירו ריק אם אתם עדיין עובדים יחד/)
  })

  it('makes the limits of knowledge a required answer', () => {
    expect(byId['rf-not-known']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['rf-not-known'].help).toMatch(/שדה חובה בכוונה/)
    expect(byId['rf-not-known'].help).toMatch(/אם בחרתם שלא להשיב, כתבו זאת כאן/)
    expect(body).toMatch(/<strong>גבול ידיעה שנרשם שווה יותר מהשלמה מנומסת של פערים<\/strong>/)
  })

  it('records the candidate authorization status without ever verifying it', () => {
    expect(byId['rf-candidate-authorized']).toMatchObject({ type: 'select', required: true })
    const consent = optionNames('rf-candidate-authorized')
    expect(consent).toHaveLength(4)
    expect(consent).toContain('לא ידוע לי אם ניתן אישור')
    expect(consent[consent.length - 1]).toBe('לא, לא ניתן אישור ואינני מעוניין/ת להמשיך')
    expect(byId['rf-consent-note'].content).toContain(
      '<strong>הטופס אינו מאמת שהאישור ניתן, אינו שומר עותק שלו ואינו יוצר קשר עם המועמד/ת.</strong>',
    )
    expect(byId['rf-consent-note'].content).toMatch(
      /פנייה סמויה למעסיק נוכחי אינה השימוש שהטופס נועד לו/,
    )
    expect(body).toMatch(/<strong>פנייה סמויה למעסיק נוכחי אינה בגדר השימוש שהטופס נועד לו\.<\/strong>/)
  })

  it('asks no protected-trait, criminal, credit or salary question', () => {
    const everything = `${JSON.stringify(properties)} `
    for (const banned of ['גיל המועמד', 'מצב משפחתי', 'הריון', 'מצב בריאותי', 'שירות צבאי', 'עבר פלילי', 'דירוג אשראי', 'תעודת זהות של המועמד']) {
      expect(everything).not.toContain(banned)
    }
    // The template names the ban positively so a copier knows it was deliberate.
    expect(body).toMatch(
      /אין בשאלון שאלות על גיל, מצב משפחתי, הריון, מצב בריאותי, דת, לאום, מוצא, נטייה מינית, שירות צבאי או חברות בארגון/,
    )
    expect(body).toContain(
      '<strong>אלו אינן שאלות מקצועיות, ואין להוסיף אותן בשדות החופשיים.</strong>',
    )
    expect(byId['rf-intro'].content).toMatch(
      /אין להזין כאן מידע רפואי, מספרי זהות, פרטי שכר או מידע על חייו הפרטיים של המועמד\/ת/,
    )
    expect(byId['rf-collaboration'].help).toMatch(/התרשמות מקצועית בלבד|רלוונטי במיוחד/)
  })

  it('states the one-record-per-referee limit instead of faking a roll-up', () => {
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('מילוי שאלון עבור ממליץ נוסף')
    expect(body).toMatch(/<strong>הגשה נפרדת<\/strong>/)
    expect(body).toMatch(
      /אין בטופס מנגנון שמאגד כמה ממליצים לרשומה אחת, אין השוואה אוטומטית בין תשובות ואין סיכום שנוצר מהן/,
    )
    expect(fallback.structure.submitted_text).toMatch(
      /ממליץ נוסף ממלא הגשה נפרדת, ואין איחוד או השוואה אוטומטית בין הרשומות/,
    )
  })

  it('keeps the free unsigned path and labels the upload limit accurately', () => {
    // Free disables file_upload, so the template ships neither files nor a
    // signature rather than shipping a field most readers cannot use.
    expect(properties.filter(field => field.type === 'files')).toHaveLength(0)
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(body).toMatch(/אין בו שדה חתימה ואין בו העלאת קבצים/)
    expect(body).toMatch(/העלאת קבצים בידי ממלאים דורשת מסלול לייט ומעלה/)
    expect(body).toContain('<strong>חתימה על חוות דעת אינה הופכת אותה לעובדה מאומתת.</strong>')
    expect(byId['rf-declaration']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['rf-declaration'].help).toContain(
      '<strong>אינו חתימה, אינו מזהה אתכם, אינו הופך את התשובה לעובדה מאומתת ואינו ראיה משפטית.</strong>',
    )
  })

  it('never prefills a date a person did not state', () => {
    expect(byId['rf-response-date']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['rf-response-date'].help).toMatch(
      /הטופס אינו ממלא אותו עבורכם, כדי שלא ייווצר תאריך שאיש לא הצהיר עליו/,
    )
    expect(properties.filter(field => field.type === 'date' && field.prefill_today === true)).toHaveLength(0)
  })

  it('names the privacy and equal-opportunity sections instead of deferring to local law', () => {
    expect(byId['rf-limits-note'].content).toContain(
      '<strong>לפני שמפרסמים גרסה משלכם, נכון שגורם מוסמך אצלכם יבדוק אותה מול דיני הפרטיות והעבודה החלים עליכם.</strong>',
    )
    expect(`${body} ${allHelp}`).not.toContain('בדין המקומי')
    expect(body).toMatch(/את זה קובעים חוק הגנת הפרטיות, חוק שוויון ההזדמנויות בעבודה ומדיניות הארגון שלכם/)
    expect(body).toContain('לפי <strong>סעיף 11 לחוק הגנת הפרטיות</strong>')
    expect(body).toContain('לפי <strong>סעיף 2 לחוק שוויון ההזדמנויות בעבודה</strong>')
    expect(body).toMatch(/הבחנה מותרת רק כשהיא מתחייבת מאופי התפקיד או ממהותו/)
    expect(body).toMatch(/הטופס אינו כולל ניהול הרשאות לפי תפקיד/)
  })

  it('opens with the section 11 notice to the referee, right after the intro', () => {
    // The referee is the person asked for personal data, so the notice is
    // addressed to them: voluntary and the result of not answering, purpose,
    // controller and contact, recipients, and access and correction.
    const ids = properties.map(field => field.id)
    expect(ids.indexOf('rf-privacy-notice')).toBe(ids.indexOf('rf-intro') + 1)
    const notice = byId['rf-privacy-notice'].content
    expect(byId['rf-privacy-notice'].type).toBe('nf-text')
    expect(notice).toContain('אין חובה חוקית למסור אותה: מילוי השאלון תלוי ברצונכם ובהסכמתכם, ואם לא תמלאו אותו, המועמדות תיבחן בלי חוות הדעת שלכם.')
    expect(notice).toContain('רק כדי לבחון את המועמדות של [שם המועמד/ת] לתפקיד [התפקיד]')
    expect(notice).toContain('[שם הארגון]')
    expect(notice).toContain('את התשובות רואים רק [בעלי התפקידים שמחליטים על הגיוס]')
    expect(notice).toContain('אתם רשאים לעיין במידע עליכם ולבקש לתקן אותו: פנו אל [שם, וטלפון או אימייל לפניות בנושא פרטיות].')
  })

  it('keeps the published structure stable', () => {
    // 32 with rf-privacy-notice, the section 11 notice added in November 2026.
    expect(properties).toHaveLength(32)
    expect(properties.filter(field => field.required === true)).toHaveLength(17)
    expect(properties.filter(field => field.type === 'nf-text')).toHaveLength(5)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    const ids = properties.map(field => field.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('rf-'))).toBe(true)
    // Every option id is unique and namespaced under its own field.
    for (const field of properties) {
      const options = (field.select ?? field.multi_select)?.options
      if (!options) continue
      expect(new Set(options.map(option => option.id)).size).toBe(options.length)
      expect(options.every(option => option.id.startsWith(`${field.id}-`))).toBe(true)
    }
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['recommendation_forms', 'questionnaire_templates'])
    expect(fallback.industries).toEqual(['human_resources_forms'])
    expect(fallback.related_templates).toEqual([
      'job-application-form-template',
      'employee-performance-appraisal-form-template',
      'employment-confirmation-letter-template',
    ])
    expect(body).toMatch(/טופס מועמדות ממולא בידי המועמד\/ת עצמו\/ה, והוא דיווח עצמי/)
    expect(body).toMatch(/שהוא מסמך פנימי של המעסיק ולא עדות של גורם חיצוני/)
    expect(body).toMatch(/שהוא הצהרה עובדתית חתומה ולא חוות דעת/)
    expect(body).toMatch(
      /שלושת אלה אינם שואלים על הקשר המקצועי בין ממליץ למועמד, על גבולות ידיעה או על היקף מענה/,
    )
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(32)
    const localizedById = Object.fromEntries(localized.structure.properties.map(field => [field.id, field]))
    // Localization must not relax the decline declaration or the knowledge
    // limits into optional fields, nor reorder the decline option away from
    // the front of the list.
    expect(localizedById['rf-response-choice']).toMatchObject({ type: 'select', required: true })
    expect(localizedById['rf-response-choice'].select.options).toHaveLength(3)
    expect(localizedById['rf-response-choice'].select.options[0].id).toBe('rf-response-choice-1')
    expect(localizedById['rf-response-choice'].select.options[0].name).toBe('בוחר/ת שלא להשיב לגופו של עניין')
    expect(localizedById['rf-not-known']).toMatchObject({ type: 'text', required: true })
    expect(localizedById['rf-candidate-authorized']).toMatchObject({ type: 'select', required: true })
    expect(localizedById['rf-candidate-authorized'].select.options).toHaveLength(4)
    expect(localizedById['rf-declaration']).toMatchObject({ type: 'checkbox', required: true })
    expect(localizedById['rf-example-strength'].required).toBe(false)
    expect(localizedById['rf-relationship'].select.options).toHaveLength(6)
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toBe('/img/templates/photo-1559526324-4b87b5e36e44.jpg')
    expect(fallback.publicly_listed).toBe(true)
    expect(allHelp.length).toBeGreaterThan(1500)
  })
})
