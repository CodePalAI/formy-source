// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { useState } from '#app'
import { usePlanMatrix } from '../../composables/usePlanMatrix'

// A plan rendered from the plan matrix is only sellable when the backend has a
// Paddle price behind it. `purchasable` carries that fact to the client so the
// UI never sends anyone into a checkout that cannot complete.
describe('usePlanMatrix purchasability', () => {
  const setPlansFlag = (plans: unknown) => {
    useState('featureFlags', () => ({})).value = { plans }
  }

  it('reports a family the backend cannot sell as not purchasable', () => {
    setPlansFlag({ purchasable: { lite: false, basic: true, pro: true } })
    const { isPurchasable } = usePlanMatrix()

    expect(isPurchasable('lite')).toBe(false)
    expect(isPurchasable('basic')).toBe(true)
    expect(isPurchasable('pro')).toBe(true)
  })

  it('fails open for unknown families and older cached flags', () => {
    // The checkout endpoint still guards the real thing, so treating an absent
    // flag as "sellable" avoids hiding plans we can actually charge for.
    setPlansFlag({ purchasable: { lite: false } })
    const { isPurchasable } = usePlanMatrix()

    expect(isPurchasable('basic')).toBe(true)

    setPlansFlag({})
    expect(usePlanMatrix().isPurchasable('lite')).toBe(true)
  })
})
