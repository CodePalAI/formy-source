import { describe, expect, it } from 'vitest'
import { getComparisonPage } from '../../data/seo/comparison-pages.js'
import { getTemplatePageFallback } from '../support/template-content.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'

const page = getComparisonPage('iforms')!
const faq = (question: string) => page.faqs.find((item) => item.question === question)?.answer
const competitorCell = (feature: string) => page.matrixRows.find((row) => row.feature === feature)?.competitor

describe('iForms template-count versus document-volume decision', () => {
  it('dates the comparison and links the primary pricing, terms and workflow evidence', () => {
    expect(page.verifiedOn).toBe('17 באוקטובר 2026')
    expect(page.metaDescription).toContain('אוקטובר 2026')
    expect(page.guideLinks.map((link) => link.to)).toEqual(expect.arrayContaining([
      'https://www.iforms.co.il/Prices',
      'https://www.iforms.co.il/Terms',
      'https://www.iforms.co.il/Show_support/266',
      'https://www.iforms.co.il/Api',
    ]))
  })

  it('credits unlimited repeat filling, bulk sending and existing automation', () => {
    expect(competitorCell('תגובות ללא חתימה')).toContain('ללא הגבלה')
    expect(competitorCell('שליחה מרוכזת')).toMatch(/אקסל.*נמען/)
    expect(competitorCell('אינטגרציות אוטומציה')).toMatch(/API.*Webhooks.*Make.*Zapier/)
    expect(competitorCell('מסלול חינמי')).toMatch(/שבוע.*תבנית אחת/)
  })

  it('quotes both iForms ladders without treating stages as a signature quota', () => {
    const prices = competitorCell('מחיר חודשי לפי מספר תבניות')
    for (const pair of ['₪50 / ₪150', '₪120 / ₪200', '₪250 / ₪400', '₪1,500 / ₪1,750']) {
      expect(prices).toContain(pair)
    }
    expect(prices).toContain('לפני מע"מ')
    expect(competitorCell('סבב חתימות מרובה שלבים')).toMatch(/Flow.*15.*סדרתי.*מקבילי.*החזרה/)
    expect(page.matrixRows.find((row) => row.feature === 'סבב חתימות מרובה שלבים')?.formy).toContain('טורי בלבד')
    expect(faq('האם 15 שלבי Flow הם מכסה של 15 חתימות?')).toMatch(/לא.*מילוי וחתימה.*לא.*מספר המשתתפים במקביל/)
  })

  it('distinguishes unlimited repeat volume from the published retention policy', () => {
    expect(page.intro).toContain('נפח ללא הגבלה אינו שמירה ללא הגבלת זמן')
    const answer = faq('האם מילוי ללא הגבלה ב-iForms כולל שמירת מסמכים ללא הגבלת זמן?')
    expect(answer).toMatch(/8\.1.*30 ימים ממועד החתימה.*90 ימים.*לא נחתמו/)
    expect(answer).toMatch(/8\.2.*עותק.*במייל/)
    expect(answer).toMatch(/8\.3.*Amazon S3.*ללא הגבלת זמן/)
    expect(answer).toMatch(/16\.2.*מערכות מותאמות.*ההסכם/)
    expect(answer).toContain('תנאים ועלויות')
    expect(answer).toContain('לא בדקנו מחיקה או מסירת עותקים בפועל')
    expect(page.whenCompetitorWins!.points[0]).toContain('משך שמירת המסמכים')
  })

  it.each([
    ['free', 4],
    ['lite', 20],
    ['basic', 100],
  ] as const)('ties the ten-template %s example to actual monthly capacity and price', (key, documents) => {
    const tier = FALLBACK_PLAN_MATRIX.tiers[key]
    const scenario = page.reasons.find((reason) => reason.title.includes(`${documents} מסמכים`))
    expect(scenario, `${key} worked example`).toBeDefined()
    expect(scenario!.title).toContain('10 סוגי טפסים')
    expect(scenario!.body).toContain('2,000 תגובות')
    expect(scenario!.body).toContain(`₪${tier.price.monthly}`)
    expect(scenario!.body).toContain(`${tier.limits.signed_submissions_limit} מסמכים`)
    expect(documents).toBeLessThanOrEqual(tier.limits.signed_submissions_limit)
    expect(tier.limits.forms).toBeNull()
    expect(tier.limits.submissions_per_month).toBeNull()
    expect(tier.limits.max_signing_steps).toBeGreaterThanOrEqual(2)
  })

  it('makes Free limits and the hypothetical nature of the examples explicit', () => {
    const example = page.reasons.find((reason) => reason.title.includes('4 מסמכים'))!.body
    expect(example).toContain('חודש קלנדרי')
    expect(example).toContain('30 שדות')
    expect(example).toContain('ללא העלאת קבצים או שליחה מרוכזת')
    expect(page.intro).toContain('הנחות לדוגמה')
    expect(page.intro).toContain('מפעיל אחד')
    expect(page.intro).toContain('שני משתתפים נוספים')
    expect(page.intro).toContain('ללא המשך לתהליך חתימה')
  })

  it('separates annual charges and pooled allowances from monthly subscriptions', () => {
    const answer = faq('איך משווים חודש עמוס למנוי שנתי?')
    for (const key of ['lite', 'basic'] as const) {
      const tier = FALLBACK_PLAN_MATRIX.tiers[key]
      expect(answer).toContain(`₪${tier.price.yearly * 12}`)
      expect(answer).toContain(`₪${tier.price.yearly}`)
      expect(answer).toContain((tier.limits.signed_submissions_limit * 12).toLocaleString('en-US'))
    }
    expect(answer).toContain('לא מכסה חודשית')
  })

  it('does not promise an automatic winner or confuse a sender test with completion', () => {
    const copy = JSON.stringify(page)
    expect(copy).not.toMatch(/ישלם שם פחות מכל מודל|יציב לחלוטין|הרבה סוגים בנפח בינוני — כדאי לעבור|שלחו טופס לעצמכם/)
    expect(page.whenCompetitorWins!.points.join(' ')).toMatch(/2,000.*₪120.*₪200/)
    expect(page.migrationSteps.at(-1)!.body).toMatch(/שני נמענים.*נפרדים/)
    expect(page.migrationSteps.at(-1)!.body).toContain('PDF או חתימת השולח אינם הוכחה')
    expect(faq('מה נחשב מסמך במכסה של Formy?')).toMatch(/ממתין.*יחידה אחת.*שני מסמכים.*שתי יחידות/)
    expect(faq('האם המחירים כוללים מע"מ, הקמה ואינטגרציות?')).toMatch(/14\.5.*לא כוללים מע"מ.*17.*חד-פעמית/)
  })
})

describe('iForms buyer template handoff', () => {
  it('offers direct registration with explicit comparison and template intent', () => {
    const link = page.templateLinks.find((item) =>
      typeof item.to === 'string' && item.to.startsWith('/register?'))
    expect(link).toEqual({
      label: 'הרשמה עם תבנית אישור על ביצוע עבודה',
      to: '/register?ref=compare_iforms&template=work-completion-confirmation-form-template',
    })
  })

  it('uses a real signing template and keeps comparison attribution out of its URL', () => {
    const slug = 'work-completion-confirmation-form-template'
    const link = page.templateLinks.find((item) =>
      typeof item.to === 'object' && item.to.path === `/templates/${slug}`)
    expect(link?.to).toEqual({ path: `/templates/${slug}`, state: { ref: 'compare_iforms' } })

    const template = getTemplatePageFallback(slug)!
    expect(template.structure.properties.some((field) => field.type === 'signature')).toBe(true)
    expect(template.structure.properties.some((field) => field.type === 'files')).toBe(false)
    expect(template.structure.properties.length).toBeLessThanOrEqual(FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form)
    expect(resolvePostAuthDestination({ isNewUser: true, template: slug })).toEqual({
      name: 'forms-create',
      query: { template: slug },
    })
  })
})
