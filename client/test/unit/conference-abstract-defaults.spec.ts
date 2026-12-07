import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'conference-abstract-submission-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionIds = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.id)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('conference abstract submission template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('ca-'))).toBe(true)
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
    // Option ids stay globally unique so a saved answer can never be read
    // against the wrong question.
    expect(new Set(allOptionIds).size).toBe(allOptionIds.length)
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
  })

  it('separates proposing content from buying an attendee ticket', () => {
    // Nothing in this template collects a ticket, a seat or a payment.
    expect(properties.some(property => property.type === 'payment')).toBe(false)
    for (const forbidden of ['כרטיס', 'תשלום', 'מחיר', 'ארוחה', 'לינה']) {
      expect(properties.some(property => property.name.includes(forbidden))).toBe(false)
    }
    expect(byId['ca-intro'].content).toContain('הצעה לתוכן, לא כרטיס לכנס')
    expect(entry.h1).toContain('לא רישום משתתפים')
    expect(entry.structure.description).toContain('אינו רישום משתתפים')
    expect(prose).toContain('מי שמגיש הצעה אינו רשום אוטומטית')
    expect(entry.description).toContain('/templates/business-event-registration-form-template')
  })

  it('lets a reviewer identify the proposal, its track and its preferred format', () => {
    expect(byId['ca-contribution-title'].required).toBe(true)
    expect(byId['ca-contribution-title'].max_char_limit).toBeGreaterThan(0)
    expect(byId['ca-track'].required).toBe(true)
    expect(byId['ca-format'].required).toBe(true)
    expect(byId['ca-abstract'].required).toBe(true)
    expect(byId['ca-abstract'].multi_lines).toBe(true)
    expect(byId['ca-audience-takeaway'].required).toBe(true)
    expect(byId['ca-keywords'].required).toBe(true)
    expect(optionIds('ca-format')).toEqual([
      'ca-format-talk',
      'ca-format-short',
      'ca-format-poster',
      'ca-format-workshop',
      'ca-format-panel',
    ])
    // A preference is not a booking: the committee still decides.
    expect(byId['ca-format'].help).toContain('העדפה בלבד')
    expect(byId['ca-format'].help).toContain('אינה משריינת מושב, אולם או זמן')
    expect(byId['ca-format-flexibility'].required).toBe(true)
    expect(byId['ca-track'].help).toContain('אינה קובעת שיבוץ')
    // "Let the committee classify it" is a legitimate answer, not a blocker.
    expect(optionIds('ca-track')).toContain('ca-track-unsure')
  })

  it('records a revision beside the original instead of replacing it', () => {
    expect(byId['ca-submission-type'].required).toBe(true)
    expect(optionIds('ca-submission-type')).toEqual(['ca-submission-new', 'ca-submission-revision'])
    // The reference and the change summary are optional because a first
    // submission has neither, and requiredness cannot be made conditional here.
    expect(byId['ca-proposal-reference'].required).toBe(false)
    expect(byId['ca-revision-summary'].required).toBe(false)
    expect(byId['ca-proposal-reference'].help).toContain('למלא רק בגרסה מתוקנת')
    expect(byId['ca-revision-summary'].help).toContain('הגרסה הקודמת נשמרת כפי שהיא ואינה משתנה')
    expect(byId['ca-submission-type'].help).toContain('אינו מוחק, אינו דורס ואינו מקשר אוטומטית')
    expect(prose).toContain('אין מנגנון היסטוריית גרסאות')
    expect(entry.structure.submitted_text).toContain('נשמרה לצד ההגשה הקודמת ולא במקומה')
    expect(entry.structure.re_fillable).toBe(true)
  })

  it('never lets a saved proposal look accepted, scored or scheduled', () => {
    for (const claim of [
      'אינו מקבל הצעה אוטומטית',
      'אינו מחשב ציון ואינו מדרג הצעות',
      'אינו משבץ מושב, אולם או שעה',
      'אינה שולחת הודעת קבלה או דחייה בשמכם',
    ]) expect(prose).toContain(claim)
    expect(entry.structure.submitted_text).toContain('ממתינה לבדיקת ועדת התוכנית')
    expect(entry.structure.submitted_text).toContain('לא אושרה ולא נדחתה')
    expect(entry.structure.submitted_text).toContain('לא שובץ לה מועד או אולם')
    expect(entry.structure.submit_button_text).toContain('לבדיקה')
    // No status field exists that a submitter could set to "accepted".
    expect(properties.some(property => /התקבל|אושר/.test(property.name))).toBe(false)
    expect(byId['ca-availability'].help).toContain('אינו לוח זמנים')
    expect(byId['ca-technical-needs'].help).toContain('אינו אישור שהציוד יסופק')
  })

  it('states the declarations are stored as given, with no verification', () => {
    expect(byId['ca-original-work'].type).toBe('checkbox')
    expect(byId['ca-original-work'].required).toBe(true)
    expect(byId['ca-original-work'].help).toContain('אין כאן בדיקת גניבה ספרותית')
    expect(byId['ca-permissions'].required).toBe(true)
    expect(byId['ca-permissions'].help).toContain('אין מאחוריה אימות מול אף גורם')
    // Prior publication is a fact to record, kept apart from the declaration.
    expect(byId['ca-prior-publication'].required).toBe(true)
    expect(byId['ca-prior-publication'].help).toContain('שאלה עובדתית, לא פסילה')
    expect(optionIds('ca-prior-publication')).toContain('ca-prior-none')
    expect(optionIds('ca-prior-publication')).toContain('ca-prior-published')
    expect(prose).toContain('אין השוואה למאגר פרסומים')
  })

  it('promises no blind review, no reviewer permissions and no publication', () => {
    expect(byId['ca-review-consent'].required).toBe(true)
    expect(byId['ca-review-consent'].help).toContain('אין כאן שיפוט עיוור מובטח')
    expect(byId['ca-review-consent'].help).toContain('אין בו מערכת הרשאות')
    expect(prose).toContain('אינו מקצה DOI')
    expect(prose).toContain('אינו יוצר ספר תקצירים')
    expect(entry.questions.some(item => item.question.includes('שיפוט עיוור'))).toBe(true)
    expect(entry.questions.some(item => item.answer.includes('להסתיר את פרטי המזהים ידנית'))).toBe(true)
  })

  it('describes the abstract limit as characters, not an enforced word count', () => {
    const abstract = byId['ca-abstract']
    expect(abstract.max_char_limit).toBe(2500)
    expect(abstract.help).toContain('המלצת אורך')
    expect(abstract.help).toContain('2,500 תווים, לא מספר מילים')
    expect(abstract.help).toContain('אין כאן ספירת מילים אוטומטית')
    expect(prose).toContain('אין קיצוץ אוטומטי')
    expect(entry.questions.some(item => item.question.includes('במילים או בתווים'))).toBe(true)
    // The guidance must never be phrased as an enforced word limit.
    expect(prose).not.toMatch(/מוגבל ל-?\d+\s*מילים/)
  })

  it('keeps affiliation and co-authors optional and free of personal data', () => {
    expect(byId['ca-affiliation'].required).toBe(false)
    expect(byId['ca-affiliation'].help).toContain('רשות בכוונה')
    expect(byId['ca-affiliation'].help).toContain('שדה ריק אינו פוגם בה')
    expect(byId['ca-coauthors'].required).toBe(false)
    expect(byId['ca-coauthors'].help).toContain('אל תזינו תעודות זהות')
    expect(byId['ca-presenting-author'].required).toBe(false)
    expect(byId['ca-presenting-author'].help).toContain('איש הקשר יציג')
    expect(byId['ca-accessibility-needs'].help).toContain('אין להזין מידע רפואי')
    expect(entry.questions.some(item => item.question.includes('שיוך מוסדי'))).toBe(true)
  })

  it('labels the optional upload accurately and keeps a free unsigned path', () => {
    const file = byId['ca-supporting-file']
    expect(file.type).toBe('files')
    expect(file.required).toBe(false)
    // api/config/plans.php sets file_upload => false on Free.
    expect(file.help).toContain('אינה זמינה במסלול Free')
    expect(properties.filter(property => property.type === 'files')).toHaveLength(1)
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(properties.filter(property => property.required).some(property => property.type === 'files')).toBe(false)
    expect(prose).toContain('אין בטופס שדה חתימה')
    expect(entry.description).toContain('href="/pricing"')
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['abstract_forms', 'proposal_forms'])
    expect(entry.industries).toEqual(['event_forms', 'university_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'business-event-registration-form-template',
      'event-sponsorship-proposal-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    // Each neighbour is linked with the job it actually owns.
    expect(entry.description).toContain('לרישום משתתפים לכנס עצמו, שהוא צורך אחר לגמרי')
    expect(entry.description).toContain('לגיוס חסויות למימון הכנס')
    expect(entry.description).toContain('/templates/performer-audition-registration-form-template')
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
    for (const id of ['ca-track', 'ca-format', 'ca-prior-publication', 'ca-availability', 'ca-technical-needs']) {
      const localizedField = localized.structure.properties.find(property => property.id === id)
      expect((localizedField.select ?? localizedField.multi_select).options.map(option => option.id))
        .toEqual(optionIds(id))
    }
  })
})
