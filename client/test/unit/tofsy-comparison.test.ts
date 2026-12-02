import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getComparisonPage } from '../../data/seo/comparison-pages.js'
import { getTemplatePageFallback } from '../support/template-content.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination.js'
import { auditTitle, BRAND, brandOccurrences, renderTitleWithBrand } from '../../lib/seo/serp-appearance.js'

const page = getComparisonPage('tofsy')!
const templateSlug = 'work-completion-confirmation-form-template'
const row = (feature: string) => {
  const value = page.matrixRows.find(item => item.feature === feature)
  expect(value, feature).toBeDefined()
  return value!
}
const copy = JSON.stringify(page)

describe('Tofsy comparison evidence and buyer fit', () => {
  it('renders one terminal brand in metadata while keeping the comparative visible heading', () => {
    const renderedTitle = renderTitleWithBrand(page.metaTitle, BRAND)
    expect(auditTitle(page.metaTitle, BRAND)).toEqual([])
    expect(brandOccurrences(renderedTitle, BRAND)).toBe(1)
    expect(renderedTitle.endsWith(BRAND)).toBe(true)
    expect(renderedTitle).toContain('טופסי')
    expect(page.title).toBe('Formy מול טופסי: מכסות חתימה וניסיון לפני מעבר')
  })

  it('dates current evidence without promising superiority or retaining old free limits', () => {
    // Read again on 21 Nov 2026 (lane H, H3: docs/competitive/tofsy-2026-11-21.md).
    expect(page.verifiedOn).toBe('21 בנובמבר 2026')
    expect(page.verifiedOnIso).toBe('2026-11-21')
    expect(page.metaDescription).toContain('21 בנובמבר 2026')
    expect(copy).not.toMatch(/5 בספטמבר|14 באוגוסט|17 באוגוסט|עומק מוצר אחר|נדיב משלנו|150 טפסים חתומים בשנה|8 טפסים חתומים/)
    expect(page.title).toContain('טופסי')
    expect(page.metaTitle).toContain('טופסי')
  })

  it('keeps the conflicting free meters and unknown reset explicit', () => {
    const free = row('מסלול חינמי').competitor
    expect(free).toContain('5 טפסים חתומים')
    expect(free).toContain('3 תבניות')
    expect(free).toContain('לא מצוין')
    // The marketing site still advertises its older offers; they are attributed, not adopted.
    expect(free).toMatch(/בעמוד המסלולים: 100 שליחות בשנה/)
    expect(free).toContain('8 שליחות')
    expect(copy).not.toContain('8 טפסים חתומים')
    expect(page.sources.map(source => source.href)).toEqual([
      'https://my.tofsy.co.il/',
      'https://tofsy.co.il/מסלולים/',
      'https://tofsy.co.il/',
    ])
    expect(copy).not.toContain('נגרעות ממכסת השליחות')
  })

  it('acknowledges the app\'s monthly volumes and prices, multisigning, integrations and enterprise AI', () => {
    const lite = row('מסלול בתשלום ראשון').competitor
    expect(lite).toMatch(/39\.90 ₪.*15 טפסים חתומים בחודש/)
    expect(lite).toContain('34.90 ₪')
    expect(lite).toContain('מע״מ')
    expect(row('מסלולי נפח נוספים').competitor).toMatch(/Basic.*69\.90.*100 טפסים חתומים בחודש.*Pro.*114\.90.*250 בחודש/)
    expect(row('תקופת המכסה').competitor).toContain('מכסה חודשית')
    expect(copy).not.toMatch(/150 טפסים חתומים בשנה|עד 1,000 טפסים חתומים|עד 2,500/)
    expect(row('סבב חתימות מרובה משתתפים').competitor).toMatch(/רב חתימות.*Lite/)
    expect(row('אינטגרציות אוטומציה').competitor).toMatch(/API.*Basic.*[Ww]ebhook.*Pro/)
    expect(row('יצירת טופס בבינה מלאכותית').competitor).toContain('Tofsy Pro AI')
    // The app's line word for word, as read on 21 Nov 2026 ("לבניה").
    expect(row('יצירת טופס בבינה מלאכותית').competitor).toContain('"בקרוב גם AI לבניה אפילו יותר מהירה"')
    expect(copy).not.toMatch(/לא מוצג באתר|לא מוצג כיכולת|לא מוצג מערך אינטגרציות/)
  })

  it('keeps Formy quotas and paid gates separate from unrestricted unsigned collection', () => {
    const { free, lite } = FALLBACK_PLAN_MATRIX.tiers
    expect(row('מסלול חינמי').formy).toContain(`${free.limits.signed_submissions_limit} מסמכים חתומים בכל חודש קלנדרי`)
    expect(row('תגובות ללא חתימה').formy).toContain('ללא המשך לתהליך חתימה')
    expect(row('מה נספר במכסה').formy).toContain('ממתין לחתימה')
    expect(row('מה נספר במכסה').formy).toContain('לא לכל חותם')
    const entry = row('מסלול בתשלום ראשון').formy
    expect(entry).toContain(`${lite.limits.signed_submissions_limit} מסמכים`)
    expect(entry).toContain(`${lite.limits.signed_submissions_limit * 12} לתקופה`)
    expect(row('שליחה מרוכזת לרשימה').formy).toContain('ממסלול לייט')
    expect(row('העלאת קבצים').formy).toContain('ממסלול לייט')
    expect(copy).toContain('כל משתתף מוגדר')
    expect(copy).not.toMatch(/במקביל|מקבילי/)
  })

  it('does not equate an annual allowance with monthly availability or claim per-signer savings', () => {
    expect(copy).toContain('אינה מכסה חודשית')
    expect(copy).toContain('אופן הספירה')
    expect(copy).not.toMatch(/פי שניים|חצי מחיר|חיסכון לכל חותם|זול יותר/)
    expect(page.whenCompetitorWins.points.join(' ')).toContain('API')
    expect(page.whenCompetitorWins.points.join(' ')).toContain('כבר')
  })
})

