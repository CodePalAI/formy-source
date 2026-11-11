import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'rental-property-condition-inspection-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const conditionFields = ['pc-walls', 'pc-floor', 'pc-fixtures', 'pc-appliance']
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('rental property condition inspection template defaults', () => {
  it('dates a baseline and a later inspection with the same references', () => {
    expect(byId['pc-direction']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pc-direction')).toEqual([
      'מסירת הנכס לשוכר/ת בכניסה',
      'החזרת הנכס בסיום השכירות',
      'בדיקת ביניים מוסכמת במהלך השכירות',
    ])
    expect(byId['pc-inspection-date']).toMatchObject({ type: 'date', required: true, prefill_today: false })
    expect(byId['pc-property-reference'].help).toMatch(/בדיקת הכניסה ובדיקת ההחזרה חייבות לשאת בדיוק את אותה אסמכתה/)
    expect(byId['pc-tenancy-reference'].required).toBe(true)
    expect(byId['pc-room'].help).toMatch(/השתמשו באותו שם חדר בדיוק בכניסה ובהחזרה/)
    expect(body).toMatch(/שתי הבדיקות חיות זו לצד זו ואף אחת אינה דורסת את השנייה/)
  })

  it('attributes each record to the people who were actually there', () => {
    expect(byId['pc-recorded-by']).toMatchObject({ type: 'text', required: true })
    expect(byId['pc-recorded-by'].help).toMatch(/הרשומה משקפת את מה שהוא\/היא רשם\/ה/)
    expect(byId['pc-participants']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    // Presence is not agreement: the help says so, because a record signed by
    // nobody is still a record of one party's observation.
    expect(byId['pc-participants'].help).toMatch(/נוכחות אינה אישור/)
    expect(byId['pc-absent-participants']).toMatchObject({ type: 'text', required: false })
    expect(byId['pc-absent-participants'].help).toMatch(/רשומה שנכתבה בהיעדר צד אינה תיעוד משותף/)
  })

  it('keeps unknown and disputed condition available on every surface', () => {
    for (const id of conditionFields) {
      expect(byId[id].type).toBe('select')
      expect(optionNames(id)).toEqual([
        'לא נבדק בבדיקה הזו',
        'אינו קיים בחדר או באזור הזה',
        'תקין, לא נצפה ליקוי',
        'בלאי שנצפה, סביר לגיל הנכס',
        'ליקוי שנצפה, מתואר בהערות',
        'שנוי במחלוקת בין הנוכחים',
      ])
      expect(optionNames(id)[0]).toBe('לא נבדק בבדיקה הזו')
    }
    // "Not checked" and "fine" are deliberately different answers.
    expect(byId['pc-walls'].help).toMatch(/לא נבדק אינו תקין/)
    expect(body).toMatch(/חדר נעול שלא נכנסתם אליו אינו חדר תקין/)
  })

  it('preserves a disagreement instead of converting it to acceptance', () => {
    expect(byId['pc-disagreement']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pc-disagreement')).toEqual([
      'לא נרשמה מחלוקת בין הנוכחים',
      'נרשמה מחלוקת, מתוארת בהערות',
      'משתתף/ת לא אישר/ה את הרישום',
      'לא נבדק ולכן לא הוכרע',
    ])
    expect(byId['pc-disagreement'].help).toMatch(/אינו מכריע מחלוקת ואינו הופך אותה להסכמה/)
    expect(byId['pc-disagreement-notes'].help).toMatch(/בלי להכריע/)
    expect(body).toMatch(/אינו הופך אי-הסכמה להסכמה הדדית/)
  })

  it('claims no valuation, deduction, visual comparison, survey or legal proof', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אינו מעריך שווי נזק/)
    expect(submitted).toMatch(/אינו מחשב קיזוז מהפיקדון/)
    expect(submitted).toMatch(/אינו משווה תמונות אוטומטית/)
    expect(submitted).toMatch(/אינו מייצא דוח עם תמונות מוטבעות/)
    expect(submitted).toMatch(/אינו בדיקה הנדסית/)
    expect(submitted).toMatch(/אינו ראיה משפטית להסכמה בין הצדדים/)
    expect(submitted).toMatch(/מחלוקת שנרשמה נשמרת כמחלוקת/)
    expect(submitted).toMatch(/השמירה אינה אישור של הצד השני/)
    // The denial mentions the deposit, so the check targets the affirmative
    // outcome claims a condition record must never make.
    expect(submitted).not.toMatch(/הפיקדון יוחזר|הפיקדון יקוזז|יקוזז מהפיקדון|סכום הנזק|שני הצדדים אישרו/)
    expect(byId['pc-notes'].help).toMatch(/אל תרשמו כאן הערכת עלות, קיזוז מהפיקדון או האשמה אישית/)
    expect(byId['pc-photos'].help).toMatch(/אין השוואה חזותית אוטומטית ואין דוח עם תמונות מוטבעות/)
    expect(byId['pc-appliance'].help).toMatch(/לא בדיקת תקינות מקצועית/)
  })

  it('records one room per submission because there is no repeating section', () => {
    expect(byId['pc-room']).toMatchObject({ type: 'text', required: true })
    expect(byId['pc-room'].help).toMatch(/רשומה אחת לכל חדר/)
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('תיעוד חדר נוסף')
    expect(fallback.structure.submit_button_text).toBe('שמירת רשומת החדר')
    expect(fallback.structure.submitted_text).toMatch(/לתיעוד חדר נוסף מלאו רשומה נוספת עם אותן אסמכתאות/)
    expect(body).toMatch(/אין כאן מנגנון של קטע חוזר/)
  })

  it('keeps a meter reading meaningless without its units, and both optional', () => {
    expect(byId['pc-meter-type']).toMatchObject({ type: 'select', required: false })
    expect(optionNames('pc-meter-type')[0]).toBe('אין מונה בחדר הזה')
    expect(byId['pc-meter-reading']).toMatchObject({ type: 'text', required: false })
    expect(byId['pc-meter-reading'].help).toMatch(/רשמו גם את היחידות/)
    expect(byId['pc-meter-units']).toMatchObject({ type: 'select', required: false })
    expect(optionNames('pc-meter-units')).toEqual(['לא רלוונטי', 'קילוואט שעה', 'מטר מעוקב'])
    expect(byId['pc-meter-type'].help).toMatch(/אינו מתחבר לספק חשמל, מים או גז ואינו מאמת קריאה/)
    expect(byId['pc-keys-count']).toMatchObject({ type: 'text', required: false })
    expect(byId['pc-keys-count'].help).toMatch(/אל תרשמו כאן קודים או סיסמאות/)
  })

  it('leaves a complete unsigned, photo-free path on the free plan', () => {
    expect(byId['pc-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['pc-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    // The signature is one party's, so it is explicitly not a bilateral
    // acknowledgment.
    expect(byId['pc-signature'].help).toMatch(/ואינה אישור הצד השני/)
    expect(byId['pc-photos']).toMatchObject({ type: 'files', required: false })
    expect(byId['pc-photos'].help).toMatch(/דורשת Lite ומעלה/)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'pc-property-reference', 'pc-tenancy-reference', 'pc-direction',
      'pc-inspection-date', 'pc-recorded-by', 'pc-participants', 'pc-room',
      'pc-walls', 'pc-floor', 'pc-fixtures', 'pc-observations', 'pc-disagreement',
    ])
  })

  it('asks for no security detail and no personal blame', () => {
    expect(byId['pc-property-address']).toMatchObject({ type: 'text', required: false })
    expect(byId['pc-property-address'].help).toMatch(/אל תרשמו כאן קוד כניסה, מספר תיבת מפתחות או פרטי אבטחה/)
    for (const field of properties) {
      expect(field.name).not.toMatch(/קוד כניסה|סיסמ|תעודת זהות|עלות|קיזוז|פיקדון/)
      if (field.placeholder) expect(field.placeholder).not.toMatch(/קוד|סיסמ|₪/)
    }
    expect(properties.filter(field => /deposit|deduction|cost|price|amount/i.test(field.id))).toHaveLength(0)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('pc-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(3)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^pc-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(25)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    for (const id of ['pc-property-reference', 'pc-property-address', 'pc-tenancy-reference', 'pc-recorded-by', 'pc-room', 'pc-appliance-identifier']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['inspection_forms', 'report_forms'])
    expect(fallback.industries).toEqual(['real_estate_forms'])
    expect(fallback.related_templates).toEqual([
      'rental-agreement-form-template',
      'vehicle-handover-form-template',
      'work-completion-confirmation-form-template',
    ])
    expect(body).toMatch(/שדה אחד כללי למצב הנכס והריהוט במסירה/)
    expect(body).toMatch(/מסירת רכב הוא תיעוד ספציפי לרכב/)
    expect(body).toMatch(/אישור ביצוע עבודה מאשר שירות שבוצע/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(25)
    expect(localized.structure.properties.map(field => field.id)).toContain('pc-disagreement')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.h1).toBe('בדיקת מצב נכס: רשומה מתוארכת לכל חדר, בכניסה ובהחזרה')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })

  // The one rule on the page (YMYL registry: checked against the Rental and
  // Borrowing Law, s. 25ג and the Second Schedule, items 3 and 7).
  it('says what the law asks the contract itself to list, and links the law', () => {
    expect(fallback.description).toMatch(/שאינם קלי ערך ושהמשכיר ידע עליהם כשנכרת החוזה/)
    expect(fallback.description).toMatch(/<a href="https:\/\/www\.nevo\.co\.il\/law_html\/law00\/5149\.htm">חוק השכירות והשאילה<\/a>, סעיף 25ג והתוספת השנייה/)
  })
})
