import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'design-proof-approval-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const marketing = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('design proof approval template defaults', () => {
  it('binds the decision to one identified version rather than to "the design"', () => {
    for (const id of ['dp-project', 'dp-proof-name', 'dp-version', 'dp-artifact-reference']) {
      expect(byId[id]).toMatchObject({ type: 'text', required: true })
    }
    expect(byId['dp-proof-date']).toMatchObject({ type: 'date', required: true })
    expect(byId['dp-version'].help).toContain(
      '<strong>האישור נשמר מול המזהה הזה ולא מול הפריט באופן כללי.</strong>',
    )
    // An earlier approval must never follow the artwork to a new version.
    expect(byId['dp-decision-note'].content).toContain(
      '<strong>אישור שניתן כאן שייך למזהה הגרסה שלמעלה בלבד ואינו עובר לגרסה הבאה.</strong>',
    )
    expect(fallback.structure.submitted_text).toMatch(/לגרסה הבאה מלאו רשומה חדשה; האישור הזה אינו עובר אליה/)
    expect(byId['dp-supersedes']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('dp-supersedes')).toEqual([
      'גרסה ראשונה לפריט הזה',
      'גרסה חוזרת, מחליפה גרסה קודמת',
    ])
    expect(byId['dp-previous-version']).toMatchObject({ type: 'text', required: false })
    expect(fallback.structure.re_fillable).toBe(true)
  })

  it('keeps three of the four decisions from ever reading as an approval', () => {
    expect(byId['dp-decision']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('dp-decision')).toEqual([
      'מאושר כפי שהוא',
      'מאושר בכפוף לתיקונים הקטנים המפורטים כאן',
      'נדרשים שינויים, יש להפיק גרסה חדשה',
      'נדחה, יש לחזור לשלב הרעיון',
    ])
    // Each non-approval is its own stored option, so "changes requested" can
    // never be collapsed into the approved bucket.
    const decisions = optionNames('dp-decision')
    expect(new Set(decisions).size).toBe(4)
    expect(decisions.filter(name => name === 'מאושר כפי שהוא')).toHaveLength(1)
    expect(byId['dp-decision'].help).toContain(
      '<strong>שלוש מהן אינן אישור מלא ואינן נשמרות כאישור.</strong>',
    )
    expect(byId['dp-decision-note'].content).toContain(
      '<strong>בקשת שינויים אינה אישור, ודחייה אינה אישור.</strong>',
    )
    expect(fallback.structure.submitted_text).toContain(
      '<strong>החלטה שאינה "מאושר כפי שהוא" נשמרת כפי שהיא ואינה מוצגת כאישור.</strong>',
    )
    // The decision is never re-derived from another field's contents.
    expect(body).toMatch(/מילוי שדה תיקונים אינו הופך "מאושר כפי שהוא" למשהו אחר/)
  })

  it('refuses to describe a mutable link as a frozen approved artifact', () => {
    expect(byId['dp-artifact-channel']).toMatchObject({ type: 'select', required: true })
    // Saying "it was a shared link that can change" is a first-class answer.
    expect(optionNames('dp-artifact-channel')).toContain(
      'קישור לתיקייה או לכלי שיתוף — התוכן עלול להשתנות',
    )
    expect(byId['dp-artifact-reference'].help).toContain('<strong>הטופס אינו שומר את הקובץ עצמו.</strong>')
    expect(byId['dp-artifact-note'].content).toContain(
      '<strong>קישור לתיקייה משותפת אינו אסמכתה קבועה.</strong>',
    )
    expect(byId['dp-artifact-note'].content).toMatch(/הרשומה הזו לא תדע על כך ולא תסמן שינוי/)
    expect(fallback.short_description).toContain('אינו מקפיא קישור')
    // The affirmative promise is banned; the copy only ever denies it.
    for (const phrase of ['קישור קבוע', 'עותק שמור', 'מקפיא את הקובץ']) {
      expect(marketing).not.toMatch(new RegExp(`(?<!אינו |אינה |אין |ללא )${phrase}`))
    }
  })

  it('promises no version diff and no annotation tool', () => {
    expect(byId['dp-elements']).toMatchObject({ type: 'multi_select', required: false })
    expect(optionNames('dp-elements')).toEqual(expect.arrayContaining([
      'טקסט וניסוח', 'צבעים', 'לוגו ושימוש במותג', 'מידות, שוליים וחיתוך',
    ]))
    expect(byId['dp-elements'].help).toContain('<strong>אין כאן כלי סימון על גבי הסקיצה</strong>')
    expect(byId['dp-corrections']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['dp-supersedes'].help).toContain(
      '<strong>הטופס אינו משווה בין הגרסאות ואינו מסמן מה השתנה.</strong>',
    )
    expect(body).toMatch(/אין השוואת גרסאות אוטומטית ואין אפשרות לצייר חץ על גבי הסקיצה/)
  })

  it('separates the scope of use from the decision and releases nothing', () => {
    expect(byId['dp-approval-scope']).toMatchObject({ type: 'multi_select', required: true })
    // "Not for use yet" leads the list, so an unfinished review is never
    // silently recorded as cleared for production.
    expect(optionNames('dp-approval-scope')[0]).toBe('עדיין לא לשימוש, בדיקה בלבד')
    expect(optionNames('dp-approval-scope')).toEqual(expect.arrayContaining([
      'פרסום דיגיטלי', 'הדפסה בבית דפוס',
    ]))
    expect(byId['dp-approval-scope'].help).toContain(
      '<strong>הטופס אינו משחרר דבר לייצור בעצמו.</strong>',
    )
    expect(byId['dp-scope-note']).toMatchObject({ type: 'text', required: false })
    expect(body).toMatch(/אינו שולח הזמנה לבית דפוס/)
    expect(fallback.short_description).toContain('אינו משחרר להדפסה')
  })

  it('records who decided and states that nothing verifies it', () => {
    for (const id of ['dp-reviewer-name', 'dp-reviewer-role']) {
      expect(byId[id]).toMatchObject({ type: 'text', required: true })
    }
    expect(byId['dp-reviewer-email']).toMatchObject({ type: 'email', required: true })
    expect(byId['dp-reviewer-authority']).toMatchObject({ type: 'select', required: true })
    // "I am only giving an opinion" is answerable, so authority is never assumed.
    expect(optionNames('dp-reviewer-authority')).toContain(
      'אני מעביר חוות דעת בלבד, ההחלטה אצל אדם אחר',
    )
    expect(byId['dp-reviewer-authority'].help).toContain(
      '<strong>הטופס אינו בודק הרשאות ואינו מאמת זהות</strong>',
    )
  })

  it('separates an ordinary acknowledgment from a signature and claims no legal effect', () => {
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    const ack = byId['dp-ack']
    expect(ack).toMatchObject({ type: 'checkbox', required: true })
    expect(ack.help).toContain(
      '<strong>אין בכך חתימה, אין התחייבות משפטית ואין אישור לגרסאות אחרות.</strong>',
    )
    expect(byId['dp-record-note'].content).toContain(
      '<strong>הרשומה אינה חוזה, אינה בעלת תוקף משפטי מובטח ואינה מחליפה הסכם בינכם לבין הלקוח.</strong>',
    )
    expect(body).toMatch(/הטופס אינו קובע תוקף משפטי, אינו מחליף חוזה ואינו מבטיח אכיפה/)
    // The affirmative legal claim is banned everywhere in the marketing copy.
    for (const phrase of ['מסמך משפטי', 'תוקף משפטי', 'חתימה מחייבת']) {
      expect(marketing).not.toMatch(new RegExp(`(?<!אינו |אינה |אין |לא )${phrase}`))
    }
  })

  it('keeps a free unsigned path and labels the upload limit accurately', () => {
    // file_upload is false on the Free plan in api/config/plans.php, so the
    // template ships no files field and says why rather than implying one.
    expect(properties.filter(field => ['files', 'file'].includes(field.type))).toHaveLength(0)
    expect(body).toContain('<strong>אינו זמין בתוכנית החינמית</strong>')
    expect(body).toMatch(/קובץ שהועלה אינו מוטמע אוטומטית בכל מסמך PDF/)
    expect(byId['dp-record-note'].content).toMatch(
      /שדה חתימה קיים במוצר בנפרד, והעלאת קבצים אינה זמינה בתוכנית החינמית/,
    )
  })

  it('makes the factual check its own required answer', () => {
    expect(byId['dp-factual-check']).toMatchObject({ type: 'select', required: true })
    // Admitting the details were not checked is a real, selectable answer.
    expect(optionNames('dp-factual-check')).toEqual([
      'נבדקו על ידי והם תקינים',
      'נבדקו על ידי ויש תיקונים המפורטים כאן',
      'לא נבדקו על ידי',
    ])
    expect(byId['dp-deliverables']).toMatchObject({ type: 'multi_select', required: true })
    expect(byId['dp-deliverables'].help).toMatch(/פריט שלא נכלל ברשימה הזו לא נבדק ולא אושר/)
  })

  it('leaves every field unanswered for the reviewer', () => {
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
      expect(field.id.startsWith('dp-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(2)
        const optionIds = new Set()
        for (const option of options) {
          expect(option.id).toMatch(/^dp-/)
          expect(optionIds.has(option.id)).toBe(false)
          optionIds.add(option.id)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(25)
    expect(properties.filter(field => field.required === true)).toHaveLength(16)
    expect(properties.filter(field => field.type === 'nf-text')).toHaveLength(4)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['authorization_forms', 'evaluation_forms'])
    expect(fallback.industries).toEqual(['marketing_forms'])
    expect(fallback.related_templates).toEqual([
      'work-completion-confirmation-form-template',
      'client-feedback-form-template',
      'price-quote-form-template',
    ])
    expect(body).toMatch(/טופס אישור ביצוע עבודה מאשר שירות שכבר בוצע/)
    expect(body).toMatch(/טופס משוב לקוח מודד שביעות רצון אחרי שהעבודה הסתיימה/)
    expect(body).toMatch(/טופס הצעת מחיר מאשר מחיר והיקף עבודה לפני שהתחילה/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(25)
    const localizedById = Object.fromEntries(localized.structure.properties.map(field => [field.id, field]))
    // Localization must not drop a decision option or turn the version id into
    // an optional afterthought.
    expect(localizedById['dp-version']).toMatchObject({ type: 'text', required: true })
    expect(localizedById['dp-decision'].select.options).toHaveLength(4)
    expect(localizedById['dp-decision'].select.options[0].id).toBe('dp-decision-1')
    expect(localizedById['dp-ack']).toMatchObject({ type: 'checkbox', required: true })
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
    expect(fallback.image_url).toBe('/img/templates/photo-1597007030739-6d2e7172ee5b.jpg')
    expect(fallback.publicly_listed).toBe(true)
    expect(allHelp.length).toBeGreaterThan(1500)
  })
})
