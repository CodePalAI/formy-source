import { computed, toValue } from 'vue'
import { keepPreviousData, useQuery } from '@tanstack/vue-query'
import { workspaceApi } from '~/api/workspace'
import { enterpriseUsageKey } from '~/lib/enterprise/usage-query.js'

export { enterpriseUsageKey, invalidateEnterpriseUsage } from '~/lib/enterprise/usage-query.js'

/**
 * The enterprise contract that covers a workspace, as its members see it: the
 * organisation's pooled AI and SMS/WhatsApp meters, its phase and dates, and
 * how requests are weighted.
 *
 * Asked only for a workspace whose payload carries an `enterprise` block, so
 * no other customer makes the request at all. Kept briefly and re-read on
 * focus: the pool moves with every colleague's request, and a meter that is an
 * hour old is the wrong figure to decide on.
 */
const STALE_TIME = 60 * 1000

export function useEnterpriseUsage(workspace, options = {}) {
  const workspaceId = computed(() => toValue(workspace)?.id ?? null)
  const covered = computed(() => Boolean(toValue(workspace)?.enterprise))

  return useQuery({
    queryKey: computed(() => enterpriseUsageKey(workspaceId.value)),
    queryFn: ({ signal }) => workspaceApi.enterprise.usage(workspaceId.value, { signal }),
    select: (response) => response?.enterprise ?? null,
    enabled: computed(() => import.meta.client && covered.value && Boolean(workspaceId.value)
      && (toValue(options.enabled) ?? true)),
    staleTime: STALE_TIME,
    refetchOnWindowFocus: true,
    retry: 1,
  })
}

/** Charged units grouped by one dimension, for a customer or workspace admin. */
export function useEnterpriseUsageBreakdown(workspaceId, metric, by, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseUsageKey(toValue(workspaceId), 'breakdown', toValue(metric), toValue(by))),
    queryFn: ({ signal }) => workspaceApi.enterprise.breakdown(
      toValue(workspaceId),
      { metric: toValue(metric), by: toValue(by) },
      { signal },
    ),
    select: (response) => response?.data ?? [],
    enabled: computed(() => import.meta.client && Boolean(toValue(workspaceId)) && (toValue(options.enabled) ?? true)),
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME,
    retry: 1,
  })
}

/** The organisation's ready quarterly reports, newest first, for its admins. */
export function useEnterpriseReports(workspaceId, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseUsageKey(toValue(workspaceId), 'reports')),
    queryFn: ({ signal }) => workspaceApi.enterprise.reports(toValue(workspaceId), { signal }),
    select: (response) => response?.data ?? [],
    enabled: computed(() => import.meta.client && Boolean(toValue(workspaceId)) && (toValue(options.enabled) ?? true)),
    staleTime: STALE_TIME,
    retry: 1,
  })
}
