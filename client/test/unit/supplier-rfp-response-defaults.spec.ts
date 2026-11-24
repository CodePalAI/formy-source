import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'supplier-rfp-response-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionIds = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.id)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('supplier RFP response template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('rfp-'))).toBe(true)
    expect(properties.every(property => typeof property.type === 'string' && property.type)).toBe(true)
    expect(properties.every(property => typeof property.name === 'string' && property.name.trim())).toBe(true)
    const allOptionIds = []
    for (const property of properties.filter(property => property.select || property.multi_select)) {
      const options = (property.select ?? property.multi_select).options
      expect(options.length).toBeGreaterThan(1)
      expect(new Set(options.map(option => option.id)).size).toBe(options.length)
      expect(options.every(option => option.name.trim())).toBe(true)
      allOptionIds.push(...options.map(option => option.id))
    }
    expect(new Set(allOptionIds).size).toBe(allOptionIds.length)
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
  })

  it('ties every response to one RFP reference and one document version', () => {
    expect(byId['rfp-reference'].required).toBe(true)
    // The version is required even when only one exists, because comparability
    // is exactly what a missing version destroys.
    expect(byId['rfp-version'].required).toBe(true)
    expect(byId['rfp-version'].help).toContain('חובה גם כשיש גרסה אחת בלבד')
    expect(byId['rfp-version'].help).toContain('אינו יודע איזו גרסה פורסמה')
    expect(byId['rfp-response-type'].required).toBe(true)
    // Declining to bid is a legitimate answer worth recording.
    expect(optionIds('rfp-response-type')).toEqual([
      'rfp-response-full',
      'rfp-response-partial',
      'rfp-response-alternative',
      'rfp-response-nobid',
    ])
    expect(entry.questions.some(item => item.question.includes('גרסת מסמך הדרישות'))).toBe(true)
    expect(prose).toContain('רשומה אחת לכל מענה')
  })

  it('forces included work, exclusions and assumptions to be stated', () => {
    for (const id of ['rfp-scope-response', 'rfp-deliverables', 'rfp-exclusions', 'rfp-assumptions']) {
      expect(byId[id].required).toBe(true)
      expect(byId[id].multi_lines).toBe(true)
      expect(byId[id].max_char_limit).toBeGreaterThan(0)
    }
    // Silence must not read as inclusion, so both fields demand an explicit
    // "none" rather than allowing a blank.
    expect(byId['rfp-exclusions'].help).toContain('מה שלא נכתב כאן ייקרא כאילו הוא כלול')
    expect(byId['rfp-exclusions'].help).toContain('כתבו זאת במפורש במקום להשאיר ריק')
    expect(byId['rfp-assumptions'].help).toContain('שדה חובה בכוונה')
    expect(entry.questions.some(item => item.question.includes('שדה ההחרגות הוא חובה'))).toBe(true)
  })

  it('keeps a declared deviation visible instead of disqualifying it', () => {
    expect(byId['rfp-deviations'].required).toBe(true)
    expect(optionIds('rfp-deviations')).toEqual([
      'rfp-deviation-none',
      'rfp-deviation-minor',
      'rfp-deviation-major',
    ])
    // The detail field cannot be required, because "no deviations" is a valid
    // answer that leaves it empty.
    expect(byId['rfp-deviations-detail'].required ?? false).toBe(false)
    expect(byId['rfp-deviations-detail'].help).toContain('נשאר גלוי לבודק ואינו מוסתר')
    expect(byId['rfp-deviations'].help).toContain('סטייה מוצהרת אינה פסילה')
    expect(prose).toContain('הטופס אינו פוסל הצעות')
  })

  it('makes the pricing basis comparable and the amount optional', () => {
    expect(byId['rfp-pricing-basis'].required).toBe(true)
    expect(byId['rfp-currency'].required).toBe(true)
    expect(byId['rfp-vat-basis'].required).toBe(true)
    expect(byId['rfp-pricing-basis'].help).toContain('מחיר קבוע ומחיר לפי שעות אינם אותו דבר')
    // Some procurements collect price in a separate channel, so an amount is
    // never forced and is never computed.
    expect(byId['rfp-total-amount'].type).toBe('number')
    expect(byId['rfp-total-amount'].required ?? false).toBe(false)
    expect(byId['rfp-total-amount'].help).toContain('אין חישוב, אין סיכום ואין השוואה אוטומטית')
    expect(byId['rfp-vat-basis'].help).toContain('אינו מחשב מע"מ')
    expect(byId['rfp-payment-terms'].help).toContain('אינו גובה תשלום')
    expect(properties.some(property => property.type === 'payment')).toBe(false)
    expect(entry.questions.some(item => item.question.includes('שדה הסכום אינו חובה'))).toBe(true)
  })

  it('records validity without pretending to enforce or expire it', () => {
    expect(byId['rfp-validity-date'].required).toBe(true)
    expect(byId['rfp-validity-date'].type).toBe('date')
    expect(byId['rfp-validity-date'].prefill_today).toBe(false)
    expect(byId['rfp-validity-date'].help).toContain('אינו נועל את ההצעה')
    expect(byId['rfp-validity-date'].help).toContain('אינו שולח תזכורת')
    expect(entry.structure.submitted_text).toContain('אינו מתריע כשתוקפה חולף')
  })

  it('denies the sealed vault, the deadline lock and the confidentiality guarantee', () => {
    for (const claim of [
      'אינו כספת הצעות סגורה',
      'אין נעילה עד מועד פתיחה',
      'אין חסימה אוטומטית של הגשה אחרי המועד',
      'אינו מבטיח סודיות בין המציעים',
    ]) expect(prose).toContain(claim)
    expect(byId['rfp-submission-ack'].type).toBe('checkbox')
    expect(byId['rfp-submission-ack'].required).toBe(true)
    expect(byId['rfp-submission-ack'].help).toContain('בעל הטופס יכול לצפות בהצעות שהתקבלו בכל רגע')
    expect(entry.questions.some(item => item.question.includes('סגורות עד מועד הפתיחה'))).toBe(true)
    // Sharing is an account setting, so the copy points at it rather than
    // claiming a permission model this template does not have.
    expect(entry.description).toContain('נגזרות מהגדרות השיתוף של החשבון שלכם')
  })

  it('claims no statutory tender compliance, no award and no purchase commitment', () => {
    for (const claim of [
      'אינו הליך מכרז ציבורי ואינו מקיים דרישות חוקיות של דיני מכרזים',
      'אינו קובע זוכה',
      'אינו מחשב ניקוד',
      'שליחת הצעה אינה יוצרת התקשרות',
    ]) expect(prose).toContain(claim)
    expect(byId['rfp-award-ack'].type).toBe('checkbox')
    expect(byId['rfp-award-ack'].required).toBe(true)
    expect(byId['rfp-award-ack'].help).toContain('אינה זכייה, אינה הזמנה, אינה חוזה')
    expect(entry.structure.submitted_text).toContain('לא נבחרה ולא נדחתה')
    expect(entry.structure.submitted_text).toContain('לא נשלחה הודעת זכייה')
    expect(entry.h1).toContain('לא זכייה')
    // Nothing in the template records a winner or a score.
    expect(properties.some(property => /זוכה|ניקוד|דירוג/.test(property.name))).toBe(false)
  })

  it('labels the optional upload accurately and keeps an unsigned free path', () => {
    const file = byId['rfp-supporting-file']
    expect(file.type).toBe('files')
    expect(file.required ?? false).toBe(false)
    // api/config/plans.php sets file_upload => false on Free.
    expect(file.help).toContain('אינה זמינה במסלול Free')
    expect(properties.filter(property => property.type === 'files')).toHaveLength(1)
    // A proposal is not an agreement, so no signature is collected here.
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(prose).toContain('אין בטופס שדה חתימה, מפני שהצעה אינה הסכם')
    expect(byId['rfp-supplier-id'].required ?? false).toBe(false)
    expect(byId['rfp-supplier-id'].help).toContain('אינו מאמת את המספר')
    expect(byId['rfp-references-contact'].help).toContain('אחרי שקיבלתם את הסכמתו')
    expect(entry.description).toContain('href="/pricing"')
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['proposal_forms', 'file_upload_forms'])
    expect(entry.industries).toEqual([])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'vendor-registration-form-template',
      'price-quote-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    expect(entry.description).toContain('לרישום ספק חדש והקמתו במערכת')
    expect(entry.description).toContain('שהיא הכיוון ההפוך')
    expect(entry.description).toContain('לבקשה פנימית להכנת חוזה אחרי שנבחרה הצעה')
    expect(entry.description).toContain('/templates/business-partnership-proposal-template')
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
    for (const id of ['rfp-response-type', 'rfp-deviations', 'rfp-pricing-basis', 'rfp-currency', 'rfp-vat-basis']) {
      const localizedField = localized.structure.properties.find(property => property.id === id)
      expect(localizedField.select.options.map(option => option.id)).toEqual(optionIds(id))
    }
  })
})
