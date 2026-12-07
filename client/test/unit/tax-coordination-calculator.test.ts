import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { blogPosts } from '../../data/seo/blog-posts.js'
import {
  MAXIMUM_RATE_2026,
  MONTHLY_BRACKETS_2026,
  SURTAX_MONTHLY_THRESHOLD_2026,
  TAX_COORDINATION_SOURCES,
  estimateTaxCoordination,
  monthlyIncomeTax,
} from '../../lib/tools/tax-coordination.js'

const component = readFileSync(
  new URL('../../components/tools/TaxCoordinationCalculator.vue', import.meta.url),
  'utf8',
)
const content = JSON.parse(readFileSync(
  new URL('../../data/templates/content/form-116.json', import.meta.url),
  'utf8',
))

describe('tax coordination estimate (form-116 page calculator)', () => {
  it('uses the 2026 monthly brackets of the Tax Authority booklet', () => {
    expect(MONTHLY_BRACKETS_2026.map(bracket => [bracket.upTo, bracket.rate])).toEqual([
      [7010, 0.10],
      [10060, 0.14],
      [19000, 0.20],
      [25100, 0.31],
      [46690, 0.35],
      [Infinity, 0.47],
    ])
    expect(MAXIMUM_RATE_2026).toBe(0.47)
    expect(SURTAX_MONTHLY_THRESHOLD_2026 * 12).toBe(721560)
    expect(TAX_COORDINATION_SOURCES.readOn).toBe('2026-11-05')
  })

  it('reproduces the worked example on the page: 12,000 main and 4,000 additional', () => {
    const estimate = estimateTaxCoordination({ mainMonthly: 12000, extraMonthly: 4000 })
    expect(estimate.withoutCoordination).toBeCloseTo(1880, 6)
    expect(estimate.withCoordination).toBeCloseTo(800, 6)
    expect(estimate.difference).toBeCloseTo(1080, 6)
  })

  it('crosses brackets: 18,000 main and 8,000 additional', () => {
    // 1,000 at 20% + 6,100 at 31% + 900 at 35% = 200 + 1,891 + 315
    const estimate = estimateTaxCoordination({ mainMonthly: 18000, extraMonthly: 8000 })
    expect(estimate.withoutCoordination).toBeCloseTo(3760, 6)
    expect(estimate.withCoordination).toBeCloseTo(2406, 6)
    expect(estimate.difference).toBeCloseTo(1354, 6)
  })

  it('adds the surtax above the monthly threshold', () => {
    // 10,000 at 47% + (70,000 - 60,130) at 3%
    const estimate = estimateTaxCoordination({ mainMonthly: 60000, extraMonthly: 10000 })
    expect(estimate.withCoordination).toBeCloseTo(4700 + 296.1, 6)
    expect(estimate.difference).toBeLessThan(0)
  })

  it('returns zero for no additional income and ignores invalid input', () => {
    expect(estimateTaxCoordination({ mainMonthly: 12000, extraMonthly: 0 })).toEqual({
      withoutCoordination: 0,
      withCoordination: 0,
      difference: 0,
    })
    expect(estimateTaxCoordination({ mainMonthly: -5, extraMonthly: 'abc' }).difference).toBe(0)
    expect(monthlyIncomeTax(7010)).toBeCloseTo(701, 6)
  })

  it('states its method, sources and date, and calls the result a difference, not a saving', () => {
    expect(component).toContain("from '~/lib/tools/tax-coordination.js'")
    expect(component).toContain('id="form-116-calculator-method"')
    expect(component).toContain(':href="sources.guide"')
    expect(component).toContain(':href="sources.booklet"')
    expect(component).toContain('המקורות נבדקו ב-5.11.2026')
    expect(component).toContain('הפרש חודשי בניכוי')
    expect(component).not.toMatch(/חיסכון|לחסוך/)
  })

  it('matches the worked example in the page copy', () => {
    const description = content.he.description
    expect(description).toContain('1,880 ש"ח בחודש')
    expect(description).toContain('כ-800 ש"ח')
    expect(description).toContain('כ-1,080 ש"ח בחודש')
  })
})

