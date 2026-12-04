import { describe, expect, it } from 'vitest'
import { ownTemplateContentHe } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'

const APPRAISAL = 'employee-performance-appraisal-form-template'
const FEEDBACK = 'employee-feedback-and-satisfaction-survey-template'

const appraisal = ownTemplateContentHe[APPRAISAL]
const feedback = ownTemplateContentHe[FEEDBACK]

// The literals below pin each template's legacy page. A revamp replaces that
// page with a Formy-owned file and moves the intent into a spec of its own,
// so each group holds only while its template is not owned. The unsupported
// claims stay banned from both templates either way.
const legacyAppraisal = !isOwnedTemplateSlug(APPRAISAL)
const legacyFeedback = !isOwnedTemplateSlug(FEEDBACK)

describe('appraisal and employee feedback copy boundaries', () => {
  it.runIf(legacyAppraisal)('keeps manager appraisal distinct from employee experience feedback', () => {
    expect(appraisal.description).toContain('מכינים שיחת הערכה לגבי עובד מסוים')
    expect(appraisal.description).toContain('לא סקר שביעות רצון')
  })

  it.runIf(legacyFeedback)('keeps employee experience feedback distinct from manager appraisal', () => {
    expect(feedback.description).toContain('משוב של העובדים על סביבת העבודה')
    expect(feedback.description).toContain('לא הערכת ביצועים של עובד מסוים')
  })

  it.runIf(legacyAppraisal)('explains that the existing 360 label does not orchestrate a review cycle', () => {
    const period = appraisal.structure.properties.find(
      (field) => field.name === 'תקופת ההערכה',
    )
    expect(period.select.options.map((option) => option.name)).toContain('סבב משוב 360')
    expect(appraisal.description).toContain('התבנית אינה מערכת לניהול מחזורי הערכה')
    expect(appraisal.description).toContain('אינה מפעילה בחירת עמיתים')
    expect(appraisal.description).toContain('קליברציה או שחרור משוב לעובד בשלבים')
    expect(appraisal.questions.some(({ answer }) => answer.includes('תווית בשדה, לא מנגנון'))).toBe(true)
  })

  it.runIf(legacyFeedback)('does not equate optional identifying fields with anonymity', () => {
    const names = feedback.structure.properties.map((field) => field.name)
    expect(names).toEqual(expect.arrayContaining([
      'שם העובד/ת', 'מספר עובד/ת', 'מחלקה', 'תפקיד',
    ]))
    expect(feedback.description).toContain('שדות רשות אינם הופכים את הסקר לאנונימי')
    expect(feedback.description).toContain('אין הבטחה לאנונימיות')
    expect(feedback.description).toContain('בקבוצה קטנה אפשר לזהות אדם גם מתוך ההקשר')
    expect(feedback.description).toContain('אין להניח שקיימת הסתרה אוטומטית של קבוצות קטנות')
    expect(feedback.questions.some(({ answer }) => (
      answer.startsWith('לא.') && answer.includes('גם שדה רשות יכול לזהות')
    ))).toBe(true)
  })

  for (const [label, slug, legacy] of [
    ['appraisal', APPRAISAL, legacyAppraisal],
    ['feedback', FEEDBACK, legacyFeedback],
  ] as const) {
    it.runIf(legacy)(`keeps ${label} unsigned utility and access limitations visible`, () => {
      const entry = ownTemplateContentHe[slug]
      expect(entry.description).toContain('ב-Free אפשר ליצור טפסים ולקבל הגשות ללא חתימה ללא הגבלת מספר')
      expect(entry.description).toContain('אינה מוגבלת אוטומטית לעובדים של מנהל מסוים')
      expect(entry.description).toContain('הרשאת קריאה בלבד')
      expect(entry.description).toContain('CSV')
      expect(entry.description).toContain('PDF')
      expect(entry.description).toContain('קישורי קבצים')
      expect(entry.description).toContain('אל תאספו')
      expect(entry.questions.some(({ answer }) => answer.includes('קריאה בלבד'))).toBe(true)
      expect(entry.questions.some(({ answer }) => answer.includes('ב-Free'))).toBe(true)
    })
  }

  it('removes the unsupported fairness and candor claims from editorial fields', () => {
    const copy = JSON.stringify([appraisal, feedback].map(
      ({ short_description, description, questions }) => ({ short_description, description, questions }),
    ))
    for (const claim of [
      'תהליך הערכת ביצועים מסודר, הוגן ושקוף',
      'זה מצמצם הטיות אישיות',
      'שילוב כזה הופך את ההערכה לאובייקטיבית',
      'מעלה את כנות התשובות ואת אחוזי המענה',
      'כדי לשמור על אנונימיות אמיתית',
    ]) {
      expect(copy).not.toContain(claim)
    }
  })

  it.runIf(legacyAppraisal)('says a uniform appraisal form guarantees nothing', () => {
    expect(appraisal.description).toContain('טופס אחיד אינו מבטיח')
  })

  it.runIf(legacyFeedback)('says the feedback survey promises no anonymity', () => {
    expect(feedback.short_description).toContain('אינה מבטיחה אנונימיות')
  })

  it.runIf(legacyFeedback)('keeps existing feedback anchors and explains that metrics require configuration', () => {
    expect(feedback.description).toContain('id="employee-feedback-enps"')
    expect(feedback.description).toContain('id="employee-feedback-related"')
    expect(feedback.description).toContain('אינם כשלעצמם חישוב אוטומטי')
    expect(feedback.description).toContain('href="/templates/industries/human_resources_forms"')
  })
})
