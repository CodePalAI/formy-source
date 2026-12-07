import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX, normalizeTier } from '../../lib/billing/plan-matrix'
import {
  formatBytes,
  formatMinorAmount,
  formatRenewalDay,
  planDowngradeImpact,
  planHighlights,
  planLabel,
  planUpgradeGains,
  yearlySavingsPercent,
} from '../../lib/billing/plan-presentation.js'

/** Left-to-Right Isolate / Pop Directional Isolate — see `lib/bidi.js`. */
const LRI = '\u2066'
const PDI = '\u2069'

/** Drops bidi isolates so an assertion can talk about the visible text. */
const stripIsolates = (value) => String(value ?? '').replace(/[\u2066-\u2069]/g, '')

// `signedLimit` is always the *monthly* number; a 'period' window means an
// annual subscription pools twelve of them. These fixtures mirror the shape
// usePlanMatrix produces, not every field of the live ladder.
const liteTier = {
  key: 'lite',
  monthly: 35,
  yearly: 29,
  forms: 5,
  signedLimit: 25,
  signedWindow: 'period',
  aiGenerations: 30,
  storageMb: 100,
  uploadMb: 10,
  includedSeats: 1,
  features: { ai_generation: true, remove_branding: true, analytics: false, custom_css: false },
}

const proTier = {
  key: 'pro',
  monthly: 179,
  yearly: 149,
  forms: 50,
  signedLimit: 500,
  signedWindow: 'period',
  aiGenerations: 500,
  storageMb: 1000,
  uploadMb: 50,
  includedSeats: 10,
  features: { ai_generation: true, remove_branding: true, analytics: true, custom_css: true },
}

