import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import keywordMap from '../../data/seo/keyword-map.json'
import { ownTemplateContentHe as templateContentHe } from '../support/template-content.js'
import integrations from '../../../api/resources/data/forms/integrations.json'

const service = getSolutionPage('customer-service-forms')
const serviceContent = JSON.stringify(service)
const preview = '/templates/client-inquiry-service-request-form-template'
const keywords = keywordMap.clusters.flatMap(cluster => cluster.keywords)

describe('business forms and service-intake ownership', () => {
  it.each([
    ['טפסים דיגיטליים לעסקים', '/solutions/digital-forms'],
    ['מערכת טפסים דיגיטליים', '/solutions/digital-forms'],
    ['יצירת טופס דיגיטלי', '/solutions/digital-forms'],
    ['מערכת טפסים', '/solutions/online-form-builder'],
    ['בניית טפסים מקוונים', '/solutions/online-form-builder'],
    ['יצירת טופס מקוון', '/solutions/online-form-builder'],
    ['מערכת טפסים לשירות לקוחות', '/solutions/customer-service-forms'],
    ['בניית טופס מקוון', '/blog/how-to-create-a-form'],
    // The blog's form-systems comparison answers 301 to the comparisons hub since 2026-11-18 (H1b).
    ['השוואה בין מערכות טפסים דיגיטליים', '/compare'],
    ['איך לבחור מערכת טפסים', '/solutions/digital-forms'],
    ['בניית טפסים', '/'],
  ])('keeps one existing owner for %s', (keyword, target) => {
    expect(keywords.filter(entry => entry.keyword === keyword).map(entry => entry.target)).toEqual([target])
  })

  it('adds the business modifier without making the builder another digital-system owner', () => {
    expect(getSolutionPage('digital-forms').keywords).toContain('טפסים דיגיטליים לעסקים')
    expect(getSolutionPage('online-form-builder').keywords).not.toContain('מערכת טפסים דיגיטליים')
    expect(service.keywords).toContain('מערכת טפסים לשירות לקוחות')
    expect(keywordMap.clusters.find(cluster => cluster.id === 'forms-system')?.note).toContain('not a complete CRM, ERP or ticketing system')
  })

  it.each(['digital-forms', 'online-form-builder'])('links %s to the service job without changing its default signup exit', (slug) => {
    const page = getSolutionPage(slug)
    expect(page.guideLinks).toContainEqual({
      label: 'קליטת פניות שירות — בחירת טופס והמשך טיפול',
      to: '/solutions/customer-service-forms',
    })
    expect(page.primaryCtaTo).toBeUndefined()
    expect(JSON.stringify(page)).toContain('CRM, ERP')
    expect(JSON.stringify(page)).not.toContain('עם ניתוב אוטומטי לצוות הנכון')
  })

  it('previews the existing inquiry template and keeps purpose-specific alternatives', () => {
    expect(service.primaryCtaTo).toBe(preview)
    expect(service.primaryCta).toContain('תצוגה מקדימה')
    expect(service.primaryCta).toContain('להתאמה')
    expect(templateContentHe).toHaveProperty('client-inquiry-service-request-form-template')
    const links = service.templateLinks.map(link => link.to)
    for (const path of [
      preview,
      '/templates/customer-support-and-inquiry-form-template',
      '/templates/customer-complaint-form-template',
      '/templates/customer-feedback-and-survey-form-template',
      '/templates/product-return-and-exchange-form-template',
      '/templates/industries/customer_service_forms',
    ]) expect(links).toContain(path)
    expect(service.bottomDescription).toContain('לא טופס תלונה מוכן')
    expect(serviceContent).toContain('הסירו שדות תקציב ותאריך התחלה')
    expect(serviceContent).toContain('אין בתבנית שדה חתימה או העלאת קבצים')
  })

  it('keeps unsigned intake Free and separates optional uploads and advanced recipients', () => {
    expect(service.bottomDescription).toContain('אין צורך בחתימה')
    expect(service.metaDescription).toContain('תגובות ללא חתימה בחינם וללא הגבלה')
    expect(serviceContent).toContain('ללא המשך לתהליך חתימה אינו מוגבל גם ב-Free')
    expect(serviceContent).toContain('אין צורך לשדרג רק כדי לקבל יותר פניות כאלה')
    expect(serviceContent).toContain('העלאת קבצים במסלול Lite ומעלה')
    expect(serviceContent).toContain('בכפוף למגבלות גודל ואחסון')
    expect(serviceContent).toContain('לכתובת המשתמש שמגדיר אותה בלבד')
    expect(serviceContent).toContain('נמענים אחרים זמינים מ-Lite')
    for (const id of ['make', 'webhook', 'google_sheets']) {
      expect(integrations[id].required_tier).toBe('free')
      expect(integrations[id].required_feature).toBeUndefined()
    }
    expect(serviceContent).toContain('שירות חיצוני עשוי לעלות בנפרד')
  })

  it('does not turn intake into ticket closure, automatic assignment or verified qualification', () => {
    expect(serviceContent).toContain('אינו מערכת CRM, ERP או מוקד שירות מלא')
    expect(serviceContent).toContain('אין הקצאת נציג, מניעת כפילויות, הסלמה')
    expect(serviceContent).toContain('הצלחת HTTP ביומן החיבור אינה מוכיחה שנפתח כרטיס שירות')
    expect(serviceContent).toContain('מסך סיום מאשר שליחת טופס, לא פתרון של הפנייה')
    expect(serviceContent).toContain('שדות חובה בודקים מילוי, לא את נכונות התוכן')
    for (const oldClaim of [
      'מנותבת אוטומטית לנציג הזמין',
      'הצוות יודע מי אחראי על כל פנייה',
      'בלי לאבד פנייה',
      'מסדר את התהליך מהרגע הראשון ועד הסגירה',
      'משדרגים בהמשך רק אם צריך מכסות גבוהות יותר',
    ]) expect(serviceContent).not.toContain(oldClaim)
    expect(serviceContent).toContain('שתי פניות דמה שונות מחלונות נפרדים')
    expect(serviceContent).toContain('שאין תשובות קודמות בטופס חדש')
  })

  it('uses four factual setup milestones rather than unsupported success statistics', () => {
    expect(service.stats.map(stat => stat.value)).toEqual(['בחירה', 'התאמה', 'שליחה', 'טיפול'])
    expect(service.stats.every(stat => !Object.hasOwn(stat, 'source'))).toBe(true)
    expect(service.statsNote).toContain('לא נתוני הצלחה או הבטחה לזמן מענה')
    expect(serviceContent).not.toContain('Zendesk CX Trends')
    expect(service.sections).toHaveLength(4)
    expect(service.workflow.steps).toHaveLength(4)
  })
})
