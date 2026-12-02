import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'travel-agent-trip-brief-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('travel agent trip brief template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('ta-'))).toBe(true)
    expect(properties.every(property => typeof property.type === 'string' && property.type)).toBe(true)
    expect(properties.every(property => typeof property.name === 'string' && property.name.trim())).toBe(true)
    for (const property of properties.filter(property => property.select || property.multi_select)) {
      const options = (property.select ?? property.multi_select).options
      expect(options.length).toBeGreaterThan(1)
      expect(new Set(options.map(option => option.id)).size).toBe(options.length)
      expect(options.every(option => option.name.trim())).toBe(true)
    }
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
  })

  it('lets a traveller answer "not decided yet" on the destination instead of leaving a blank', () => {
    // The exit criterion is a useful brief without a locked destination, so
    // flexibility is its own answered field rather than an empty text box.
    expect(byId['ta-destinations'].required).toBe(true)
    expect(byId['ta-destination-alternatives'].required).toBe(false)
    expect(byId['ta-destination-flexibility'].required).toBe(true)
    expect(byId['ta-destinations'].id).not.toBe(byId['ta-destination-alternatives'].id)
    expect(optionNames('ta-destination-flexibility')).toEqual([
      'היעד סגור, לא נשקול אחר',
      'נשקול חלופות דומות',
      'אין יעד, מבקשים המלצה',
    ])
    expect(byId['ta-destinations'].help).toContain('אם אין לכם יעד, כתבו זאת במפורש')
    expect(byId['ta-destination-alternatives'].help).toContain('חלופה אחת פותחת תאריכים ומחירים')
  })

  it('records date flexibility as a decision separate from the date range', () => {
    expect(byId['ta-date-from'].type).toBe('date')
    expect(byId['ta-date-to'].type).toBe('date')
    expect(byId['ta-date-from'].required).toBe(true)
    expect(byId['ta-date-to'].required).toBe(true)
    expect(byId['ta-date-from'].with_time).toBe(false)
    expect(byId['ta-date-to'].with_time).toBe(false)
    expect(byId['ta-date-from'].prefill_today).toBe(false)
    expect(byId['ta-date-to'].prefill_today).toBe(false)
    expect(byId['ta-date-flexibility'].required).toBe(true)
    expect(optionNames('ta-date-flexibility')).toEqual([
      'התאריכים קבועים ולא ניתנים לשינוי',
      'גמישות של יום-יומיים',
      'גמישות בתוך החודש',
      'גמישות בתוך העונה',
    ])
    expect(byId['ta-date-to'].help).toContain('אינו מחייב אתכם ואינו שומר תאריך')
    expect(entry.questions.some(item => item.answer.includes('גמישות בתוך חודש או עונה'))).toBe(true)
  })

  it('asks for broad age bands and never for a precise child date of birth', () => {
    expect(byId['ta-party-size'].type).toBe('number')
    expect(byId['ta-party-size'].required).toBe(true)
    const bands = byId['ta-age-bands']
    expect(bands.type).toBe('multi_select')
    expect(bands.required).toBe(false)
    expect(optionNames('ta-age-bands')).toEqual([
      'תינוקות, עד גיל שנתיים',
      'ילדים, גילי 3 עד 11',
      'נוער, גילי 12 עד 17',
      'מבוגרים',
      'גיל שלישי',
    ])
    expect(bands.help).toContain('הטופס אינו מבקש תאריכי לידה מדויקים')
    expect(byId['ta-party-size'].help).toContain('אין צורך בשמות ואין צורך בתאריכי לידה')
    expect(properties.some(property => property.type === 'date' && property.id.includes('birth'))).toBe(false)
    expect(entry.questions.some(item => item.answer.includes('קבוצות גיל רחבות בלבד'))).toBe(true)
  })

  it('keeps the budget answerable by pairing a range with a currency and a basis', () => {
    for (const id of ['ta-budget-range', 'ta-budget-currency', 'ta-budget-basis']) {
      expect(byId[id].required).toBe(true)
      expect(byId[id].type).toBe('select')
    }
    expect(optionNames('ta-budget-currency')).toEqual(['שקל', 'דולר', 'אירו'])
    expect(optionNames('ta-budget-basis')).toEqual(['לאדם', 'לכלל הקבוצה'])
    expect(optionNames('ta-budget-range')).toContain('לא הוגדר, נשמח לשמוע טווחים')
    expect(byId['ta-budget-basis'].help).toContain('אותו סכום לאדם ולקבוצה הם שני טיולים שונים')
    expect(byId['ta-budget-range'].help).toContain('אינו מבטיח שהיעד והתאריך אפשריים בתוכו')
  })

  it('captures travel style and the planning work actually requested', () => {
    expect(byId['ta-travel-style'].required).toBe(true)
    expect(optionNames('ta-travel-style')).toContain('דירות נופש או בתי אירוח')
    const priorities = byId['ta-activity-priorities']
    const services = byId['ta-planning-services']
    expect(priorities.type).toBe('multi_select')
    expect(services.type).toBe('multi_select')
    expect(priorities.required).toBe(true)
    expect(services.required).toBe(true)
    expect(optionNames('ta-planning-services')).toContain('ייעוץ בלבד, נזמין בעצמנו')
    expect(priorities.help).toContain('סימון הכול שקול לאי-סימון')
    expect(services.help).toContain('סימון כאן הוא בקשה בלבד')
    expect(byId['ta-followup-preference'].required).toBe(true)
    expect(byId['ta-followup-preference'].help).toContain('אינו שולח הודעה ואינו קובע פגישה')
  })

  it('keeps the accessibility field practical and out of medical territory', () => {
    const access = byId['ta-accessibility']
    expect(access.type).toBe('text')
    expect(access.required).toBe(false)
    expect(access.max_char_limit).toBeGreaterThan(0)
    expect(access.help).toContain('במונחים מעשיים בלבד')
    expect(access.help).toContain('אין לכתוב כאן אבחנות רפואיות')
    expect(access.help).toContain('אינו נותן חוות דעת רפואית')
    expect(entry.description).toContain('מסלולים ללא מדרגות')
  })

  it('collects no passport, card or uploaded document at brief stage', () => {
    expect(properties.some(property => property.type === 'files')).toBe(false)
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(byId['ta-intro'].content).toContain('אין להזין בטופס מספרי דרכון, פרטי כרטיס אשראי')
    expect(byId['ta-notes'].help).toContain('לא לפרטי דרכון ולא לפרטי תשלום')
    expect(prose).toContain('אין בו שדה העלאת קבצים')
    // api/config/plans.php sets file_upload => false on Free and true from Lite.
    expect(prose).toContain('דורשת מסלול Lite ומעלה')
    expect(prose).toContain('בלי שדה חתימה ובלי העלאת קבצים')
    expect(entry.description).toContain('href="/pricing"')
  })

  it('never presents a sent brief as a booking, a hold or a price', () => {
    expect(entry.structure.submitted_text).toContain('נשמר כרשומה')
    expect(entry.structure.submitted_text).toContain('לא בוצעה הזמנה, לא נשמר מקום')
    expect(entry.structure.submitted_text).toContain('לא נגבה תשלום')
    for (const claim of [
      'אינו מציג מחירי טיסות או זמינות חדרים בזמן אמת',
      'אינו מזמין, אינו משריין ואינו שומר מקום',
      'אינו ייעוץ ויזות',
      'אינו גובה תשלום ואינו קולט פרטי אמצעי תשלום',
    ]) expect(prose).toContain(claim)
    expect(byId['ta-email'].help).toContain('אינו שולח הצעה אוטומטית ואינו מחזיר מחירים')
    expect(entry.questions.some(item => item.answer.includes('אין שריון מושב או חדר ואין תשלום'))).toBe(true)
    expect(entry.structure.re_fillable).toBe(true)
    expect(prose).toContain('מלאו בריף אחד לכל טיול')
  })

  it('uses existing taxonomy keys and keeps the employee travel request intact', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['questionnaire_templates', 'request_forms'])
    expect(entry.industries).toEqual(['travel_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'travel-request-form-template',
      'client-inquiry-service-request-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    // The employee approval form keeps its own intent and is not superseded.
    expect(entry.description).toContain('אישור לנסיעת עבודה פנימית')
    expect(entry.description).toContain('נשאר הטופס הנכון לאישור פנימי ואינו מוחלף כאן')
    expect(entry.description).toContain('הם אינם מחליפים את בריף הטיול הזה')
    expect(entry.questions.some(item => item.answer.includes('שני הטפסים קיימים במקביל'))).toBe(true)
  })

  it('serves the same entry through the localized runtime chain', () => {
    const localized = localizeTemplateForLocale({ slug }, 'he')
    expect(localized.structure.properties.map(property => property.id))
      .toEqual(properties.map(property => property.id))
    expect(localized.structure.properties.map(property => Boolean(property.required)))
      .toEqual(properties.map(property => Boolean(property.required)))
    expect(localized.structure.properties.map(property => property.type))
      .toEqual(properties.map(property => property.type))
    expect(localized.structure.language).toBe('he')
    expect(localized.structure.layout_rtl).toBe(true)
    const localizedFlexibility = localized.structure.properties
      .find(property => property.id === 'ta-date-flexibility')
    expect(localizedFlexibility.select.options.map(option => option.id))
      .toEqual(byId['ta-date-flexibility'].select.options.map(option => option.id))
    const localizedBands = localized.structure.properties
      .find(property => property.id === 'ta-age-bands')
    expect(localizedBands.multi_select.options.map(option => option.id))
      .toEqual(byId['ta-age-bands'].multi_select.options.map(option => option.id))
  })
})