describe('plan presentation helpers', () => {
  it('labels tiers in Hebrew', () => {
    expect(planLabel('lite')).toBe('לייט')
    expect(planLabel('enterprise')).toBe('ללא הגבלה')
    // Unknown tiers echo back rather than rendering an empty label.
    expect(planLabel('mystery')).toBe('mystery')
  })

  it('renders unlimited limits instead of a bare null', () => {
    const highlights = planHighlights(proTier)

    expect(highlights.find((item) => item.key === 'forms')?.value).toBe('50')
    expect(stripIsolates(highlights.find((item) => item.key === 'storage')?.value)).toBe('1 GB')
    expect(planHighlights({ ...proTier, forms: null }).find((item) => item.key === 'forms')?.value)
      .toBe('ללא הגבלה')
  })

  it.each([1, 3, 10, null])('labels the %s seat allowance as included members', (includedSeats) => {
    const seats = planHighlights({ ...proTier, includedSeats }).find(item => item.key === 'seats')

    expect(seats?.label).toBe('חברים כלולים')
    expect(seats?.value).toBe(includedSeats === null ? 'ללא הגבלה' : String(includedSeats))
  })

  it('converts Paddle minor units into shekels', () => {
    expect(formatMinorAmount(4900, 'ILS')).toContain('49')
    expect(stripIsolates(formatBytes(12_500_000))).toBe('12.5 MB')
  })

  // A size is an LTR expression rendered inside an RTL page. The space between
  // the number and its unit is a bidi neutral, so an unisolated `12.5 MB`
  // reaches the screen as `MB 12.5`. The isolate is the fix, so it is pinned.
  it('isolates sizes so the unit stays next to its number in RTL', () => {
    const size = formatBytes(12_500_000)

    expect(size.startsWith(LRI)).toBe(true)
    expect(size.endsWith(PDI)).toBe(true)
    // The isolate wraps the whole expression; it must not split number from unit.
    expect(size.slice(1, -1)).toBe('12.5 MB')
  })

  it('floors the annual saving so it is never overstated', () => {
    // 35 -> 29 is 17.1%, and the customer is promised 17%.
    expect(yearlySavingsPercent(liteTier)).toBe(17)
    expect(yearlySavingsPercent({ monthly: 0, yearly: 0 })).toBe(0)
  })

  it('warns about real usage that will not fit the target plan', () => {
    const impact = planDowngradeImpact({
      fromTier: proTier,
      toTier: liteTier,
      account: {
        signed_submissions: { used: 20, limit: 500 },
        members: { used: 1, included: 10, billed_extra: 0 },
      },
      workspaces: [
        {
          id: 1,
          name: 'Main',
          metrics: {
            active_forms: { used: 7, limit: 50 },
            storage: { used: 400_000_000, limit: 1_000_000_000 },
          },
        },
      ],
    })

    const messages = impact.quotas.map((quota) => quota.message).join(' ')
    expect(messages).toContain('7 טפסים מפורסמים')
    expect(messages).toContain('לייט')
    expect(messages).toContain('400 MB')
    // Signed submissions and seats are inside the Lite allowance, so they are
    // not paraded as losses.
    expect(impact.quotas).toHaveLength(2)
    expect(impact.features).toContain('אנליטיקה מלאה')
    expect(impact.features).toContain('עיצוב CSS מותאם')
    expect(impact.features).not.toContain('יצירת טפסים עם AI')
  })

  // Seats are pooled and billed across the whole account. Reading them from a
  // single workspace understates the count, which is what let a customer see
  // "within your bundle" while being billed for extras.
  it('warns once about account-wide seats, not once per workspace', () => {
    const impact = planDowngradeImpact({
      fromTier: proTier,
      toTier: normalizeTier('basic', FALLBACK_PLAN_MATRIX.tiers.basic),
      account: { members: { used: 6, included: 10, billed_extra: 0 } },
      workspaces: [
        { id: 1, name: 'Alpha', metrics: { members: { used: 3 } } },
        { id: 2, name: 'Beta', metrics: { members: { used: 3 } } },
      ],
    })

    const seatWarnings = impact.quotas.filter((quota) => quota.key === 'account:members')
    expect(seatWarnings).toHaveLength(1)
    // Basic bundles three seats, so all six have to be accounted for.
    expect(seatWarnings[0].message).toContain('6 חברים בחשבון')
    // It is a cost warning, not a loss of access, and it belongs to no workspace.
    expect(seatWarnings[0].message).toContain('חיוב חודשי')
    expect(seatWarnings[0].message).not.toMatch(/"(Alpha|Beta)"/)
  })

  it.each(['free', 'lite'] as const)('does not promise paid extra invitations on %s', (tier) => {
    const impact = planDowngradeImpact({
      fromTier: normalizeTier('pro', FALLBACK_PLAN_MATRIX.tiers.pro),
      toTier: normalizeTier(tier, FALLBACK_PLAN_MATRIX.tiers[tier]),
      account: { members: { used: 6 } },
    })

    const message = impact.quotas.find((quota) => quota.key === 'account:members')?.message
    expect(message).toContain('הזמנת חברים נוספים אינה כלולה')
    expect(message).not.toContain('חיוב חודשי')
  })

  it('names the paid capabilities actually lost on a move to Free', () => {
    const impact = planDowngradeImpact({
      fromTier: normalizeTier('basic', FALLBACK_PLAN_MATRIX.tiers.basic),
      toTier: normalizeTier('free', FALLBACK_PLAN_MATRIX.tiers.free),
    })

    expect(impact.features).toEqual(expect.arrayContaining([
      'מיון קבצים לתיקיות Drive לפי תשובות',
      'קבוצות שדות חוזרות',
      'שליחה מרוכזת לאנשי קשר',
    ]))
    expect(impact.features).not.toContain('יצירת טפסים עם AI')
  })

  it('names the workspace when more than one is affected', () => {
    const impact = planDowngradeImpact({
      fromTier: proTier,
      toTier: liteTier,
      workspaces: [
        { id: 1, name: 'Alpha', metrics: { active_forms: { used: 9, limit: 50 } } },
        { id: 2, name: 'Beta', metrics: { active_forms: { used: 1, limit: 50 } } },
      ],
    })

    expect(impact.quotas).toHaveLength(1)
    expect(impact.quotas[0].message).toContain('"Alpha": ')
  })

  it('raises the pooled meters once for the account, not once per workspace', () => {
    // Signed documents and AI generations pool across the billing account.
    // Reporting them per workspace would repeat one number under each heading
    // and read as "300 left in each", the misconception pooling exists to fix.
    const impact = planDowngradeImpact({
      fromTier: proTier,
      toTier: liteTier,
      workspaces: [
        { id: 1, name: 'Alpha', metrics: { active_forms: { used: 1, limit: 50 } } },
        { id: 2, name: 'Beta', metrics: { active_forms: { used: 1, limit: 50 } } },
      ],
      account: {
        signed_submissions: { used: 120, limit: 500, window: 'period' },
        ai_generations: { used: 90, limit: 500, window: 'month' },
      },
    })

    const signed = impact.quotas.filter((quota) => quota.message.includes('מסמכים חתומים'))
    const ai = impact.quotas.filter((quota) => quota.message.includes('בקשות AI'))
    expect(signed).toHaveLength(1)
    expect(ai).toHaveLength(1)
    expect(signed[0].message).toContain('120 מסמכים חתומים')
    expect(signed[0].message).toContain('25 בחודש')
    expect(ai[0].message).toContain('90 בקשות AI')
    // No workspace name prefix: the meter does not belong to a workspace.
    expect(signed[0].message).not.toMatch(/"(Alpha|Beta)"/)
  })

  it('pools the annual signature allowance before warning about a downgrade', () => {
    // 25/month on Lite is 300 across an annual period, so 120 used is fine.
    const impact = planDowngradeImpact({
      fromTier: proTier,
      toTier: liteTier,
      workspaces: [],
      account: { signed_submissions: { used: 120, limit: 6000, window: 'period' } },
      interval: 'yearly',
    })

    expect(impact.quotas).toHaveLength(0)
  })

  it('leads an upgrade with the bigger allowances and then the new capabilities', () => {
    // Signatures are the meter the ladder is built on, so they lead.
    expect(planUpgradeGains({ fromTier: liteTier, toTier: proTier }).map(stripIsolates)).toEqual([
      '500 מסמכים חתומים בחודש',
      '50 טפסים מפורסמים',
      '500 בקשות AI בחודש',
      '10 חברים כלולים',
      '1 GB אחסון',
      'קבצים עד 50 MB',
      'אנליטיקה מלאה',
      'עיצוב CSS מותאם',
    ])
  })

  it('pools a year of signatures when the upgrade is billed annually', () => {
    // The monthly number times twelve, and the noun has to follow it.
    expect(planUpgradeGains({ fromTier: liteTier, toTier: proTier, interval: 'yearly' })[0])
      .toBe('6,000 מסמכים חתומים בשנה')
    expect(planHighlights(proTier, 'yearly')[0].value).toBe('6,000')
    expect(planHighlights(proTier, 'monthly')[0].value).toBe('500')
  })

  it('treats an unlimited allowance as a gain and never the other way round', () => {
    const unlimited = { ...proTier, forms: null, storageMb: null }

    expect(planUpgradeGains({ fromTier: liteTier, toTier: unlimited })).toContain('טפסים מפורסמים ללא הגבלה')
    expect(planUpgradeGains({ fromTier: unlimited, toTier: proTier }))
      .not.toContain('50 טפסים מפורסמים')
  })
})

