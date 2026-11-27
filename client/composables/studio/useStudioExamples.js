import { computed, toValue } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { DEFAULT_EXAMPLES, normalizeExamples } from '~/lib/studio/examples'

/**
 * The workspace's example questions. Until they arrive the line holds its
 * place (`loading`); an API that does not know them (404) or fails gives the
 * generic four, so the bar is never without a way to start.
 */
export function useStudioExamples(workspaceId) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'examples']),
    queryFn: ({ signal }) => studioApi.examples(wsId.value, { signal }),
    enabled: computed(() => Boolean(wsId.value)),
    staleTime: 10 * 60 * 1000,
    retry: 0,
  })
  const examples = computed(() => {
    if (query.data.value) return normalizeExamples(query.data.value)
    return query.isError.value ? [...DEFAULT_EXAMPLES] : []
  })
  return { examples, loading: computed(() => query.isLoading.value && !query.isError.value) }
}
