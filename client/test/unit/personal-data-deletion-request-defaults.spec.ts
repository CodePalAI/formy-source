import { describe, expect, it } from 'vitest'
import content from '~/data/templates/content/personal-data-deletion-request-form-template.json'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { templateContentFileError } from '~/lib/templates/template-content-files.mjs'
import { getTemplatePageFallback } from '../support/template-content.js'

const slug = 'personal-data-deletion-request-form-template'
// The owned record as the page renders it (content file `template`, plus the image).
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const allText = `${body} ${allHelp} ${fallback.structure.submitted_text} ${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('personal data deletion request template defaults', () => {
  it('never lets a received request read as data that was deleted, corrected or handed over', () => {
    // The one misreading that would make this template harmful: a person
    // believing the submit button erased them. Every surface denies it.
    expect(fallback.structure.submitted_text).toContain(
      '<strong>שליחת הטופס לא מחקה, לא תיקנה ולא מסרה שום מידע.</strong>',
    )
    expect(fallback.structure.submitted_text).toMatch(/הבקשה התקבלה ונרשמה/)
    expect(fallback.structure.submitted_text).toMatch(
      /אינו ניגש למערכות, אינו מוחק רשומות, אינו מסיר מרשימות דיוור ואינו סוגר חשבון/,
    )
    expect(byId['pd-intro'].content).toContain(
      '<strong>הטופס הזה רושם בקשה. הוא אינו מוחק, מתקן או מוסר מידע.</strong>',
    )
    expect(byId['pd-limits-note'].content).toMatch(
      /שליחת הטופס אינה מוחקת, מתקנת או מוסרת מידע ואינה מפעילה תהליך אוטומטי/,
    )
    expect(body).toMatch(/<strong>הטופס רושם בקשה בלבד\.<\/strong>/)
  })

  it('bans the dangerous claims from every surface unless they are negated', () => {
    // A claim like "מחיקה מגיבויים" is legitimate only inside a denial, and the
    // denial verb sits between the negation and the phrase ("ואינה מצהירה על"),
    // so the whole preceding clause is checked rather than the adjacent word.
    const negation = /(^|[\s>.,])(אינה|אינו|אינם|אין|ללא|לא)([\s]|$)/
    for (const phrase of ['המידע נמחק', 'מחיקה מגיבויים']) {
      const scan = new RegExp(phrase, 'g')
      let hits = 0
      let match = scan.exec(allText)
      while (match) {
        hits += 1
        const clause = allText.slice(Math.max(0, match.index - 60), match.index)
        expect(clause, `un-negated "${phrase}" near: ${clause}`).toMatch(negation)
        match = scan.exec(allText)
      }
      expect(hits).toBeLessThanOrEqual(4)
    }
    // "עומד בדרישות הדין" is deliberately excluded from that scan: it appears
    // un-negated inside the FAQ question that asks whether the template makes
    // an organisation compliant, where a window check would pass on the
    // preceding answer's negation rather than on anything meaningful. The
    // denial in its own answer is asserted directly instead.
    expect(fallback.questions.map(entry => entry.question)).toContain(
      'האם התבנית הופכת את הארגון לעומד בדרישות הדין?',
    )
    expect(body).toMatch(/ואינה הופכת ארגון לעומד בדרישות הדין/)
    // And the affirmative erasure promise must not exist at all.
    expect(allText).not.toMatch(/נמחק בהצלחה|המחיקה בוצעה|המידע הוסר לצמיתות/)
  })

  it('names a real follow-up contact instead of implying the form answers', () => {
    // Exit criterion: the acknowledgement identifies the real follow-up contact.
    expect(byId['pd-privacy-contact'].type).toBe('nf-text')
    expect(byId['pd-privacy-contact'].content).toMatch(
      /\[להחלפה לפני הפרסום: שם, תפקיד וכתובת דואר אלקטרוני אמיתיים\]/,
    )
    expect(byId['pd-privacy-contact'].content).toMatch(
      /שולח את הפונה לכתובת שאינה קיימת/,
    )
    expect(fallback.structure.submitted_text).toMatch(
      /התשובה תגיע מאיש הקשר לפרטיות שמופיע בראש הטופס, ולא ממסך זה/,
    )
    expect(body).toMatch(/החליפו את בלוק איש הקשר לפרטיות שבראש הטופס/)
  })

  it('lets a requester submit without any identity document or password', () => {
    // Exit criterion: no sensitive identity uploads are required or invited.
    expect(properties.some(field => field.type === 'file')).toBe(false)
    expect(properties.some(field => /signature/i.test(field.type))).toBe(false)
    for (const field of properties) {
      expect(field.name).not.toMatch(/תעודת זהות|דרכון|סיסמה|צילום מסמך/)
    }
    expect(byId['pd-identity-note'].content).toMatch(
      /אין בטופס שדה העלאת קבצים, ואין לרשום בשדות הטקסט מספר תעודת זהות/,
    )
    expect(byId['pd-intro'].content).toContain(
      '<strong>אין להעלות לכאן צילומי תעודות או סיסמאות.</strong>',
    )
    expect(byId['pd-subject-reference'].help).toMatch(/אין לרשום כאן מספר תעודת זהות/)
  })

  it('does not force unnecessary data as the price of asking for privacy help', () => {
    // Only the reply address is mandatory among the contact fields.
    expect(byId['pd-contact-email'].type).toBe('email')
    expect(byId['pd-contact-email'].required).toBe(true)
    expect(byId['pd-contact-email'].help).toMatch(/כדי שאפשר יהיה בכלל להשיב לכם/)
    for (const id of ['pd-contact-phone', 'pd-preferred-channel', 'pd-account-reference',
      'pd-service-concerned', 'pd-known-locations', 'pd-time-period', 'pd-request-reason',
      'pd-conversation-channel', 'pd-conversation-when']) {
      expect(byId[id].required).toBe(false)
    }
    expect(byId['pd-account-reference'].help).toMatch(
      /אין צורך לחפש מזהה שאינכם מחזיקים/,
    )
    expect(byId['pd-request-reason'].help).toContain(
      '<strong>אין חובה למלא את השדה הזה.</strong>',
    )
    // "I do not know how you hold my data" must be a first-class answer.
    expect(optionNames('pd-relationship')).toContain('לא ידוע לי כיצד המידע הגיע אליכם')
    expect(optionNames('pd-known-locations')).toContain('אינני יודע/ת')
  })

  it('separates inspection, a conversation copy, correction, deletion and a marketing opt-out', () => {
    expect(byId['pd-request-type'].required).toBe(true)
    expect(optionNames('pd-request-type')).toEqual([
      'עיון במידע שמוחזק עליי',
      'עותק של שיחה שלי עם הארגון (צ\'אט, וואטסאפ או שיחה מוקלטת)',
      'תיקון מידע שאינו נכון, שלם, ברור או מעודכן',
      'מחיקת מידע מסוים בלבד',
      'מחיקת כל המידע האישי שמוחזק עליי',
      'הפסקת דיוור ופניות שיווקיות בלבד',
      'לא בטוח/ה, אשמח להסבר על האפשרויות',
    ])
    // The scope itself is written by the requester, not picked from a list.
    expect(byId['pd-scope-description'].required).toBe(true)
    expect(byId['pd-scope-description'].multi_lines).toBe(true)
    expect(byId['pd-scope-note'].content).toMatch(
      /ההיקף הוא החלק החשוב בבקשה, והוא נקבע במילים שלכם ולא ברשימה סגורה/,
    )
  })

  it('records an agent request without pretending the authorisation was approved', () => {
    expect(byId['pd-submitting-as'].required).toBe(true)
    expect(optionNames('pd-submitting-as')).toEqual([
      'בשמי',
      'כהורה או אפוטרופוס/ית',
      'כמייצג/ת משפטי/ת',
      'מכוח הרשאה מאותו אדם',
      'בשם ארגון או גוף',
    ])
    for (const id of ['pd-agent-name', 'pd-agent-relationship', 'pd-subject-reference']) {
      expect(byId[id].required).toBe(false)
    }
    expect(byId['pd-agent-note'].content).toContain(
      '<strong>אינו הרשאה ואינו ייפוי כוח</strong>',
    )
    expect(byId['pd-agent-note'].content).toMatch(
      /בקשה בשם אחר נשארת בקשה שממתינה לבדיקה/,
    )
    expect(byId['pd-agent-relationship'].help).toMatch(/אין לצרף כאן מסמכי הרשאה/)
  })

  it('requires an explicit acknowledgement that follow-up may be needed', () => {
    expect(byId['pd-followup-ack'].type).toBe('checkbox')
    expect(byId['pd-followup-ack'].required).toBe(true)
    expect(byId['pd-followup-ack'].help).toMatch(
      /שהמידע אינו נמחק, מתוקן או נמסר בשליחה, שהזהות וההיקף נבדקים בנפרד/,
    )
    expect(byId['pd-followup-ack'].help).toMatch(/שייתכן שיפנו אליכם לבירור נוסף/)
    expect(fallback.structure.submitted_text).toMatch(
      /ייתכן שתידרש פנייה נוספת אליכם לבירור זהות או היקף/,
    )
  })

  it('promises no deadline in the form, no verification and no vendor or backup erasure', () => {
    expect(byId['pd-limits-note'].content).toMatch(
      /אינו מאמת זהות, אינו מתחייב ללוח זמנים/,
    )
    expect(byId['pd-limits-note'].content).toMatch(
      /ואינו מצהיר על מחיקה מגיבויים או ממערכות של ספקים/,
    )
    expect(byId['pd-limits-note'].content).toMatch(
      /יש מידע שהארגון נדרש או רשאי להמשיך להחזיק/,
    )
    // The declared date is not what the regulations count from: they count
    // from receipt, which the submission itself records.
    expect(byId['pd-request-date'].type).toBe('date')
    expect(byId['pd-request-date'].required).toBe(true)
    expect(byId['pd-request-date'].prefill_today).toBe(false)
    expect(byId['pd-request-date'].help).toMatch(/ואינו מתחייב ללוח זמנים/)
    expect(byId['pd-request-date'].help).toMatch(
      /המועדים שבתקנות נספרים מהיום שבו הארגון קיבל את הבקשה, ומועד הקבלה נשמר אצלו עם ההגשה/,
    )
    expect(body).toMatch(/אינו מציג תג עמידה ברגולציה/)
    expect(body).toMatch(/הטופס לא סופר ימים ולא שולח תזכורת/)
  })

  it('maps each request type to the rule it rests on, with the deadlines from the regulations', () => {
    const privacyLaw = 'https://www.nevo.co.il/law_html/law00/71631.htm'
    const inspectionRegs = 'https://www.nevo.co.il/law_html/law00/71632.htm'
    expect(body).toContain(`<a href="${privacyLaw}">סעיף 13(א) לחוק הגנת הפרטיות</a>`)
    expect(body).toContain(`href="${inspectionRegs}"`)
    expect(body).toContain('href="https://fs.knesset.gov.il/17/law/17_lsr_299991.pdf"')
    for (const rule of ['סעיף 13(א)', 'סעיף 13(ב)', 'סעיף 14(א)', 'סעיף 17ו(ב)', 'סעיף 30א(ד)']) {
      expect(body).toContain(rule)
    }
    expect(body).toMatch(/בחוק הגנת הפרטיות אין זכות כללית לדרוש מחיקה של כל מידע/)
    expect(body).toMatch(/במועד שחל תוך 30 יום \(תקנה 2\(א\)\)/)
    expect(body).toMatch(/מי שמסרב מודיע על כך תוך 21 יום/)
    expect(body).toMatch(/מי שמסרב מודיע על כך תוך 30 יום/)
    expect(body).toMatch(/תוך 30 יום מהודעת הסירוב \(תקנה 8\)/)
    expect(body).toMatch(/את התעודה מציגים במעמד העיון, ולא שולחים אותה בטופס/)
    expect(body).toMatch(/הסעיפים והתקנות נבדקו ב-6 בנובמבר 2026/)
  })

  it('takes a conversation copy as an inspection request with two fields shown only for it', () => {
    const conversation = 'עותק של שיחה שלי עם הארגון (צ\'אט, וואטסאפ או שיחה מוקלטת)'
    const ids = properties.map(field => field.id)
    expect(ids.slice(ids.indexOf('pd-request-type') + 1, ids.indexOf('pd-request-type') + 3)).toEqual([
      'pd-conversation-channel', 'pd-conversation-when',
    ])
    expect(optionNames('pd-conversation-channel')).toEqual([
      'צ\'אט באתר או באפליקציה', 'וואטסאפ', 'שיחת טלפון', 'אחר',
    ])
    expect(byId['pd-conversation-when'].type).toBe('text')
    for (const id of ['pd-conversation-channel', 'pd-conversation-when']) {
      expect(byId[id].hidden).toBe(true)
      expect(byId[id].logic.actions).toEqual(['show-block'])
      const [condition] = byId[id].logic.conditions.children
      expect(condition.identifier).toBe('pd-request-type')
      expect(condition.value.operator).toBe('equals')
      // The show logic compares the stored option name, character for character.
      expect(condition.value.value).toBe(conversation)
      expect(optionNames('pd-request-type')).toContain(condition.value.value)
    }
  })

  it('keeps its distance from account closure and subscription cancellation', () => {
    expect(fallback.related_templates).toEqual([
      'subscription-cancellation-request-form-template',
      'customer-information-update-form-template',
    ])
    // Since the account closure template merged into the cancellation one
    // (item 10), closing and cancelling share a form; a privacy request doesn't.
    expect(body).toMatch(/ולכן הן עוברות בטופס אחד: טופס בקשת ביטול מנוי/)
    expect(body).toMatch(/ואינה מסיימת שום התקשרות/)
    expect(body).toMatch(/לכן היא נשארת בטופס נפרד/)
    expect(body).not.toMatch(/שלוש בקשות שונות|אל תמזגו את הטפסים/)
  })

  it('gives every field a stable id, a supported type and complete nested options', () => {
    const ids = properties.map(field => field.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('pd-'))).toBe(true)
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

  it('keeps the required set to the minimum that makes a request answerable', () => {
    const required = properties.filter(field => field.required).map(field => field.id)
    expect(required).toEqual([
      'pd-requester-name',
      'pd-contact-email',
      'pd-relationship',
      'pd-request-type',
      'pd-scope-description',
      'pd-submitting-as',
      'pd-followup-ack',
      'pd-request-date',
    ])
    expect(properties.filter(field => field.type === 'nf-text')).toHaveLength(6)
    expect(properties).toHaveLength(27)
  })

  it('carries a complete structure and a success screen that describes what was recorded', () => {
    expect(Object.keys(fallback.structure).sort()).toEqual([
      'language', 'layout_rtl', 'presentation_style', 'properties', 're_fill_button_text',
      're_fillable', 'submit_button_text', 'submitted_text', 'title',
    ])
    expect(fallback.structure.language).toBe('he')
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שליחת הבקשה')
    expect(fallback.structure.submitted_text).toMatch(
      /אופי הקשר לארגון, סוג הבקשה, תיאור ההיקף, בשם מי הבקשה מוגשת ותאריך הפנייה/,
    )
  })

  it('keeps taxonomy and page content inside the intended scope', () => {
    expect(fallback.types).toEqual(['request_forms', 'legal_forms'])
    expect(fallback.industries).toEqual(['it_forms'])
    expect(fallback.slug).toBe(slug)
    expect((fallback.description.match(/<h2>/g) ?? []).length).toBe(12)
    expect(fallback.questions).toHaveLength(8)
    // These three answers repeated a body section, which now carries them.
    for (const repeated of [
      'האם אני חייב/ת לצרף צילום תעודת זהות כדי לשלוח בקשה?',
      'מה קורה אם אין לי מספר לקוח או פרטי חשבון?',
      'האם הטופס מבטיח שהמידע יימחק, ותוך כמה זמן?',
    ]) {
      expect(fallback.questions.map(entry => entry.question)).not.toContain(repeated)
    }
    // An owned template shows its cover, or the neutral site image until it
    // has one (lib/templates/template-cover.js).
    expect(fallback.image_url).toBe('/img/social-preview.jpg')
  })

  it('is a Formy-owned content file that the API serves as it is', () => {
    expect(templateContentFileError(content, slug)).toBeNull()
    expect(isFormyOwned(content)).toBe(true)
    expect(content).toMatchObject({ schema: 1, origin: 'formy', replaced: 'local_only', revamped_at: '2026-11-06' })
    expect(content).not.toHaveProperty('he')
    expect(content).not.toHaveProperty('fallback')
    expect(content.template.slug).toBe(slug)
    expect(fallback.provenance).toEqual({ origin: 'formy', replaced: 'local_only', revamped_at: '2026-11-06' })
  })

  it('demands restricted access and a privacy review before publication', () => {
    expect(body).toMatch(/הגבילו את הגישה לתשובות למעגל מצומצם ומוגדר/)
    expect(body).toMatch(
      /לבדיקה של גורם מוסמך בפרטיות ובדין החל עליכם היא תנאי מקדים לפרסום/,
    )
    expect(body).toMatch(/אינה חוות דעת משפטית/)
  })

  it('stays inside the desktop SERP budgets', () => {
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.short_description.length).toBeLessThanOrEqual(160)
    expect(allHelp).not.toMatch(/lorem|TODO|FIXME/i)
  })
})
