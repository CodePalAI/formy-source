import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'

const here = dirname(fileURLToPath(import.meta.url))
const readJson = (p: string) => JSON.parse(readFileSync(resolve(here, p), 'utf-8'))

/**
 * Pricing coherence and price-quoting copy.
 *
 * The API owns the ladder (see `PricingLadderCoherenceTest.php`), but the
 * fallback matrix is what actually renders whenever the feature-flag endpoint
 * is slow or down, so it has to satisfy the same economics rather than merely
 * existing. Two separate copies of the price is exactly the shape of drift
 * this guards.
 *
 * The copy assertions exist because the invite-teammate notice shipped a
 * hardcoded "₪19/month (₪15 yearly)" long after the ladder moved to ₪29/₪25 —
 * quoting a price we would not have charged, at the moment of commitment.
 */
describe('fallback plan matrix economics', () => {
  const { extra_seat_price: seat, tiers } = FALLBACK_PLAN_MATRIX as any
  const price = (tier: string, cadence: string) => tiers[tier].price[cadence]
  const seats = (tier: string) => tiers[tier].limits.included_seats
  const cost = (tier: string, size: number, cadence: 'monthly' | 'yearly') =>
    price(tier, cadence) + Math.max(0, size - seats(tier)) * seat[cadence]

  it.each(['monthly', 'yearly'] as const)(
    'never lets seats undercut the upgrade they substitute for (%s)',
    (cadence) => {
      for (const [lower, higher] of [['lite', 'basic'], ['lite', 'pro'], ['basic', 'pro']]) {
        const bundled = seats(higher)
        for (let size = bundled; size <= bundled + 15; size++) {
          expect(
            cost(lower, size, cadence),
            `${cadence}: team of ${size} on ${lower} must cost more than ${higher}`,
          ).toBeGreaterThan(cost(higher, size, cadence))
        }
      }
    },
  )

  it.each(['monthly', 'yearly'] as const)(
    'moves the cheapest tier up the ladder as a team grows (%s)',
    (cadence) => {
      const order = ['lite', 'basic', 'pro']
      let floor = 0
      for (let size = 1; size <= 30; size++) {
        const costs = order.map((tier) => cost(tier, size, cadence))
        const cheapest = costs.indexOf(Math.min(...costs))
        expect(cheapest, `${cadence}: team of ${size} regressed to a smaller tier`).toBeGreaterThanOrEqual(floor)
        floor = cheapest
      }
    },
  )

  it('keeps the seat price identical to the ladder the API bills against', () => {
    // Mirrors api/config/plans.php. If that moves, this must move with it.
    expect(seat).toEqual({ monthly: 29, yearly: 25 })
  })
})

