import { computed } from 'vue'
import { isDashboardFullModeEnabled } from '~/lib/mvp-guards.js'

/**
 * Phase 5 seam: orthogonal to `mvpMode`. Read this flag from every
 * dashboard-scoped UI gate (sidebar entries, workspace actions, settings
 * modal tabs, trash link) so full-product enablement can be staged without
 * flipping `mvpMode` globally (which also affects routing/admin visibility).
 */
export const useDashboardFullMode = () => {
  const config = useRuntimeConfig()
  const enabled = computed(() => isDashboardFullModeEnabled(config?.public?.dashboardFullMode))
  return { enabled }
}
