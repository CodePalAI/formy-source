import { computed } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { reviewApi } from '~/api/review'
import { isProcessing } from '~/lib/review/format'

/**
 * One review, polled every second while its check runs (progress, page
 * thumbnails, leads arrive as the job writes them) and then held. The PDF
 * link inside expires after a few minutes; `refreshLink` asks for a fresh one.
 */
export function useReviewDocument(workspaceId, documentId) {
  const queryClient = useQueryClient()
  const key = computed(() => ['review', workspaceId.value, 'document', documentId.value])

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => reviewApi.documents.get(workspaceId.value, documentId.value, { signal }).then((body) => body.document),
    enabled: computed(() => Boolean(workspaceId.value && documentId.value) && import.meta.client),
    refetchInterval: (q) => (isProcessing(q.state.data) ? 1000 : false),
    retry: (count, error) => ![403, 404].includes(Number(error?.status ?? error?.statusCode)) && count < 2,
  })

  const document = computed(() => query.data.value ?? null)
  const notFound = computed(() => [403, 404].includes(Number(query.error.value?.status ?? query.error.value?.statusCode)))

  function replace(next) {
    if (next) queryClient.setQueryData(key.value, (current) => ({ ...(current || {}), ...next }))
  }

  return { query, document, notFound, replace, refresh: () => query.refetch() }
}
