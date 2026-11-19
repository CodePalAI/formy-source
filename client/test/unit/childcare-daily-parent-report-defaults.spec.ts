import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'childcare-daily-parent-report-form-template'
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

describe('childcare daily parent report template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('daily-'))).toBe(true)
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
    // A multi_select carrying its options under `select` renders an empty list.
    for (const id of ['daily-meals', 'daily-activities', 'daily-supplies']) {
      expect(byId[id].type).toBe('multi_select')
      expect(byId[id].select).toBeUndefined()
      expect(optionIds(id).length).toBeGreaterThan(1)
    }
    // Nothing is pre-answered: a report that arrives half filled in is a
    // report nobody actually made about this child on this day.
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
  })

  it('records exactly one child on one day, by a named caregiver', () => {
    expect(byId['daily-date']).toMatchObject({ type: 'date', required: true })
    expect(byId['daily-date'].help).toContain('ולא בהכרח היום שבו ממלאים')
    expect(byId['daily-caregiver']).toMatchObject({ type: 'text', required: true })
    expect(byId['daily-child-name']).toMatchObject({ type: 'text', required: true })
    expect(byId['daily-program']).toMatchObject({ type: 'text', required: true })
    // There is no repeating section here, so a second child is a second
    // submission and the template says so instead of implying a class diary.
    expect(properties.filter(property => property.id.startsWith('daily-child-'))).toHaveLength(2)
    expect(prose).toContain('ילד אחד ביום אחד')
    expect(prose).toContain('דוח לילד שני הוא שליחה שנייה ונפרדת')
    expect(entry.structure.re_fillable).toBe(true)
    expect(entry.structure.re_fill_button_text).toBe('דיווח על ילד נוסף')
    // Nothing may survive into the next child's report.
    expect(entry.structure.auto_save).toBe(false)
    expect(entry.structure.enable_partial_submissions).toBe(false)
    expect(entry.structure.submitted_text).toContain('הדוח הבא מתחיל ריק ואינו יורש דבר')
  })

  it('names the intended recipient without copying guardian contact details', () => {
    const recipient = byId['daily-recipient']
    expect(recipient).toMatchObject({ type: 'text', required: true })
    expect(recipient.help).toContain('שם בלבד')
    expect(recipient.help).toContain('אל תמלאו כאן טלפון או דוא"ל')
    expect(recipient.help).toContain('כדי למנוע מסירת דוח להורה של ילד אחר')
    // The template collects no guardian phone or email at all, so a daily
    // record cannot become a shadow copy of the programme's contact list.
    expect(properties.some(property => property.type === 'email')).toBe(false)
    expect(properties.some(property => property.type === 'phone_number')).toBe(false)
  })

  it('states that the record is internal and is not delivered to the guardian', () => {
    // Formy has no verified per-guardian distribution path, so the ticket's
    // fallback applies: the template is scoped to an internal record and says
    // so in the runtime copy, not only in the documentation.
    const ack = byId['daily-scope-ack']
    expect(ack).toMatchObject({ type: 'checkbox', required: true })
    expect(ack.help).toContain('נשמרת אצל המסגרת בלבד')
    expect(ack.help).toContain('אינו שולח אותה להורה')
    expect(entry.structure.submitted_text).toContain('לא נשלחה להורה')
    expect(prose).toContain('אין כאן הפצה אישית מאובטחת לכל הורה בנפרד')
    expect(prose).toContain('אין פורטל הורים')
    // No sentence may *assert* that the form sends the report. The denials and
    // the FAQ question both contain the words being screened, so this checks
    // polarity per sentence rather than banning the phrase outright.
    const sentences = prose
      .replace(/<[^>]+>/g, ' ')
      .split(/(?<=[.?!])|\n+/)
      .map(sentence => sentence.trim())
      .filter(Boolean)
    const sending = sentences.filter(sentence =>
      /(שולח|נשלח|שליחה אוטומטית|הפצה)/.test(sentence) && /(להורה|להורים|הורה|הורים)/.test(sentence))
    expect(sending.length).toBeGreaterThan(0)
    const denied = sending.filter(sentence =>
      /(אינו|אינה|אין |לא )/.test(sentence) || sentence.endsWith('?'))
    expect(denied).toEqual(sending)
    expect(prose).toContain('אינה מייל קבוצתי')
    expect(prose).toContain('אינו שולח מייל קבוצתי עם מידע על ילדים')
  })

  it('reports observations without diagnosing anything', () => {
    expect(prose).toContain('אינו כלי אבחון התפתחותי ואינו מסמך רפואי')
    expect(byId['daily-boundaries-note'].content).toContain('אינה אבחנה התפתחותית או רפואית')
    expect(byId['daily-discuss-note'].help).toContain('בלי אבחנה')
    expect(byId['daily-discuss-note'].help).toContain('בלי פירוט רפואי')
    expect(byId['daily-discuss-note'].help).toContain('בלי שמות של ילדים אחרים')
    // No behaviour scale, score or rating anywhere in the field set.
    const rating = /(^|\s)(דירוג|ציון|סולם|דרג|דרגו|התקדמות חריגה)(\s|$)/
    for (const property of properties) {
      expect(rating.test(property.name)).toBe(false)
      for (const option of optionsOf(property)) expect(rating.test(option.name)).toBe(false)
    }
    expect(properties.some(property => property.type === 'rating')).toBe(false)
    expect(properties.some(property => property.type === 'scale')).toBe(false)
    expect(prose).toContain('אין בו סולם התנהגות, אין דירוג')
    expect(byId['daily-rest'].help).toContain('אינו מעריך אם המנוחה תקינה')
    expect(byId['daily-activities'].help).toContain('בלי דירוג השתתפות')
  })

  it('lets a programme say a care observation does not apply to this age', () => {
    for (const id of ['daily-meals', 'daily-rest', 'daily-diapering']) {
      const names = optionsOf(byId[id]).map(option => option.name)
      expect(names).toContain('לא רלוונטי לגיל הזה')
    }
    // The escape hatch is an answer, not an empty field, on the two required
    // ones; diapering itself stays optional because it is age-bound care.
    expect(byId['daily-meals'].required).toBe(true)
    expect(byId['daily-rest'].required).toBe(true)
    expect(byId['daily-diapering'].required ?? false).toBe(false)
    expect(byId['daily-diapering'].help).toContain('אינו מנהל מעקב רפואי')
    expect(prose).toContain('כדי שהתשובה תהיה מפורשת ולא ריקה')
  })

  it('makes the practical follow-up explicit rather than inferred', () => {
    const supplies = byId['daily-supplies']
    expect(supplies).toMatchObject({ type: 'multi_select', required: true })
    expect(optionsOf(supplies).map(option => option.name)).toContain('אין צורך בכלום')
    expect(supplies.help).toContain('כדי שההורה יידע שמישהו בדק')
    // The positive note is required so the report is never only a deficit list.
    expect(byId['daily-positive-note']).toMatchObject({ type: 'text', required: true, multi_lines: true })
    const flag = byId['daily-discuss-flag']
    expect(flag).toMatchObject({ type: 'select', required: true })
    expect(optionIds('daily-discuss-flag')).toEqual(['daily-discuss-none', 'daily-discuss-yes'])
    expect(flag.help).toContain('אינה מנהלת את השיחה')
    expect(flag.help).toContain('אינה קובעת פגישה')
    expect(flag.help).toContain('אינה מתריעה לאיש')
  })

  it('routes real emergencies away from the form', () => {
    expect(byId['daily-boundaries-note'].content).toContain('אינה מתריעה במקרה חירום')
    expect(byId['daily-boundaries-note'].content).toContain('פנייה ישירה להורה')
    expect(byId['daily-scope-ack'].help).toContain('אירוע דחוף מחייב פנייה ישירה')
    expect(entry.structure.submitted_text).toContain('אירוע דחוף מחייב פנייה ישירה להורה')
    expect(prose).toContain('אינו מנגנון התראה')
  })

  it('puts privacy, access and retention on the programme and claims nothing', () => {
    const ack = byId['daily-privacy-ack']
    expect(ack).toMatchObject({ type: 'checkbox', required: true })
    expect(ack.help).toContain('מי בצוות רואה רשומות')
    expect(ack.help).toContain('כמה זמן הן נשמרות')
    expect(ack.help).toContain('אינה מעניקה אישור')
    expect(ack.help).toContain('אינה ייעוץ משפטי')
    expect(prose).toContain('תנאי מקדים לשימוש')
    // No compliance, certification or approval claim by the template itself.
    const overclaim = /(התבנית|הטופס|הרשומה)[^.]{0,60}(עומדת בדרישות|עומד בדרישות|מאושר על ידי|מאושרת על ידי|תקן|מבטיח עמידה)/
    expect(overclaim.test(prose)).toBe(false)
    expect(byId['daily-privacy-note'].content).toContain('אין למסור תעודות זהות')
    expect(byId['daily-child-name'].help).toContain('אין צורך בתעודת זהות')
    expect(byId['daily-child-ref'].help).toContain('זה אינו מספר תעודת זהות')
    expect(properties.some(property => property.type === 'payment')).toBe(false)
  })

  it('keeps a working unsigned free path and labels the upload accurately', () => {
    const file = byId['daily-attachment']
    expect(file.type).toBe('files')
    expect(file.required ?? false).toBe(false)
    // api/config/plans.php sets file_upload => false on Free.
    expect(file.help).toContain('אינה זמינה במסלול Free')
    expect(file.help).toContain('אין להעלות מסמכים רפואיים')
    expect(properties.filter(property => property.type === 'files')).toHaveLength(1)
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(entry.description).toContain('href="/pricing"')
    expect(prose).toContain('עובדים במסלול Free ובלי חתימה')
    expect(properties.filter(property => property.required).every(property =>
      ['text', 'select', 'multi_select', 'date', 'checkbox'].includes(property.type))).toBe(true)
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['report_forms', 'tracking_forms'])
    expect(entry.industries).toEqual(['education_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'student-absence-reporting-form-template',
      'parent-teacher-conference-request-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    // Each neighbour is labelled with the distinct job it owns.
    expect(entry.description).toContain('דיווח נכנס מההורה, לא דוח יוצא מהמסגרת')
    expect(entry.description).toContain('שמטרתה לתאם מפגש ולא לתעד יום')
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
    for (const id of ['daily-attendance', 'daily-meals', 'daily-supplies', 'daily-discuss-flag']) {
      const localizedField = localized.structure.properties.find(property => property.id === id)
      expect(optionsOf(localizedField).map(option => option.id)).toEqual(optionIds(id))
    }
  })
})
