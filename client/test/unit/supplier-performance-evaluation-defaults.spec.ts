import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getTemplatePageFallback, localizeTemplateForLocale } from '../support/template-content.js'

const slug = 'supplier-performance-evaluation-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const dimensions = ['sup-quality', 'sup-delivery', 'sup-responsiveness', 'sup-commercial']
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('supplier performance evaluation template defaults', () => {
  it('scopes every rating to a stated review period', () => {
    // A rating with no period cannot be read: nobody knows what it covers.
    expect(byId['sup-period-start']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['sup-period-end']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['sup-period-start'].id).not.toBe(byId['sup-period-end'].id)
    expect(byId['sup-period-start'].help).toMatch(/הדירוג תמיד מתייחס לתקופה מוגדרת/)
  })

  it('requires the documented transactions the evaluation leans on', () => {
    expect(byId['sup-evidence-refs']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['sup-evidence-refs'].help).toMatch(/שדה חובה, כדי שהדירוג יישען על עסקאות מתועדות/)
    // Observed examples are required too, so a rating is always checkable.
    expect(byId['sup-examples']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['sup-examples'].help).toMatch(/הדוגמאות הן מה שהופך דירוג לניתן לבדיקה/)
  })

  it('never converts missing evidence into a failure or a zero', () => {
    // The exit criterion. Every scale carries an explicit not-assessed value,
    // placed last so it is not a degree of failure, and the value says so.
    for (const id of dimensions) {
      expect(byId[id]).toMatchObject({ type: 'select', required: true })
      const names = optionNames(id)
      expect(names).toHaveLength(5)
      expect(names.at(-1)).toBe('טרם ניתן להעריך בתקופה זו')
      expect(byId[id].select.options.at(-1).id).toBe(`${id}-unassessed`)
      // No numeric score hides inside an option name or id.
      for (const option of byId[id].select.options) {
        expect(option.name).not.toMatch(/[0-9]/)
      }
    }
    expect(byId['sup-quality'].help).toMatch(/בחרו שטרם ניתן להעריך: זו אינה תוצאה שלילית/)
    expect(body).toMatch(/אינו הופך חוסר מידע לאפס/)
  })

  it('states what each rating step means instead of leaving a bare scale', () => {
    expect(optionNames('sup-quality').slice(0, 4)).toEqual([
      'עומדת בדרישות באופן עקבי',
      'עומדת בדרישות עם חריגות בודדות',
      'חריגות חוזרות שדורשות טיפול',
      'אינה עומדת בדרישות',
    ])
    expect(optionNames('sup-delivery')[0]).toBe('עומד במועדים באופן עקבי')
    expect(optionNames('sup-responsiveness')[0]).toBe('מענה מהיר ויזום')
    expect(optionNames('sup-commercial')[0]).toBe('עומד בתנאים שסוכמו, מסמכים מדויקים')
    // Each dimension is worded for what it actually measures rather than being
    // the same generic 1-to-5 row repeated four times.
    expect(new Set(dimensions.map(id => optionNames(id).join('|'))).size).toBe(4)
  })

  it('computes no overall score and says why', () => {
    expect(properties.some(field => /ציון כולל|ממוצע|סה"כ|משוקלל/.test(field.name))).toBe(false)
    expect(properties.some(field => field.type === 'number')).toBe(false)
    expect(body).toMatch(/אין בטופס ציון כולל/)
    expect(body).toMatch(/שקלול, ממוצע או ציון משוקלל אינם מחושבים בטופס/)
  })

  it('records a follow-up decision without pretending to carry it out', () => {
    expect(byId['sup-action']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('sup-action')).toEqual([
      'אין צורך בפעולה, המשך עבודה רגיל',
      'שיחת משוב עם הספק',
      'תוכנית שיפור מוסכמת עם מועד בדיקה',
      'הגבלת היקף העבודה עד לשיפור',
      'העברה להחלטת גורם מוסמך אצלנו',
    ])
    expect(byId['sup-action'].help).toMatch(/ואינה מפעילה תהליך, התראה או שינוי סטטוס/)
    expect(byId['sup-action-owner'].required).toBe(false)
    expect(byId['sup-action-owner'].help).toMatch(/אינו שולח לו משימה או תזכורת/)
    expect(byId['sup-next-review']).toMatchObject({ type: 'date', required: true })
    expect(byId['sup-next-review'].help).toMatch(/ולא תזכורת אוטומטית של המערכת/)
  })

  it('states the boundaries this template must not overstep', () => {
    expect(body).toMatch(/אינה מעניקה ואינה שוללת סטטוס ספק מאושר/)
    expect(body).toMatch(/אינה מסירה ספק מרשימת ספקים/)
    expect(body).toMatch(/אין בטופס בדיקת רקע, סינון מול רשימות סנקציות/)
    expect(body).toMatch(/אין דירוג מחיר או השוואת הצעות/)
    expect(body).toMatch(/אין שליחת ההערכה לספק/)
    expect(byId['sup-commercial'].help).toMatch(/אין בשדה זה דירוג מחיר או השוואת הצעות/)
  })

  it('does not let the success screen imply a supplier status change', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/השמירה מתעדת הערכה בלבד/)
    expect(submitted).toMatch(/אין בה סטטוס ספק מאושר/)
    expect(submitted).toMatch(/אין ציון כולל מחושב/)
    expect(submitted).toMatch(/אין בדיקת רקע או סינון/)
    for (const claim of ['הספק אושר', 'הספק נחסם', 'הספק הוסר', 'הציון הכולל']) {
      expect(submitted).not.toContain(claim)
    }
  })

  it('evaluates one supplier and one period per record', () => {
    expect(byId['sup-supplier']).toMatchObject({ type: 'text', required: true })
    expect(byId['sup-review-reference']).toMatchObject({ type: 'text', required: true })
    expect(body).toMatch(/כל רשומה מתעדת ספק אחד ותקופה אחת/)
    expect(body).toMatch(/וההערכה הקודמת נשארת כפי שנשמרה/)
  })

  it('keeps the form settings within what the API accepts on creation', () => {
    expect(['classic', 'focused']).toContain(fallback.structure.presentation_style)
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.language).toBe('he')
    expect(fallback.structure.submit_button_text).toBeTruthy()
  })

  it('gives every field a unique id and a supported type', () => {
    expect(properties).toHaveLength(23)
    expect(new Set(properties.map(field => field.id)).size).toBe(23)
    expect(properties.every(field => field.id.startsWith('sup-'))).toBe(true)
    for (const field of properties) {
      expect(['text', 'date', 'select', 'files']).toContain(field.type)
      expect(field.name).toBeTruthy()
      if (field.type === 'select') {
        const options = field.select.options
        expect(options.length).toBeGreaterThan(1)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        expect(new Set(options.map(option => option.name)).size).toBe(options.length)
        expect(options.every(option => option.id && option.name)).toBe(true)
      }
    }
    expect(properties.filter(field => field.required)).toHaveLength(15)
    // Option ids stay unique across the whole form, so a stored name is never
    // ambiguous between two rating dimensions.
    const ids = properties.filter(field => field.type === 'select')
      .flatMap(field => field.select.options.map(option => option.id))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps a free unsigned path and labels the one optional upload honestly', () => {
    expect(properties.some(field => field.type === 'signature')).toBe(false)
    const uploads = properties.filter(field => field.type === 'files')
    expect(uploads).toHaveLength(1)
    expect(uploads[0].required).toBe(false)
    expect(uploads[0].help).toMatch(/Lite ומעלה/)
    expect(uploads[0].help).toMatch(/אל תעלו מסמכים מסחריים רגישים/)
  })

  it('keeps commercially sensitive detail out of the public sample copy', () => {
    const copy = [
      fallback.short_description, fallback.description, fallback.seo_description,
      ...fallback.questions.flatMap(entry => [entry.question, entry.answer]),
      ...properties.flatMap(field => [field.name, field.help, field.placeholder]),
    ].filter(Boolean).join(' ')
    expect(copy).not.toMatch(/0[0-9]{1,2}-?[0-9]{7}/)
    expect(copy).not.toMatch(/@[a-z0-9.-]+\.[a-z]{2,}/i)
    // No price, discount or payment term appears as a sample value, and every
    // sample supplier and reference is explicitly fictional.
    expect(copy).not.toMatch(/₪|\bש"ח\b/)
    expect(copy).not.toMatch(/הנחה של|תנאי תשלום שוטף/)
    expect(byId['sup-issues'].help).toMatch(/אל תכתבו כאן מחירים או תנאי התקשרות/)
    for (const sample of ['חברת דוגמה בע"מ', 'SUP-DEMO-Q3-014']) expect(copy).toContain(sample)
  })

  it('is registered with taxonomy that exists and with neighbours of a different intent', () => {
    const dir = resolve(__dirname, '../../data/forms/templates')
    const types = JSON.parse(readFileSync(resolve(dir, 'types.json'), 'utf8'))
    const industries = JSON.parse(readFileSync(resolve(dir, 'industries.json'), 'utf8'))
    for (const key of fallback.types) expect(Object.keys(types)).toContain(key)
    for (const key of fallback.industries) expect(Object.keys(industries)).toContain(key)
    expect(fallback.types).toEqual(['evaluation_forms', 'audit_forms'])
    expect(fallback.industries).toEqual(['manufacturing_forms'])
    expect(fallback.related_templates).not.toContain(slug)
    expect(new Set(fallback.related_templates).size).toBe(fallback.related_templates.length)
    expect(fallback.publicly_listed).toBe(true)
    // The two nearest owners are named with what actually separates them, so
    // the page cannot read as a synonym of either.
    expect(fallback.description).toMatch(/טופס רישום ספק חדש אוסף פרטי חברה, איש קשר ורישיון/)
    expect(fallback.description).toMatch(/טופס הערכת עובד מיועד להערכת עובדים בארגון/)
  })

  it('serves the same localized entry through the runtime override layer', () => {
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.name).toBe(fallback.name)
    expect(localized.structure.properties.map(field => field.id)).toEqual(properties.map(field => field.id))
    for (const id of dimensions) {
      expect(localized.structure.properties.find(field => field.id === id).select.options)
        .toEqual(byId[id].select.options)
    }
  })
})
