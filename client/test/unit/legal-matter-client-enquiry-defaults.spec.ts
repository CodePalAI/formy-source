import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'legal-matter-client-enquiry-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
// Choice fields keep their options under their own type key: the renderer reads
// field[field.type].options, so options parked under the wrong key render empty.
const optionsOf = field => field[field.type]?.options ?? []
const optionIds = id => optionsOf(byId[id]).map(option => option.id)
const optionNames = id => optionsOf(byId[id]).map(option => option.name)
const prose = `${entry.description}${entry.structure.description ?? ''}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')
const sentencesOf = text => text.split(/(?<=[.?!])|\n+/).map(part => part.trim()).filter(Boolean)

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('legal matter client enquiry template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('legal-'))).toBe(true)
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
    // A first enquiry is written by the prospect, so nothing is pre-answered.
    expect(properties.every(property => (property.prefill ?? null) === null)).toBe(true)
    expect(properties.every(property => (property.prefill_today ?? false) === false)).toBe(true)
  })

  it('tells the prospect that sending the enquiry appoints no lawyer', () => {
    // The disclaimer is not buried in marketing prose: it is a required
    // acknowledgement on the form itself and repeated on the success screen.
    const ack = byId['legal-no-representation-ack']
    expect(ack.type).toBe('checkbox')
    expect(ack.required).toBe(true)
    expect(ack.help).toContain('אינה יוצרת ייצוג')
    expect(byId['legal-intro'].content).toContain('אינה יוצרת ייצוג')
    expect(entry.structure.submitted_text).toContain('אינה יוצרת ייצוג')
    expect(byId['legal-boundaries-note'].content).toContain('אינו יוצר יחסי עורך דין-לקוח')
    expect(byId['legal-no-advice-ack'].required).toBe(true)
    expect(prose).toContain('אינו ייעוץ משפטי')
    // No sentence anywhere may claim representation, a retainer or an accepted
    // case; every mention has to be a denial or a question.
    for (const sentence of sentencesOf(prose)) {
      if (/(יחסי עורך דין-לקוח|יוצר ייצוג|יוצרת ייצוג|פותח תיק|מבטיח ייצוג)/.test(sentence)) {
        expect(/(אינו|אינה|אין |לא |רק אחרי|עד אז)/.test(sentence) || sentence.endsWith('?')).toBe(true)
      }
    }
  })

  it('never suggests the form protects a deadline and routes urgency to real contact details', () => {
    const ack = byId['legal-no-deadline-ack']
    expect(ack.type).toBe('checkbox')
    expect(ack.required).toBe(true)
    expect(ack.help).toContain('אינו עוצר מועדים')
    expect(entry.structure.submitted_text).toContain('אינו עוצר מועדים ואינו מאריך תקופת התיישנות')
    // The urgent path is a real one: a dedicated block the firm fills with its
    // own phone and hours, ordered before every question.
    const instructions = byId['legal-contact-instructions']
    expect(instructions.type).toBe('nf-text')
    expect(properties.indexOf(instructions)).toBeLessThan(properties.indexOf(byId['legal-name']))
    expect(instructions.content).toContain('ערכו את הפסקה הזו לפני הפרסום')
    expect(instructions.content).toContain('פנו ישירות בטלפון')
    expect(entry.structure.submitted_text).toContain('פנו ישירות לפי פרטי הקשר')
    // Urgency is the prospect's own declaration, never a service promise.
    expect(byId['legal-urgency'].required).toBe(true)
    expect(byId['legal-urgency'].name).toContain('כפי שאתם מעריכים אותה')
    expect(byId['legal-urgency'].help).toContain('אינה התחייבות שלנו לזמן מענה')
    expect(optionNames('legal-urgency')).toContain('אינני יודע/ת')
    for (const sentence of sentencesOf(prose)) {
      if (/(עוצר מועד|עוצרת מועד|התיישנות|מענה דחוף|מענה מיידי|תוך 24)/.test(sentence)) {
        expect(/(אינו|אינה|אין |לא |איננו)/.test(sentence) || sentence.endsWith('?')).toBe(true)
      }
    }
  })

  it('keeps the enquiry minimal and never demands a full case file', () => {
    const file = byId['legal-attachment']
    expect(file.type).toBe('files')
    expect(file.required ?? false).toBe(false)
    // api/config/plans.php sets file_upload => false on Free.
    expect(file.help).toContain('אינה זמינה במסלול Free')
    expect(file.help).toContain('אל תעלו כאן את התיק המלא')
    expect(properties.filter(property => property.type === 'files')).toHaveLength(1)
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(properties.some(property => property.type === 'payment')).toBe(false)
    expect(entry.description).toContain('href="/pricing"')
    expect(prose).toContain('עובד במלואו במסלול חינמי')
    // Every required field is a plain, free-plan control.
    expect(properties.filter(property => property.required).every(property =>
      ['text', 'email', 'select', 'date', 'checkbox'].includes(property.type))).toBe(true)
    // The free-text summary asks for a short factual account, not the file.
    expect(byId['legal-summary'].multi_lines).toBe(true)
    expect(byId['legal-summary'].help).toContain('אל תכתבו כאן פרטים רגישים')
    expect(byId['legal-summary'].help).toContain('אל תצרפו את התיק המלא')
    // Nothing sensitive is collected up front.
    const outOfScope = /(תעודת זהות|ת\.ז|דרכון|מידע רפואי|אבחנה|כרטיס אשראי|אמצעי תשלום|חשבון בנק|מספר תיק)/
    for (const property of properties) {
      expect(outOfScope.test(property.name)).toBe(false)
      for (const option of optionsOf(property)) expect(outOfScope.test(option.name)).toBe(false)
    }
    expect(prose).toContain('אינו מבקש תעודת זהות')
  })

  it('asks for party names only for a conflict check it does not itself perform', () => {
    const parties = byId['legal-parties']
    expect(parties.required).toBe(true)
    expect(parties.multi_lines).toBe(true)
    expect(parties.help).toContain('ניגוד עניינים')
    expect(parties.help).toContain('אינו מבצע בדיקה אוטומטית')
    for (const sentence of sentencesOf(prose)) {
      if (/(בדיקת ניגוד עניינים אוטומטית|מצליב|בדיקה אוטומטית)/.test(sentence)) {
        expect(/(אינו|אינה|אין |לא )/.test(sentence) || sentence.endsWith('?')).toBe(true)
      }
    }
  })

  it('records a key date together with what that date actually means', () => {
    expect(byId['legal-key-date'].type).toBe('date')
    expect(byId['legal-key-date'].required ?? false).toBe(false)
    const meaning = byId['legal-key-date-meaning']
    expect(meaning.type).toBe('select')
    expect(meaning.required ?? false).toBe(false)
    // A bare date is not information, so the meanings are explicit and include
    // an honest "I have no known date".
    expect(optionNames('legal-key-date-meaning')).toEqual([
      'מועד דיון שנקבע',
      'מועד אחרון שנמסר לי בכתב',
      'תאריך האירוע עצמו',
      'תאריך קבלת מכתב או דרישה',
      'אין תאריך ידוע לי',
    ])
    expect(properties.indexOf(meaning)).toBe(properties.indexOf(byId['legal-key-date']) + 1)
  })

  it('lets the prospect choose a reply channel that is safe for them', () => {
    const method = byId['legal-reply-method']
    expect(method.type).toBe('select')
    expect(method.required).toBe(true)
    const names = optionNames('legal-reply-method')
    expect(names).toContain('דוא"ל בלבד')
    expect(names).toContain('טלפון, אך בלי להשאיר הודעה קולית')
    expect(names).toContain('דוא"ל, בלי לציין את שם המשרד בשורת הנושא')
    // A phone number is never forced on someone who asked for email only.
    expect(byId['legal-phone'].type).toBe('phone_number')
    expect(byId['legal-phone'].required ?? false).toBe(false)
    expect(byId['legal-reply-hours'].required ?? false).toBe(false)
    expect(byId['legal-language'].required ?? false).toBe(false)
    expect(method.help).toContain('עלולות להזיק לפונה')
    expect(entry.structure.submitted_text).toContain('אופן המענה המועדף')
    // Contacting the prospect is consented to, and only for this enquiry.
    expect(byId['legal-contact-consent'].required).toBe(true)
    expect(byId['legal-contact-consent'].help).toContain('לצורך המענה לפנייה הזו בלבד')
  })

  it('is honest that a first enquiry is not privileged', () => {
    const ack = byId['legal-confidentiality-ack']
    expect(ack.type).toBe('checkbox')
    expect(ack.required).toBe(true)
    expect(ack.help).toContain('אינה בהכרח חסויה')
    for (const sentence of sentencesOf(prose)) {
      if (/(חיסיון|חסוי|סודיות)/.test(sentence)) {
        expect(/(אינו|אינה|אין |לא |בהכרח|קשור להתקשרות)/.test(sentence) || sentence.endsWith('?')).toBe(true)
      }
    }
    // Local professional review is named as a prerequisite, not a certification.
    expect(prose).toContain('בדיקה מקצועית מקומית')
    expect(prose).toContain('באחריות המשרד')
  })

  it('treats existing representation and an open proceeding as real states', () => {
    const representation = byId['legal-representation']
    expect(representation.required).toBe(true)
    expect(optionNames('legal-representation')).toEqual([
      'אין לי ייצוג בעניין',
      'יש לי עורך/ת דין והייצוג נמשך',
      'הייתי מיוצג/ת והייצוג הסתיים',
      'אינני בטוח/ה',
    ])
    const proceeding = byId['legal-proceeding-status']
    expect(proceeding.required ?? false).toBe(false)
    expect(optionNames('legal-proceeding-status')).toContain('אינני יודע/ת')
    expect(optionNames('legal-matter-category')).toContain('אחר או אינני בטוח/ה')
  })

  it('describes on the success screen only what was really stored', () => {
    const submitted = entry.structure.submitted_text
    expect(submitted).toContain('הפנייה נשמרה')
    expect(submitted).toContain('שמות הצדדים')
    expect(submitted).toContain('התאריך המהותי ומשמעותו')
    expect(submitted).toContain('אינו קובע פגישה')
    expect(submitted).toContain('אינו פותח תיק')
    expect(submitted).toContain('אינו גובה תשלום')
    // No booking, payment or automated triage is claimed anywhere.
    for (const sentence of sentencesOf(prose)) {
      if (/(קובע פגישה|קובעת פגישה|גובה תשלום|תזכורת אוטומטית|ניתוב אוטומטי)/.test(sentence)) {
        expect(/(אינו|אינה|אין |לא )/.test(sentence) || sentence.endsWith('?')).toBe(true)
      }
    }
  })

  it('records one enquiry per submission with nothing carried over', () => {
    expect(entry.structure.auto_save ?? false).toBe(false)
    expect(entry.structure.enable_partial_submissions ?? false).toBe(false)
    expect(entry.structure.re_fillable).toBe(true)
    expect(entry.structure.re_fill_button_text).toBe('שליחת פנייה נוספת')
    expect(entry.structure.layout_rtl).toBe(true)
    expect(entry.structure.language).toBe('he')
    expect(entry.structure.presentation_style).toBe('classic')
    expect(entry.id).toBe(`fallback-${slug}`)
    expect(entry.structure.publicly_listed).toBe(true)
    expect(entry.structure.creator_id).toBeNull()
    expect(entry.structure.from_prod).toBe(false)
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['contact_forms', 'questionnaire_templates'])
    expect(entry.industries).toEqual(['services_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'legal-petition-form-template',
      'client-inquiry-service-request-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
      // A neighbour link must resolve to a real page, and these are not local
      // templates (their content files have no `fallback`), so resolution goes
      // through the localization chain that actually serves a template page.
      const neighbour = localizeTemplateForLocale({ slug: related }, 'he')
      expect(neighbour.name ?? neighbour.slug).toBeTruthy()
      expect(neighbour.structure.properties.length).toBeGreaterThan(0)
    }
    expect(entry.related_templates).not.toContain(slug)
    // Each neighbour carries the distinct job it owns, not a synonym label.
    expect(entry.description).toContain('אוסף נושא עתירה')
    expect(entry.description).toContain('מבקש תקציב ומועד התחלה')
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
    for (const id of ['legal-reply-method', 'legal-matter-category', 'legal-key-date-meaning', 'legal-urgency', 'legal-representation']) {
      const localizedField = localized.structure.properties.find(property => property.id === id)
      expect(optionsOf(localizedField).map(option => option.id)).toEqual(optionIds(id))
    }
  })

  it('keeps title, description and headings inside the shared SEO budgets', () => {
    expect(entry.seo_title.length).toBeLessThanOrEqual(60)
    expect(entry.seo_description.length).toBeLessThanOrEqual(160)
    expect(entry.seo_title).toContain('Formy')
    expect(entry.h1).toBeTruthy()
    expect((entry.description.match(/<h1/g) ?? [])).toHaveLength(0)
    expect((entry.description.match(/<h2/g) ?? []).length).toBeGreaterThanOrEqual(8)
    expect(entry.questions.length).toBeGreaterThanOrEqual(6)
    expect(entry.questions.every(item => item.question.trim() && item.answer.trim().length > 60)).toBe(true)
    expect(entry.short_description.length).toBeLessThanOrEqual(200)
  })
})
