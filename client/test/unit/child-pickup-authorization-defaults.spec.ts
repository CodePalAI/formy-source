import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'child-pickup-authorization-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
// Every choice field keeps its options under its own type key: the renderer
// reads field[field.type].options, so a multi_select carrying them under
// `select` renders an empty, unusable list.
const optionsOf = field => field[field.type]?.options ?? []
const optionIds = id => optionsOf(byId[id]).map(option => option.id)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('child pickup authorization template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('pickup-'))).toBe(true)
    expect(properties.every(property => typeof property.type === 'string' && property.type)).toBe(true)
    expect(properties.every(property => typeof property.name === 'string' && property.name.trim())).toBe(true)
    const allOptionIds = []
    for (const property of properties.filter(property => optionsOf(property).length)) {
      const options = optionsOf(property)
      expect(options.length).toBeGreaterThan(1)
      expect(new Set(options.map(option => option.id)).size).toBe(options.length)
      expect(options.every(option => option.name.trim())).toBe(true)
      allOptionIds.push(...options.map(option => option.id))
    }
    expect(new Set(allOptionIds).size).toBe(allOptionIds.length)
    // A choice field with no reachable options is the defect this guards.
    expect(byId['pickup-restrictions'].select).toBeUndefined()
    expect(optionIds('pickup-restrictions')).toHaveLength(5)
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
  })

  it('separates authorization, change and revocation as one explicit answer', () => {
    const action = byId['pickup-action']
    expect(action).toMatchObject({ type: 'select', required: true, without_dropdown: true })
    expect(optionIds('pickup-action')).toEqual([
      'pickup-action-authorize',
      'pickup-action-change',
      'pickup-action-revoke',
    ])
    // A revocation must be readable as a removal, never as another addition.
    const revoke = optionsOf(action).find(option => option.id === 'pickup-action-revoke')
    expect(revoke.name).toContain('ביטול')
    expect(action.help).toContain('כדי שרשומה לא תתפרש כתוספת כשהכוונה הייתה להסיר')
    // The pointer back at what is being changed exists, and is not forced,
    // because a guardian may not have a reference to quote.
    const previous = byId['pickup-previous-reference']
    expect(previous.type).toBe('text')
    expect(previous.required ?? false).toBe(false)
    expect(previous.help).toContain('רלוונטי בשינוי ובביטול')
  })

  it('gives every authorization a start date and a defined end', () => {
    expect(byId['pickup-validity-type']).toMatchObject({ type: 'select', required: true })
    expect(optionIds('pickup-validity-type')).toEqual([
      'pickup-validity-single-day',
      'pickup-validity-range',
      'pickup-validity-open',
    ])
    // A start date is never optional: an authorization with no beginning
    // cannot be checked against the day someone shows up at the gate.
    expect(byId['pickup-valid-from']).toMatchObject({ type: 'date', required: true })
    // The end date is optional only because an open-ended permission is a real
    // choice, and the template says out loud what that choice costs.
    const until = byId['pickup-valid-until']
    expect(until.type).toBe('date')
    expect(until.required ?? false).toBe(false)
    expect(until.help).toContain('השאירו ריק רק כשבחרתם תוקף פתוח')
    expect(byId['pickup-validity-type'].help).toContain('נשאר בתוקף עד שנשלח ביטול מפורש')
    expect(prose).toContain('הטופס אינו סוגר הרשאה בסוף השנה')
  })

  it('names the child and the authorized adult on every record', () => {
    for (const id of ['pickup-child-name', 'pickup-authorized-name', 'pickup-authorized-relationship']) {
      expect(byId[id]).toMatchObject({ type: 'text', required: true })
    }
    expect(byId['pickup-program-reference'].required).toBe(true)
    expect(byId['pickup-guardian-name'].required).toBe(true)
    expect(byId['pickup-guardian-relationship']).toMatchObject({ type: 'select', required: true })
    expect(optionIds('pickup-guardian-relationship')).toEqual([
      'pickup-rel-parent',
      'pickup-rel-legal-guardian',
      'pickup-rel-registered-adult',
    ])
    // One record is one authorized adult, because nothing here maintains a
    // running list or a change history inside a single submission.
    expect(properties.filter(property => property.id.startsWith('pickup-authorized-'))).toHaveLength(3)
    expect(prose).toContain('רשומה אחת עבור מבוגר מורשה אחד')
    expect(prose).toContain('ממלאים את הטופס פעמיים')
  })

  it('never presents itself as verification, approval or a custody decision', () => {
    const ack = byId['pickup-verification-ack']
    expect(ack).toMatchObject({ type: 'checkbox', required: true })
    expect(ack.help).toContain('אינה אישור לשחרר ילד')
    expect(ack.help).toContain('אינו מאמת שאתם ההורה או האפוטרופוס')
    expect(ack.help).toContain('אינו מכריע בשאלות משמורת')
    expect(ack.help).toContain('נוהל הבטיחות')
    expect(entry.structure.submitted_text).toContain('היא אינה אישור')
    expect(entry.structure.submitted_text).toContain('אינה מעדכנת אוטומטית את רשימת המורשים')
    expect(entry.structure.submitted_text).toContain('אינו מזהה את מי שמגיע בפועל לשער')
    // No claim of verification, certification or enforcement anywhere. Words
    // like "אוכף" do appear — but only ever denied, so the check is that every
    // occurrence is preceded by a negation rather than that the word is absent.
    for (const claim of ['תעודה רשמית', 'אישור רשמי', 'חוסם כניסה', 'מאמת את הזהות']) {
      expect(prose).not.toContain(claim)
    }
    // Who is doing the verifying is the whole point, so the check is by
    // subject: the form and the record never claim these verbs, while the
    // programme legitimately does.
    for (const subject of ['הטופס', 'הרשומה', 'הרשומה הזו']) {
      for (const verb of ['אוכף', 'אוכפת', 'מאמת', 'מאמתת', 'מבטל', 'מבטלת', 'מעדכן', 'מעדכנת']) {
        expect(prose).not.toContain(`${subject} ${verb}`)
      }
    }
    // And the real verifier is named rather than left implied.
    expect(prose).toContain('המסגרת מאמתת את זהות מי שמגיע בפועל')
    expect(prose).toContain('המסגרת היא זו שמעדכנת את רשימת המורשים שלה')
  })

  it('states that a revocation is not automatic anywhere else', () => {
    expect(byId['pickup-action'].help).toContain('אינו מבטל הרשאה אוטומטית בשום מערכת')
    expect(entry.structure.submitted_text).toContain('אינה מבטלת הרשאה קודמת בשום מערכת')
    expect(prose).toContain('ההרשאה הקודמת עדיין עשויה להופיע ברשימה')
    expect(byId['pickup-limits-note'].content).toContain('אינה מבטלת הרשאה במערכת אחרת')
  })

  it('sends urgent changes to the programme instead of the form', () => {
    const urgency = byId['pickup-urgency-ack']
    expect(urgency).toMatchObject({ type: 'checkbox', required: true })
    expect(urgency.help).toContain('אינו שולח התראה')
    expect(urgency.help).toContain('פנייה ישירה למסגרת')
    expect(entry.structure.submitted_text).toContain('צרו קשר ישיר עם המסגרת')
    expect(byId['pickup-intro'].content).toContain('לשינוי דחוף או לאיסוף של היום פנו ישירות למסגרת')
    // Two acknowledgements, and both are required: neither boundary is an
    // optional footnote the guardian can skip past.
    expect(properties.filter(property => property.type === 'checkbox')).toHaveLength(2)
    expect(properties.filter(property => property.type === 'checkbox').every(property => property.required)).toBe(true)
  })

  it('records restrictions as an explicit answer including "none"', () => {
    const restrictions = byId['pickup-restrictions']
    expect(restrictions).toMatchObject({ type: 'multi_select', required: true })
    expect(optionIds('pickup-restrictions')).toEqual([
      'pickup-limit-main-gate',
      'pickup-limit-show-id',
      'pickup-limit-call-first',
      'pickup-limit-this-child-only',
      'pickup-limit-none',
    ])
    // Required plus an explicit "no restrictions" option means an empty answer
    // can never be mistaken for a deliberate absence of conditions.
    const none = optionsOf(restrictions).find(option => option.id === 'pickup-limit-none')
    expect(none.name).toBe('אין הגבלות מיוחדות')
    expect(restrictions.help).toContain('הטופס אינו אוכף אותן')
  })

  it('asks for no identity documents and no protected traits', () => {
    // Whole words only, so a legitimate label is never matched by accident.
    const forbidden = /(^|\s)(תעודת זהות|ת\.ז|ספח|דרכון|תלוש|תלושי|משכורת|הכנסה|מצב משפחתי|גרוש|גרושה|היריון|הריון|דת|מוצא|מצב בריאות|צו|משמורת|תיק רפואי)(\s|$)/
    for (const property of properties) {
      expect(forbidden.test(property.name)).toBe(false)
      for (const option of optionsOf(property)) {
        expect(forbidden.test(option.name)).toBe(false)
      }
    }
    expect(properties.some(property => property.type === 'payment')).toBe(false)
    expect(properties.some(property => property.id.includes('id-number'))).toBe(false)
    // The free-text fields say what not to put in them.
    expect(byId['pickup-restrictions-note'].help).toContain('אין צורך בפרטים רפואיים')
    expect(byId['pickup-change-reason'].help).toContain('בלי מידע על מבוגרים שאינם צד לבקשה')
    expect(byId['pickup-privacy-note'].content).toContain('אין בטופס כספת מסמכים')
  })

  it('labels the optional upload and signature accurately and keeps a free path', () => {
    const file = byId['pickup-attachment']
    expect(file.type).toBe('files')
    expect(file.required ?? false).toBe(false)
    // api/config/plans.php sets file_upload => false on Free.
    expect(file.help).toContain('אינה זמינה במסלול Free')
    expect(file.help).toContain('אין להעלות תעודות זהות')
    const signature = byId['pickup-signature']
    expect(signature.type).toBe('signature')
    expect(signature.required ?? false).toBe(false)
    expect(signature.help).toContain('5 בחודש קלנדרי ב-Free ו-25 בתקופת חיוב ב-Lite')
    expect(signature.help).toContain('אינה מאמתת הרשאה הורית')
    expect(properties.filter(property => property.type === 'files')).toHaveLength(1)
    expect(properties.filter(property => property.type === 'signature')).toHaveLength(1)
    expect(entry.description).toContain('href="/pricing"')
    expect(prose).toContain('אין שדה חובה שדורש העלאת קובץ או חתימה')
    expect(properties.filter(property => property.required).every(property =>
      ['text', 'select', 'multi_select', 'date', 'email', 'checkbox'].includes(property.type))).toBe(true)
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['authorization_forms', 'permission_forms'])
    expect(entry.industries).toEqual(['education_forms', 'summer_camps_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'childcare-health-and-allergy-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    // Each neighbour is labelled with the distinct job it owns, so the links
    // are a boundary statement and not a pile of related keywords.
    expect(entry.description).toContain('ולא את השאלה מי מורשה לאסוף את הילד ביום רגיל')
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
    for (const id of ['pickup-action', 'pickup-validity-type', 'pickup-restrictions']) {
      const localizedField = localized.structure.properties.find(property => property.id === id)
      expect(optionsOf(localizedField).map(option => option.id)).toEqual(optionIds(id))
    }
  })
})
