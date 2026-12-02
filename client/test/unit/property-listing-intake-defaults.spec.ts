import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'property-listing-intake-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('property listing intake template defaults', () => {
  it('separates the address that is supplied from the address that may be published', () => {
    expect(byId['pl-address']).toMatchObject({ type: 'text', required: true })
    expect(byId['pl-address'].help).toMatch(/מסירת הכתובת כאן אינה הסכמה לפרסם אותה/)
    expect(byId['pl-address-display']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pl-address-display')).toEqual([
      'כתובת מלאה, כולל מספר בית',
      'רחוב ועיר, בלי מספר בית',
      'שכונה ועיר בלבד',
      'עיר בלבד',
      'לא לפרסם פרטי מיקום עד שאאשר',
    ])
    expect(byId['pl-address-display'].help).toMatch(/הרשאה נפרדת מהמסירה/)
    expect(body).toMatch(/הכתובת המלאה היא שדה חובה/)
  })

  it('asks separately about photos and about contact details', () => {
    expect(byId['pl-photos']).toMatchObject({ type: 'files', required: false })
    expect(byId['pl-photos'].help).toMatch(/דורשת חבילת Lite ומעלה/)
    expect(byId['pl-photo-permission']).toMatchObject({ type: 'select', required: true })
    // The permission is asked even when nothing was uploaded, so an empty
    // photo field never implies a licence.
    expect(optionNames('pl-photo-permission')[0]).toBe('לא צורפו תמונות')
    expect(optionNames('pl-photo-permission')).toContain('לשימוש המתווך/ת בלבד, ללא פרסום')
    expect(byId['pl-photo-permission'].help).toMatch(/הרשאה נפרדת מהעלאת התמונות עצמן/)
    expect(byId['pl-contact-publication']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pl-contact-publication')[0]).toBe('רק דרך המתווך/ת, בלי פרטים שלי במודעה')
    expect(byId['pl-contact-publication'].help).toMatch(/ברירת המחדל אינה פרסום/)
    expect(byId['pl-owner-phone'].help).toMatch(/מספר זה אינו מתפרסם במודעה/)
  })

  it('keeps an unmeasured area unknown instead of inventing one', () => {
    // The measurement itself is optional and its provenance is not, which is
    // what stops a guess from being quoted later as a measured figure.
    expect(byId['pl-area']).toMatchObject({ type: 'number', required: false })
    expect(byId['pl-area'].help).toMatch(/עדיף שדה ריק ממספר מנוחש/)
    expect(byId['pl-area-source']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pl-area-source')).toEqual([
      'לא נמדד ואינו ידוע',
      'הערכה שלי, לא נמדדה',
      'מתוך היתר בנייה או תשריט',
      'מדידה של מודד או שמאי',
      'מתוך מסמכי רכישה או מודעה קודמת',
    ])
    expect(optionNames('pl-area-source')[0]).toBe('לא נמדד ואינו ידוע')
    expect(byId['pl-area-source'].help).toMatch(/אינו מודד ואינו מאמת שטח/)
    // The same "I do not know" escape exists on the other factual selects.
    for (const id of ['pl-accessibility', 'pl-parking', 'pl-storage', 'pl-condition']) {
      expect(optionNames(id)).toContain('איני יודע/ת')
    }
  })

  it('treats the asking price as a request, not a valuation', () => {
    expect(byId['pl-price']).toMatchObject({ type: 'text', required: false })
    expect(byId['pl-price'].help).toMatch(/אינו מעריך שווי ואינו משווה למאגר עסקאות/)
    expect(byId['pl-price-basis']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pl-price-basis')[0]).toBe('אין עדיין מחיר מבוקש')
    expect(optionNames('pl-price-basis')).toContain('הערכת שמאי')
    expect(body).toMatch(/אינו קובע אם המחיר סביר/)
  })

  it('records a declared capacity without verifying ownership', () => {
    expect(byId['pl-capacity']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pl-capacity')).toContain('איני הבעלים ואין לי עדיין הרשאה מהם')
    expect(byId['pl-capacity'].help).toMatch(/אינו בודק רישום בטאבו ואינו מאמת בעלות/)
    expect(byId['pl-other-owners']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pl-other-owners')).toContain('יש בעלים נוספים והסכמתם עדיין לא התקבלה')
    expect(byId['pl-other-owners'].help).toMatch(/אינה מהווה אישור של אף אחד אחר/)
  })

  it('says on the success screen that nothing was published', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/השמירה אינה פרסום/)
    expect(submitted).toMatch(/לא נוצרה מודעה/)
    expect(submitted).toMatch(/לא בוצעה העלאה ללוח או לפורטל/)
    expect(submitted).toMatch(/אינו בודק בעלות או רישום/)
    expect(submitted).toMatch(/אינו הערכת שווי/)
    expect(submitted).toMatch(/אינו אישור שטח מדוד/)
    expect(submitted).toMatch(/אינו הסכם תיווך או בלעדיות/)
    expect(submitted).toMatch(/כל אחת בנפרד/)
    expect(submitted).toMatch(/ולא נקבע ביקור/)
    // Every one of those claims is denied in the copy, so only the affirmative
    // promise is forbidden: the lookbehind keeps the denial itself from matching.
    expect(submitted).not.toMatch(/(?<!ולא |לא )(המודעה פורסמה|הנכס עלה לאתר|נקבע ביקור|השווי נקבע)/)
    expect(byId['pl-intro'].content).toMatch(/אינה מפרסמת מודעה ואינה הסכם תיווך/)
    expect(properties.indexOf(byId['pl-intro'])).toBe(0)
    expect(byId['pl-intro'].required).toBeUndefined()
  })

  it('records one property per submission because there is no repeating section', () => {
    expect(fallback.structure.re_fillable).toBe(true)
    expect(fallback.structure.re_fill_button_text).toBe('נכס נוסף')
    expect(fallback.structure.submit_button_text).toBe('שליחת פרטי הנכס')
    expect(fallback.structure.submitted_text).toMatch(/לנכס נוסף מלאו טופס נפרד/)
  })

  it('leaves a complete free, unsigned, photo-free path', () => {
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    expect(properties.filter(field => field.type === 'files' && field.required)).toHaveLength(0)
    expect(properties.filter(field => field.required).map(field => field.id)).toEqual([
      'pl-owner-name', 'pl-owner-phone', 'pl-capacity', 'pl-other-owners',
      'pl-listing-goal', 'pl-property-type', 'pl-address', 'pl-address-display',
      'pl-rooms', 'pl-area-source', 'pl-accessibility', 'pl-price-basis',
      'pl-availability', 'pl-photo-permission', 'pl-contact-publication',
      'pl-contact-preference',
    ])
    // Neither the measurement, the price nor the vacancy date is required, so
    // an owner who knows none of them can still submit.
    for (const id of ['pl-area', 'pl-price', 'pl-availability-date', 'pl-floor', 'pl-notes']) {
      expect(byId[id].required).toBe(false)
    }
  })

  it('collects no identity numbers, bank details or neighbour information', () => {
    expect(byId['pl-notes'].help).toMatch(/אל תכתבו כאן מספרי זהות, פרטי חשבון בנק או מידע על השכנים/)
    expect(byId['pl-photos'].help).toMatch(/בלי אנשים מזוהים ובלי מסמכים אישיים ברקע/)
    const forbidden = ['תעודת זהות', 'חשבון בנק', 'שווי הנכס']
    for (const field of properties) {
      for (const term of forbidden) {
        // Anchored on non-Hebrew edges so a term never matches as a
        // substring of an unrelated legitimate word.
        const pattern = new RegExp(`(?:^|[^\\u0590-\\u05FF])${term}(?![\\u0590-\\u05FF])`)
        expect(pattern.test(field.name)).toBe(false)
      }
    }
    expect(properties.filter(field => /tax|bank|id-number|valuation/i.test(field.id))).toHaveLength(0)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'date', 'files', 'email', 'phone_number', 'number'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('pl-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(3)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^pl-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(28)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    for (const id of ['pl-owner-name', 'pl-address', 'pl-floor']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|למשל/)
    }
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['content_forms', 'questionnaire_templates'])
    expect(fallback.industries).toEqual(['real_estate_forms', 'marketing_forms'])
    expect(fallback.related_templates).toEqual([
      'sales-lead-capture-form-template',
      'rental-agreement-form-template',
      'rental-property-condition-inspection-form-template',
      'customer-onboarding-form-template',
    ])
    expect(body).toMatch(/בלי שום מאפיין של נכס/)
    expect(body).toMatch(/קובעת את תנאי השכירות עצמם, אחרי שנמצא שוכר/)
    expect(body).toMatch(/עוסק בשלב שלפני המודעה בלבד/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(28)
    expect(localized.structure.properties.map(field => field.id)).toContain('pl-address-display')
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.h1).toBe('קליטת פרטי נכס: עובדות, מדידות ידועות והרשאות פרסום נפרדות')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
