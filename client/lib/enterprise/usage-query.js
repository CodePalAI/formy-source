import { useQueryClient } from '@tanstack/vue-query'

/**
 * The query keys of the enterprise usage a covered workspace's members see,
 * apart from the queries themselves so a refusal handler can refresh the
 * meters without importing the API client.
 */
export const ENTERPRISE_USAGE_ROOT = ['enterprise', 'usage']

export function enterpriseUsageKey(...parts) {
  return [...ENTERPRISE_USAGE_ROOT, ...parts]
}

/**
 * Re-read every enterprise meter after something spent from the pool or was
 * refused by it. Safe to call outside a component: with no app to reach it
 * does nothing, and the next read refreshes them.
 */
export function invalidateEnterpriseUsage() {
  if (!import.meta.client) return
  try {
    const queryClient = useNuxtApp().vueApp.runWithContext(() => useQueryClient())
    queryClient?.invalidateQueries({ queryKey: ENTERPRISE_USAGE_ROOT })
  } catch {
    // No app context, such as a torn-down page.
  }
}
