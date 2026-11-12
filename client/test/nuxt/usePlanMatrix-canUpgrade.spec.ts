// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { usePlanMatrix } from '../../composables/usePlanMatrix'

// In the Nuxt test env no `plans` feature flag is loaded, so `usePlanMatrix`
// falls back to the bundled matrix whose tier_order is
// free < lite < basic < pro < enterprise. That's enough to lock in the
// tier-aware gating that replaced the binary `is_pro` upgrade gate.
describe('usePlanMatrix tier-aware upgrade gating', () => {
  it('treats every tier below the top self-serve tier as upgradeable (not just free)', () => {
    const { canUpgrade } = usePlanMatrix()

    // Regression guard: the dashboard/sidebar CTAs used to gate on the binary
    // `is_pro` flag, which hid the upgrade path from paying Lite/Basic users.
    expect(canUpgrade('free')).toBe(true)
    expect(canUpgrade('lite')).toBe(true)
    expect(canUpgrade('basic')).toBe(true)
  })

  it('hides the upgrade CTA on the top self-serve tier and the contact-sales tier', () => {
    const { canUpgrade } = usePlanMatrix()

    expect(canUpgrade('pro')).toBe(false)
    expect(canUpgrade('enterprise')).toBe(false)
  })

  it('defaults unknown / missing tiers to upgradeable', () => {
    const { canUpgrade } = usePlanMatrix()

    expect(canUpgrade(undefined)).toBe(true)
    expect(canUpgrade(null)).toBe(true)
    expect(canUpgrade('mystery-tier')).toBe(true)
  })

  it('points at the next rung up, so an upsell asks for one decision', () => {
    const { nextTier } = usePlanMatrix()

    // The in-app nudge sells the adjacent plan rather than the top of the
    // ladder: quoting Pro to a Free workspace is a price ~5x away.
    expect(nextTier('free')).toBe('lite')
    expect(nextTier('lite')).toBe('basic')
    expect(nextTier('basic')).toBe('pro')
    expect(nextTier('pro')).toBe('enterprise')
  })

  it('returns no next tier at the top of the ladder', () => {
    const { nextTier } = usePlanMatrix()

    // This null is what hides the upsell entirely — there is nothing to sell.
    expect(nextTier('enterprise')).toBeNull()
  })

  it('treats unknown / missing tiers as the bottom of the ladder', () => {
    const { nextTier } = usePlanMatrix()

    // A stale or unrecognized flag should under-sell, never show nothing.
    expect(nextTier(undefined)).toBe('lite')
    expect(nextTier(null)).toBe('lite')
    expect(nextTier('mystery-tier')).toBe('lite')
  })

  it('ranks tiers along the ascending ladder', () => {
    const { tierRank } = usePlanMatrix()

    expect(tierRank('free')).toBeLessThan(tierRank('lite'))
    expect(tierRank('lite')).toBeLessThan(tierRank('basic'))
    expect(tierRank('basic')).toBeLessThan(tierRank('pro'))
    expect(tierRank('pro')).toBeLessThan(tierRank('enterprise'))
  })

  it('finds the first tier that accommodates actual quota usage', () => {
    const { minimumTierForLimit } = usePlanMatrix()

    // Forms are unlimited on every tier including Free, so no amount of them
    // is a reason to upgrade — the cheapest plan always accommodates them.
    expect(minimumTierForLimit('forms', 4)).toBe('free')
    expect(minimumTierForLimit('forms', 6)).toBe('free')
    expect(minimumTierForLimit('forms', 500)).toBe('free')

    // The meter is signatures, so that is where the ladder still bites.
    expect(minimumTierForLimit('signed_submissions_limit', 5)).toBe('free')
    expect(minimumTierForLimit('signed_submissions_limit', 25)).toBe('lite')
    expect(minimumTierForLimit('signed_submissions_limit', 150)).toBe('basic')
    expect(minimumTierForLimit('signed_submissions_limit', 501)).toBe('enterprise')

    expect(minimumTierForLimit('workspace_storage_bytes', 60_000_000)).toBe('lite')
    expect(minimumTierForLimit('included_seats', 3)).toBe('basic')
    expect(minimumTierForLimit('included_seats', 4)).toBe('pro')
  })

  it('compares annual signed-document pools without multiplying calendar-month or storage limits', () => {
    const { minimumTierForLimit } = usePlanMatrix()
    const annual = { interval: 'yearly' }

    expect(minimumTierForLimit('signed_submissions_limit', 5, annual)).toBe('free')
    expect(minimumTierForLimit('signed_submissions_limit', 6, annual)).toBe('lite')
    expect(minimumTierForLimit('signed_submissions_limit', 301, annual)).toBe('basic')
    expect(minimumTierForLimit('signed_submissions_limit', 1801, annual)).toBe('pro')
    expect(minimumTierForLimit('signed_submissions_limit', 6001, annual)).toBe('enterprise')
    expect(minimumTierForLimit('workspace_storage_bytes', 6_000_000_000, annual)).toBe('pro')
  })

  it('returns no purchasable remedy when every tier has the same ceiling', () => {
    const { minimumTierForLimit } = usePlanMatrix()

    expect(minimumTierForLimit('ai_prompt_chars', 20_001)).toBeNull()
    expect(minimumTierForLimit('unknown_limit', 1)).toBeNull()
    expect(minimumTierForLimit('signed_submissions_limit', Number.NaN)).toBeNull()
  })

  it('can require a higher tier rather than suggesting the current plan again', () => {
    const { minimumTierForLimit } = usePlanMatrix()

    expect(minimumTierForLimit('signed_submissions_limit', 26, { currentTier: 'basic' })).toBe('pro')
  })
})
