import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import integrations from '../../../api/resources/data/forms/integrations.json'

const page = getSolutionPage('lead-generation-forms')
const content = JSON.stringify(page)

describe('lead-generation solution configuration boundaries', () => {
  it('starts with the existing reusable preview rather than a new template or paid gate', () => {
    expect(page.primaryCtaTo).toBe('/templates/sales-lead-capture-form-template')
    expect(page.primaryCta).toContain('תצוגה מקדימה')
    expect(page.templateLinks.map(link => link.to)).toContain(page.primaryCtaTo)
    expect(page.bottomDescription).toContain('אין צורך בחתימה')
    expect(page.metaDescription).toContain('ללא חתימה בחינם וללא הגבלה')
  })

  it('distinguishes owner-defined qualification from a preconfigured CRM demo', () => {
    expect(content).toContain('אין בתבנית סף התאמה או ניקוד אוטומטי מוכנים')
    expect(content).toContain('לא הדגמת CRM מחוברת')
    expect(content).toContain('שליחת טופס לבדה אינה ליד מסונן או עסקה')
    expect(content).toContain('זה אינו חיבור מובנה לטופסי Facebook Lead Ads')
    expect(content).toContain('הסכמה לדיוור היא בחירה נפרדת, לא מסומנת מראש ולא תנאי לפנייה')
    expect(page.workflow.steps).toHaveLength(4)
  })

  it('requires destination readback and duplicate policy rather than trusting an HTTP receipt', () => {
    expect(content).toContain('data.<field-id>.value')
    expect(content).toContain('תחת attribution')
    expect(content).toContain('בדקו את הרשומה שנשמרה ואת בעל האחריות ב-CRM עצמו')
    expect(content).toContain('הצלחת HTTP ביומן החיבור אינה מוכיחה')
    expect(content).toContain('שלחו שתי פניות דמה שונות')
    expect(content).toContain('דילוג בגלל תנאי אינו מסירה')
    expect(content).toContain('לפני ניסיון נוסף')
    expect(content).toContain('אין כאן הבטחה לשליחה בדיוק פעם אחת')
  })

  it('keeps capture and each named connector entitlement distinct from third-party costs', () => {
    for (const id of ['webhook', 'make', 'google_sheets']) {
      expect(integrations[id].required_tier).toBe('free')
      expect(integrations[id].required_feature).toBeUndefined()
    }
    expect(integrations.slack.required_feature).toBe('pro_integrations')
    expect(content).toContain('שירות האוטומציה או ה-CRM החיצוני עשוי לגבות תשלום')
    expect(content).toContain('לכתובת המשתמש שמגדיר אותה בלבד')
    expect(content).toContain('מייל למשיב או לנמען אחר דורש יכולת נמענים מתקדמת')
  })

  it('qualifies attribution and captcha without invented value or identity guarantees', () => {
    expect(content).toContain('ה-SDK של ההטמעה')
    expect(content).toContain('בלי פרמטרים אין מקור קמפיין מובטח')
    expect(content).toContain('דיווח של המשיב')
    expect(content).toContain('אינם הוכחה לערך כספי')
    expect(content).toContain('הוא אינו מאמת שהאימייל פעיל')
    expect(content).not.toContain('בלי כתובות מזויפות')
    expect(content).not.toContain('וכמה היא שווה לכם')
  })
})
