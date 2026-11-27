import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'

const page = getSolutionPage('event-registration')
const text = JSON.stringify(page)
const faqAnswer = (question: string) => page.faqs.find((faq) => faq.question === question)?.answer

describe('event organizer qualification', () => {
  it('gives recurring adult organizers a separate-session workflow without routing participants to signup', () => {
    expect(page.primaryCta).toContain('למארגנים')
    expect(page.subtitle).toContain('סדנאות למבוגרים')
    expect(page.workflow.steps).toHaveLength(4)
    expect(page.workflow.steps[3].description).toContain('לטופס נפרד')
    expect(page.workflow.steps[3].description).toContain('מצב פרסום')
    expect(page.workflow.steps[3].description).toContain('ההגשות הקודמות נשארות בטופס המקורי')

    const participantAnswer = faqAnswer('מחפשים להירשם לאירוע שכבר הוזמנתם אליו?')
    expect(participantAnswer).toContain('הקישור שקיבלתם מהמארגן')
    expect(participantAnswer).toContain('אין צורך לפתוח חשבון Formy')
  })

  it('keeps ordinary repeat registration free and separates optional paid staff and invitation needs', () => {
    const freeAnswer = faqAnswer('האם עוד נרשמים או מפגשים מחייבים שדרוג?')
    expect(freeAnswer).toContain('ב-Free')
    expect(freeAnswer).toContain('טפסים ולקבל תשובות ללא חתימה ללא הגבלת כמות')
    expect(freeAnswer).toContain('מגבלות אחרות')
    expect(freeAnswer).toContain('אין צורך להוסיף חתימה או לשלם')

    const paidSection = page.sections.find((section) => section.title === 'מתי יש צורך במסלול בתשלום')
    expect(paidSection.body).toContain('החל מ-Lite')
    expect(paidSection.body).toContain('חשבונות נפרדים לחברי צוות מתחילים ב-Basic')
    expect(paidSection.body).toContain('לא מקומות למשתתפי האירוע')
    expect(paidSection.bullets).toContain('שליחה מרוכזת במצב מילוי אינה מחייבת סבב חתימות')
  })

  it('distinguishes the submission ceiling from guest inventory and actual attendance', () => {
    const capacitySection = page.sections.find((section) => section.title === 'הגבלת הגשות אינה ניהול מלאי מקומות')
    expect(capacitySection.body).toContain('שתי הגשות ושמונה אורחים')
    expect(capacitySection.body).toContain('אינה שומרת מושב')
    expect(capacitySection.body).toContain('או מבטיחה מניעת הזמנת יתר')
    expect(faqAnswer('האם הגבלת ההגשות שומרת מקום לכל אורח?')).toContain('סופרת הגשות ולא את סכום האורחים')
    expect(faqAnswer('אפשר לעקוב כמה אנשים אישרו הגעה?')).toContain('לא תיעוד כניסה בפועל')
    expect(text).not.toContain('אירועים בכל גודל')
    expect(text).not.toContain('מעקב אחרי כמות מגיעים ומקומות פנויים')
  })

  it('qualifies outstanding fill reminders rather than promising automatic event scheduling', () => {
    const answer = faqAnswer('איך מזכירים למי שעדיין לא מילא?')
    expect(answer).toContain('להשוות את ההגשות לרשימת המוזמנים שלכם')
    expect(answer).toContain('במצב מילוי')
    expect(answer).toContain('תזכורת באימייל')
    expect(answer).toContain('ביוזמת המארגן')
    expect(answer).toContain('בכפוף למרווח ולמגבלות השליחה')
    expect(answer).toContain('לא הודעה אוטומטית לנרשמים לפני מועד האירוע')
    expect(answer).toContain('ולא סנכרון ליומן')
    expect(text).not.toContain('מיילי אישור ותזכורת אוטומטיים למשתתפים')
  })

  it('preserves merchant eligibility boundaries and the existing template and pricing destinations', () => {
    expect(page.subtitle).toContain('כרגע אין גבייה בתוך הטופס, והרשמה אינה אישור תשלום')
    expect(page.sections[0].body).toContain('בחירת ILS או כרטיס של משתתף ישראלי אינם אישור לסליקה עבור ישות ישראלית')
    expect(faqAnswer('מה ההבדל בין טופס הרשמה לבין מערכת רישום לאירועים?')).toContain('כרגע אין גבייה בתוך הטופס, ושדרוג מסלול אינו מפעיל אותה')
    expect(page.intro).toContain('לא מכירת כרטיס, אישור תשלום')
    expect(page.guideLinks.map((link) => link.to)).toContain('/features/payment-forms#eligibility')
    expect(page.guideLinks.map((link) => link.to)).toContain('/pricing')
    expect(page.templateLinks.map((link) => link.to)).toEqual([
      '/templates/business-event-registration-form-template',
      '/templates/health-declaration-form-template',
      '/templates/gaming-tournament-registration-form-template',
      '/templates/event-exhibitor-application-form-template',
      '/templates/event-rsvp-form-template',
      '/templates/graduation-rsvp-guest-registration-template',
      '/templates/alumni-reunion-rsvp-and-information-form-template',
      '/templates/types/registration_forms',
      '/templates',
    ])
    expect(page.templateLinks.find((link) => link.to === '/templates/business-event-registration-form-template')?.label)
      .toBe('טופס הרשמה לכנס או לאירוע עסקי')
    expect(page.templateLinks.find((link) => link.to === '/templates/event-exhibitor-application-form-template')?.label)
      .toBe('טופס בקשת דוכן למציגים')
    expect(page.templateLinks.find((link) => link.to === '/templates/health-declaration-form-template')?.label)
      .toBe('הצהרת בריאות למשתתפי חוגים, קייטנות ואירועים')
  })
})
