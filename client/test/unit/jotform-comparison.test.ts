import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getComparisonPage } from '../../data/seo/comparison-pages.js'
import { getTemplatePageFallback } from '../support/template-content.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination.js'

const page = getComparisonPage('jotform')!
const copy = JSON.stringify(page)
const templateSlug = 'work-completion-confirmation-form-template'
const row = (feature: string) => {
  const value = page.matrixRows.find(item => item.feature === feature)
  expect(value, feature).toBeDefined()
  return value!
}

describe('Jotform comparison evidence and workload', () => {
  it('dates primary evidence and removes unsupported superiority claims', () => {
    expect(page.verifiedOn).toBe('17 באוקטובר 2026')
    expect(page.metaDescription).toContain('אוקטובר 2026')
    expect(copy).not.toMatch(/מורכב ויקר|תמחור שמטפס מהר|במסלולים יקרים|גלובלי, ללא מקומי|בכמה דקות/)
    for (const path of [
      '/pricing/',
      '/help/408-understanding-your-account-usage-and-limits/',
      '/help/how-to-power-your-signature-widget-in-your-forms-with-jotform-sign/',
      '/help/how-to-align-your-forms-to-a-right-to-left-direction/',
      '/products/sign/',
      '/products/pdf-editor/',
    ]) {
      expect(page.sources!.some(source => source.href === `https://www.jotform.com${path}`)).toBe(true)
    }
  })

  it('counts the mixed Sign Automation workload in both Jotform meters', () => {
    const workload = page.reasons[0].body
    expect(workload).toContain('120 + 8 = 128')
    expect(workload).toContain('8 מסמכים חתומים')
    for (const condition of ['2 טפסים', '30 שדות', 'מפעיל אחד', '4,000 צפיות', '2,000 תגובות שמורות', '50 MB']) {
      expect(workload).toContain(condition)
    }
    expect(workload).toContain('אין העלאות, תשלומים או מאשרים נוספים')
    expect(row('איך נספרת חתימה').competitor).toContain('גם במכסת התגובות וגם במכסת המסמכים')
    expect(row('טפסים ותגובות ללא חתימה').competitor).toContain('כולל ייבוא נתונים')
  })

  it('gives the Free counterexample its own complete caps, including retention', () => {
    const counterexample = page.whenCompetitorWins.points[0]
    for (const condition of [
      '68 תגובות', '8 מסמכי Sign', '2 טפסים פעילים', '30 שדות',
      '4,000 צפיות', 'לכל היותר 500 תגובות שמורות', '50 MB',
      'מפעיל אחד', 'התראה אחת לנמען אחד', 'ללא העלאות חדשות',
      'תשלומים או מאשרים נוספים', 'עם מיתוג',
    ]) {
      expect(counterexample).toContain(condition)
    }
    expect(counterexample).not.toContain('2,000')
    expect(counterexample).toContain('ב-Formy נדרש מסלול בתשלום')
    expect(counterexample).toContain('3 אישורים')
    expect(row('צפיות ואחסון').competitor).toContain('10,000 צפיות בחודש')
  })

  it('keeps billing periods, currencies, campaigns and tax uncertainty explicit', () => {
    const entry = row('מסלול בתשלום ראשון')
    const { lite } = FALLBACK_PLAN_MATRIX.tiers
    expect(entry.formy).toContain(`${lite.price.monthly} ₪`)
    expect(entry.formy).toContain(`${lite.price.yearly * 12} ₪ לשנה`)
    expect(entry.formy).toContain(`${lite.limits.signed_submissions_limit} מסמכים`)
    expect(entry.formy).toContain(`${lite.limits.signed_submissions_limit * 12} לתקופה`)
    expect(entry.competitor).toContain('39 דולר בחיוב חודשי או 408 דולר לשנה')
    expect(entry.competitor).toContain('1,000 תגובות ו-100 מסמכי Sign בחודש')
    expect(row('תקופת המכסה').competitor).toContain('גם במנוי שנתי')
    expect(copy).toContain('אין המרה מדולר לשקל')
    expect(copy).toContain('לא אומתו כאן שיעור המס')
    expect(copy).toContain('להתחדש במחיר מלא')
    expect(page.whenCompetitorWins.points[2]).toContain('50%')
  })

  it('preserves Formy Free truth and distinguishes document count from participant limits', () => {
    const { free, lite } = FALLBACK_PLAN_MATRIX.tiers
    expect(row('מסמכים חתומים במסלול חינמי').formy).toContain(`${free.limits.signed_submissions_limit} מסמכים בכל חודש קלנדרי`)
    expect(row('טפסים ותגובות ללא חתימה').formy).toContain('ללא המשך לתהליך חתימה')
    expect(row('איך נספרת חתימה').formy).toContain('ממתין לחתימה')
    expect(row('איך נספרת חתימה').formy).toContain('לא לכל חותם')
    expect(row('שדות והעלאת קבצים').formy).toContain('ללא העלאת קבצים')
    expect(row('הסרת מיתוג').formy).toContain('ממסלול לייט')
    expect(free.features.file_upload).toBe(false)
    expect(lite.features.file_upload).toBe(true)
    expect(row('PDF ותהליכי אישור').formy).toContain(`${free.limits.max_signing_steps} משתתפים נוספים`)
    expect(copy).toContain('נספר במגבלת המשתתפים הנפרדת')
    expect(copy).not.toMatch(/במקביל|מקבילי/)
  })

  it('recognizes Jotform RTL, PDF and approval support without equating approval and Sign caps', () => {
    expect(row('עברית וכיווניות RTL').competitor).toContain('מדריך רשמי לעברית באמצעות CSS')
    expect(row('עברית וכיווניות RTL').competitor).toContain('לא בהכרח כל רכיב')
    expect(row('PDF ותהליכי אישור').competitor).toContain('PDF Editor')
    expect(row('PDF ותהליכי אישור').competitor).toContain('זו אינה מכסת חותמי Sign')
    expect(page.whenCompetitorWins.points[1]).toContain('מיפוי שדות')
    expect(copy).toContain('לא על ניסוי בחשבון Jotform')
  })

  it('distinguishes the configured Lite upload allowance from the unresolved ingress cap', () => {
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.limits.file_size_bytes).toBe(10_000_000)
    const uploads = row('שדות והעלאת קבצים').formy
    expect(uploads).toContain('הקצאת המסלול היא 10 MB')
    expect(uploads).toContain('נתיב ההעלאה הכללי מוגבל כרגע ל-5 MB')
    expect(uploads).toContain('אין כאן אימות של העלאת 10 MB בפועל')
    expect(page.reasons[0].body).toContain('אין העלאות')
  })
})

