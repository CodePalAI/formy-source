import { computed, toValue } from 'vue'
import { useInfiniteQuery } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'

/**
 * Dashboard redesign — workspace recent-activity feed.
 *
 * Infinite list of the latest completed submissions across every form in the
 * workspace (metadata only — which form, when). Powers the insights side panel
 * on `/home`.
 *
 * @param {import('vue').Ref<number|string|null>|number|string|null} workspaceId
 */
export function useWorkspaceActivity(workspaceId, options = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)

  const query = useInfiniteQuery({
    queryKey: computed(() => ['workspace-activity', wsId.value]),
    queryFn: ({ pageParam = 1 }) => formsApi.activity(wsId.value, { params: { page: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      const meta = lastPage?.meta
      if (!meta) return undefined
      return meta.current_page < meta.last_page ? meta.current_page + 1 : undefined
    },
    enabled: computed(() => !!wsId.value && import.meta.client),
    staleTime: 15_000,
    ...options,
  })

  const items = computed(
    () => query.data.value?.pages?.filter((p) => p !== null)?.flatMap((p) => p.data) ?? []
  )

  return { ...query, items }
}
