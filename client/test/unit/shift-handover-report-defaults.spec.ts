import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'shift-handover-report-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('shift handover report template', () => {
  it('names both sides of one handover', () => {
    // A handover has two parties. Without the incoming side the record is just
    // another end-of-day log, which is the job the work log already owns.
    expect(byId['shift-handover-site-team'].required).toBe(true)
    expect(byId['shift-handover-reference'].required).toBe(true)
    expect(byId['shift-handover-date'].required).toBe(true)
    expect(byId['shift-handover-slot'].required).toBe(true)
    expect(byId['shift-handover-outgoing-supervisor'].required).toBe(true)
    expect(byId['shift-handover-incoming-team'].required).toBe(true)
    expect(byId['shift-handover-reference'].help).toContain('רשומה משלו')
    expect(entry.structure.re_fillable).toBe(true)
  })

  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('shift-handover-'))).toBe(true)
    expect(properties.every(property => typeof property.type === 'string' && property.type)).toBe(true)
    expect(properties.every(property => typeof property.name === 'string' && property.name.trim())).toBe(true)
    for (const property of properties.filter(property => property.select)) {
      const options = property.select.options
      expect(options.length).toBeGreaterThan(1)
      expect(new Set(options.map(option => option.id)).size).toBe(options.length)
      expect(options.every(option => option.name.trim())).toBe(true)
    }
    for (const property of properties) {
      expect(property.prefill).toBeUndefined()
      expect(property.prefill_today).not.toBe(true)
      expect(property.default).toBeUndefined()
    }
  })

  it('separates what is still open from what was finished', () => {
    // The exit criterion: the carried item and its owner have to be readable
    // without reading the completed-work summary, so they are their own fields.
    const completed = byId['shift-handover-completed-summary']
    const open = byId['shift-handover-open-task-details']
    const owner = byId['shift-handover-next-owner']
    expect(completed.required).toBe(true)
    expect(completed.id).not.toBe(open.id)
    expect(open.required).toBe(false)
    expect(owner.required).toBe(false)
    expect(completed.help).toContain('מה שלא הסתיים אינו שייך לכאן')
    expect(open.help).toContain('בשדה נפרד מסיכום העבודה שהושלמה')
    expect(owner.help).toContain('בלי לקרוא את שאר הדוח')
    expect(entry.questions.some(item => item.answer.includes('עמודות עצמאיות'))).toBe(true)
  })

  it('makes a quiet shift an explicit answer rather than a blank', () => {
    const flag = byId['shift-handover-open-tasks']
    expect(flag.required).toBe(true)
    expect(optionNames('shift-handover-open-tasks')).toEqual([
      'לא, אין משימות פתוחות', 'כן, יש משימות פתוחות',
    ])
    expect(flag.help).toContain('לא תיראה כמו משמרת שלא מילאו בה את הפרטים')
    // Priority is only meaningful when something is actually open, so it stays
    // optional and is described as a judgement, not a trigger.
    expect(byId['shift-handover-priority'].required).toBe(false)
    expect(optionNames('shift-handover-priority')).toEqual([
      'שגרתי, אפשר להמשיך במהלך המשמרת',
      'מוגבר, לטפל בתחילת המשמרת',
      'דחוף, לטפל מיד',
    ])
    expect(byId['shift-handover-priority'].help).toContain('אינה מפעילה התראה')
  })

  it('records equipment state as an observation, not live telemetry', () => {
    const state = byId['shift-handover-equipment-state']
    expect(state.required).toBe(true)
    expect(optionNames('shift-handover-equipment-state')).toEqual([
      'הכול תקין ופועל כרגיל',
      'פועל בהגבלה או בתפוקה חלקית',
      'ציוד או תהליך אינם זמינים',
      'לא נבדק במשמרת הזו',
    ])
    // "Not checked" has to exist, otherwise an unchecked machine is recorded as
    // a working one; and the field says plainly there is no machine feed.
    expect(state.help).toContain('אין כאן ניטור חי')
    expect(byId['shift-handover-equipment-details'].required).toBe(false)
    expect(byId['shift-handover-equipment-details'].help).toContain('השאירו ריק כשהכול תקין')
  })

  it('never treats a saved report as confirmed receipt by the next shift', () => {
    expect(entry.structure.submitted_text).toContain('נשמר כרשומה נפרדת')
    expect(entry.structure.submitted_text).toContain('אין בשמירה הודעה למשמרת הנכנסת')
    expect(entry.structure.submitted_text).toContain('אין בה אישור שהדוח נקרא או התקבל')
    expect(byId['shift-handover-incoming-team'].help).toContain('אינו מאשר שקיבל אותו')
    // The optional acknowledgment is a manual act by the outgoing supervisor
    // after a real conversation, and an empty value is explicitly not evidence.
    const acknowledged = byId['shift-handover-acknowledged-by']
    expect(acknowledged.required).toBe(false)
    expect(acknowledged.help).toContain('רק אם הנוהל אצלכם מחייב אישור קבלה')
    expect(acknowledged.help).toContain('שדה ריק אינו אומר שהדוח לא התקבל')
    for (const claim of [
      'אינו לוח מחוונים חי',
      'אינו משבץ עובדים למשמרות',
      'אינו מיועד להעברת מטופלים',
      'אינו רישום שעות עבודה',
      'אינו שולח התראה, אינו יוצר משימה ואינו מוודא קריאה',
    ]) expect(prose).toContain(claim)
  })

  it('keeps access secrets out of the shared record', () => {
    // The report is read by everyone with results access, so the copy tells
    // people what to write instead of a code, in the two places they would.
    expect(byId['shift-handover-constraints'].help).toContain('אל תרשמו קודים, סיסמאות או פרטי גישה')
    expect(byId['shift-handover-intro'].content).toContain('אל תרשמו כאן קודי כניסה')
    expect(entry.questions.some(item => item.answer.includes('רשמו למי לפנות'))).toBe(true)
    expect(prose).not.toMatch(/סיסמה: |קוד כניסה: |\bPIN\s*[:=]/)
  })

  it('works on the free plan with no signature and no upload', () => {
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(properties.some(property => property.type === 'files')).toBe(false)
    expect(prose).toContain('בלי שדה חתימה')
    expect(prose).toContain('בכפוף למגבלותיו')
    expect(entry.description).toContain('href="/pricing"')
    // api/config/plans.php sets file_upload => false on Free and true from Lite.
    expect(prose).toContain('דורשת מסלול Lite ומעלה')
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['report_forms', 'field_report_forms'])
    expect(entry.industries).toEqual(['manufacturing_forms', 'services_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'work-log-form-template', 'workplace-incident-report-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    // The work log owns one worker's day; this page has to say so rather than
    // present itself as an interchangeable alternative.
    expect(entry.description).toContain('לתיעוד יום העבודה של עובד או צוות בודד')
    expect(entry.description).toContain('אינו מחליף אותם')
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
    const localizedFlag = localized.structure.properties
      .find(property => property.id === 'shift-handover-open-tasks')
    expect(localizedFlag.select.options.map(option => option.id))
      .toEqual(byId['shift-handover-open-tasks'].select.options.map(option => option.id))
  })
})
