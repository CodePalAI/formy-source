import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'software-change-request-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const marketing = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('software change request template defaults', () => {
  it('keeps a planned change distinguishable from an active incident', () => {
    expect(byId['cr-change-type']).toMatchObject({ type: 'select', required: true })
    // Saying "this is actually an incident" is a first-class answer rather than
    // a request that silently waits in the prioritisation queue.
    expect(optionNames('cr-change-type')).toContain(
      'זו תקלה פעילה עכשיו — יש לפתוח קריאת תמיכה במקום',
    )
    expect(byId['cr-change-type'].help).toContain(
      '<strong>בקשת שינוי עוברת תעדוף; תקלה פעילה דורשת ערוץ תמיכה ולא את הטופס הזה.</strong>',
    )
    expect(byId['cr-incident-note'].content).toContain(
      '<strong>בקשה שסומנה כתקלה פעילה נשמרת כפי שסומנה ואינה הופכת לקריאת תמיכה מעצמה</strong>',
    )
    expect(byId['cr-incident-note'].content).toMatch(/הטופס אינו מנתב פניות, אינו מתריע ואינו פותח קריאה/)
    expect(body).toMatch(/תקלה היא יכולת שהייתה עובדת ועכשיו אינה עובדת/)
  })

  it('never lets a submitted request read as an approved or implemented change', () => {
    // No decision, status or priority field exists: the decision is a separate
    // event, so nothing here can be mistaken for one.
    expect(properties.filter(field => /decision|status|approved|priority|implemented/i.test(field.id))).toHaveLength(0)
    expect(fallback.structure.submitted_text).toContain(
      '<strong>זו בקשה בלבד: היא אינה אישור, אינה החלטת תעדוף, אינה הערכת עבודה ואינה מועד שחרור.</strong>',
    )
    expect(byId['cr-record-note'].content).toContain(
      '<strong>ההחלטה עצמה — לאשר, לדחות, לתעדף או לתזמן — נרשמת בנפרד בתהליך שלכם ואינה חלק מהרשומה הזו.</strong>',
    )
    expect(byId['cr-schedule-note'].content).toMatch(
      /בקשה שממתינה להחלטה נשארת ממתינה, ואינה נספרת כשינוי שבוצע/,
    )
    expect(body).toMatch(/בקשה שנדחתה או שממתינה לדיון נשארת בקשה, ואינה מוצגת/)
    // The affirmative claim is banned everywhere in the marketing copy.
    for (const phrase of ['מאשר את השינוי', 'שינוי שבוצע', 'אישור לביצוע']) {
      expect(marketing).not.toMatch(new RegExp(`(?<!אינו |אינה |אין |ללא |לא )${phrase}`))
    }
  })

  it('separates a requested date from a committed release', () => {
    expect(byId['cr-date']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['cr-date'].help).toContain(
      '<strong>זו בקשה ולא התחייבות, ואינה מועד עלייה לאוויר.</strong>',
    )
    expect(byId['cr-window']).toMatchObject({ type: 'select', required: true })
    expect(byId['cr-window'].help).toContain(
      '<strong>הטופס אינו מזמין חלון תחזוקה ואינו תופס זמן באף יומן.</strong>',
    )
    expect(byId['cr-schedule-note'].content).toContain(
      '<strong>התאריך והחלון שנרשמו כאן הם בקשה, ולא מועד שחרור מאושר.</strong>',
    )
    expect(fallback.short_description).toContain('אינו מועד שחרור')
    // Urgency is a request, never a priority the form itself assigns.
    expect(byId['cr-urgency']).toMatchObject({ type: 'select', required: true })
    expect(byId['cr-urgency'].help).toContain('<strong>הטופס אינו קובע עדיפות ואינו מקדם בקשה בתור.</strong>')
    expect(byId['cr-urgency-reason']).toMatchObject({ type: 'text', required: true, multi_lines: true })
  })

  it('stores the current and the desired behaviour as two separate required answers', () => {
    for (const id of ['cr-current-behavior', 'cr-desired-behavior', 'cr-business-reason']) {
      expect(byId[id]).toMatchObject({ type: 'text', required: true, multi_lines: true })
    }
    expect(byId['cr-desired-behavior'].help).toContain(
      '<strong>שני השדות נשמרים בנפרד ואינם מאוחדים לתיאור אחד.</strong>',
    )
    expect(byId['cr-system']).toMatchObject({ type: 'text', required: true })
    expect(byId['cr-environment']).toMatchObject({ type: 'select', required: true })
    // "I do not know" stays answerable rather than forcing an invented answer.
    expect(optionNames('cr-environment')).toContain('לא ידוע לי')
    expect(byId['cr-environment'].help).toContain('<strong>הטופס אינו ניגש לאף סביבה ואינו משנה בה דבר.</strong>')
  })

  it('requires acceptance criteria and promises no verification of them', () => {
    expect(byId['cr-acceptance']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['cr-acceptance'].help).toContain(
      '<strong>הטופס אינו מאמת את הקריטריונים ואינו מריץ בדיקות.</strong>',
    )
    expect(byId['cr-acceptance-note'].content).toContain(
      '<strong>הרשומה הזו שומרת את הניסוח כפי שנכתב ואינה מעדכנת אותו בדיעבד</strong>',
    )
    expect(body).toMatch(/קריטריון שנכתב אחרי שהעבודה הסתיימה כמעט תמיד מתאר את מה שכבר נבנה/)
  })

  it('records dependencies and risk as declarations, not as an assessment', () => {
    expect(byId['cr-dependencies']).toMatchObject({ type: 'multi_select', required: true })
    // "No known dependency" leads the list so an unanswered field is never read
    // as a checked-and-clear result.
    expect(optionNames('cr-dependencies')[0]).toBe('לא ידוע לי על תלות')
    expect(byId['cr-dependencies'].help).toContain(
      '<strong>הטופס אינו מאתר תלויות בעצמו</strong>',
    )
    expect(byId['cr-dependency-detail']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['cr-risks']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['cr-risks'].help).toContain('<strong>הטופס אינו מעריך סיכון ואינו מדרג אותו.</strong>')
  })

  it('treats rollback as a stated fact and guarantees nothing about it', () => {
    expect(byId['cr-rollback']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('cr-rollback')).toEqual([
      'קיים נוהל חזרה לאחור מתועד',
      'קיים גיבוי בלבד, בלי נוהל כתוב',
      'אין דרך חזרה ידועה',
      'לא ידוע לי',
    ])
    expect(byId['cr-rollback'].help).toContain(
      '<strong>הטופס אינו מבצע גיבוי, אינו יוצר נוהל חזרה ואינו מבטיח שאפשר יהיה לחזור אחורה.</strong>',
    )
    expect(byId['cr-rollback-reference']).toMatchObject({ type: 'text', required: false })
    expect(body).toMatch(/"אין דרך חזרה ידועה" היא תשובה לגיטימית/)
    for (const phrase of ['מבטיח חזרה לאחור', 'חזרה אוטומטית']) {
      expect(marketing).not.toMatch(new RegExp(`(?<!אינו |אינה |אין |ללא |לא )${phrase}`))
    }
  })

  it('bans credentials and production data instead of inviting an attachment', () => {
    // file_upload is false on the Free plan in api/config/plans.php, so the
    // template ships no files field and states the limit rather than implying it.
    expect(properties.filter(field => ['files', 'file', 'signature', 'payment'].includes(field.type))).toHaveLength(0)
    expect(byId['cr-intro'].content).toContain(
      '<strong>אין להזין כאן סיסמאות, מפתחות, טוקנים או ייצוא נתונים ממערכת הייצור</strong>',
    )
    expect(byId['cr-rollback-reference'].help).toContain(
      '<strong>אין להזין כאן שם משתמש, סיסמה, מפתח או כתובת שרת פנימית.</strong>',
    )
    expect(byId['cr-ack'].help).toMatch(/שלא הודבקו בשדות סיסמאות, מפתחות, טוקנים או ייצוא נתוני אמת/)
    expect(body).toContain('<strong>העלאת קבצים אינה זמינה בתוכנית החינמית</strong>')
    expect(body).toMatch(/העלאת קבצים אינה זמינה בתוכנית החינמית, ולכן התבנית שומרת נתיב חינמי/)
    expect(byId['cr-record-note'].content).toMatch(/אין שדה חתימה; שדה חתימה קיים במוצר בנפרד/)
    // No field id invites a secret or a data dump.
    expect(properties.filter(field => /password|secret|token|api_?key|credential|dump/i.test(field.id))).toHaveLength(0)
  })

  it('names the requester and the business owner without verifying either', () => {
    expect(byId['cr-requester-name']).toMatchObject({ type: 'text', required: true })
    expect(byId['cr-requester-email']).toMatchObject({ type: 'email', required: true })
    expect(byId['cr-business-owner']).toMatchObject({ type: 'text', required: true })
    expect(byId['cr-business-owner'].help).toContain(
      '<strong>הטופס אינו מאמת זהות ואינו בודק הרשאות.</strong>',
    )
    expect(byId['cr-affected-users']).toMatchObject({ type: 'select', required: true })
    expect(byId['cr-affected-users'].help).toContain(
      '<strong>הטופס אינו מודד שימוש בפועל ואינו סופר משתמשים.</strong>',
    )
    expect(byId['cr-affected-processes']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('cr-affected-processes')).toContain('אף אחד מהם, שינוי מקומי בלבד')
  })

  it('claims no execution, deployment, estimate or access change', () => {
    const ack = byId['cr-ack']
    expect(ack).toMatchObject({ type: 'checkbox', required: true })
    expect(ack.help).toContain(
      '<strong>אין בכך אישור לביצוע, אין התחייבות לתאריך ואין חתימה.</strong>',
    )
    expect(byId['cr-record-note'].content).toMatch(
      /הטופס אינו ועדת שינויים, אינו מעריך שעות עבודה או עלות, אינו משנה הרשאות ואינו מבצע פריסה/,
    )
    expect(fallback.structure.submitted_text).toMatch(
      /הטופס אינו מריץ קוד, אינו מבצע פריסה, אינו משנה הרשאות ואינו מזמין חלון תחזוקה/,
    )
    expect(body).toMatch(/הטופס אינו ועדת שינויים, אינו מריץ קוד/)
    // One record per change: there is no repeating-section mechanism.
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.submitted_text).toContain('לשינוי נוסף מלאו בקשה חדשה')
  })

  it('leaves every field unanswered for the requester', () => {
    for (const field of properties) {
      expect(field.value).toBeUndefined()
      if (field.type === 'checkbox') expect(field.value).not.toBe(true)
      if (field.type === 'date') expect(field.prefill_today).toBe(false)
    }
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'email', 'date', 'checkbox'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('cr-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(2)
        const optionIds = new Set()
        for (const option of options) {
          expect(option.id).toMatch(/^cr-/)
          expect(optionIds.has(option.id)).toBe(false)
          optionIds.add(option.id)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
      // Nothing scores, weights or recomputes a request.
      expect(field.formula).toBeUndefined()
      expect(field.score).toBeUndefined()
    }
    expect(properties).toHaveLength(28)
    expect(properties.filter(field => field.required === true)).toHaveLength(19)
    expect(properties.filter(field => field.type === 'nf-text')).toHaveLength(5)
    expect(properties.filter(field => field.type === 'computed')).toHaveLength(0)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['request_forms', 'proposal_forms'])
    expect(fallback.industries).toEqual(['it_forms', 'technology_forms'])
    expect(fallback.related_templates).toEqual([
      'it-helpdesk-ticket-submission-form-template',
      'hardware-or-software-purchase-request-form-template',
      'network-access-request-form-template',
    ])
    expect(body).toMatch(/טופס פתיחת קריאה למוקד תמיכה מדווח על תקלה פעילה/)
    expect(body).toMatch(/טופס בקשת רכש חומרה או תוכנה מבקש ציוד או זכות שימוש בכלי/)
    expect(body).toMatch(/טופס בקשת גישה לרשת מבקש הרשאת חיבור/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(28)
    const localizedById = Object.fromEntries(localized.structure.properties.map(field => [field.id, field]))
    // Localization must not drop the incident escape hatch or relax the two
    // behaviour descriptions into optional fields.
    expect(localizedById['cr-current-behavior']).toMatchObject({ type: 'text', required: true })
    expect(localizedById['cr-desired-behavior']).toMatchObject({ type: 'text', required: true })
    expect(localizedById['cr-change-type'].select.options).toHaveLength(6)
    expect(localizedById['cr-change-type'].select.options[5].id).toBe('cr-change-type-6')
    expect(localizedById['cr-rollback'].select.options).toHaveLength(4)
    expect(localizedById['cr-ack']).toMatchObject({ type: 'checkbox', required: true })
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
    expect(fallback.image_url).toBe('/img/templates/photo-1510511459019-5dda7724fd87.jpg')
    expect(fallback.publicly_listed).toBe(true)
    expect(allHelp.length).toBeGreaterThan(1500)
  })
})
