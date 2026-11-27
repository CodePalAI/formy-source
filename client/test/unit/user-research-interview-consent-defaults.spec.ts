import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'user-research-interview-consent-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
// Every choice field keeps its options under its own type key: the renderer
// reads field[field.type].options, so a multi_select carrying them under
// `select` renders an empty, unusable list.
const optionsOf = field => field[field.type]?.options ?? []
const optionIds = id => optionsOf(byId[id]).map(option => option.id)
const optionNames = id => optionsOf(byId[id]).map(option => option.name)
const prose = `${entry.description}${entry.structure.description ?? ''}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')
const notApplicable = 'לא רלוונטי - אינני מסכימ/ה להשתתף'

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('user research interview consent template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('consent-'))).toBe(true)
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
    expect(byId['consent-uses'].type).toBe('multi_select')
    expect(byId['consent-uses'].select).toBeUndefined()
    expect(byId['consent-uses'].multi_select.options.length).toBeGreaterThan(1)
    // Nothing is pre-answered on a consent form: every decision is the
    // participant's own, and the study fields are set by the researcher in the
    // editor rather than shipped with a value the template invented.
    expect(properties.every(property => (property.prefill ?? null) === null)).toBe(true)
    expect(properties.every(property => (property.prefill_today ?? false) === false)).toBe(true)
  })

  it('asks the three permissions as three separate required decisions', () => {
    for (const id of ['consent-participation', 'consent-recording', 'consent-quotation']) {
      expect(byId[id].type).toBe('select')
      expect(byId[id].required).toBe(true)
    }
    // Participation is a two-way decision in which refusal is a real answer,
    // not an absent one.
    expect(optionNames('consent-participation')).toEqual([
      'אני מסכימ/ה להשתתף בראיון',
      'אינני מסכימ/ה להשתתף בראיון',
    ])
    // Agreeing to the interview and agreeing to be recorded are not the same
    // answer: a written-notes-only option exists, and so does a flat refusal.
    expect(optionNames('consent-recording')).toContain('רישום בכתב בלבד, בלי הקלטה')
    expect(optionNames('consent-recording')).toContain('אינני מסכימ/ה להקלטה בשום צורה')
    // Quotation is a third, independent decision, including "do not quote me".
    expect(optionNames('consent-quotation')).toContain('אין לצטט אותי כלל')
    expect(optionNames('consent-quotation')).toContain('ציטוט אנונימי בלבד, בלי שם ובלי תפקיד')
    // The permitted-uses answer can be narrowed to internal analysis only.
    expect(optionNames('consent-uses')).toContain('ניתוח פנימי בלבד ותו לא')
    expect(byId['consent-uses'].required).toBe(true)
    // No single checkbox may bundle the three decisions together.
    const bundling = /(הקלטה|ציטוט)/
    for (const property of properties.filter(property => property.type === 'checkbox')) {
      expect(bundling.test(property.name)).toBe(false)
    }
  })

  it('lets someone decline without making false statements about the rest', () => {
    // A person who declines still has to answer the required recording,
    // quotation and use fields, so each one carries an explicit
    // not-applicable option rather than forcing an untrue answer.
    for (const id of ['consent-recording', 'consent-quotation', 'consent-uses']) {
      expect(optionNames(id)).toContain(notApplicable)
    }
    // Refusal never demands a reason.
    const reason = byId['consent-decline-reason']
    expect(reason.required ?? false).toBe(false)
    expect(reason.select.options.map(option => option.name)).toContain('מעדיפ/ה לא לומר')
    // Nor does it demand contact details.
    expect(byId['consent-participant-contact'].required ?? false).toBe(false)
    expect(byId['consent-participant-contact'].help).toContain('אין צורך למסור אותו כדי לסרב')
  })

  it('does not describe a refusal as consent on the success screen', () => {
    const submitted = entry.structure.submitted_text
    expect(submitted).toContain('ההחלטה נשמרה')
    expect(submitted).toContain('זו החלטה תקפה שנרשמה במלואה')
    expect(submitted).toContain('סירוב אינו דורש נימוק')
    // The success screen must not thank anyone for a consent that may not have
    // been given, and must not claim a meeting, a reminder or an approval.
    expect(/תודה על ההסכמה|ההסכמה שלך התקבלה|נרשמת לראיון/.test(submitted)).toBe(false)
    expect(submitted).toContain('אינו קובע פגישה')
    expect(submitted).toContain('אינו שולח תזכורת')
    expect(submitted).toContain('אינו מהווה אישור של ועדת אתיקה')
    // It states only what was really stored.
    for (const label of ['שם המחקר', 'תאריך ההחלטה']) expect(submitted).toContain(label)
  })

  it('keeps the study, its version and the researcher on every record', () => {
    for (const id of ['consent-study-name', 'consent-study-version', 'consent-researcher', 'consent-session-length']) {
      expect(byId[id].type).toBe('text')
      expect(byId[id].required).toBe(true)
    }
    // A required contact address is what makes withdrawal a real path rather
    // than a sentence.
    expect(byId['consent-researcher-contact'].type).toBe('email')
    expect(byId['consent-researcher-contact'].required).toBe(true)
    expect(byId['consent-decision-date'].type).toBe('date')
    expect(byId['consent-decision-date'].required).toBe(true)
    // The researcher is told to set these as editor defaults instead of the
    // template inventing a study name it cannot know.
    for (const id of ['consent-study-name', 'consent-study-version', 'consent-session-length']) {
      expect(byId[id].help).toContain('ברירת מחדל')
    }
    // The study explanation is authored before the decision is asked for.
    const explanations = ['consent-purpose-note', 'consent-what-happens', 'consent-data-note']
    for (const id of explanations) {
      expect(byId[id].type).toBe('nf-text')
      expect(byId[id].content).toContain('ערכו את הפסקה הזו לפני הפרסום')
    }
    const order = properties.map(property => property.id)
    for (const id of explanations) {
      expect(order.indexOf(id)).toBeLessThan(order.indexOf('consent-participation'))
    }
  })

  it('states the withdrawal path honestly and promises no automatic deletion', () => {
    expect(prose).toContain('הטופס אינו מוחק דבר מעצמו')
    expect(prose).toContain('אינו תמיד ניתן לשליפה בחזרה')
    expect(byId['consent-withdraw-ack'].type).toBe('checkbox')
    expect(byId['consent-withdraw-ack'].required).toBe(true)
    // No sentence may promise automatic deletion, automatic anonymisation or
    // guaranteed confidentiality. Each claim is checked per sentence so that a
    // denial containing the same words is not read as the promise it denies.
    const sentences = prose.split(/(?<=[.?!])|\n+/).map(part => part.trim()).filter(Boolean)
    const denied = /(אינו|אינה|אין |לא |אל תבטיחו)/
    for (const sentence of sentences) {
      if (/(מחיקה אוטומטית|אנונימיזציה אוטומטית|מבטיח סודיות|מבטיחה סודיות)/.test(sentence)) {
        expect(denied.test(sentence) || sentence.endsWith('?')).toBe(true)
      }
    }
  })

  it('stays out of clinical research, minors and ethics approval', () => {
    expect(prose).toContain('אינו הסכמה למחקר רפואי או קליני')
    expect(prose).toContain('אינו אישור של ועדת אתיקה')
    expect(prose).toContain('הסכמת הורה או אפוטרופוס')
    // No field asks for health data, an identity document or salary data.
    const outOfScope = /(^|\s)(תעודת זהות|ת\.ז|דרכון|מידע רפואי|אבחנה|תרופ|שכר|כתובת מגורים)(\s|$)/
    for (const property of properties) {
      expect(outOfScope.test(property.name)).toBe(false)
      for (const option of optionsOf(property)) expect(outOfScope.test(option.name)).toBe(false)
    }
    expect(properties.some(property => property.type === 'phone_number')).toBe(false)
    // The template claims no approval it cannot grant.
    const approvals = prose.split(/(?<=[.?!])|\n+/).filter(part => /ועדת אתיקה|ועדת הלסינקי/.test(part))
    expect(approvals.length).toBeGreaterThan(0)
    for (const sentence of approvals) {
      expect(/(אינו|אינה|אין |לא |מחוץ לטופס|תנאי מקדים)/.test(sentence) || sentence.trim().endsWith('?')).toBe(true)
    }
  })

  it('never conditions service access on taking part', () => {
    expect(byId['consent-service-ack'].type).toBe('checkbox')
    expect(byId['consent-service-ack'].required).toBe(true)
    expect(prose).toContain('סירוב אינו משפיע על השירות')
    expect(prose).toContain('אין להתנות גישה')
    expect(byId['consent-adult-ack'].required).toBe(true)
    expect(byId['consent-adult-ack'].help).toContain('18 ומעלה')
  })

  it('records one decision per person with nothing carried over', () => {
    expect(entry.structure.auto_save ?? false).toBe(false)
    expect(entry.structure.enable_partial_submissions ?? false).toBe(false)
    expect(entry.structure.re_fillable).toBe(true)
    expect(entry.structure.re_fill_button_text).toBe('מילוי החלטה של משתתף נוסף')
    expect(entry.structure.layout_rtl).toBe(true)
    expect(entry.structure.language).toBe('he')
    expect(entry.structure.presentation_style).toBe('classic')
    expect(entry.id).toBe(`fallback-${slug}`)
    expect(entry.structure.publicly_listed).toBe(true)
    expect(entry.structure.creator_id).toBeNull()
    expect(entry.structure.from_prod).toBe(false)
  })

  it('keeps a working unsigned free path and labels the upload accurately', () => {
    const file = byId['consent-attachment']
    expect(file.type).toBe('files')
    expect(file.required ?? false).toBe(false)
    // api/config/plans.php sets file_upload => false on Free.
    expect(file.help).toContain('אינה זמינה במסלול Free')
    expect(properties.filter(property => property.type === 'files')).toHaveLength(1)
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(properties.some(property => property.type === 'payment')).toBe(false)
    expect(entry.description).toContain('href="/pricing"')
    expect(prose).toContain('עובד במלואו במסלול חינמי ובלי חתימה גרפית')
    expect(properties.filter(property => property.required).every(property =>
      ['text', 'email', 'select', 'multi_select', 'date', 'checkbox'].includes(property.type))).toBe(true)
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['consent_forms', 'research_forms'])
    expect(entry.industries).toEqual(['research_forms', 'technology_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'customer-feedback-and-survey-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
      // A neighbour link must resolve to a real page. It is not a local
      // template (its content file carries only `he`), so the check goes
      // through the localization chain that actually resolves a template
      // rather than through one part of a content file.
      const neighbour = localizeTemplateForLocale({ slug: related }, 'he')
      expect(neighbour.name ?? neighbour.slug).toBeTruthy()
      expect(neighbour.structure.properties.length).toBeGreaterThan(0)
    }
    expect(entry.related_templates).not.toContain(slug)
    // The neighbour is labelled with the distinct job it owns.
    expect(entry.description).toContain('אוסף את התשובות עצמן')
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
    for (const id of ['consent-participation', 'consent-recording', 'consent-quotation', 'consent-uses']) {
      const localizedField = localized.structure.properties.find(property => property.id === id)
      expect(optionsOf(localizedField).map(option => option.id)).toEqual(optionIds(id))
    }
  })
})
