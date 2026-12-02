import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'job-interview-evaluation-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const ratingFields = ['iv-criterion-1', 'iv-criterion-2', 'iv-criterion-3', 'iv-additional-rating']
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('job interview evaluation template defaults', () => {
  it('gives every rating step a written meaning instead of a number', () => {
    for (const id of ratingFields) {
      expect(byId[id].type).toBe('select')
      expect(optionNames(id)).toEqual([
        'לא נבדק בראיון הזה',
        'עדות חלשה: הדרישה לא הודגמה',
        'עדות חלקית: הודגמה בהקשר צר או בחלק מהדרישה',
        'עדות טובה: הודגמה בבירור בדוגמה קונקרטית',
        'עדות חזקה: הודגמה במשימה מורכבת ובאחריות מלאה',
      ])
      // No step is a bare number, star or grade, so two interviewers read the
      // same anchor rather than inventing their own scale.
      for (const name of optionNames(id)) expect(name).not.toMatch(/^\s*\d|כוכב|ציון \d/)
    }
    expect(body).toMatch(/הסולם אינו מספרים ואינו כוכבים/)
  })

  it('offers not assessed first and never turns it into a zero or a fail', () => {
    for (const id of ratingFields) expect(optionNames(id)[0]).toBe('לא נבדק בראיון הזה')
    expect(byId['iv-criterion-1'].help).toMatch(/הדירוג מתאר עדות שנצפתה בראיון/)
    expect(byId['iv-criterion-2'].help).toMatch(/אפשרות לא נבדק אינה ציון נמוך/)
    expect(body).toMatch(/לא נבדק אינו אפס ואינו נכשל|לא נבדק אינו ציון נמוך/)
    expect(body).toMatch(/אין כאן סכום, אין ממוצע ואין סף מעבר/)
    // An unassessed criterion becomes a follow-up question rather than a silent
    // hole, which is why that field exists at all.
    expect(byId['iv-followup-question'].help).toMatch(/זה מה שהופך קריטריון שלא נבדק לפעולה/)
  })

  it('separates the observed evidence from the recommendation', () => {
    expect(byId['iv-criterion-1-evidence']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['iv-criterion-1-evidence'].help).toMatch(/זו העדות, לא המסקנה/)
    expect(byId['iv-recommendation']).toMatchObject({ type: 'select', required: true })
    expect(byId['iv-recommendation-reason']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['iv-recommendation-reason'].help).toMatch(/חובה, גם כשההמלצה היא טרם גיבשתי/)
    expect(body).toMatch(/ההפרדה מאפשרת לקרוא את מה שקרה בראיון בלי לקרוא קודם את המסקנה/)
  })

  it('bounds the recommendation to one interviewer and leaves it unformed by default', () => {
    expect(optionNames('iv-recommendation')).toEqual([
      'טרם גיבשתי המלצה',
      'לא להמשיך בתהליך',
      'להמשיך בהסתייגות שכתובה בנימוק',
      'להמשיך לשלב הבא',
      'להמשיך, עדות חזקה במיוחד',
    ])
    expect(byId['iv-recommendation'].help).toMatch(/ההמלצה שלכם בלבד, לא החלטת הפאנל ולא החלטת גיוס/)
    expect(byId['iv-recommendation'].help).toMatch(/אין חישוב שמפיק אותה מהדירוגים/)
    expect(optionNames('iv-recommendation')).not.toContain('לגייס')
  })

  it('implies no score, ranking, decision or ATS sync on submission', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אינו מחשב ציון/)
    expect(submitted).toMatch(/אינו סוכם דירוגים/)
    expect(submitted).toMatch(/אינו מדרג מועמדים זה מול זה/)
    expect(submitted).toMatch(/אינו מכריע אם להמשיך בתהליך/)
    expect(submitted).toMatch(/קריטריון שסומן לא נבדק נשמר כלא נבדק ואינו נספר כציון נמוך/)
    expect(submitted).toMatch(/אין סנכרון למערכת גיוס/)
    expect(submitted).toMatch(/אין הודעה שנשלחת למועמד\/ת/)
    expect(submitted).toMatch(/החלטת הגיוס מתקבלת בידי אנשים מחוץ לטופס/)
    expect(submitted).not.toMatch(/המועמד\/ת התקבל|נדחה|ציון סופי|דירוג סופי/)
    expect(fallback.structure.submit_button_text).toBe('שמירת ההערכה')
  })

  it('refuses protected traits, personality diagnosis and culture-fit proxies', () => {
    // Anchored on non-letter boundaries: a bare /גיל/ also matches תרגיל, which
    // would make the check pass or fail for the wrong reason.
    const edge = '(?:^|[^\\u0590-\\u05FF])'
    const forbidden = [
      'גיל', 'מצב משפחתי', 'היריון', 'הריון', 'מוצא', 'דת', 'לאום', 'נטייה מינית',
      'בריאות', 'מצב בריאותי', 'פרופיל צבאי', 'דעות פוליטיות', 'אישיות', 'התאמה תרבותית',
    ].map(term => new RegExp(`${edge}${term}(?![\\u0590-\\u05FF])`))
    for (const field of properties) {
      for (const term of forbidden) {
        expect(` ${field.name}`).not.toMatch(term)
        if (field.placeholder) expect(` ${field.placeholder}`).not.toMatch(term)
      }
    }
    expect(' תרגיל').not.toMatch(forbidden[0])
    expect(' גיל המועמד').toMatch(forbidden[0])
    expect(byId['iv-notes'].help).toMatch(/אל תרשמו גיל, מצב משפחתי, מוצא, דת, מצב בריאותי או כל מאפיין מוגן אחר/)
    expect(byId['iv-concerns'].help).toMatch(/אל תרשמו כאן מאפיינים אישיים או מידע שאינו נוגע לתפקיד/)
    expect(byId['iv-criterion-1'].help).toMatch(/לא התרשמות כללית ולא התאמה תרבותית/)
    expect(body).toMatch(/אינו מאבחן אישיות/)
    // The page states the limit of a structured form instead of promising that
    // structure removes bias.
    expect(body).toMatch(/אינו מבטיח נטרול הטיות/)
    expect(body).not.toMatch(/מנטרל הטיות|מבטל הטיות|אובייקטיבי לחלוטין/)
  })

  it('keeps the criteria owner-defined and job-related', () => {
    for (const id of ['iv-criterion-1', 'iv-criterion-2', 'iv-criterion-3']) {
      expect(byId[id].required).toBe(true)
      expect(byId[id].name).toMatch(/שנו את שם השדה בעורך/)
    }
    expect(byId['iv-additional-criterion']).toMatchObject({ type: 'text', required: false })
    expect(byId['iv-additional-criterion'].help).toMatch(/כתבו את שם הדרישה, לא תכונת אופי/)
    expect(byId['iv-additional-rating'].required).toBe(false)
    expect(body).toMatch(/מנהל\/ת הגיוס משנה אותם בעורך לדרישות האמיתיות של המשרה/)
  })

  it('keeps one independent record per interviewer on a shared reference', () => {
    expect(byId['iv-candidate-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['iv-candidate-reference'].help).toMatch(/כל המראיינים באותו שלב חייבים לרשום בדיוק את אותה אסמכתה/)
    expect(byId['iv-interviewer']).toMatchObject({ type: 'text', required: true })
    expect(byId['iv-interviewer'].help).toMatch(/אין למזג כמה מראיינים לרשומה אחת/)
    expect(byId['iv-round']).toMatchObject({ type: 'select', required: true })
    expect(byId['iv-round'].help).toMatch(/אין להשוות רשומות משלבים שונים כאילו הן זהות/)
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('מילוי הערכה נוספת')
  })

  it('treats the candidate name as optional and states the retention limit', () => {
    expect(byId['iv-candidate-name'].required).toBe(false)
    expect(byId['iv-candidate-name'].help).toMatch(/אם אתם יכולים לעבוד לפי אסמכתה בלבד, עדיף/)
    expect(byId['iv-candidate-name'].help).toMatch(/אל תרשמו כאן תעודת זהות, כתובת או פרטי קשר/)
    expect(body).toMatch(/הגבילו את הגישה לרשומות ההערכה לחברי הפאנל ולמנהל\/ת הגיוס בלבד/)
    expect(body).toMatch(/הטופס אינו מוחק נתונים מעצמו/)
  })

  it('leaves a complete unsigned, attachment-free path on the free plan', () => {
    expect(byId['iv-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['iv-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['iv-signature'].help).toMatch(/ואינה החלטת גיוס/)
    expect(byId['iv-attachments']).toMatchObject({ type: 'files', required: false })
    expect(byId['iv-attachments'].help).toMatch(/דורשת Lite ומעלה/)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'iv-candidate-reference', 'iv-role', 'iv-round', 'iv-interview-date',
      'iv-interviewer', 'iv-criterion-1', 'iv-criterion-1-evidence',
      'iv-criterion-2', 'iv-criterion-3', 'iv-recommendation',
      'iv-recommendation-reason',
    ])
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('iv-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options).toHaveLength(5)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^iv-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(24)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    for (const id of ['iv-candidate-reference', 'iv-candidate-name', 'iv-role', 'iv-interviewer', 'iv-work-sample-reference']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['interview_forms', 'evaluation_forms'])
    expect(fallback.industries).toEqual(['human_resources_forms'])
    expect(fallback.related_templates).toEqual([
      'job-application-form-template',
      'employee-performance-appraisal-form-template',
    ])
    expect(body).toMatch(/טופס הגשת מועמדות אוסף נתונים שהמועמד\/ת עצמו\/ה מוסר\/ת לפני הראיון/)
    expect(body).not.toMatch(/הבינלאומית/)
    expect(body).toMatch(/עוסקים בעובדים קיימים ובתקופת הערכה שכבר עברה/)
    expect(body).toMatch(/עדות עצמאית של מראיין\/ת על אדם שעדיין אינו עובד\/ת/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(24)
    expect(localized.structure.properties.map(field => field.id)).toContain('iv-recommendation')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.h1).toBe('טופס הערכת ראיון: עדות שנצפתה, דירוג מוגדר והמלצה מנומקת')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
