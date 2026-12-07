import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'
import { resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'

const slug = 'cash-register-reconciliation-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')

describe('cash register reconciliation template defaults', () => {
  it('calculates the difference from the two amounts and never treats it as a verdict', () => {
    const difference = byId['cr-difference']
    // Calculated fields are on in production (FORMY_COMPUTED_FIELDS, since
    // 2026-08-02), so the difference is a calculated field: the browser shows
    // it as soon as both amounts are in, and the server recalculates and
    // stores it beside the two numbers it came from (SEO plan item #12).
    expect(difference).toMatchObject({
      type: 'computed',
      mode: 'number',
      formula: '{cr-counted-cash} - {cr-expected-cash}',
      display_style: 'input',
    })
    expect(difference.required).toBeUndefined()
    expect(properties.filter(field => field.type === 'computed')).toEqual([difference])
    for (const id of ['cr-counted-cash', 'cr-expected-cash']) {
      expect(byId[id]).toMatchObject({ type: 'number', required: true })
    }
    // Counted minus expected: a surplus is positive and a shortfall negative.
    expect(resolveLiveComputedValues(fallback.structure, { 'cr-counted-cash': 2370, 'cr-expected-cash': 2450 }))
      .toEqual({ 'cr-difference': -80 })
    expect(resolveLiveComputedValues(fallback.structure, { 'cr-counted-cash': 2450, 'cr-expected-cash': 2450 }))
      .toEqual({ 'cr-difference': 0 })
    // With one amount missing the difference stays empty rather than a zero.
    expect(resolveLiveComputedValues(fallback.structure, { 'cr-counted-cash': 2370 })).toEqual({})
    expect(difference.help).toContain('המזומן שנספר בפועל פחות המזומן הצפוי')
    expect(difference.help).toContain('אי אפשר להקליד כאן')
    expect(byId['cr-difference-note'].content).toContain(
      '<strong>החישוב לא בודק אם הסכומים עצמם נכונים</strong>',
    )
    expect(body).toMatch(/החישוב לא מתקן ספירה שגויה/)
    expect(fallback.description).toContain('<a href="/features/calculated-fields">שדה מחושב</a>')
  })

  it('keeps the counted, expected and difference amounts checkable side by side', () => {
    // The three amounts are separate stored fields, so a reader can redo the
    // subtraction rather than trust a single verdict.
    const amounts = ['cr-expected-cash', 'cr-counted-cash', 'cr-difference']
    expect(amounts.map(id => byId[id].type)).toEqual(['number', 'number', 'computed'])
    expect(new Set(amounts).size).toBe(3)
    // The two documented worked examples really are that subtraction.
    expect(2450 - 2450).toBe(0)
    expect(2370 - 2450).toBe(-80)
    expect(body).toContain('ההפרש נרשם כאפס')
    expect(body).toContain('ההפרש נרשם כמינוס 80')
    // No copy says the form does not calculate: it does, and an assistant
    // reading the template would repeat a denial as a fact about Formy.
    const everyText = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description} ${allHelp} ${body}`
    for (const phrase of ['אינה מחשבת', 'הטופס אינו מחשב', 'אינו מבצע את החיסור', 'אתם מחשבים']) {
      expect(everyText).not.toContain(phrase)
    }
  })

  it('never presents an unresolved difference as balanced', () => {
    expect(byId['cr-difference-status']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('cr-difference-status')).toEqual([
      'אין הפרש, הספירה תואמת לצפוי',
      'עודף בקופה, הסיבה ידועה ומפורטת',
      'עודף בקופה, הסיבה אינה ידועה',
      'חוסר בקופה, הסיבה ידועה ומפורטת',
      'חוסר בקופה, הסיבה אינה ידועה',
    ])
    // An unknown cause has its own option for each direction, so "we do not
    // know" can never be recorded as a documented, closed difference.
    const unknown = optionNames('cr-difference-status').filter(name => name.endsWith('הסיבה אינה ידועה'))
    expect(unknown).toHaveLength(2)
    expect(byId['cr-review-status']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('cr-review-status')).toContain('נבדק, ההפרש נשאר פתוח לבירור')
    expect(optionNames('cr-review-status')[0]).toBe('טרם נבדק על ידי מורשה')
    expect(fallback.structure.submitted_text).toContain(
      '<strong>רשומה עם הפרש פתוח נשמרת כהפרש פתוח ואינה מוצגת כמאוזנת.</strong>',
    )
    expect(byId['cr-difference-note'].content).toMatch(/הפרש שאינו אפס אינו הופך לאיזון רק מפני שנכתב לו הסבר/)
    // The affirmative balance claim is banned; the denials above state the same
    // words ("does not guarantee that the books are balanced"), so a lookbehind
    // exempts the negated form and only the standalone claim fails.
    const positiveText = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`
    for (const phrase of ['הקופה מאוזנת', 'הספרים מאוזנים', 'איזון מובטח']) {
      expect(positiveText).not.toMatch(new RegExp(`(?<!אינו מבטיח ש|אינה מבטיחה ש|אינה מוכיחה ש|ללא )${phrase}`))
    }
  })

  it('keeps the currency, the expected amount and its source separate and stated', () => {
    expect(byId['cr-currency']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('cr-currency')).toHaveLength(4)
    expect(byId['cr-currency'].help).toMatch(/לספירה במטבע נוסף מלאו רשומה נפרדת/)
    expect(byId['cr-expected-source']).toMatchObject({ type: 'select', required: true })
    // Admitting there was no report at all is a real, selectable answer.
    expect(optionNames('cr-expected-source')).toContain('לא היה דוח, הסכום הצפוי הוערך')
    expect(byId['cr-expected-source'].help).toMatch(/הטופס אינו שולף אותו מאף מערכת/)
    expect(byId['cr-opening-float']).toMatchObject({ type: 'number', required: true })
    expect(byId['cr-opening-float'].help).toMatch(/כתבו 0 במפורש ולא השאירו ריק/)
    expect(byId['cr-expected-reference']).toMatchObject({ type: 'text', required: false })
  })

  it('lets a legitimate cash movement be explained before it looks like a shortfall', () => {
    expect(byId['cr-cash-movements']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('cr-cash-movements')[0]).toBe('לא היו תנועות מזומן מעבר למכירות')
    expect(optionNames('cr-cash-movements')).toEqual(expect.arrayContaining([
      'החזר כספי ללקוח',
      'הוצאה קטנה ששולמה מהקופה',
      'העברת מזומן לכספת',
    ]))
    expect(byId['cr-movement-reference']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['cr-movement-reference'].help).toMatch(/בלי אסמכתה, תנועה שהוצאה מהקופה נראית בדיוק כמו חוסר/)
  })

  it('records card and other totals as observations outside the calculation', () => {
    for (const id of ['cr-card-total', 'cr-other-total']) {
      expect(byId[id]).toMatchObject({ type: 'number', required: false })
    }
    expect(byId['cr-card-total'].help).toMatch(/אינו נכנס לחישוב ההפרש/)
    expect(body).toMatch(/במכוון אינם משתתפים בחישוב ההפרש/)
  })

  it('offers no place at all for card numbers or banking credentials', () => {
    const forbidden = /(מספר כרטיס|מספרי כרטיס|חשבון בנק|קוד כספת|סיסמ)/
    // No field name invites them, and every field that a respondent might
    // misuse says so in its own help text.
    for (const field of properties) expect(field.name).not.toMatch(forbidden)
    expect(byId['cr-deposit-reference'].help).toContain(
      '<strong>אין להזין כאן מספר חשבון בנק, מספר כרטיס או קוד כספת.</strong>',
    )
    expect(byId['cr-expected-reference'].help).toMatch(/אין להזין כאן מספרי כרטיס או חשבון/)
    expect(byId['cr-intro'].content).toContain(
      '<strong>אין להזין כאן מספרי כרטיס אשראי, מספרי חשבון בנק, קודי כספת או סיסמאות.</strong>',
    )
    expect(byId['cr-card-total'].help).toMatch(/אין להזין מספרי כרטיס/)
  })

  it('claims no register import, bank reconciliation, receipt or tax report', () => {
    expect(byId['cr-record-note'].content).toMatch(
      /אינה קבלה, אינה חשבונית, אינה דוח לרשויות ואינה מחליפה הנהלת חשבונות/,
    )
    expect(body).toMatch(/אין ייבוא מקופה רושמת, אין משיכת נתונים ממערכת סליקה, אין התאמה בנקאית/)
    expect(fallback.short_description).toContain('אינו מתחבר לקופה רושמת')
    expect(fallback.seo_description).toContain('אינה מתחברת לקופה רושמת')
  })

  it('accuses nobody and deducts nothing from anyone', () => {
    expect(byId['cr-cashier'].help).toMatch(/אין בטופס שדה אשם ואין ייחוס אחריות אישית להפרש/)
    expect(byId['cr-record-note'].content).toContain(
      '<strong>כל טענה כלפי עובד וכל ניכוי כפופים לדין ולנהלים שלכם ומטופלים מחוץ לטופס.</strong>',
    )
    expect(byId['cr-discrepancy-explanation'].help).toMatch(/בלי להאשים אדם מסוים ובלי להסיק גניבה/)
    for (const field of properties) {
      expect(field.name).not.toMatch(/(אשם|גניבה|ניכוי)/)
    }
  })

  it('corrects a miscount with a new marked record instead of overwriting', () => {
    expect(byId['cr-revision']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('cr-revision')).toEqual([
      'רשומה ראשונה למשמרת הזו',
      'רשומה מתקנת, מחליפה ספירה קודמת',
    ])
    expect(byId['cr-revision-reference']).toMatchObject({ type: 'text', required: false })
    expect(byId['cr-revision-reference'].help).toMatch(/וחובה בפועל ברשומה מתקנת/)
    expect(fallback.structure.re_fillable).toBe(true)
  })

  it('leaves no field pre-answered for the person closing the till', () => {
    for (const field of properties) {
      expect(field.value).toBeUndefined()
      if (field.type === 'checkbox') expect(field.value).not.toBe(true)
      if (field.type === 'date') expect(field.prefill_today).toBe(false)
    }
    expect(byId['cr-record-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['cr-record-ack'].help).toMatch(/ושהפרש פתוח נשאר פתוח עד לבירור/)
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'number', 'date', 'checkbox', 'computed'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('cr-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(2)
        for (const option of options) {
          expect(option.id).toMatch(/^cr-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(27)
    expect(properties.filter(field => field.required === true)).toHaveLength(15)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['report_forms', 'tracking_forms'])
    expect(fallback.industries).toEqual(['retail_forms', 'accounting_forms'])
    expect(fallback.related_templates).toEqual([
      'expense-reimbursement-form-template',
      'work-log-form-template',
      'building-committee-receipt-template',
    ])
    expect(body).toMatch(/טופס החזר הוצאות מטפל בהוצאה שעובד שילם מכיסו/)
    expect(body).toMatch(/יומן עבודה מתעד יום עבודה בטקסט חופשי ואינו עוסק בכסף/)
    expect(body).toMatch(/קבלה לוועד בית היא מסמך שמונפק לדייר/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(27)
    const localizedById = Object.fromEntries(localized.structure.properties.map(field => [field.id, field]))
    // The difference stays the calculated field after localization, so a
    // translated copy can never turn it back into a number someone types.
    expect(localizedById['cr-difference']).toMatchObject({ type: 'computed', formula: '{cr-counted-cash} - {cr-expected-cash}' })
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
