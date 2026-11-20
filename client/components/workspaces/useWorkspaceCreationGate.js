import { computed } from 'vue'

/**
 * Nuxt auto-imports supply the composables below. Importing them by path here
 * would bypass the app's own resolution — and with it every `mockNuxtImport`
 * that stubs the account, workspace, and plan sources this gate reads.
 */
export function useWorkspaceCreationGate() {
  const { data: user } = useAuth().user()
  const { data: workspaces } = useWorkspaces().list()
  const { current: workspace } = useCurrentWorkspace()
  const { isLocalActorMode } = useCurrentActor()
  const { enabled: dashboardFullModeEnabled } = useDashboardFullMode()
  const { tiersByKey, minimumTierForLimit } = usePlanMatrix()

  const accountTier = computed(() => user.value?.plan_tier || workspace.value?.plan_tier || 'free')
  const workspaceCount = computed(() => workspaces.value?.length || 0)
  const workspaceLimit = computed(() => {
    // Creation is charged to the signed-in account, not another admin whose
    // subscription may supply the selected workspace's entitlements.
    if (user.value?.plan_tier) {
      const accountPlan = tiersByKey.value[accountTier.value]
      return accountPlan ? accountPlan.workspaces : 1
    }
    const limits = workspace.value?.limits
    return limits && Object.prototype.hasOwnProperty.call(limits, 'workspaces')
      ? limits.workspaces
      : 1
  })
  const canCreateWorkspace = computed(() => (
    isLocalActorMode?.value
    || !dashboardFullModeEnabled.value
    || useFeatureFlag('billing.enabled', true) === false
    || workspaceLimit.value === null
    || workspaceCount.value < Number(workspaceLimit.value)
  ))
  const minimumCreationPlan = computed(() => minimumTierForLimit(
    'workspaces', workspaceCount.value + 1, { currentTier: accountTier.value },
  ))

  const requestWorkspaceUpgrade = () => openPlanLimitUpgrade({
    type: 'plan_limit',
    code: 'workspaces',
    feature: 'workspaces',
    limit: Number(workspaceLimit.value),
    current: workspaceCount.value,
    target_plan: minimumCreationPlan.value,
  })

  return { canCreateWorkspace, minimumCreationPlan, requestWorkspaceUpgrade }
}
