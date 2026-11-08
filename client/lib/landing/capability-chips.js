/**
 * Capability chips under the homepage hero.
 *
 * Content lists the capabilities; this resolves them against the live plan
 * matrix (the frontend mirror of `api/config/plans.php`). A chip gated by a
 * plan feature carries the lowest tier that has it, so the strip can say
 * "Lite and up" without hard-coding a tier. A chip whose feature no tier has
 * is dropped, because then the claim would be false. `cloudOnly` chips hide
 * on a closed self-hosted instance.
 */
export function minimumTierFor(tiers, feature) {
  if (!feature) return null
  const index = (tiers || []).findIndex(tier => tier?.features?.[feature] === true)
  if (index === -1) return undefined
  return index === 0 ? null : tiers[index].key
}

export function resolveCapabilityChips(chips, { tiers = [], selfHosted = false } = {}) {
  return (chips || []).flatMap((chip) => {
    if (selfHosted && chip.cloudOnly) return []
    const minTier = minimumTierFor(tiers, chip.feature)
    if (minTier === undefined) return []
    return [{ ...chip, minTier }]
  })
}
