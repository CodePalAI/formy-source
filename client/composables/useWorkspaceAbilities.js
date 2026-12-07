const TIER_ORDER = {
  free: 0,
  pro: 1,
  business: 2,
  enterprise: 3,
}

export function useWorkspaceAbilities() {
  const { current: workspace } = useCurrentWorkspace()

  const features = computed(() => workspace.value?.features ?? {})
  const limits = computed(() => workspace.value?.limits ?? {})
  const requiredTiers = computed(() => workspace.value?.required_tiers ?? {})
  const currentWorkspaceTier = computed(() => workspace.value?.plan_tier ?? 'free')

  /**
   * `WorkspaceResource` sends `features` as a `{ key: boolean }` map, which is
   * what `PlanPolicy::workspaceFeatures()` builds — including the account
   * flag overrides folded into it. This read used to be `.includes()`, which
   * throws on an object; it survived because `can()` had no callers until the
   * activity log needed one, while `limit()` beside it did.
   *
   * The array branch is kept because the mocks in `test/nuxt` still hand this
   * composable a list, and a gate that throws is worse than one that reads
   * both shapes.
   */
  const can = (feature) => {
    const value = features.value

    if (Array.isArray(value)) {
      return value.includes(feature)
    }

    return value?.[feature] === true
  }
  const cannot = (feature) => !can(feature)
  const limit = (key) => limits.value?.[key] ?? null
  const requiredTier = (feature) => requiredTiers.value?.[feature] ?? null
  const tierMeetsRequirement = (tier, requiredTier) => {
    return (TIER_ORDER[tier] ?? 0) >= (TIER_ORDER[requiredTier] ?? 0)
  }

  return {
    workspace,
    features,
    limits,
    requiredTiers,
    currentWorkspaceTier,
    can,
    cannot,
    limit,
    requiredTier,
    tierMeetsRequirement,
  }
}
