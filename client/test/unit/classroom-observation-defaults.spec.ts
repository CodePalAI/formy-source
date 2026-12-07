import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import industries from '~/data/forms/templates/industries.json'
import types from '~/data/forms/templates/types.json'

const slug = 'classroom-observation-feedback-form-template'
const entry = templatePageFallbacks[slug]
const properties = entry.structure.properties
const byId = Object.fromEntries(properties.map(property => [property.id, property]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const criteria = ['clarity', 'engagement', 'checking']
const prose = `${entry.description}${entry.structure.description}${entry.structure.submitted_text}`
  + entry.questions.map(item => `${item.question}${item.answer}`).join('')
  + properties.map(property => `${property.name}${property.help ?? ''}${property.content ?? ''}`).join('')

const taxonomyKeys = source =>
  new Set((Array.isArray(source) ? source : Object.values(source)).map(item => item.name_key ?? item.key ?? item.slug))

describe('classroom observation template', () => {
  it('keeps every field individually addressable with a supported shape', () => {
    const ids = properties.map(property => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('co-'))).toBe(true)
    expect(properties.every(property => typeof property.type === 'string' && property.type)).toBe(true)
    expect(properties.every(property => typeof property.name === 'string' && property.name.trim())).toBe(true)
    for (const property of properties.filter(property => property.select || property.multi_select)) {
      const options = (property.select ?? property.multi_select).options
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

  it('separates the evidence from the judgment on every criterion', () => {
    for (const criterion of criteria) {
      const evidence = byId[`co-evidence-${criterion}`]
      const rating = byId[`co-rating-${criterion}`]
      expect(evidence.type).toBe('text')
      expect(rating.type).toBe('select')
      expect(evidence.id).not.toBe(rating.id)
      // The judgment is the required half; the observer must not be forced to
      // invent evidence for a practice that never appeared.
      expect(rating.required).toBe(true)
      expect(evidence.required).toBe(false)
      expect(evidence.max_char_limit).toBeGreaterThan(0)
      expect(evidence.help).toContain('בפועל')
    }
    expect(byId['co-evidence-clarity'].help).toContain('בלי פרשנות')
    expect(byId['co-rating-clarity'].help).toContain('הפרשנות שלכם לעדות שלמעלה')
    expect(byId['co-intro'].content).toContain('אל תערבבו ביניהם')
    expect(entry.questions.some(item => item.answer.includes('אפשר להסכים על מה שנראה ולחלוק על משמעותו'))).toBe(true)
  })

  it('keeps "not observed" distinct from "not evident", on every criterion', () => {
    for (const criterion of criteria) {
      const names = optionNames(`co-rating-${criterion}`)
      expect(names).toEqual([
        'ניכר באופן עקבי',
        'ניכר חלקית',
        'לא ניכר בקטע שנצפה',
        'לא נצפה, לא היה חלק מהקטע שנצפה',
      ])
      // Absence of data and a weak showing are two different answers and must
      // stay two different options with two different ids.
      const options = byId[`co-rating-${criterion}`].select.options
      const absent = options.find(option => option.id.endsWith('-absent'))
      const notObserved = options.find(option => option.id.endsWith('-not-observed'))
      expect(absent).toBeTruthy()
      expect(notObserved).toBeTruthy()
      expect(absent.id).not.toBe(notObserved.id)
      expect(absent.name).not.toBe(notObserved.name)
    }
    expect(byId['co-rating-clarity'].help).toContain('"לא נצפה" אינו ציון נמוך אלא היעדר מידע')
    expect(byId['co-rating-checking'].help).toContain('אינו חולשה של המורה')
    expect(entry.questions.some(item => item.question.includes('מה ההבדל בין "לא נצפה"'))).toBe(true)
    expect(prose).toContain('היעדר מידע')
  })

  it('records which part of the lesson was actually watched', () => {
    const interval = byId['co-observation-interval']
    expect(interval.required).toBe(true)
    expect(optionNames('co-observation-interval')).toEqual([
      'השיעור המלא', 'הפתיחה בלבד', 'חלק אמצעי מהשיעור', 'הסיום בלבד', 'קטע חלקי אחר',
    ])
    expect(interval.help).toContain('תצפית על עשרים דקות אינה תצפית על שיעור שלם')
    expect(byId['co-interval-notes'].required).toBe(false)
    expect(byId['co-observation-date'].type).toBe('date')
    expect(byId['co-observation-date'].required).toBe(true)
    expect(byId['co-observation-date'].prefill_today).toBe(false)
    expect(byId['co-lesson-focus'].required).toBe(true)
    expect(byId['co-lesson-focus'].help).toContain('במקום לשער')
  })

  it('never turns the observer proposal into an agreed follow-up', () => {
    const proposed = byId['co-proposed-followup']
    const agreed = byId['co-agreed-followup']
    expect(proposed.required).toBe(true)
    expect(agreed.required).toBe(false)
    expect(proposed.id).not.toBe(agreed.id)
    expect(agreed.help).toContain('שדה ריק אומר שטרם סוכם, ואינו אומר שהמורה סירב')
    expect(agreed.help).toContain('אין להעתיק לכאן את ההצעה כברירת מחדל')
    expect(byId['co-conversation-status'].required).toBe(true)
    expect(optionNames('co-conversation-status')).toEqual([
      'התקיימה שיחת משוב', 'נקבעה ועדיין לא התקיימה', 'טרם נקבעה',
    ])
    expect(byId['co-conversation-status'].help).toContain('הרשומה עדיין שלמה ותקפה')
    expect(byId['co-followup-owner'].required).toBe(false)
    expect(byId['co-followup-owner'].help).toContain('אינו מקצה משימות ואינו שולח תזכורות')
    expect(byId['co-review-date'].required).toBe(false)
    expect(byId['co-review-date'].help).toContain('אינו קובע פגישה')
    expect(byId['co-teacher-comment'].required).toBe(false)
    expect(byId['co-teacher-comment'].help).toContain('בנפרד מהעדות ומההערכה שלכם')
  })

  it('asks for no student identity, diagnosis or medical information', () => {
    expect(byId['co-class-reference'].required).toBe(false)
    expect(byId['co-class-reference'].help).toContain('לא שמות תלמידים')
    expect(byId['co-grade-band'].help).toContain('אינו מבקש רשימת תלמידים')
    expect(byId['co-notes'].help).toContain('לא לשמות תלמידים ולא למידע רפואי')
    expect(byId['co-intro'].content).toContain('אין להזין שמות תלמידים, אבחונים או מידע רפואי')
    expect(properties.some(property => property.type === 'files')).toBe(false)
    expect(properties.some(property => property.type === 'signature')).toBe(false)
    expect(prose).toContain('בלי שדה חתימה ובלי העלאת קבצים')
    // api/config/plans.php sets file_upload => false on Free and true from Lite.
    expect(prose).toContain('דורשת מסלול לייט ומעלה')
    expect(entry.description).toContain('href="/pricing"')
  })

  it('claims no score, ranking, official authority or connected system', () => {
    for (const claim of [
      'אינו מחשב ציון למורה, אינו מדרג מורים זה מול זה',
      'אינו הערכה רשמית של משרד החינוך',
      'אינו מתחבר למאגר קורסים',
      'אינו ממלא שדות מטופס אחר',
      'אינו מבטיח תצפית נטולת הטיה',
    ]) expect(prose).toContain(claim)
    expect(byId['co-observer-role'].help).toContain('אינו מקנה סמכות הערכה')
    expect(entry.structure.submitted_text).toContain('לא חושב ציון, לא נוצר דירוג')
    expect(entry.structure.submitted_text).toContain('אינה הערכה רשמית')
    expect(entry.questions.some(item => item.answer.includes('אין חישוב ציון, אין ממוצע'))).toBe(true)
  })

  it('says who sees the records: the workspace\'s members, not whoever has the link', () => {
    expect(prose).toContain('הקישור לטופס מאפשר רק למלא אותו')
    expect(prose).toContain('את הרשומות רואים רק חברי סביבת העבודה')
    expect(prose).toContain('קריאה בלבד')
    expect(prose).toContain('אל תפרסמו את הקישור בקבוצה פתוחה')
    expect(prose).not.toContain('אינו כולל מערכת הרשאות לפי תפקיד')
    expect(entry.questions.some(item => item.question.includes('מי אמור לראות את הרשומות'))).toBe(true)
    // One record per observation, because no repeating history mechanism exists.
    expect(entry.structure.re_fillable).toBe(true)
    expect(prose).toContain('אין בטופס סעיף חוזר להיסטוריית תצפיות')
    expect(byId['co-lesson-reference'].required).toBe(true)
    expect(byId['co-lesson-reference'].help).toContain('קוד פנימי')
  })

  it('uses existing taxonomy keys and links its real neighbours', () => {
    const typeKeys = taxonomyKeys(types)
    const industryKeys = taxonomyKeys(industries)
    expect(entry.types).toEqual(['evaluation_forms', 'report_forms'])
    expect(entry.industries).toEqual(['education_forms'])
    expect(entry.types.every(key => typeKeys.has(key))).toBe(true)
    expect(entry.industries.every(key => industryKeys.has(key))).toBe(true)
    expect(entry.related_templates).toEqual([
      'course-evaluation-survey-template',
      'employee-performance-appraisal-form-template',
    ])
    for (const related of entry.related_templates) {
      expect(entry.description).toContain(`/templates/${related}`)
    }
    expect(entry.related_templates).not.toContain(slug)
    expect(entry.description).toContain('נשאר הטופס הנכון לקול הלומדים ואינו מוחלף כאן')
    expect(entry.description).toContain('מסמך משאבי אנוש לתקופה שלמה')
    expect(entry.description).toContain('הם אינם מחליפים את טופס התצפית הזה')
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
    for (const criterion of criteria) {
      const localizedRating = localized.structure.properties
        .find(property => property.id === `co-rating-${criterion}`)
      expect(localizedRating.select.options.map(option => option.id))
        .toEqual(byId[`co-rating-${criterion}`].select.options.map(option => option.id))
    }
  })
})
