import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'facility-cleaning-checklist-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const taskIds = properties.filter(field => field.id.startsWith('fc-task-')).map(field => field.id)

describe('facility cleaning checklist template defaults', () => {
  it('keeps a skipped task and a not-applicable task as two distinct answers', () => {
    expect(taskIds).toHaveLength(6)
    for (const id of taskIds) {
      expect(byId[id]).toMatchObject({ type: 'select', required: true })
      expect(optionNames(id)).toEqual([
        'בוצע',
        'בוצע חלקית, נדרש המשך',
        'לא בוצע',
        'לא רלוונטי במקום הזה',
      ])
      // The two non-completion answers are separate option ids, so an export can
      // never collapse "was not done" into "does not apply here".
      const options = byId[id].select.options
      expect(options[2].id).not.toBe(options[3].id)
    }
    expect(byId['fc-tasks-note'].content).toMatch(/"לא בוצע" ו"לא רלוונטי" נשמרים כשתי תשובות שונות ואינם מתמזגים/)
    expect(body).toMatch(/משימה שלא בוצעה נשארת פתוחה ודורשת סיבה/)
    // Each of the two states has its own reason field, so neither is a guess.
    expect(byId['fc-skipped-reason']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['fc-not-applicable-reason']).toMatchObject({ type: 'text', required: false, multi_lines: true })
  })

  it('never labels a saved record a certified clean or disinfected place', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/<strong>זהו תיעוד של מה שדווח, ולא אישור שהמקום נקי, מחוטא או עומד בתקן כלשהו\.<\/strong>/)
    expect(byId['fc-intro'].content).toMatch(/אינה תעודת ניקיון, אינה אישור חיטוי ואינה עמידה בתקן סניטרי או רפואי/)
    expect(byId['fc-record-note'].content).toMatch(/אינה תעודת חיטוי, אינה אישור עמידה בתקן מזון או תקן רפואי/)
    // The denials are stated in words, so only the affirmative claim is banned.
    const affirmative = [
      'המקום נקי ומאושר',
      'תעודת חיטוי',
      'אישור עמידה בתקן',
      'מאושר לשימוש רפואי',
      'עומד בתקן מזון',
    ]
    const positiveText = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`
    for (const phrase of affirmative) expect(positiveText).not.toContain(phrase)
    expect(fallback.short_description).toContain('אינו תעודת ניקיון ואינו אישור חיטוי')
  })

  it('gives no chemical handling or infection-control instruction', () => {
    expect(byId['fc-intro'].content).toMatch(/הטופס גם אינו נותן הנחיות לשימוש בחומרי ניקוי או למיהולם/)
    expect(body).toMatch(/אין בו הנחיות לשימוש בחומרי ניקוי, למיהול או לערבוב/)
    expect(body).toMatch(/לפי הוראות היצרן/)
    // No field could carry a dosage or a dilution instruction.
    expect(properties.filter(field =>
      /dilut|dosage|chemical|disinfect|sanitiz|biocide|protective-equipment/i.test(field.id),
    )).toHaveLength(0)
    for (const field of properties) {
      expect(field.name).not.toMatch(/מיהול|ריכוז החומר|מינון/)
    }
  })

  it('promises no automatic reminder, no automatic escalation and no attendance proof', () => {
    expect(byId['fc-issue-flag'].help).toMatch(/הטופס אינו מזהה ליקויים לבד ואינו מעביר אותם לאף אחד באופן אוטומטי/)
    expect(byId['fc-issue-escalation'].help).toMatch(/הטופס אינו שולח התראה/)
    expect(byId['fc-visit-datetime'].help).toMatch(/זהו דיווח של מבצע העבודה ואינו הוכחת נוכחות פיזית במקום/)
    expect(fallback.structure.submitted_text).toMatch(/אינו שולח תזכורת אוטומטית לביקור הבא/)
    expect(fallback.structure.submitted_text).toMatch(/אינו מוכיח נוכחות פיזית/)
    expect(body).toMatch(/<strong>הטופס עצמו אינו שולח התראה ואינו פותח קריאת תחזוקה\.<\/strong>/)
  })

  it('pre-checks nothing at all', () => {
    for (const field of properties) {
      expect(field.value).toBeUndefined()
      expect(field.prefill).toBeUndefined()
      const options = (field.select ?? field.multi_select)?.options
      if (options) for (const option of options) expect(option.selected).toBeUndefined()
    }
    expect(byId['fc-record-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['fc-record-ack'].value).toBeUndefined()
    expect(byId['fc-visit-datetime'].prefill_today).toBe(false)
    expect(byId['fc-tasks-note'].content).toMatch(/ואף אחת מהן אינה מסומנת מראש/)
  })

  it('records one place at one time rather than a whole building', () => {
    expect(byId['fc-site']).toMatchObject({ type: 'text', required: true })
    expect(byId['fc-space']).toMatchObject({ type: 'text', required: true })
    expect(byId['fc-space'].help).toMatch(/רשומה אחת מתארת מקום אחד; לאזור נוסף מלאו טופס נוסף/)
    expect(byId['fc-visit-datetime']).toMatchObject({ type: 'date', required: true, with_time: true })
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('תיעוד ביקור נוסף')
  })

  it('keeps the checklist owner-editable and versioned', () => {
    expect(byId['fc-checklist-version']).toMatchObject({ type: 'text', required: true })
    expect(byId['fc-checklist-version'].help).toMatch(/כך אפשר להשוות רשומות ישנות בלי לבלבל בין רשימות שונות/)
    expect(byId['fc-tasks-note'].content).toMatch(/ערכו, הוסיפו או מחקו אותן בעורך/)
    expect(body).toMatch(/הם נועדו להיערך/)
    // The shipped tasks are a starting point, not a room-specific clone.
    expect(taskIds).toEqual([
      'fc-task-floors', 'fc-task-surfaces', 'fc-task-sanitary',
      'fc-task-waste', 'fc-task-glass', 'fc-task-restock',
    ])
  })

  it('asks about consumables with an explicit nothing-needed answer', () => {
    expect(byId['fc-consumables']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('fc-consumables')[0]).toBe('המלאי תקין, לא נדרש חידוש')
    expect(byId['fc-consumables'].help).toMatch(/סמנו זאת במפורש כדי שברור שהנושא נבדק/)
    expect(byId['fc-consumables-note'].required).toBe(false)
  })

  it('treats the reported issue as a report, not an approved priority', () => {
    expect(byId['fc-issue-flag']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('fc-issue-flag')).toEqual([
      'לא, לא נמצא ליקוי בביקור הזה',
      'כן, נמצא ליקוי והוא מתואר בהמשך',
    ])
    expect(byId['fc-issue-urgency'].required).toBe(false)
    expect(byId['fc-issue-urgency'].help).toMatch(/ואינה סדר עדיפויות מאושר ואינה זמן תגובה מובטח/)
    expect(optionNames('fc-issue-escalation')[0]).toBe('טרם הועבר, ממתין לבדיקת הרשומה')
  })

  it('labels the optional upload by what the plan actually allows', () => {
    expect(byId['fc-photo']).toMatchObject({ type: 'files', required: false })
    expect(byId['fc-photo'].help).toMatch(/זמינות העלאת קבצים תלויה בתוכנית החשבון ובהגדרות הטופס/)
    expect(byId['fc-photo'].help).toMatch(/אם ההעלאה אינה זמינה אצלכם, תארו את הליקוי במילים/)
    expect(body).toMatch(/והרשומה נשארת שלמה ושימושית גם בלי תמונה/)
    // The free path stays complete: no signature and no payment is required.
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(properties.filter(field => /payment|price|invoice/i.test(field.id))).toHaveLength(0)
  })

  it('requires exactly the answers that make the record readable later', () => {
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'fc-site', 'fc-space', 'fc-checklist-version', 'fc-visit-datetime',
      'fc-cleaner', 'fc-shift',
      'fc-task-floors', 'fc-task-surfaces', 'fc-task-sanitary',
      'fc-task-waste', 'fc-task-glass', 'fc-task-restock',
      'fc-consumables', 'fc-issue-flag', 'fc-record-ack',
    ])
    // Reasons and issue detail stay optional in the schema so a clean visit is
    // never blocked, while the help text says when they must be filled.
    expect(byId['fc-skipped-reason'].help).toMatch(/מלאו זאת בפועל בכל פעם שסומן "לא בוצע"/)
    expect(byId['fc-issue-description'].help).toMatch(/וחובה בפועל כשסומן שנמצא ליקוי/)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'date', 'checkbox', 'files'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('fc-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(2)
        for (const option of options) {
          expect(option.id).toMatch(/^fc-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(26)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['checklist_forms', 'tracking_forms'])
    expect(fallback.industries).toEqual(['services_forms'])
    expect(fallback.related_templates).toEqual([
      'pest-control-log-form-template',
      'work-log-form-template',
      'equipment-maintenance-request-form-template',
      'subcontractor-agreement-form-template',
    ])
    expect(body).toMatch(/יומן הדברה מתעד טיפול בידי מדביר בעל רישיון/)
    expect(body).toMatch(/יומן עבודה מתעד יום עבודה רחב בטקסט חופשי, בלי סטטוס לכל משימה/)
    expect(body).toMatch(/פנייה לתיקון תקלה, ולא תיעוד של ניקיון שבוצע/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(26)
    expect(localized.structure.properties.map(field => field.id)).toContain('fc-task-sanitary')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.seo_description).toMatch(/הפרדה בין משימה שלא בוצעה למשימה שאינה רלוונטית/)
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toBe('/img/templates/photo-1581595219315-a187dd40c322.jpg')
    expect(fallback.publicly_listed).toBe(true)
    expect(allHelp.length).toBeGreaterThan(1500)
  })
})
