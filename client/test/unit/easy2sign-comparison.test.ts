import { describe, expect, it } from 'vitest'
import { getComparisonPage } from '../../data/seo/comparison-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'

const page = getComparisonPage('easy2sign')!
const copy = JSON.stringify(page)
const numbersIn = (value: string) => [...value.matchAll(/\d+/g)].map(([number]) => Number(number))

describe('easy2sign buyer comparison', () => {
  it('dates the researched claims without changing the existing intent owner', () => {
    expect(page.slug).toBe('easy2sign')
    expect(page.title).toBe('השוואה בין Formy ל-easy2sign: מחיר ומה נספר במכסה')
    expect(page.keywords).toContain('איזי2סיין מחירים')
    expect(page.heroImage).toBe('/img/social-preview.jpg')
    expect(page.verifiedOn).toBe('17 באוקטובר 2026')
    expect(page.metaDescription).toContain('אוקטובר 2026')
    expect(copy).not.toMatch(/150 חתימות בשנה|3 במסלול החינמי ועד 50|14 באוגוסט 2026/)
  })

  it('states the document meter and the ordinary unsigned-intake exemption in the subtitle', () => {
    expect(page.subtitle).toContain('ב-Formy המכסה')
    expect(page.subtitle).toContain('מסמכים חתומים או ממתינים לחתימה')
    expect(page.subtitle).toContain('כל מסמך נספר פעם אחת')
    expect(page.subtitle).toContain('ללא חתימה וללא המשך לתהליך חתימה')
    expect(page.subtitle).toContain('אינו נגרע מהמכסה')
    expect(page.subtitle).not.toContain('מודדת חתימות בלבד')
  })

  it('keeps the monthly and pooled annual Lite economics tied to the plan matrix', () => {
    const tier = FALLBACK_PLAN_MATRIX.tiers.lite
    const entry = page.matrixRows.find((row) => row.feature === 'מסלול כניסה')!
    expect(numbersIn(entry.formy)).toEqual(expect.arrayContaining([
      tier.price.monthly, tier.price.yearly, tier.price.yearly * 12,
      tier.limits.signed_submissions_limit, tier.limits.signed_submissions_limit * 12,
    ]))
    expect(entry.competitor).toContain('29 ₪')
    expect(entry.competitor).toContain('25 מסמכים בחודש')
    expect(entry.competitor).toContain('לא כולל מע"מ')
    const higherPlans = page.matrixRows.find((row) => row.feature === 'מסלולי easy2sign נוספים')!
    expect(numbersIn(higherPlans.competitor)).toEqual(expect.arrayContaining([49, 100, 125, 250]))
    expect(higherPlans.competitor).toContain('לא כולל מע"מ')
  })

  it('does not invent a paid signature need for ordinary intake', () => {
    const example = page.reasons.find((reason) => reason.title.includes('200'))!
    expect(example).toBeDefined()
    expect(numbersIn(example.body)).toEqual(expect.arrayContaining([
      200, 4, FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit,
      FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form,
      FALLBACK_PLAN_MATRIX.tiers.free.limits.max_signing_steps,
    ]))
    expect(example.body).toContain('ללא המשך לתהליך חתימה')
    expect(example.body).toContain('חודש קלנדרי')
    expect(example.body).toContain('העלאת קבצים')
    expect(example.body).toContain('מסלול לייט')
  })

  it('separates document reservations from participant limits and uncertain competitor rules', () => {
    const meter = page.matrixRows.find((row) => row.feature === 'מה נספר במכסה')!
    expect(meter.formy).toContain('ממתין לחתימה')
    expect(meter.formy).toContain('פעם אחת, לא לכל חותם')
    expect(meter.competitor).toContain('אינם מפורטים')
    const participants = page.matrixRows.find((row) => row.feature === 'משתתפים נוספים')!
    expect(participants.formy).toContain(`${FALLBACK_PLAN_MATRIX.tiers.free.limits.max_signing_steps} במסלול החינמי`)
    expect(participants.formy).toContain(`${FALLBACK_PLAN_MATRIX.tiers.lite.limits.max_signing_steps} במסלול לייט`)
    expect(participants.formy).toContain('עותק')
    expect(copy).toContain('צבירת יתרה')
    expect(copy).toContain('40')
  })

  it('distinguishes the vendor pricing cards from its terms-defined send meter and reset', () => {
    const meter = page.matrixRows.find((row) => row.feature === 'מה נספר במכסה')!
    expect(meter.competitor).toContain('המחירון')
    expect(meter.competitor).toContain('התקנון')
    expect(meter.competitor).toContain('שליחות ללא תלות בחתימה')
    const period = page.matrixRows.find((row) => row.feature === 'בסיס המכסה')!
    expect(period.competitor).toContain('חודשי, שנתי או לתקופה מוסכמת')
    expect(period.competitor).toContain('ללא צבירה')
    expect(period.competitor).toContain('המנוי שנרכש')
    expect(page.sources!.some((source) => source.href === 'https://easy2sign.co.il/תקנון-ותנאי-שימוש/')).toBe(true)
    const renewal = page.faqs.find((faq) => faq.question === 'מה קורה למכסה שלא ניצלתי?')!
    expect(renewal.answer).toContain('לפי המנוי שנרכש ואושר')
    expect(renewal.answer).toContain('ללא צבירה')
    expect(renewal.answer).toContain('ההצעה בפועל')
    expect(renewal.answer).not.toContain('המחירון אינו מבהיר צבירת יתרה')
  })

  it('makes comparable workload assumptions explicit instead of equating sends with signed documents', () => {
    const monthly = page.reasons.find((reason) => reason.title.includes('25 מסמכים'))!
    expect(monthly.body).toContain('25 הצעות שהושלמו')
    expect(monthly.body).toContain('שליחה נספרת אחת לכל הצעה')
    expect(monthly.body).toContain('ללא שליחות חוזרות')
    expect(monthly.body).toContain('שליחות נוספות שלא הושלמו')
    expect(monthly.body).toContain('ההצעה בפועל')
    const busy = page.reasons.find((reason) => reason.title.includes('40 הצעות'))!
    expect(busy.body).toContain('שליחה נספרת אחת לכל הצעה')
    expect(busy.body).toContain('ללא שליחות חוזרות')
    expect(busy.body).toContain('ללא צבירה')
    const free = page.reasons.find((reason) => reason.title.includes('200'))!
    expect(free.body).toContain('זו דוגמת מכסה של Formy')
    const price = page.faqs.find((faq) => faq.question === 'מי זול יותר, Formy או easy2sign?')!
    expect(price.answer).toContain('שליחות ללא תלות בחתימה')
    expect(price.answer).toContain('לא צורך בהכרח מספר זהה של יחידות')
    expect(price.answer).toContain('ההצעה בפועל')
  })

  it('credits mobile delivery and photo collection without inventing assurance or absence', () => {
    const strengths = page.whenCompetitorWins!.points.join('\n')
    expect(strengths).toContain('וואטסאפ')
    expect(strengths).toContain('תבניות ללא הגבלה')
    expect(strengths).toContain('צילום תעודה')
    expect(strengths).toContain('אינו כשלעצמו')
    expect(copy).toContain('שיתוף ידני')
    expect(copy).not.toMatch(/אימות זהות באמצעות צילום תעודה|אף אחת משתי המערכות|לא מוצג עמוד אימות|החשבון מתהפך/)
    expect(page.sources!.some((source) => source.href === 'https://easy2sign.co.il/מחירון/')).toBe(true)
  })

  it.each(['price-quote-form-template', 'customer-onboarding-form-template'])(
    'offers an existing %s preview and an explicit ref-preserving template registration',
    (slug) => {
      expect(page.templateLinks.some((link) => link.to === `/templates/${slug}`)).toBe(true)
      const entry = page.templateLinks.find((link) => {
        const url = new URL(link.to, 'https://formy.co.il')
        return url.pathname === '/register' && url.searchParams.get('template') === slug
      })!
      expect(entry).toBeDefined()
      const url = new URL(entry.to, 'https://formy.co.il')
      expect(url.searchParams.get('ref')).toBe('compare_easy2sign')
      expect(resolvePostAuthDestination({
        isNewUser: true,
        template: url.searchParams.get('template'),
      })).toEqual({ name: 'forms-create', query: { template: slug } })
    },
  )

  it('requires a customer action and a clean second instance rather than a sender PDF', () => {
    const trial = page.migrationSteps.map((step) => step.body).join('\n')
    expect(trial).toContain('הלקוח חותם בסבב חתימות, לא בשדה בתוך הטופס')
    expect(trial).toContain('חותם נוסף')
    expect(trial).toContain('דפדפן נפרד')
    expect(trial).toContain('הושלם')
    expect(trial).toContain('PDF לבדו')
    expect(trial).toContain('הגשה חדשה')
    expect(trial).toContain('נמען בדיקה שני')
    expect(trial).toContain('אינם מועתקים')
  })
})
