import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'construction-change-order-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionNames = id => byId[id].select.options.map(option => option.name)

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('construction change-order template', () => {
  it('records one proposed change against an existing agreement', () => {
    // The job this template owns is a mid-project scope change, which is why the
    // original terms and the proposal are two separate mandatory fields rather
    // than one description: the comparison is the record.
    expect(byId['change-order-project-reference'].required).toBe(true)
    expect(byId['change-order-reference'].required).toBe(true)
    expect(byId['change-order-original-scope'].required).toBe(true)
    expect(byId['change-order-description'].required).toBe(true)
    expect(byId['change-order-original-scope'].multi_lines).toBe(true)
    expect(byId['change-order-description'].multi_lines).toBe(true)
  })

  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('change-order-'))).toBe(true)
    expect(properties.every(property => typeof property.type === 'string' && property.type)).toBe(true)
    expect(properties.every(property => typeof property.name === 'string' && property.name.trim())).toBe(true)
    for (const property of properties.filter(property => property.select)) {
      const options = property.select.options
      expect(options.length).toBeGreaterThan(1)
      expect(new Set(options.map(option => option.id)).size).toBe(options.length)
      expect(options.every(option => option.name.trim())).toBe(true)
    }
  })

  it('states cost and schedule direction separately from magnitude', () => {
    // A bare signed number cannot say whether an empty amount means "free" or
    // "not priced yet", so direction is its own required choice and the amount
    // is a non-negative magnitude that is allowed to stay blank.
    expect(byId['change-order-cost-effect'].required).toBe(true)
    expect(byId['change-order-schedule-effect'].required).toBe(true)
    expect(byId['change-order-amount'].required).toBe(false)
    expect(byId['change-order-schedule-days'].required).toBe(false)
    expect(byId['change-order-amount'].min_value).toBe(0)
    expect(byId['change-order-schedule-days'].min_value).toBe(0)
    expect(optionNames('change-order-cost-effect')).toContain('העלות אינה ידועה בשלב זה')
    expect(optionNames('change-order-schedule-effect')).toContain('ההשפעה אינה ידועה בשלב זה')
    expect(optionNames('change-order-cost-effect')).toContain('ללא שינוי בעלות')
    expect(optionNames('change-order-schedule-effect')).toContain('ללא שינוי בלוח הזמנים')
  })

  it('never lets an undecided or rejected change read as approved', () => {
    const decision = byId['change-order-decision']
    expect(decision.required).toBe(true)
    const names = optionNames('change-order-decision')
    expect(names).toEqual([
      'ממתין להחלטת הלקוח',
      'אושר על ידי הלקוח',
      'נדחה על ידי הלקוח',
      'נדרשת הצעה מתוקנת',
    ])
    // Required with an explicit pending option is what makes the state
    // unambiguous: there is no blank that a reader could take for approval.
    expect(names.filter(name => name.includes('אושר'))).toHaveLength(1)
    expect(byId['change-order-decision-date'].required).toBe(false)
    expect(byId['change-order-previous-reference'].required).toBe(false)
  })

  it('keeps a revised proposal as its own record', () => {
    expect(entry.structure.re_fillable).toBe(true)
    expect(byId['change-order-reference'].help).toContain('אסמכתה חדשה')
    expect(byId['change-order-previous-reference'].help).toContain('הצעה מתוקנת')
    expect(entry.questions.some(item => item.answer.includes('אסמכתת שינוי חדשה'))).toBe(true)
  })

  it('promises no contract, payment or approval automation', () => {
    const prose = `${entry.description}${entry.structure.submitted_text}${entry.structure.description}`
    // The success screen must describe what was really stored and deny the
    // automation a reader might otherwise assume.
    expect(entry.structure.submitted_text).toContain('נשמרה כרשומה נפרדת')
    expect(entry.structure.submitted_text).toContain('אין בכך עדכון אוטומטי')
    expect(entry.structure.submitted_text).toContain('אין בכך אישור עבודה')
    for (const claim of ['חשבונית', 'אישור משפטי', 'ייעוץ הנדסי']) expect(prose).toContain(claim)
    // Signature and approval are different actions, and the base form stays
    // unsigned so the free path works.
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(prose).toContain('חתימת המגיש אינה אישור הלקוח')
  })

  it('labels the only paid-plan field accurately', () => {
    const upload = properties.filter(property => property.type === 'files')
    expect(upload).toHaveLength(1)
    expect(upload[0].required).toBe(false)
    // api/config/plans.php sets file_upload => false on Free and true from Lite.
    expect(upload[0].help).toContain('Lite')
    expect(upload[0].help).toContain('גם כשהשדה אינו חובה')
  })

  it('uses existing taxonomy keys and links real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
  })

  it('serves the same entry through the localized runtime chain', () => {
    const localized = localizeTemplateForLocale({ slug }, 'he')
    expect(localized.structure.properties.map(property => property.id))
      .toEqual(properties.map(property => property.id))
    expect(localized.structure.properties.map(property => property.required))
      .toEqual(properties.map(property => Boolean(property.required)))
  })
})
