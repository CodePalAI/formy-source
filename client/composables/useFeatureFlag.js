// Main composable - returns raw value (not computed)
//
// Formy parity hardening: a sibling `useFeatureFlagRef` is exported below for
// call sites that need reactivity (TanStack Query `enabled`, page-level gating
// across `invalidateFlags()`, etc.). The plain `useFeatureFlag` keeps its
// original snapshot semantics so existing call sites that use it inside
// `if`/`v-if` boolean contexts (refs aren't truthy-unwrapped in JS scope)
// continue to work without behavior changes.
import { computed, unref } from 'vue'

export function useFeatureFlag(flagName, defaultValue = null) {
  const featureFlags = useState('featureFlags', () => ({}))
  return getFlagFromObject(unref(featureFlags), flagName, defaultValue)
}

/**
 * Reactive variant of `useFeatureFlag`. Returns a `ComputedRef` whose value
 * tracks the underlying `featureFlags` state, so consumers that pass it into
 * TanStack Query's `enabled`, watchers, or `:disabled` bindings react to
 * `invalidateFlags()` refreshes without remount.
 *
 * @template T
 * @param {string} flagName
 * @param {T} [defaultValue=null]
 * @returns {import('vue').ComputedRef<T>}
 */
export function useFeatureFlagRef(flagName, defaultValue = null) {
  const featureFlags = useState('featureFlags', () => ({}))
  return computed(() => getFlagFromObject(unref(featureFlags), flagName, defaultValue))
}

// Extended composable for flag management
export function useFeatureFlags() {
  const nuxtApp = useNuxtApp()
  
  return {
    // Get all flags 
    flags: () => {
      return {
        data: useState('featureFlags', () => ({})),
        suspense: () => Promise.resolve() // No-op since loaded via SSR
      }
    },
    
    // Get individual flag (for backward compatibility)
    getFlag: (flagName, defaultValue = null) => {
      return useFeatureFlag(flagName, defaultValue)
    },
    
    // Invalidate/refresh flags from API (client-only)
    async invalidateFlags() {
      if (import.meta.server) {
        console.warn('Cannot invalidate feature flags on server-side')
        return
      }
      
      return await nuxtApp.$refreshFeatureFlags()
    }
  }
}

// Helper to extract flag value from nested object
function getFlagFromObject(flags, flagName, defaultValue) {
  if (!flags || typeof flags !== 'object') return defaultValue
  
  return flagName.split('.').reduce((acc, part) => {
    if (acc === undefined || acc === null) return defaultValue
    return acc && acc[part] !== undefined ? acc[part] : defaultValue
  }, flags)
}
