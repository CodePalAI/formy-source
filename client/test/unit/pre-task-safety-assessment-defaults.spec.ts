import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'pre-task-safety-assessment-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const marketing = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('pre-task safety assessment template defaults', () => {
  it('never presents a saved record as a permit or a safety approval', () => {
    // The single most dangerous misreading of this template would be treating a
    // saved row as authorisation to start work. Every surface denies it.
    expect(fallback.structure.submitted_text).toContain(
      '<strong>זו רשומה שנשמרה, ולא היתר עבודה, לא אישור בטיחות ולא קביעה שהעבודה בטוחה או מותרת.</strong>',
    )
    expect(byId['ps-intro'].content).toContain(
      '<strong>הרשומה אינה היתר עבודה, אינה אישור בטיחות ואינה תחליף לנוהלי החירום והבטיחות שלכם.</strong>',
    )
    expect(byId['ps-record-note'].content).toMatch(
      /הטופס אינו מנפיק היתר עבודה, אינו מהווה אישור בטיחות, אינו קובע עמידה בדרישות הדין/,
    )
    expect(byId['ps-decision'].help).toContain(
      '<strong>ההחלטה מתועדת ברשומה; היא אינה היתר עבודה ואינה מחליפה אישור שנדרש לפי הנוהל או לפי הדין.</strong>',
    )
    expect(body).toMatch(/נשמרת רשומה של הערכה, ולא היתר/)
    // The affirmative form of each claim never appears un-negated in marketing copy.
    for (const phrase of ['היתר עבודה', 'אישור בטיחות', 'העבודה בטוחה']) {
      expect(marketing).not.toMatch(
        new RegExp(`(?<!אינו |אינה |ואינו |ואינה |אין |ללא |ולא |לא )${phrase}`),
      )
    }
  })

  it('generates no hazard controls and computes no safe-to-work score', () => {
    // Hazard and control are open text on purpose: only a competent person on
    // site can choose a control, so the form must never offer a menu of them.
    expect(byId['ps-hazard-1']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['ps-control-1']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['ps-control-1'].help).toContain('<strong>זהו האמצעי שלכם, לא המלצה של הטופס.</strong>')
    expect(byId['ps-hazard-note'].content).toContain(
      '<strong>הטופס אינו מציע אמצעי לפי סוג המפגע, אינו יודע מה נדרש באתר שלכם ואינו בודק שהאמצעי שנבחר מספיק.</strong>',
    )
    expect(byId['ps-decision-note'].content).toContain(
      '<strong>הטופס אינו מחשב ציון בטיחות, אינו ממליץ אם להתחיל ואינו הופך החלטה כלשהי לאישור.</strong>',
    )
    expect(byId['ps-work-type'].help).toContain(
      '<strong>הסיווג אינו קובע אילו אמצעים נדרשים ואינו מפעיל שום כלל.</strong>',
    )
    // No computed/score field of any kind exists in the structure.
    expect(properties.filter(field => field.type === 'computed')).toHaveLength(0)
    expect(properties.filter(field => /score|rating|risk-level|safe/i.test(field.id))).toHaveLength(0)
    expect(body).toMatch(/הטופס אינו יוצר המלצות בטיחות ואינו מדרג סיכון/)
  })

  it('keeps an unresolved hazard and a stop decision explicit', () => {
    expect(byId['ps-unresolved']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('ps-unresolved')).toEqual([
      'אין מפגע שנותר ללא אמצעי',
      'נותר מפגע ללא אמצעי מספק',
      'קיים אמצעי חלקי בלבד ונדרשת השלמה לפני התחלה',
    ])
    expect(byId['ps-unresolved'].help).toContain(
      '<strong>רשומה עם מפגע לא פתור נשארת רשומה לא מאושרת, ואינה מוצגת בשום מקום כעבודה שאושרה.</strong>',
    )
    // Stopping is the first decision offered, not an afterthought.
    expect(byId['ps-decision']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('ps-decision')[0]).toBe('לא ניתן להתחיל את המשימה במצב הנוכחי')
    expect(optionNames('ps-decision')).toHaveLength(3)
    expect(byId['ps-unresolved-detail']).toMatchObject({ type: 'text', required: false })
    expect(byId['ps-escalation']).toMatchObject({ type: 'text', required: false })
    expect(byId['ps-escalation'].help).toContain(
      '<strong>הטופס אינו מעביר את הרשומה לאיש ואינו שולח התראה.</strong>',
    )
    expect(fallback.structure.submitted_text).toMatch(
      /אם נרשם מפגע שלא נפתר או שנבחרה החלטה שאינה מאפשרת התחלה, הרשומה נשארת כפי שנרשמה ואינה הופכת למאושרת/,
    )
    expect(body).toMatch(/רשומה שנשמרה עם מפגע לא פתור נשארת רשומה לא מאושרת/)
  })

  it('records the assessment before work rather than an event after it', () => {
    expect(byId['ps-date']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['ps-date'].help).toContain('<strong>השדה אינו ממולא מראש בכוונה</strong>')
    expect(byId['ps-task-steps']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['ps-work-description']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['ps-site']).toMatchObject({ type: 'text', required: true })
    expect(byId['ps-site'].help).toMatch(/מפגע הוא תמיד מפגע של מקום מסוים/)
    expect(body).toMatch(/ממולא <strong>לפני<\/strong> שהעבודה מתחילה/)
    expect(byId['ps-record-note'].content).toMatch(
      /תיעוד של אירוע שכבר קרה נעשה ברשומה נפרדת, ולא כאן/,
    )
  })

  it('names a responsible person for every control and a competent assessor', () => {
    for (const id of ['ps-responsible-1', 'ps-responsible-2', 'ps-responsible-3']) {
      expect(byId[id]).toMatchObject({ type: 'text' })
    }
    expect(byId['ps-responsible-1'].required).toBe(true)
    expect(byId['ps-responsible-2'].required).toBe(false)
    expect(byId['ps-responsible-3'].required).toBe(false)
    expect(byId['ps-responsible-1'].help).toContain(
      '<strong>הטופס אינו מודיע לאיש ואינו מקצה משימה.</strong>',
    )
    expect(byId['ps-supervisor-role']).toMatchObject({ type: 'text', required: true })
    expect(byId['ps-supervisor-role'].help).toContain(
      '<strong>הטופס אינו מאמת כשירות ואינו בודק הסמכות.</strong>',
    )
    expect(byId['ps-procedure-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['ps-procedure-reference'].help).toContain(
      '<strong>הטופס אינו מכיר את הנהלים שלכם ואינו בודק שההפניה קיימת או מעודכנת.</strong>',
    )
  })

  it('states the one-record-per-assessment limit instead of faking repeating rows', () => {
    // Three hazard slots, the first required and the rest optional; more hazards
    // means another record under the same task reference.
    expect(byId['ps-hazard-2'].required).toBe(false)
    expect(byId['ps-hazard-3'].required).toBe(false)
    expect(byId['ps-hazard-note'].content).toMatch(
      /אין בו מנגנון של שורות חוזרות או היסטוריה מצטברת|יש שלושה זוגות של מפגע ואמצעי/,
    )
    expect(body).toMatch(/<strong>ואין בו מנגנון של שורות חוזרות או היסטוריה מצטברת\.<\/strong>/)
    expect(byId['ps-task-reference'].help).toMatch(
      /אם למשימה נדרשת רשומת הערכה נוספת, השתמשו באותו מזהה כדי לקשר ביניהן/,
    )
    expect(fallback.structure.re_fillable).toBe(true)
  })

  it('keeps the free unsigned path and refuses sensitive personal data', () => {
    // Free plan disables file_upload, so the template ships neither files nor a
    // signature and says so rather than shipping a field nobody can use.
    expect(properties.filter(field => field.type === 'files')).toHaveLength(0)
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(body).toContain('<strong>אין בתבנית שדה העלאת קבצים ואין שדה חתימה.</strong>')
    expect(body).toMatch(/סימון (ה)?הצהרה אינו חתימה|הסימון אינו חתימה/)
    expect(byId['ps-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['ps-ack'].help).toContain(
      '<strong>הסימון אינו חתימה, אינו מזהה את המסמן, אינו היתר עבודה ואינו ראיה משפטית.</strong>',
    )
    expect(byId['ps-intro'].content).toMatch(
      /אין להזין כאן פרטים רפואיים של עובדים, מספרי זהות או פרטי גישה למערכות/,
    )
    expect(byId['ps-team'].help).toContain('<strong>אין לרשום כאן פרטים רפואיים או מספרי זהות.</strong>')
  })

  it('defers to the organisation for alerts, emergencies and qualified review', () => {
    expect(byId['ps-review-trigger']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('ps-review-trigger').length).toBeGreaterThanOrEqual(6)
    expect(byId['ps-review-trigger'].help).toContain(
      '<strong>הטופס אינו עוקב אחרי התנאים באתר, אינו מתריע ואינו שולח תזכורת</strong>',
    )
    expect(fallback.structure.submitted_text).toMatch(
      /במצב חירום או סכנה מיידית פועלים לפי נוהלי החירום שלכם ופונים לגורמי ההצלה, ולא דרך טופס/,
    )
    expect(byId['ps-record-note'].content).toContain(
      '<strong>לפני שמפרסמים גרסה משלכם עם ניסוח בטיחותי מהותי, נכון שגורם מוסמך אצלכם יעבור עליה.</strong>',
    )
    expect(body).toMatch(/הטופס אינו מתריע, אינו שולח תזכורת/)
  })

  it('offers PPE as a recorded requirement, never as a validated one', () => {
    expect(byId['ps-ppe']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('ps-ppe')).toContain('לא נדרש ציוד ייעודי מעבר לציוד הבסיסי באתר')
    expect(byId['ps-ppe'].help).toContain(
      '<strong>הבחירה כאן אינה קובעת מה נדרש ואינה מאשרת שהציוד תקין או מתאים.</strong>',
    )
  })

  it('classifies the work type without splitting into thin per-tool pages', () => {
    expect(byId['ps-work-type']).toMatchObject({ type: 'select', required: true })
    const types = optionNames('ps-work-type')
    expect(types.length).toBeGreaterThanOrEqual(8)
    for (const label of ['עבודה בגובה', 'עבודה בחלל מוקף', 'סוג אחר של עבודה']) {
      expect(types).toContain(label)
    }
    // One reusable record covers the task types; there is no separate slug per tool.
    expect(types[types.length - 1]).toBe('סוג אחר של עבודה')
  })

  it('keeps the published structure stable', () => {
    expect(properties).toHaveLength(31)
    expect(properties.filter(field => field.required === true)).toHaveLength(18)
    expect(properties.filter(field => field.type === 'nf-text')).toHaveLength(4)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    const ids = properties.map(field => field.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['checklist_forms', 'report_forms'])
    expect(fallback.industries).toEqual(['construction_forms', 'manufacturing_forms'])
    expect(fallback.related_templates).toEqual([
      'workplace-incident-report-form-template',
      'work-log-form-template',
      'hr-policy-acknowledgment-form-template',
    ])
    expect(body).toMatch(/שעונה על שאלה אחרת: מה קרה בפועל/)
    expect(body).toMatch(/לתיעוד יום העבודה עצמו — שעות, משימות שבוצעו וחומרים/)
    expect(body).toMatch(/שהוא הצהרת קריאה ולא הערכת מפגעים באתר/)
    expect(body).toMatch(/שלושתם אינם מחליפים הערכה שנעשית לפני שהעבודה מתחילה/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(31)
    const localizedById = Object.fromEntries(localized.structure.properties.map(field => [field.id, field]))
    // Localization must not relax the stop decision or the unresolved-hazard
    // declaration into optional fields.
    expect(localizedById['ps-unresolved']).toMatchObject({ type: 'select', required: true })
    expect(localizedById['ps-decision']).toMatchObject({ type: 'select', required: true })
    expect(localizedById['ps-decision'].select.options).toHaveLength(3)
    expect(localizedById['ps-decision'].select.options[0].id).toBe('ps-decision-1')
    expect(localizedById['ps-hazard-1']).toMatchObject({ type: 'text', required: true })
    expect(localizedById['ps-control-1']).toMatchObject({ type: 'text', required: true })
    expect(localizedById['ps-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(localizedById['ps-ppe'].multi_select.options).toHaveLength(10)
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
    expect(fallback.image_url).toBe('/img/templates/photo-1599256621730-535171e28e50.jpg')
    expect(fallback.publicly_listed).toBe(true)
    expect(allHelp.length).toBeGreaterThan(1500)
  })
})