describe('Jotform buyer trial and explicit template intent', () => {
  it('uses a blank RTL template with a real customer signature and no upload requirement', () => {
    const template = getTemplatePageFallback(templateSlug)
    expect(template).toBeTruthy()
    expect(template.structure.layout_rtl).toBe(true)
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

  it('carries the comparison ref and selected template through the existing registration helper', () => {
    expect(page.templateLinks.some(link => link.to === `/templates/${templateSlug}`)).toBe(true)
    const entry = page.templateLinks.find(link => link.to.startsWith('/register?'))
    expect(entry).toBeDefined()
    const url = new URL(entry!.to, 'https://formy.co.il')
    expect(url.searchParams.get('ref')).toBe('compare_jotform')
    expect(url.searchParams.get('template')).toBe(templateSlug)
    expect(resolvePostAuthDestination({
      isNewUser: true, template: url.searchParams.get('template'),
    })).toEqual({ name: 'forms-create', query: { template: templateSlug } })
  })

  it('keeps intake unsigned and requires two independent customer documents before migration', () => {
    const steps = page.migrationSteps.map(step => step.body).join(' ')
    for (const requirement of [
      'בלי לצרוך מכסת מסמכים', 'אין העברה אוטומטית', 'אין ייבוא אוטומטי',
      'שאינו בעל החשבון', 'עליו למלא, להסכים ולחתום בעצמו',
      'חלון פרטי נפרד', 'אין פרטים או חתימה', 'PDF נפרד', 'שמרו את ארכיון',
    ]) {
      expect(steps).toContain(requirement)
    }
    expect(page.reasons[2].body).toContain('Dana Levi')
    expect(page.reasons[2].body).toContain('Router AX-20')
  })

  it('retains the shared RTL, self-canonical and visible/schema FAQ contracts', () => {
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
