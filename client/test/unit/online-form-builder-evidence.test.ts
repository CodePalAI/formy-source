import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'

const page = getSolutionPage('online-form-builder')
const content = JSON.stringify(page)

describe('online form builder evidence boundaries', () => {
  it('uses four factual setup milestones rather than measured success statistics', () => {
    expect(page.stats).toEqual([
      { value: 'שדות', label: 'בוחרים שדות חובה ורשות לפי מטרת הטופס' },
      { value: 'תנאים', label: 'מגדירים ובודקים מסלולי מילוי רלוונטיים' },
      { value: 'בדיקה', label: 'מנסים מילוי מהנייד ומוודאים שהתגובה נשמרת' },
      { value: 'פרסום', label: 'משתפים קישור לאחר בדיקת הטופס והמשך הטיפול' },
    ])
    expect(page.statsNote).toContain('לא מדדי הצלחה')
    expect(page.statsNote).toContain('שיעור ההשלמה תלוי בקהל')
    expect(page.statsNote).toContain('אין הבטחה לשיפור בהמרה')
  })

  it('omits the mixed-outcome chart instead of leaving hidden proof data', () => {
    expect(page).not.toHaveProperty('chart')
    expect(content).not.toMatch(/\d+(?:\.\d+)?%/)
    expect(content).not.toMatch(/HubSpot|Chili Piper|The Manifest|QuickSprout|CXL|Formsort/)
    expect(content).not.toContain('ממוצעי שוק')
    expect(content).not.toContain('מחקרי המרה עדכניים')
  })

  it('describes field configuration and validation without guaranteeing completion or truthful content', () => {
    expect(page.sections[1].title).toBe('שדות ולוגיקה שמתאימים למטרת הטופס')
    expect(page.sections[1].body).toContain('שדות חובה ורשות')
    expect(page.sections[1].body).toContain('לפי תשובות קודמות')
    expect(page.sections[1].body).toContain('לא את נכונות התוכן')
    expect(page.sections[1].body).toContain('הודעות השגיאה גם מהנייד')
    expect(page.sections[1].body).not.toContain('כלי המרה')
    expect(page.sections[1].body).not.toContain('מחקרי ההמרה')
    expect(page.sections[1].body).not.toContain('מונעת טעויות')
  })

  it('keeps the conversion question but answers with contextual measurement, not transferable uplift', () => {
    const answer = page.faqs.find(faq => faq.question === 'איך משפרים את אחוז ההמרה של הטופס?')?.answer
    expect(answer).toContain('אין יכולת שמבטיחה שיפור בהמרה')
    expect(answer).toContain('מגדירים מה נחשב להשלמה')
    expect(answer).toContain('קהל דומה')
    expect(answer).toContain('מספר פניות אינו שיעור המרה')
    expect(answer).toContain('אינו הוכחה לאיכות הפניות או למכירות')
    expect(answer).not.toContain('לפי מחקרי המרה')
    expect(answer).not.toContain('כל שדה מיותר פוגע בהמרה')
  })

  it('preserves the existing title and Free creation offer without a conversion promise in metadata', () => {
    expect(page.title).toBe('מערכת לבניית טפסים מקוונים בעברית — טפסים חכמים ללא קוד')
    expect(page.metaTitle).toBe('בניית טפסים מקוונים בעברית — מערכת ללא קוד | Formy')
    expect(page.metaDescription).toMatch(/^בניית טפסים מקוונים בעברית ללא קוד:/)
    expect(page.metaDescription).toContain('בנו ופרסמו טופס מקוון — בחינם.')
    expect(page.metaDescription).not.toContain('שממיר')
  })

  it('compares on needs and leaves lead quality to human review', () => {
    expect(page.comparison.intro).toContain('השוו לפי צורכי הטופס')
    expect(page.comparison.intro).toContain('בלי להניח שכלי מסוים מבטיח')
    expect(page.comparison.intro).not.toContain('חוויית מילוי שממירה')
    expect(page.comparison.intro).not.toContain('חוסכת זמן וכסף')
    expect(page.useCases[0].description).toContain('פרטים לבדיקה אנושית')
    expect(page.useCases[0].description).not.toContain('שדות שמסננים איכות')
  })

  it('keeps default registration exits and the existing builder and service jobs', () => {
    expect(page.primaryCta).toBe('בניית טופס אונליין בחינם')
    expect(page.primaryCtaTo).toBeUndefined()
    expect(page.secondaryCta).toBe('פתיחת גלריית התבניות')
    expect(page.keywords).toContain('מערכת טפסים')
    expect(page.keywords).not.toContain('מערכת טפסים דיגיטליים')
    expect(page.guideLinks).toContainEqual({
      label: 'קליטת פניות שירות — בחירת טופס והמשך טיפול',
      to: '/solutions/customer-service-forms',
    })
    expect(content).toContain('לא תחליף למערכת CRM, ERP או ניהול קריאות שירות')
  })

  it('offers the share link, QR code and embed, not a customer domain', () => {
    // Custom domains are off in the hosted service (custom_domains), and this
    // static page cannot follow the flag.
    const branding = page.sections.find(section => section.title === 'תבניות מוכנות ומיתוג של העסק')!
    expect(branding.body).toContain('את צבעי המותג והלוגו שלכם')
    expect(branding.bullets).toContain('קישור לשיתוף, קוד QR והטמעה באתר')
    expect(page.comparison.rows.find(row => row.label === 'מיתוג')?.after).toBe('צבעים, לוגו וגופן מותאמים למותג')
    expect(content).not.toContain('דומיין')
    expect(content).not.toContain('קישור נקי')
  })
})