describe('capabilities not offered yet', () => {
  // `fireberry_integration` is a plan feature from Basic up, but Formy for
  // Fireberry is not offered yet: the plan-change dialog must neither name it
  // nor fall back to its raw key.
  const withFireberry = (tier, value) => ({ ...tier, features: { ...tier.features, fireberry_integration: value, unlisted_capability: value } })
  const rawKey = /[a-z]+_[a-z_]+/

  it('leaves an unlabelled feature out of an upgrade and a downgrade, and never shows a raw key', () => {
    const gains = planUpgradeGains({ fromTier: withFireberry(liteTier, false), toTier: withFireberry(proTier, true) })
    const { features } = planDowngradeImpact({ fromTier: withFireberry(proTier, true), toTier: withFireberry(liteTier, false) })

    expect(gains).toContain('אנליטיקה מלאה')
    expect(features).toContain('אנליטיקה מלאה')
    for (const line of [...gains, ...features]) {
      expect(line).not.toMatch(rawKey)
      expect(line).not.toMatch(/fireberry|פיירברי/i)
    }
  })

  it('stays silent when the only difference is an unlabelled feature', () => {
    expect(planUpgradeGains({ fromTier: withFireberry(proTier, false), toTier: withFireberry(proTier, true) })).toEqual([])
    expect(planDowngradeImpact({ fromTier: withFireberry(proTier, true), toTier: withFireberry(proTier, false) }).features).toEqual([])
  })

  it('keeps the live ladder\'s Fireberry feature out of every move between tiers', () => {
    const tiers = Object.keys(FALLBACK_PLAN_MATRIX.tiers).map((key) => normalizeTier(key))
    expect(tiers.some((tier) => tier.features?.fireberry_integration === true)).toBe(true)
    for (const fromTier of tiers) {
      for (const toTier of tiers) {
        const lines = [
          ...planUpgradeGains({ fromTier, toTier }),
          ...planDowngradeImpact({ fromTier, toTier }).features,
        ]
        for (const line of lines) expect(line).not.toMatch(/fireberry|פיירברי/i)
      }
    }
  })
})

describe('formatRenewalDay', () => {
  const now = new Date('2026-10-08T08:00:00Z')

  it('reads the reset day in Israel time, without the current year', () => {
    // 22:30 UTC on 1 November is already 2 November in Jerusalem.
    expect(formatRenewalDay('2026-11-01T22:30:00+00:00', now)).toBe('2 בנובמבר')
    expect(formatRenewalDay('2026-11-01T00:00:00+00:00', now)).toBe('1 בנובמבר')
  })

  it('names the year when the reset falls in another one', () => {
    expect(formatRenewalDay('2027-10-02T09:00:00+00:00', now)).toBe('2 באוקטובר 2027')
  })

  it('returns null without a usable timestamp', () => {
    expect(formatRenewalDay(null, now)).toBeNull()
    expect(formatRenewalDay('soon', now)).toBeNull()
  })
})
