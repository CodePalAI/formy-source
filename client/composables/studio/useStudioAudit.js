import { computed, toValue } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { AUDIT_GROUPS } from '~/lib/studio/audit'
import { normalizePage } from '~/lib/studio/normalize'

/**
 * The studio's audit trail, a page at a time, for the workspace's admins.
 * `filters` is `{ group, actor_id, from, to, page }`; anything empty is left
 * out of the request. A 403 (not an admin, or no activity log in the
 * contract) and a 422 (a range that ends before it starts) are answers, not
 * failures to retry.
 */
export function useStudioAudit(workspaceId, filters, { enabled = true } = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const params = computed(() => ({ ...toValue(filters) }))

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'audit', params.value]),
    queryFn: ({ signal }) => studioApi.audit.list(wsId.value, params.value, { signal }),
    enabled: computed(() => Boolean(wsId.value) && Boolean(toValue(enabled))),
    placeholderData: previous => previous,
    staleTime: 15_000,
    retry: (count, cause) => count < 2 && ![403, 422].includes(Number(cause?.status ?? cause?.statusCode)),
  })

  const pageData = computed(() => normalizePage(query.data.value))

  return {
    query,
    rows: computed(() => pageData.value.items),
    total: computed(() => pageData.value.total),
    lastPage: computed(() => pageData.value.lastPage),
    perPage: computed(() => pageData.value.perPage),
    groups: computed(() => {
      const groups = query.data.value?.groups
      return Array.isArray(groups) && groups.length ? groups : AUDIT_GROUPS
    }),
    actors: computed(() => (Array.isArray(query.data.value?.actors) ? query.data.value.actors : [])),
  }
}