describe('form-116 page copy', () => {
  const description: string = content.he.description

  it('links the online service in the first paragraph, ahead of the PDF', () => {
    const firstParagraph = description.slice(0, description.indexOf('</p>'))
    expect(firstParagraph).toContain('href="https://www.gov.il/he/service/tax-coordination-online"')
    expect(firstParagraph).toContain('href="https://secapp.taxes.gov.il/shTeumMas"')
  })

  it('states the upload limits of the plan matrix', () => {
    const mb = (key: 'lite' | 'basic' | 'pro') => FALLBACK_PLAN_MATRIX.tiers[key].limits.file_size_bytes / 1_000_000
    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    expect(description).toContain(`צירוף קבצים זמין מהמסלול לייט ומעלה, עד ${mb('lite')} MB לקובץ בלייט, ${mb('basic')} MB בבייסיק ו-${mb('pro')} MB בפרו`)
  })

  it('drops the claims the verdict could not source', () => {
    expect(description).not.toMatch(/רטרואקטיב|מתחילת השנה|החל משנת 2019|פועל קדימה בלבד|kolzchut/)
  })
})

describe('form-116-explained post', () => {
  const post = blogPosts.find(entry => entry.slug === 'form-116-explained')
  const segmentText = (value: unknown): string => {
    if (typeof value === 'string') return value
    if (Array.isArray(value)) return value.map(segmentText).join('')
    return (value as { text?: string })?.text ?? ''
  }
  const bodyText = [
    post.intro,
    ...post.sections.flatMap(section => [
      section.heading,
      ...(section.paragraphs ?? []).map(segmentText),
      ...(section.list ?? []),
      ...(section.table?.rows ?? []).flat(),
    ]),
    ...post.keyTakeaways,
    ...post.faqs.flatMap(faq => [faq.question, faq.answer]),
  ].join('\n')
  const tableOf = (heading: string) => post.sections.find(section => section.heading.startsWith(heading))?.table

  it('shows the same two-employer example as the calculator', () => {
    const estimate = estimateTaxCoordination({ mainMonthly: 12000, extraMonthly: 4000 })
    const shekels = (amount: number) => `${amount.toLocaleString('en-US')} ש"ח`
    const rows = tableOf('דוגמה: שני מעסיקים').rows
    expect(rows.map(row => row[2])).toEqual([
      shekels(estimate.withoutCoordination),
      shekels(estimate.withCoordination),
      shekels(estimate.difference),
    ])
    expect(bodyText).not.toMatch(/חיסכון|חוסכ/)
  })

  it('works the section 44 example from the statute: 35% of the part above 12.5% of taxable income', () => {
    const credit = 0.35 * (60000 - 0.125 * 200000)
    expect(credit).toBe(12250)
    expect(tableOf('טופס 116א').rows.at(-1)?.[2]).toBe('12,250 ש"ח')
    expect(bodyText).toContain('הכנסה חייבת שנתית של המבקש')
  })

  it('replaces the yearly-renewal rule with the validity and extension facts', () => {
    expect(bodyText).not.toMatch(/מחדש בכל שנה|יש לחדשו/)
    expect(bodyText).toContain('מכתב הארכת תוקף')
    expect(bodyText).toContain('31.12.2026')
  })

  it('leads with the online service and dates every official source', () => {
    expect(post.interactiveTool).toBeUndefined()
    expect(post.officialSources[0].url).toBe('https://www.gov.il/he/service/tax-coordination-online')
    for (const source of post.officialSources) {
      expect(source.url).toMatch(/^https:\/\/www\.(gov\.il|nevo\.co\.il)\//)
      expect(source.label).toMatch(/\d{2}\.\d{2}\.\d{4}|אפריל 2026/)
    }
    expect(post.relatedLinks.map(link => link.to)).not.toContain('/blog/tax-coordination-guide')
    expect(post.keywords).not.toContain('מחשבון טופס 116')
  })
})
