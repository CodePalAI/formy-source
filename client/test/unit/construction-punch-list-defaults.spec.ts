import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getTemplatePageFallback, localizeTemplateForLocale } from '../support/template-content.js'

const slug = 'construction-punch-list-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))

describe('construction punch-list template defaults', () => {
  it('records one located defect, so two defects cannot collapse into one', () => {
    // Location and the owner-entered reference are what keep two similar
    // defects in two rooms apart; neither may become optional.
    for (const id of ['punch-list-project', 'punch-list-location', 'punch-list-item-reference']) {
      expect(byId[id].required).toBe(true)
      expect(byId[id].type).toBe('text')
    }
    expect(byId['punch-list-issue']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    expect(byId['punch-list-inspection-date']).toMatchObject({ type: 'date', required: true })
  })

  it('keeps the form settings within what the API accepts on creation', () => {
    // A presentation_style the API rejects makes the template unusable at the
    // moment an owner saves it, which no field-level assertion would catch.
    expect(['classic', 'focused']).toContain(fallback.structure.presentation_style)
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.language).toBe('he')
  })

  it('gives every field a unique id and a supported type', () => {
    expect(properties).toHaveLength(16)
    expect(new Set(properties.map(field => field.id)).size).toBe(16)
    expect(properties.every(field => field.id.startsWith('punch-list-'))).toBe(true)
    for (const field of properties) {
      expect(['text', 'date', 'select', 'files']).toContain(field.type)
      expect(field.name).toBeTruthy()
    }
    expect(properties.filter(field => field.required)).toHaveLength(9)
  })

  it('separates the repair description from the verification decision', () => {
    // The exit criterion: filling in what was repaired must not be what marks a
    // defect verified. The repair field stays optional and non-deciding; the
    // outcome is a required choice made by whoever inspected.
    expect(byId['punch-list-proposed-fix'].required).toBe(false)
    expect(byId['punch-list-proposed-fix'].help).toContain('אינו מסמן שהליקוי נסגר')
    const outcome = byId['punch-list-outcome']
    expect(outcome).toMatchObject({ type: 'select', required: true })
    expect(outcome.select.options.map(option => option.name)).toEqual([
      'פתוח', 'נדרשת בדיקה חוזרת', 'תוקן ואומת', 'לא ניתן היה לבדוק בביקור הזה',
    ])
    expect(new Set(outcome.select.options.map(option => option.id)).size).toBe(4)
    expect(byId['punch-list-verification-date'].required).toBe(false)
  })

  it('models a reinspection as a separate record under the same reference', () => {
    const recordType = byId['punch-list-record-type']
    expect(recordType.required).toBe(true)
    expect(recordType.select.options.map(option => option.name)).toEqual(['בדיקה ראשונה', 'בדיקה חוזרת'])
    expect(recordType.help).toContain('אינה מחליפה את הרשומה הקודמת')
    expect(fallback.structure.submitted_text).toContain('רשומה נוספת תחת אותה אסמכתה')
    expect(fallback.structure.re_fillable).toBe(true)
  })

  it('defines severity explicitly instead of leaving it to the reader', () => {
    const severity = byId['punch-list-severity']
    expect(severity.required).toBe(true)
    expect(severity.select.options.map(option => option.name))
      .toEqual(['מונע מסירה', 'משפיע על שימוש', 'גמר ואסתטיקה'])
    for (const definition of ['לא ניתן למסור', 'ניתן למסור', 'תקין מבחינה תפקודית']) {
      expect(severity.help).toContain(definition)
    }
    expect(severity.help).toContain('ולא קביעה מקצועית או הנדסית')
  })

  it('claims no task management, notification or automatic closure', () => {
    expect(properties.some(field => field.type === 'signature')).toBe(false)
    for (const promise of ['אין בו סטטוס משותף', 'אין בטופס לוח קנבן', 'אין סגירה אוטומטית']) {
      expect(fallback.description).toContain(promise)
    }
    expect(fallback.structure.submitted_text).toContain('אין בכך סגירה אוטומטית של הליקוי')
    expect(byId['punch-list-trade'].help).toContain('אינו שולח הודעה או משימה')
    expect(byId['punch-list-target-date'].help).toContain('אינו סוגר את הליקוי')
  })

  it('labels the optional upload with the plan it actually needs', () => {
    const photo = byId['punch-list-photo']
    expect(photo).toMatchObject({ type: 'files', required: false })
    expect(photo.help).toContain('דורשת Lite ומעלה, גם כשהשדה אינו חובה')
    expect(photo.help).toContain('בלי אנשים ובלי פרטים מזהים')
  })

  it('uses current taxonomy and links neighbours with distinct intent', () => {
    expect(fallback.types).toEqual(['inspection_forms', 'field_report_forms'])
    expect(fallback.industries).toEqual(['construction_forms'])
    expect(fallback.related_templates).toEqual([
      'work-completion-confirmation-form-template',
      'work-log-form-template',
      'construction-change-order-form-template',
    ])
    const types = JSON.parse(readFileSync(resolve(__dirname, '../../data/forms/templates/types.json'), 'utf8'))
    const industries = JSON.parse(readFileSync(resolve(__dirname, '../../data/forms/templates/industries.json'), 'utf8'))
    for (const key of fallback.types) expect(types[key]).toBeTruthy()
    for (const key of fallback.industries) expect(industries[key]).toBeTruthy()
  })

  it('carries no real customer or resident identifiers in the public copy', () => {
    // Aimed at the human-readable copy: asset filenames legitimately contain
    // long digit runs, a phone number or an ID in the guidance would not.
    const copy = [
      fallback.short_description, fallback.description, fallback.seo_description,
      ...fallback.questions.flatMap(entry => [entry.question, entry.answer]),
      ...properties.flatMap(field => [field.name, field.help, field.placeholder]),
    ].filter(Boolean).join(' ')
    expect(copy).not.toMatch(/[0-9]{7,}/)
    expect(copy).not.toMatch(/0[0-9]{1,2}-?[0-9]{7}/)
    for (const marker of ['PRJ-DEMO-', 'PL-DEMO-']) expect(fallback.description).toContain(marker)
  })

  it('survives the localized merge chain with the same field identities', () => {
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    const merged = localized.structure.properties
    expect(merged.map(field => field.id)).toEqual(properties.map(field => field.id))
    expect(merged.find(field => field.id === 'punch-list-outcome').select.options.map(option => option.name))
      .toEqual(byId['punch-list-outcome'].select.options.map(option => option.name))
  })
})
