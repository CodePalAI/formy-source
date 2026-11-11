import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'custom-print-order-brief-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('custom print order brief template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('cp-'))).toBe(true)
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

  it('describes a variant without inventing a repeating grid', () => {
    // The exit criterion needs the shop to tell variants apart. There is no
    // repeating section in this product, so the breakdown is bounded text and
    // the copy says plainly that a second item is a second brief.
    expect(byId['cp-product-type'].required).toBe(true)
    expect(byId['cp-quantity-total'].required).toBe(true)
    expect(byId['cp-quantity-total'].type).toBe('number')
    expect(byId['cp-size-breakdown'].required).toBe(true)
    expect(byId['cp-color-breakdown'].required).toBe(true)
    expect(byId['cp-size-breakdown'].id).not.toBe(byId['cp-color-breakdown'].id)
    expect(byId['cp-size-breakdown'].max_char_limit).toBeGreaterThan(0)
    expect(byId['cp-size-breakdown'].help).toContain('אין בטופס טבלת מידות חוזרת')
    expect(byId['cp-product-type'].help).toContain('שלחו בריף נפרד לכל אחד')
    expect(prose).toContain('אין כאן טבלת וריאנטים')
    expect(entry.structure.re_fillable).toBe(true)
    // Garment colour is not print-colour accuracy, and the field says so.
    expect(byId['cp-color-breakdown'].help).toContain('צבע הפריט עצמו, לא צבעי ההדפסה')
    expect(byId['cp-color-breakdown'].help).toContain('גוון מדויק נקבע מול דוגמה פיזית')
  })

  it('pins the exact artwork version and forces a fresh proof decision on a revision', () => {
    const version = byId['cp-artwork-version']
    const status = byId['cp-artwork-status']
    expect(version.required).toBe(true)
    expect(status.required).toBe(true)
    expect(version.id).not.toBe(status.id)
    expect(optionNames('cp-artwork-status')).toEqual([
      'עיצוב חדש, נשלח בפעם הראשונה',
      'גרסה מתוקנת שמחליפה גרסה קודמת',
      'חזרה על עיצוב שכבר יוצר, ללא שינוי',
    ])
    expect(status.help).toContain('גרסה מתוקנת מחייבת החלטת פרוסט חדשה')
    expect(version.help).toContain('הסיבה השכיחה להדפסת הגרסה הלא נכונה')
    expect(entry.questions.some(item => item.answer.includes('עמודות נפרדות בתוצאות ובייצוא'))).toBe(true)
  })

  it('states truthfully what happens to the artwork link and the upload', () => {
    const link = byId['cp-artwork-link']
    const file = byId['cp-artwork-file']
    expect(link.type).toBe('url')
    expect(link.required).toBe(false)
    expect(file.type).toBe('files')
    expect(file.required).toBe(false)
    // The form stores a link; it does not fetch, open or validate it.
    expect(link.help).toContain('אינו פותח אותו, אינו מוריד את הקובץ')
    // api/config/plans.php sets file_upload => false on Free and true from Lite.
    expect(file.help).toContain('דורשת מסלול Lite ומעלה גם כששדה זה אינו חובה')
    expect(file.help).toContain('השתמשו בשדה הקישור')
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(prose).toContain('בלי שדה חתימה')
    expect(prose).toContain('בכפוף למגבלותיו')
    expect(entry.description).toContain('href="/pricing"')
  })

  it('treats the rights declaration as the customer speaking, not verification', () => {
    const rights = byId['cp-rights-declaration']
    expect(rights.type).toBe('checkbox')
    expect(rights.required).toBe(true)
    expect(rights.help).toContain('זו הצהרה שלכם בלבד')
    expect(rights.help).toContain('הטופס אינו מאמת בעלות')
    expect(rights.help).toContain('רשאי לסרב לייצר')
    expect(entry.questions.some(item => item.answer.includes('אינו מקנה רישיון'))).toBe(true)
    expect(prose).toContain('אינה מקנה זכות להעתיק עיצוב מוגן')
  })

  it('never presents a sent brief as approval to start production', () => {
    expect(entry.structure.submitted_text).toContain('נשמר כרשומה')
    expect(entry.structure.submitted_text).toContain('אין אישור פרוסט')
    expect(entry.structure.submitted_text).toContain('אין שמירת מלאי ואין התחלת ייצור')
    const proof = byId['cp-proof-required']
    expect(proof.required).toBe(true)
    expect(optionNames('cp-proof-required')).toEqual([
      'כן, נדרשת דוגמה או פרוסט לאישור לפני ייצור',
      'לא, אפשר לייצר לפי הקובץ כפי שנשלח',
      'לפי המלצת בית הדפוס',
    ])
    expect(proof.help).toContain('אינה יוצרת פרוסט ואינה מאשרת אותו')
    // The production approval reference is a separate field that records an
    // approval made elsewhere; an empty value is explicitly not a rejection.
    const approval = byId['cp-production-approval-reference']
    expect(approval.required).toBe(false)
    expect(approval.help).toContain('שדה ריק אינו אומר שההזמנה נדחתה')
    expect(approval.help).toContain('אינו מאשר ייצור בעצמו')
    expect(byId['cp-intro'].content).toContain('אינה אישור פרוסט')
  })

  it('makes no quote, tax, stock or colour-accuracy promise', () => {
    for (const claim of [
      'אינו מחשב מחיר, אינו מפיק הצעת מחיר ואינו מוסיף מס',
      'אינו שומר מלאי, אינו מזמין סחורה',
      'אינו מבטיח דיוק צבע',
      'אינו בודק את הקובץ',
    ]) expect(prose).toContain(claim)
    expect(byId['cp-quantity-total'].help).toContain('אין בטופס חישוב מחיר')
    expect(byId['cp-deadline'].required).toBe(true)
    expect(byId['cp-deadline'].with_time).toBe(false)
    expect(byId['cp-deadline'].prefill_today).toBe(false)
    expect(byId['cp-deadline'].help).toContain('אינו נשמר עבורכם ואינו מאושר בעצם השליחה')
    expect(byId['cp-delivery-method'].required).toBe(true)
    expect(byId['cp-delivery-method'].help).toContain('עלות משלוח, אם קיימת, נקבעת בהצעה')
    expect(byId['cp-product-details'].help).toContain('זמינות הדגם אינה מובטחת')
    expect(byId['cp-technique'].required).toBe(false)
    expect(byId['cp-technique'].help).toContain('רשאי להציע שיטה אחרת')
  })

  it('collects a reachable contact without demanding more than it needs', () => {
    expect(byId['cp-contact-name'].required).toBe(true)
    expect(byId['cp-email'].required).toBe(true)
    expect(byId['cp-email'].type).toBe('email')
    expect(byId['cp-phone'].required).toBe(false)
    expect(byId['cp-business'].required).toBe(false)
    expect(byId['cp-customer-reference'].required).toBe(false)
    expect(byId['cp-email'].help).toContain('אינו שולח הצעה אוטומטית')
    expect(byId['cp-print-locations'].type).toBe('multi_select')
    expect(byId['cp-print-locations'].required).toBe(true)
    expect(byId['cp-print-size'].required).toBe(false)
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['order_forms', 'file_upload_forms'])
    expect(entry.industries).toEqual(['retail_forms', 'services_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'product-inquiry-and-quote-request-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    expect(entry.description).toContain('ולכן אינו מחליף את הבריף הזה')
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
    const localizedStatus = localized.structure.properties
      .find(property => property.id === 'cp-artwork-status')
    expect(localizedStatus.select.options.map(option => option.id))
      .toEqual(byId['cp-artwork-status'].select.options.map(option => option.id))
    const localizedLocations = localized.structure.properties
      .find(property => property.id === 'cp-print-locations')
    expect(localizedLocations.multi_select.options.map(option => option.id))
      .toEqual(byId['cp-print-locations'].multi_select.options.map(option => option.id))
  })
})
