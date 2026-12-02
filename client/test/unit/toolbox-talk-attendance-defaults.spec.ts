import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'toolbox-talk-attendance-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('toolbox talk attendance template', () => {
  it('records one named participant at one identified session', () => {
    // The unit of this record is a person at a session. Both halves are
    // mandatory, because a record missing either one cannot answer the only
    // question the form exists to answer: who was at that briefing.
    expect(byId['toolbox-talk-session-reference'].required).toBe(true)
    expect(byId['toolbox-talk-participant-name'].required).toBe(true)
    expect(byId['toolbox-talk-topic'].required).toBe(true)
    expect(byId['toolbox-talk-site'].required).toBe(true)
    expect(byId['toolbox-talk-instructor'].required).toBe(true)
    expect(byId['toolbox-talk-datetime'].required).toBe(true)
    expect(byId['toolbox-talk-datetime'].with_time).toBe(true)
    expect(byId['toolbox-talk-participant-name'].help).toContain('רשומה אחת לכל משתתף')
    // There is no repeating-section mechanism in this product, so a roster of
    // several people in one submission is not offered anywhere.
    expect(entry.structure.re_fillable).toBe(true)
    expect(entry.structure.re_fill_button_text).toBe('רישום משתתף נוסף')
  })

  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('toolbox-talk-'))).toBe(true)
    expect(properties.every(property => typeof property.type === 'string' && property.type)).toBe(true)
    expect(properties.every(property => typeof property.name === 'string' && property.name.trim())).toBe(true)
    for (const property of properties.filter(property => property.select)) {
      const options = property.select.options
      expect(options.length).toBeGreaterThan(1)
      expect(new Set(options.map(option => option.id)).size).toBe(options.length)
      expect(options.every(option => option.name.trim())).toBe(true)
    }
  })

  it('never pre-fills attendance or the declaration on the filler behalf', () => {
    const attendance = byId['toolbox-talk-attendance-status']
    expect(attendance.required).toBe(true)
    expect(attendance.select.options).toHaveLength(3)
    expect(optionNames('toolbox-talk-attendance-status')).toEqual([
      'נכחתי בתדריך המלא',
      'נכחתי בחלק מהתדריך',
      'לא נכחתי, נדרש תדריך השלמה',
    ])
    // A pre-selected answer would turn a declaration into a default, so no
    // field in this template carries a prefilled or pre-checked value.
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
    expect(byId['toolbox-talk-acknowledgment'].type).toBe('checkbox')
    expect(byId['toolbox-talk-acknowledgment'].required).toBe(true)
    expect(byId['toolbox-talk-acknowledgment'].help).toContain('אינה מסומנת מראש')
    expect(byId['toolbox-talk-datetime'].help).toContain('בפועל')
  })

  it('keeps two participants and two briefing versions apart', () => {
    // Attendance at version 3.1 is not attendance at 3.2, and the record has to
    // carry the version it was actually taken against to stay readable later.
    expect(byId['toolbox-talk-material-version']).toBeDefined()
    expect(byId['toolbox-talk-material-version'].required).toBe(false)
    expect(byId['toolbox-talk-material-version'].help).toContain('הגרסה שהוצגה בפועל')
    expect(byId['toolbox-talk-session-reference'].help).toContain('אותו מזהה בכל הרשומות')
    expect(entry.questions.some(item => item.answer.includes('אינו מופיע ברשומות של הגרסה החדשה'))).toBe(true)
    expect(entry.questions.some(item => item.answer.includes('רשומה אחת לאדם אחד'))).toBe(true)
  })

  it('stores attendance, open questions and the declaration as three separate fields', () => {
    const attendance = byId['toolbox-talk-attendance-status']
    const clarification = byId['toolbox-talk-clarification-status']
    const questions = byId['toolbox-talk-questions']
    const acknowledgment = byId['toolbox-talk-acknowledgment']
    expect([attendance.id, clarification.id, questions.id, acknowledgment.id]).toHaveLength(new Set([
      attendance.id, clarification.id, questions.id, acknowledgment.id,
    ]).size)
    expect(clarification.required).toBe(false)
    expect(questions.required).toBe(false)
    expect(questions.multi_lines).toBe(true)
    expect(optionNames('toolbox-talk-clarification-status')).toEqual(['לא, הכול היה ברור', 'כן, נדרשת הבהרה'])
    // Someone who attended and still has an open question is a real and common
    // case; the question must not overwrite or downgrade the attendance answer.
    expect(clarification.help).toContain('בנפרד מסטטוס הנוכחות')
    expect(questions.help).toContain('בנפרד מהצהרת הנוכחות')
    expect(clarification.help).toContain('אינו מעכב עבודה מעצמו')
    expect(questions.help).toContain('אין מענה אוטומטי')
  })

  it('calls itself an attendance record and not a qualification', () => {
    expect(entry.structure.submitted_text).toContain('רישום הנוכחות נשמר כרשומה נפרדת')
    expect(entry.structure.submitted_text).toContain('אין בו אישור שהתוכן הובן')
    expect(entry.structure.submitted_text).toContain('אין בו תעודת הסמכה')
    expect(entry.structure.submitted_text).toContain('אין בו קביעה שדרישת הדרכה כלשהי קוימה')
    // Each denial below answers a claim a reader could otherwise assume from a
    // safety-briefing form: comprehension, testing, certification, legal
    // compliance, verified identity, and automatic follow-up.
    for (const claim of [
      'אינו הוכחה שהתוכן הובן',
      'אינו מבחן',
      'אינו תעודה מוסמכת',
      'אינו קובע ואינו מאשר שדרישת הדרכה חוקית או חוזית כלשהי קוימה',
      'הוא הצהרה של הממלא ואינו אימות פיזי של נוכחות',
      'אין תזכורות אוטומטיות לתדריך הבא',
      'המעקב ידני',
    ]) expect(prose).toContain(claim)
    expect(byId['toolbox-talk-acknowledgment'].help).toContain('הצהרת נוכחות בלבד')
    expect(byId['toolbox-talk-material-link'].help).toContain('אינו נבדק')
  })

  it('works on the free plan and prices any signature honestly', () => {
    // The base structure deliberately ships without a signature or an upload so
    // the whole flow is usable on Free; both are described as opt-in additions.
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(properties.some(property => property.type === 'files')).toBe(false)
    expect(prose).toContain('בלי שדה חתימה')
    expect(prose).toContain('בכפוף למגבלותיו')
    expect(entry.description).toContain('href="/pricing"')
    // api/config/plans.php sets file_upload => false on Free and true from Lite.
    expect(prose).toContain('דורשת מסלול Lite ומעלה')
    expect(prose).toContain('חתימה בטופס אינה הופכת את הרישום לתעודת הסמכה')
  })

  it('uses existing taxonomy keys and links real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toHaveLength(3)
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    // The neighbours cover different stages, and the page has to say which is
    // which rather than list them as interchangeable alternatives.
    expect(entry.description).toContain('לרישום מראש לקורס')
    expect(entry.description).toContain('לאיסוף משוב על איכות ההדרכה')
    expect(entry.description).toContain('לאישור קבלת נוהל או מדיניות קבועה')
    expect(entry.description).toContain('אינו מחליף אף אחד מהם')
  })

  it('serves the same entry through the localized runtime chain', () => {
    const localized = localizeTemplateForLocale({ slug }, 'he')
    expect(localized.structure.properties.map(property => property.id))
      .toEqual(properties.map(property => property.id))
    // The static block carries no `required` key at all, so both sides are
    // compared as booleans; what matters is that the chain changes none of them.
    expect(localized.structure.properties.map(property => Boolean(property.required)))
      .toEqual(properties.map(property => Boolean(property.required)))
    expect(localized.structure.properties.map(property => property.type))
      .toEqual(properties.map(property => property.type))
    expect(localized.structure.language).toBe('he')
    expect(localized.structure.layout_rtl).toBe(true)
    const localizedAttendance = localized.structure.properties
      .find(property => property.id === 'toolbox-talk-attendance-status')
    expect(localizedAttendance.select.options.map(option => option.id))
      .toEqual(byId['toolbox-talk-attendance-status'].select.options.map(option => option.id))
  })
})
