import { computed } from 'vue'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/vue-query'
import { reviewApi } from '~/api/review'
import { isProcessing } from '~/lib/review/format'

/**
 * The queue: one page of reviews, polled every second and a half while any
 * row is still being checked so its live facts arrive as the job writes them,
 * and left alone once everything has an answer.
 */
export function useReviewQueue(workspaceId, filters) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: computed(() => ['review', workspaceId.value, 'documents', { ...filters.value }]),
    queryFn: ({ signal }) => reviewApi.documents.list(workspaceId.value, filters.value, { signal }),
    enabled: computed(() => Boolean(workspaceId.value) && import.meta.client),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => ((q.state.data?.data || []).some(isProcessing) ? 1500 : false),
    refetchIntervalInBackground: false,
  })

  const documents = computed(() => query.data.value?.data ?? [])
  const counts = computed(() => query.data.value?.counts ?? { all: 0, processing: 0, blocked: 0, review: 0, ready: 0, failed: 0 })
  const meta = computed(() => query.data.value?.meta ?? { current_page: 1, last_page: 1, total: 0 })

  function invalidate() {
    return queryClient.invalidateQueries({ queryKey: ['review', workspaceId.value, 'documents'] })
  }

  return { query, documents, counts, meta, invalidate }
}