describe('bounded business switching trial', () => {
  it('links a real, blank, Free-compatible signing template instead of unrelated tax downloads', () => {
    const template = getTemplatePageFallback(templateSlug)
    expect(template).toBeTruthy()
    expect(page.templateLinks.some(link => link.to === `/templates/${templateSlug}`)).toBe(true)
    expect(page.templateLinks.some(link => link.to.includes('form-101'))).toBe(false)
    const fields = template.structure.properties
    expect(fields.length).toBeLessThanOrEqual(FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form)
    expect(fields.find(field => field.id === 'work-completion-signature')).toMatchObject({
      type: 'signature', required: true,
    })
    expect(fields.some(field => field.type === 'files' || field.file_upload)).toBe(false)
    for (const field of fields) {
      expect(field.prefill).toBeFalsy()
      expect(field.value).toBeFalsy()
    }
  })

  it('preserves both comparison origin and selected template through explicit registration', () => {
    const entry = page.templateLinks.find(link => link.to.startsWith('/register?'))
    expect(entry).toBeDefined()
    const destination = new URL(entry!.to, 'https://formy.co.il')
    expect(destination.searchParams.get('ref')).toBe('compare_tofsy')
    expect(destination.searchParams.get('template')).toBe(templateSlug)
    expect(resolvePostAuthDestination({
      isNewUser: true,
      template: destination.searchParams.get('template'),
    })).toEqual({ name: 'forms-create', query: { template: templateSlug } })
  })

  it('requires an independent recipient and a fresh second instance before switching', () => {
    const steps = page.migrationSteps.map(step => `${step.title} ${step.body}`).join(' ')
    expect(steps).toContain('אישור על ביצוע עבודה')
    expect(steps).toContain('נמען בדיקה')
    expect(steps).toContain('שנייה')
    expect(steps).toContain('חלון פרטי')
    expect(steps).toContain('PDF')
    expect(steps).toContain('אינו')
    expect(steps).toContain('לא מדובר בייבוא אוטומטי')
  })

  it('keeps the existing self-canonical and one visible/schema FAQ source', () => {
    const renderer = readFileSync(new URL('../../pages/compare/[slug].vue', import.meta.url), 'utf8')
    expect(renderer).toContain('dir="rtl"')
    expect(renderer).toContain('/compare/${page.slug}')
    expect(renderer).toContain("rel: 'canonical'")
    expect(renderer).toContain('v-for="faq in page.faqs"')
    expect(renderer).toContain('mainEntity: page.faqs.map(')
    expect(renderer).toContain('title: page.metaTitle')
    expect(renderer).toContain('description: page.metaDescription')
  })
})
