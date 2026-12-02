import { computed } from 'vue'
import { isStorageFlagEnabled } from '~/lib/browser/safe-storage'

/**
 * Home performance debug flag.
 *
 * Enabled when:
 * - Query param `?homeDebug=1|true`, or
 * - localStorage key `formy:home-debug=1`
 *
 * Disabled by default, including in dev, because the homepage diagnostics
 * emit enough observers and console traffic to materially distort perceived
 * load/render performance while tuning the landing experience.
 */
export function useHomePerfDebugFlag() {
  const route = useRoute()

  return computed(() => {
    if (!import.meta.client) return false

    const queryFlag = String(route.query.homeDebug || '').toLowerCase()
    const disabledByQuery = queryFlag === '0' || queryFlag === 'false'
    const enabledByQuery = queryFlag === '1' || queryFlag === 'true'
    if (disabledByQuery) return false
    if (enabledByQuery) return true

    return isStorageFlagEnabled('local', 'formy:home-debug')
  })
}