describe('seat-price copy is never hardcoded', () => {
  const languages = { he: readJson('../../i18n/lang/he.json'), en: readJson('../../i18n/lang/en.json') }

  it('describes account-member allowances in the pricing comparison', () => {
    // The seat band became two rows of the comparison table, with labels
    // from he.json, so the wording is checked where it now lives.
    const rows = languages.he.pricing.compare.rows
    expect(rows.seats).toBe('חברים כלולים')
    expect(rows.extra_seat).toBe('חבר נוסף')
    const pricingCopy = JSON.stringify(languages.he.pricing.compare)
    for (const label of ['משתמשים כלולים', 'משתמש נוסף']) expect(pricingCopy).not.toContain(label)

    const builder = readFileSync(resolve(here, '../../lib/billing/plan-comparison.js'), 'utf-8')
    expect(builder).toContain("'pricing.compare.rows.seats'")
    expect(builder).toContain("'pricing.compare.rows.extra_seat'")
  })

  it.each([
    {
      file: 'refund-policy.vue',
      expected: ['חברים נוספים', 'הפחתת מספר חברים'],
      rejected: ['משתמשים נוספים', 'הפחתת מספר משתמשים'],
    },
    {
      file: 'features/white-label.vue',
      expected: ['החיוב לחברים נוספים'],
      rejected: ['החיוב למשתמשים נוספים'],
    },
  ])('describes account-member allowances in $file', ({ file, expected, rejected }) => {
    const page = readFileSync(resolve(here, `../../pages/${file}`), 'utf-8')

    for (const label of expected) expect(page).toContain(label)
    for (const label of rejected) expect(page).not.toContain(label)
  })

  it.each(Object.entries(languages))('%s invite notice interpolates the live price', (_lang, json: any) => {
    const prefix = json.workspaces.invite_user.billing_notice_prefix

    expect(prefix).toContain('{included}')
    expect(prefix).toContain('{monthly}')
    expect(prefix).toContain('{yearly}')
    // No literal currency amount: the numbers come from the plan matrix.
    expect(prefix).not.toMatch(/₪\s*\d/)
  })

  it('passes exactly those placeholders from the component', () => {
    const sfc = readFileSync(resolve(here, '../../components/workspaces/settings/InviteUser.vue'), 'utf-8')

    expect(sfc).toContain('billing_notice_prefix')
    for (const param of ['included:', 'monthly:', 'yearly:']) {
      expect(sfc, `InviteUser.vue must supply ${param}`).toContain(param)
    }
    // Unlimited plans bill no seats, so the charge notice must stay hidden.
    expect(sfc).toContain('seatsAreBilled')
  })

  // The marketing page states prices in prose, where interpolation would read
  // worse than the sentence. Those few literals are pinned to the ladder here
  // instead, so moving a price fails loudly rather than going stale in copy.
  it.each(Object.entries(languages))('%s FAQ quotes the current seat prices', (_lang, json: any) => {
    const answer = json.pricing.faq.items.seats.answer
    const { monthly, yearly } = (FALLBACK_PLAN_MATRIX as any).extra_seat_price

    expect(answer).toContain(`₪${yearly}`)
    expect(answer).toContain(`₪${monthly}`)

    const quoted = [...answer.matchAll(/₪(\d+)/g)].map((m) => Number(m[1]))
    expect(new Set(quoted)).toEqual(new Set([monthly, yearly]))
  })

  it.each(Object.entries(languages))('%s SEO description quotes the entry price', (_lang, json: any) => {
    const description = json.pricing.seo_description
    const entryPrice = (FALLBACK_PLAN_MATRIX as any).tiers.lite.price.yearly

    const quoted = [...description.matchAll(/₪(\d+)/g)].map((m) => Number(m[1]))
    expect(quoted, 'the cheapest advertised price must be the Lite annual rate').toContain(entryPrice)
  })
})

describe('pricing signature evidence boundaries', () => {
  it('describes the evidence and the certificate default without civil identity or tamper-proof guarantees', () => {
    // The old "in every plan" checklist carried these qualifiers inline. They
    // now sit in the comparison table's footnotes, word for word, so they are
    // checked there.
    const he = readJson('../../i18n/lang/he.json').pricing
    const evidenceCopy = JSON.stringify([he.compare.notes, he.compare.evidence_link])
    const table = readFileSync(resolve(here, '../../components/pricing/PricingCompare.vue'), 'utf-8')

    expect(evidenceCopy).toContain('גישה לתיבת האימייל')
    expect(evidenceCopy).toContain('לא זהות אזרחית')
    expect(evidenceCopy).toContain('מופעלת כברירת מחדל בטפסים חדשים')
    expect(evidenceCopy).toContain('עקביות הרשומה השמורה')
    // /verify can compare a PDF's SHA-256 with the archived copy, so the band
    // says that rather than "not a PDF check"; it still verifies no certificate.
    expect(evidenceCopy).toContain('השוואה של קובץ PDF לעותק השמור')
    expect(evidenceCopy).toContain('לא אימות של תעודה קריפטוגרפית')
    expect(evidenceCopy).not.toContain('לא אימות קובץ PDF')
    // Signing rounds are sequential only.
    expect(evidenceCopy).toContain('שלב אחרי שלב')
    expect(evidenceCopy).not.toMatch(/במקביל|מקבילי/)
    expect(evidenceCopy).not.toContain('חסינת שינוי')
    expect(evidenceCopy).not.toContain('קוד אימות חד-פעמי לזהות החותם')
    expect(evidenceCopy).not.toContain('עמוד אימות ציבורי לבדיקת מסמך חתום')
    expect(table).toContain('to="/features/digital-signature#signature-evidence"')
  })
})
