import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'rental-enquiry-application-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
// A multi_select keeps its options under its own type key, not under `select`.
const optionsOf = field => field[field.type]?.options ?? []
const optionIds = id => optionsOf(byId[id]).map(option => option.id)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('rental enquiry application template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('rent-'))).toBe(true)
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
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
  })

  it('collects no identity, financial or protected-trait information by default', () => {
    // The whole point of the template: an enquiry is not a vetting file.
    // Whole words only: "מידת" legitimately contains the letters of "דת".
    const forbidden = /(^|\s)(תעודת זהות|ת\.ז|תלוש|תלושי|משכורת|הכנסה|חשבון בנק|דף חשבון|ערבות|ערב|מצב משפחתי|נשוי|רווק|היריון|הריון|דת|מוצא|גיל|שירות צבאי|מצב בריאות)(\s|$)/
    for (const property of properties) {
      // Field labels never ask for any of it; help text may only deny it.
      expect(forbidden.test(property.name)).toBe(false)
      for (const option of optionsOf(property)) {
        expect(forbidden.test(option.name)).toBe(false)
      }
    }
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(properties.some(property => property.type === 'payment')).toBe(false)
    for (const claim of [
      'אינו מבקש תעודת זהות, ספח, תלושי שכר, דפי חשבון בנק, אישורי הכנסה או המלצות ממעסיק',
      'אינו שואל על מצב משפחתי, מוצא, דת, גיל, היריון, מצב בריאותי או שירות צבאי',
    ]) expect(prose).toContain(claim)
    expect(byId['rent-intro'].content).toContain('אין צורך לצרף תעודת זהות, תלושי שכר, דפי חשבון או אישורי הכנסה')
  })

  it('asks for occupant count as a capacity number, not as a household profile', () => {
    expect(byId['rent-occupants']).toMatchObject({ type: 'number', required: true })
    expect(byId['rent-occupants'].help).toContain('הטופס אינו שואל מי הם, מה גילם ומה הקשר ביניהם')
    expect(prose).toContain('מספר הנפשות נשאל כי הוא רלוונטי לגודל הנכס, ולא כדי לברר מי הם')
    // No second field turns the count into a roster.
    expect(properties.some(property => /שמות|בני|ילדים|שותפים/.test(property.name))).toBe(false)
  })

  it('lets an approximate move-in date be stated as approximate', () => {
    expect(byId['rent-move-in-date']).toMatchObject({ type: 'date', required: true })
    expect(byId['rent-move-in-date'].help).toContain('גם אם הוא משוער')
    expect(byId['rent-move-in-flexibility'].required).toBe(true)
    expect(optionIds('rent-move-in-flexibility')).toEqual([
      'rent-flex-exact',
      'rent-flex-two-weeks',
      'rent-flex-month',
      'rent-flex-unknown',
    ])
    expect(byId['rent-move-in-flexibility'].help)
      .toContain('תאריך משוער עם ציון גמישות שימושי יותר מתאריך מדויק שאינו נכון')
    expect(byId['rent-tenancy-length'].required).toBe(true)
    expect(byId['rent-tenancy-length'].help).toContain('משך השכירות בפועל נקבע בחוזה, ולא כאן')
    expect(entry.questions.some(item => item.question.includes('תאריך הכניסה שלי עדיין לא ברור'))).toBe(true)
  })

  it('states that submitting is not approval, not a hold and not a contract', () => {
    expect(byId['rent-status-ack']).toMatchObject({ type: 'checkbox', required: true })
    expect(byId['rent-status-ack'].help)
      .toContain('אינה מאשרת אתכם כשוכרים, אינה שומרת את הנכס, אינה קובעת מועד צפייה ואינה חוזה')
    expect(entry.structure.submitted_text)
      .toContain('אינה אישור, אינה קבלה כשוכר, אינה שמירת הנכס ואינה חוזה')
    expect(entry.structure.submitted_text).toContain('הנכס נשאר זמין למתעניינים נוספים')
    expect(entry.structure.submitted_text).toContain('ולא נקבעה צפייה')
    for (const claim of [
      'אינה אישור, אינה קבלה כשוכר ואינה שמירת הנכס',
      'אינו חוזה שכירות ואינו יוצר התחייבות של אף צד',
      'וגם פנייה שנשלחה ראשונה אינה מקנה עדיפות',
    ]) expect(prose).toContain(claim)
    expect(entry.h1).toContain('לא חוזה ולא אישור')
  })

  it('denies credit checks, background checks and automatic ranking of applicants', () => {
    for (const claim of [
      'אינו מבצע בדיקת אשראי, בדיקת רקע, אימות זהות או בירור בהוצאה לפועל',
      'אינו מדרג מתעניינים ואינו בוחר ביניהם',
      'אין ניקוד, אין סינון אוטומטי ואין המלצה',
    ]) expect(prose).toContain(claim)
    expect(byId['rent-privacy-note'].type).toBe('nf-text')
    expect(byId['rent-privacy-note'].content).toContain('ואינו מתחבר לשום מאגר חיצוני')
    expect(byId['rent-privacy-note'].content).toContain('לצורך אחד')
    expect(entry.questions.some(item => item.question.includes('מקום עבודה או על הכנסה'))).toBe(true)
  })

  it('keeps several enquiries for one property independent and pending', () => {
    expect(byId['rent-listing-reference'].required).toBe(true)
    expect(byId['rent-listing-reference'].help).toContain('הטופס אינו מייצר מזהה בעצמו')
    expect(byId['rent-property-area'].required).toBe(true)
    expect(entry.structure.re_fillable).toBe(true)
    expect(prose).toContain('שתי הפניות קיימות זו לצד זו, שתיהן ממתינות לטיפול')
    expect(prose).toContain('אינו מייצר מזהה בעצמו ואינו מקבץ פניות אוטומטית')
    expect(entry.questions.some(item => item.question.includes('איזו פנייה שייכת לאיזה נכס'))).toBe(true)
  })

  it('treats viewing availability as availability, not as a booked appointment', () => {
    expect(byId['rent-viewing-availability']).toMatchObject({ type: 'multi_select', required: true })
    // The renderer reads options from field[field.type], so a multi_select that
    // parked them under `select` would render an empty list.
    expect(byId['rent-viewing-availability'].select).toBeUndefined()
    expect(byId['rent-practical-requirements'].select).toBeUndefined()
    expect(optionIds('rent-viewing-availability')).toHaveLength(5)
    expect(byId['rent-viewing-availability'].help)
      .toContain('הטופס אינו קובע פגישה, אינו שולח אישור ואינו שולח תזכורת')
    expect(prose).toContain('אינו מתאם צפייה בפועל')
    expect(prose).toContain('אין יומן, אין אישור הגעה ואין תזכורת')
    expect(entry.questions.some(item => item.question.includes('מתאם צפייה'))).toBe(true)
  })

  it('never claims to contact the applicant by itself', () => {
    expect(byId['rent-email']).toMatchObject({ type: 'email', required: true })
    expect(byId['rent-phone']).toMatchObject({ type: 'phone_number' })
    expect(byId['rent-phone'].required ?? false).toBe(false)
    expect(byId['rent-phone'].help).toContain('הטופס אינו מחייג ואינו שולח הודעות')
    expect(byId['rent-contact-preference'].required).toBe(true)
    expect(byId['rent-contact-preference'].help)
      .toContain('בעל הנכס הוא שחוזר אליכם באופן ידני')
    expect(optionIds('rent-contact-preference'))
      .toEqual(['rent-contact-email', 'rent-contact-phone', 'rent-contact-message'])
  })

  it('labels the optional upload accurately and keeps an unsigned free path', () => {
    const file = byId['rent-optional-attachment']
    expect(file.type).toBe('files')
    expect(file.required ?? false).toBe(false)
    // api/config/plans.php sets file_upload => false on Free.
    expect(file.help).toContain('אינה זמינה במסלול Free')
    // The one upload field explicitly steers away from sensitive documents.
    expect(file.help).toContain('ולא לתעודת זהות, לתלושי שכר או לדפי חשבון')
    expect(properties.filter(property => property.type === 'files')).toHaveLength(1)
    expect(entry.description).toContain('href="/pricing"')
    expect(prose).toContain('אין שדה חובה שדורש העלאה')
    expect(properties.filter(property => property.required).every(property =>
      ['text', 'select', 'multi_select', 'date', 'number', 'email', 'checkbox'].includes(property.type))).toBe(true)
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['application_forms', 'contact_forms'])
    expect(entry.industries).toEqual(['real_estate_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'rental-agreement-form-template',
      'appointment-request-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    // Each neighbour is labelled with the distinct job it owns.
    expect(entry.description).toContain('אחרי שסיכמתם עם שוכר והגעתם לשלב ההתקשרות')
    expect(entry.description).toContain('לקביעת מועד צפייה או פגישה בפועל')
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
    for (const id of ['rent-move-in-flexibility', 'rent-viewing-availability', 'rent-contact-preference']) {
      const localizedField = localized.structure.properties.find(property => property.id === id)
      expect(optionsOf(localizedField).map(option => option.id)).toEqual(optionIds(id))
    }
  })
})
