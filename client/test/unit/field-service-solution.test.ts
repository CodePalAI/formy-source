import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import keywordMap from '../../data/seo/keyword-map.json'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { auditDescription, auditTitle } from '../../lib/seo/serp-appearance.js'
import { localCatalogRecords } from '../support/template-content.js'

const page = getSolutionPage('field-service-forms')
const content = JSON.stringify(page)
const completionSlug = 'work-completion-confirmation-form-template'
const workLogSlug = 'work-log-form-template'
const catalog = localCatalogRecords()
const completion = catalog.find(template => template.slug === completionSlug)!
const workLog = catalog.find(template => template.slug === workLogSlug)!

describe('field-service solution scope and template handoff', () => {
  it('uses the existing customer-confirmation preview without merging daily-log intent', () => {
    expect(page.primaryCtaTo).toBe(`/templates/${completionSlug}`)
    expect(page.primaryCta).toContain('תצוגה מקדימה')
    expect(page.templateLinks).toEqual(expect.arrayContaining([
      { label: 'אישור ביצוע עבודה - לחתימת הלקוח', to: `/templates/${completionSlug}` },
      { label: 'יומן עבודה יומי - לדיווח הצוות', to: `/templates/${workLogSlug}` },
    ]))
    // The work-log guide was merged into the template, which templateLinks already names.
    expect(page.guideLinks.map(link => link.to)).not.toContain('/blog/work-log-guide')
    for (const [id, target] of [
      ['field-service-vertical', '/solutions/field-service-forms'],
      ['work-completion-confirmation', `/templates/${completionSlug}`],
      ['work-log', `/templates/${workLogSlug}`],
    ]) {
      expect(keywordMap.clusters.find(cluster => cluster.id === id)?.primaryTarget).toBe(target)
    }
    expect(content).toContain('אין העברה אוטומטית מהיומן לאישור')
    expect(content).toContain('דיווח על ביקור אינו מחליף אותו')
    expect(content).toContain('זה אינו מסמך מקור שננעל בידי השולח')
  })

  it('requires the actual customer response rather than a worker signature or completion status', () => {
    expect(completion.structure.properties.find(field => field.id === 'work-completion-signature')).toMatchObject({
      type: 'signature', required: true, name: 'חתימת הלקוח לאישור ביצוע העבודה',
    })
    expect(workLog.structure.properties.find(field => field.id === 'work-log-signature')).toMatchObject({
      type: 'signature', required: false, name: 'חתימת העובד או הלקוח',
    })
    const satisfaction = completion.structure.properties.find(field => field.id === 'work-completion-satisfaction')
    expect(satisfaction?.required).toBe(true)
    const correction = satisfaction?.select?.options.find(option => option.id === 'needs-completion')
    expect(correction?.name).toBe('נדרשת השלמה / תיקון')
    expect(content).toContain(`בחירה ב״${correction?.name}״ אינה אישור חיובי`)
    expect(content).toContain('סטטוס הגשה שהושלמה או מסמך חתום אינם לבדם אישור חיובי של הלקוח')
    expect(content).toContain('חתימת עובד אינה אישור לקוח')
    expect(content).toContain('עובד אינו חותם בשם הלקוח')
  })

  it('keeps unsigned collection free and optional respondent uploads genuinely paid', () => {
    const { free, lite } = FALLBACK_PLAN_MATRIX.tiers
    expect(free.limits.forms).toBeNull()
    expect(free.limits.submissions_per_month).toBeNull()
    expect(free.features.file_upload).toBe(false)
    expect(lite.features.file_upload).toBe(true)
    expect(content).toContain(`${free.limits.signed_submissions_limit} מסמכים חתומים בכל חודש קלנדרי`)
    expect(page.bottomDescription).toContain('ללא חתימה וללא המשך לתהליך חתימה')
    expect(page.bottomDescription).toContain('בחינם וללא הגבלה')
    expect(completion.structure.properties.some(field => field.type === 'files')).toBe(false)
    expect(workLog.structure.properties.find(field => field.id === 'work-log-photos')).toMatchObject({
      type: 'files', required: false,
    })
    expect(content).toContain('גם שדה אופציונלי דורש את יכולת ההעלאה')
    expect(content).toContain('מ-Lite ומעלה')
    expect(content).toContain('הסירו שדות העלאת קבצים')
    expect(content).toContain('מסמך אחד נספר פעם אחת ללא תלות במספר החותמים')
    expect(content).toContain('שיתוף קישור מילוי אינו גישה לדשבורד')
    expect(page.guideLinks.map(link => link.to)).toContain('/pricing')
    expect(content).not.toMatch(/624|₪1\.42|כארבעים קריאות|כחמישים ושתיים/)
  })

  it('bounds browser drafts and connectivity without promising offline or automatic retry', () => {
    expect(content).toContain('לא אפליקציה מותקנת לעבודה ללא קליטה')
    expect(content).toContain('אין מצב אופליין או תור שליחה אוטומטי')
    expect(content).toContain('כאשר שמירת התקדמות מופעלת')
    expect(content).toContain('באותו דפדפן ובאותה כתובת טופס')
    expect(content).toContain('אינה שמירה מובטחת של קבצים')
    expect(content).toContain('אינה העברה למכשיר אחר')
    expect(content).toContain('בדקו אם נוצרה רשומה לפני ניסיון נוסף')
    expect(content).toContain('שאין טיוטה או חתימה קודמת')
    expect(content).not.toMatch(/השליחה תמתין לחיבור|השליחה תושלם כשיהיה חיבור|פותח את המצלמה/)
  })

  it('treats files and location as optional context rather than completion or safety proof', () => {
    expect(content).toContain('תלויות במכשיר, בדפדפן ובהרשאות')
    expect(content).toContain('שהקובץ נפתח ברשומה הנכונה')
    expect(content).toContain('כתובת שהוקלדה אינה מיקום GPS מאומת')
    expect(content).toContain('אינו אישור בטיחות או תעודת הסמכה')
    expect(content).toContain('החתימה אינה חתימה אלקטרונית מאושרת')
    expect(content).toContain('מ-Basic החיבור לחשבונית ירוקה (Morning) יכול להפיק חשבונית מס, הצעת מחיר או חשבון עסקה')
    expect(content).not.toContain('אינו מנפיק חשבוניות')
    expect(content).toContain('אינו משבץ טכנאים')
    expect(content).toContain('לא ערכת שירות מוכנה')
    expect(content).not.toMatch(/מונעת מחלוקות|כדי למנוע מחלוקת|תיעוד ראיות מלא|בפחות מחמש דקות/)
  })

  it('asks for independent records, correction review and visible ink without claiming the journey passed', () => {
    expect(page.workflow.steps).toHaveLength(4)
    expect(page.workflow.steps[3].description).toContain('שתי הגשות ניסיון עם פרטי לקוחות שונים')
    expect(page.workflow.steps[3].description).toContain('דרישת תיקון באחת מהן')
    expect(page.workflow.steps[3].description).toContain('תמונות אם נוספו וחתימה גלויה ב-PDF')
    expect(page.workflow.steps[3].description).toContain('מילוי חדש ונקי לכל לקוח')
    expect(completion.structure.re_fillable).toBe(false)
    expect(content).not.toContain('לחצו על מילוי נוסף')
    expect(content).toContain('הורדה למשרד אינה מסירה ללקוח')
    expect(content).toContain('אל תניחו שכל תמונה תוטמע ב-PDF')
    expect(content).toContain('זו אינה יצירה אוטומטית של תיק לקוח')
  })

  it('keeps Hebrew metadata and visible definition within the existing SEO contract', () => {
    expect(auditTitle(page.metaTitle)).toEqual([])
    expect(auditDescription(page.metaDescription)).toEqual([])
    expect(page.metaDescription).toContain('יומן צוות בנפרד מאישור לקוח')
    expect(page.metaDescription).toContain('עם אינטרנט')
    const definition = page.faqs.find(faq => faq.question === 'מה זה טופס אישור ביצוע עבודה?')
    expect(definition?.answer.length).toBeGreaterThanOrEqual(120)
    expect(definition?.answer.length).toBeLessThanOrEqual(700)
    expect(definition?.answer).toContain('השלמה')
  })
})
