import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getComparisonPage } from '../../data/seo/comparison-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination.js'
import { extractAttribution } from '../../lib/forms/submissionAttribution.js'

const page = getComparisonPage('typeform')!
const copy = JSON.stringify(page)
const row = (feature: string) => {
  const match = page.matrixRows.find(item => item.feature === feature)
  expect(match, feature).toBeDefined()
  return match!
}

describe('Typeform comparison: qualified leads, not artificial upgrades', () => {
  it('corrects language claims and links dated primary evidence', () => {
    expect(page.verifiedOn).toBe('17 באוקטובר 2026')
    expect(page.metaDescription).toContain('אוקטובר 2026')
    expect(row('עברית וכיווניות RTL').competitor).toContain('עברית ו-RTL נתמכים')
    expect(row('עברית וכיווניות RTL').competitor).toContain('באנגלית ובספרדית')
    expect(copy).not.toMatch(/אנגלי-מטבעו|בנוי לאנגלית|מחיר שפוי|נמוכה משמעותית|תמיכה חלקית|בכמה דקות/)
    for (const article of [
      '360040197372-Response-limits',
      '360050914231-Change-your-form-language',
      '360032972852-Free-plan',
      '360029262372-Remove-Typeform-branding-from-your-forms',
      '360060147392-Plus-plan',
      '360060586751-Business-plan',
      '14458523360020-Taxes-on-Typeform-purchases',
    ]) {
      expect(page.guideLinks.some(link => link.to === `https://help.typeform.com/hc/en-us/articles/${article}`)).toBe(true)
    }
  })

  it('keeps both workload examples bounded and unsigned', () => {
    const simple = page.reasons[0].body
    for (const condition of [
      'טופס אחד', '8 שדות', '80 תגובות', 'חבר אחד בחשבון',
      'מיתוג הספק נשאר', 'לכתובת בעל החשבון', '50 MB',
      'ללא העלאות', 'תגובות חלקיות', 'Formy Free', 'Basic של 100',
    ]) {
      expect(simple).toContain(condition)
    }
    const team = page.reasons[1].body
    for (const condition of [
      '2 טפסים', '10 שדות', '400 + 200 = 600', '3 חברים בסביבת עבודה',
      '180 פניות', '420 לא', '50 MB', 'ללא העלאות', 'תגובות חלקיות',
      'Formy Basic', 'Typeform Plus', 'אין צורך לכפות Business',
      'חיבור CRM אופציונלי',
    ]) {
      expect(team).toContain(condition)
    }
    expect(page.whenCompetitorWins.points[0]).toContain('8 תגובות בחודש במקום 80')
    expect(page.whenCompetitorWins.points[0]).toContain('כל שאר התנאים נשארים זהים')
    expect(page.reasons[2].body).toContain('אין צורך בשדה חתימה')
  })

  it('matches Formy declared tier gates and price cycles without a checkout claim', () => {
    const { free, lite, basic } = FALLBACK_PLAN_MATRIX.tiers
    expect(free.limits.submissions_per_month).toBeNull()
    expect(free.features.remove_branding).toBe(false)
    expect(lite.features.remove_branding).toBe(true)
    expect(lite.features.email_advanced_recipients).toBe(true)
    expect(lite.features.analytics).toBe(false)
    expect(basic.features.analytics).toBe(true)
    expect(basic.features.team_invites).toBe(true)
    expect(row('שלושה חברים בחשבון').formy).toContain(`${basic.limits.included_seats} חברים`)
    expect(page.matrixRows.map(item => item.formy).join(' ')).not.toContain('משתמש')
    const prices = row('עלות מסלול מול עלות תהליך').formy
    for (const tier of [lite, basic]) {
      expect(prices).toContain(`${tier.price.monthly} ₪ בחיוב חודשי או ${tier.price.yearly * 12} ₪ לשנה`)
    }
    expect(prices).toContain('לא אומתו כאן')
    expect(copy).toContain(`${free.limits.fields_per_form} שדות`)
    expect(copy).toContain(`${free.limits.signed_submissions_limit} מסמכים בכל חודש קלנדרי`)
    expect(copy).toContain(`${free.limits.max_signing_steps} משתתפים נוספים`)
  })

  it('does not select a disputed Typeform price or manufacture an add-on requirement', () => {
    expect(row('עלות מסלול מול עלות תהליך').competitor).toContain('מחיר מספרי לא נקבע כאן')
    expect(row('תקופת מכסת התגובות').competitor).toContain('גם בחיוב שנתי, ללא צבירה')
    expect(row('תקופת מכסת התגובות').competitor).toContain('מחיקה אינה משיבה מכסה')
    expect(copy).toContain('סכום שנתי מלא')
    expect(copy).toContain('תנאי מבצע וחידוש')
    expect(copy).toContain('המחירים אינם כוללים מס')
    expect(copy).toContain('אין המרה מדולר לשקל')
    expect(copy).toContain('לא הוספנו תוסף באופן מלאכותי')
    expect(copy).not.toMatch(/\$\s*\d|\d+\s*דולר/)
    expect(row('סינון לפי תשובות').competitor).toContain('גם ב-Free')
    expect(row('מקור הפנייה והעברה ל-CRM').competitor).toContain('גם ב-Free')
  })

  it('credits granular Typeform analytics rather than asserting aggregate parity', () => {
    expect(row('אנליטיקה').formy).toContain('אין כאן טענת ניתוח נטישה לכל שאלה')
    expect(row('אנליטיקה').competitor).toContain('ניתוח נטישה לכל שאלה')
    expect(page.whenCompetitorWins.points[1]).toContain('Salesforce')
    expect(page.whenCompetitorWins.points[1]).toContain('אל תניחו')
  })

  it('preserves explicit template and comparison intent for new and existing users', () => {
    const template = 'sales-lead-capture-form-template'
    expect(page.templateLinks.some(link => link.to === `/templates/${template}`)).toBe(true)
    const link = page.templateLinks.find(item => item.to.startsWith('/register?'))!
    const query = new URL(link.to, 'https://formy.co.il').searchParams
    expect(query.get('ref')).toBe('compare_typeform')
    expect(query.get('template')).toBe(template)
    for (const isNewUser of [true, false]) {
      expect(resolvePostAuthDestination({
        isNewUser,
        template: query.get('template'),
        templateRef: query.get('ref'),
      })).toEqual({
        name: 'forms-create',
        query: { template, ref: 'compare_typeform' },
      })
    }
  })

  it('specifies qualification, limited import and independent destination verification', () => {
    const steps = page.migrationSteps.map(step => step.body).join(' ')
    for (const condition of [
      'קיים גם ייבוא', 'אין הבטחה להעברת הלוגיקה', 'ארכיון המקור',
      'בלי הפרטים', 'ב-Free המייל מיועד לבעל החשבון',
      'HTTP 200 אינה מוכיחה', 'שאינו בעל החשבון', 'חלון פרטי נפרד',
      'שתי תגובות נפרדות', 'בתיבת המייל או ברשומת ה-CRM עצמה',
    ]) {
      expect(steps).toContain(condition)
    }
    expect(page.reasons[2].body).toContain('לפחות 5,000 ₪')
    expect(page.reasons[2].body).toContain('בתוך 30 יום')
    expect(extractAttribution('?utm_source=trial&utm_campaign=lead-check')).toEqual({
      utm_source: 'trial', utm_campaign: 'lead-check',
    })
    expect(extractAttribution('')).toEqual({})
    expect(copy).toContain('לא ניקוד או העשרה אוטומטיים')
    expect(copy).toContain('לא ראיה ללקוח שהופעל')
  })

  it('keeps the existing RTL, metadata, self-canonical and visible/schema FAQ bindings', () => {
    const renderer = readFileSync(new URL('../../pages/compare/[slug].vue', import.meta.url), 'utf8')
    for (const binding of [
      'dir="rtl"', '/compare/${page.slug}', "rel: 'canonical'",
      'v-for="faq in page.faqs"', 'mainEntity: page.faqs.map(',
      'title: page.metaTitle', 'description: page.metaDescription',
    ]) {
      expect(renderer).toContain(binding)
    }
  })
})
