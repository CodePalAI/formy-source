import { computed, toValue } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { readRunItemsWhole, useStudioRun } from '~/composables/studio/useStudioRun'
import { lensSummary } from '~/lib/studio/run'

/**
 * A past request over the library: every document it reached, coloured by
 * the grade it got (an undone request too), and how many of each. Read once
 * the lens opens; a finished request does not change, so it is kept a while.
 */
export function useStudioRunLens(workspaceId, runId) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(runId) ?? null)
  const { run, query: runQuery, notFound } = useStudioRun(wsId, id)

  const itemsQuery = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'run', id.value, 'items', 'lens']),
    queryFn: () => readRunItemsWhole(wsId.value, id.value, {}),
    enabled: computed(() => Boolean(wsId.value && id.value)),
    staleTime: 60_000,
    retry: (count, cause) => count < 1 && ![403, 404].includes(Number(cause?.status ?? cause?.statusCode)),
  })

  const summary = computed(() => (itemsQuery.data.value ? lensSummary(itemsQuery.data.value) : null))

  // A request that is not there (or not this workspace's) will not come back on a retry.
  const missing = computed(() => notFound.value || [403, 404].includes(Number(itemsQuery.error.value?.status ?? itemsQuery.error.value?.statusCode)))

  // Its forms were read and none is left, while the request counted some: they left the library since.
  const gone = computed(() => Boolean(summary.value) && summary.value.grades.size === 0 && (Number(run.value?.counts?.total) || 0) > 0)

  return {
    run,
    gone,
    grades: computed(() => (gone.value ? null : (summary.value?.grades ?? null))),
    counts: computed(() => (gone.value ? null : (summary.value?.counts ?? null))),
    loading: computed(() => !missing.value && (itemsQuery.isLoading.value || (runQuery.isLoading.value && !run.value))),
    failed: computed(() => itemsQuery.isError.value || missing.value),
    notFound: missing,
    retry: () => {
      runQuery.refetch()
      itemsQuery.refetch()
    },
  }
}
