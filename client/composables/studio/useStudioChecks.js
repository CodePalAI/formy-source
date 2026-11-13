import { computed, ref, toValue } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { normalizeChecks } from '~/lib/studio/normalize'

const COMPUTING_POLL_MS = 3000

function isNotFound(cause) {
  return Number(cause?.status ?? cause?.statusCode) === 404
}

/**
 * The library's checks ("בדיקות"): saved questions with their counts. On an
 * API without checks (404) `unavailable` is true and the page keeps the fixed
 * health figures instead.
 */
export function useStudioChecks(workspaceId) {
  const queryClient = useQueryClient()
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const key = computed(() => ['studio', wsId.value, 'checks'])

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => studioApi.checks.list(wsId.value, { signal }),
    enabled: computed(() => Boolean(wsId.value)),
    staleTime: 15_000,
    retry: (count, cause) => count < 1 && !isNotFound(cause),
    refetchInterval: current => (current?.state?.data?.status === 'computing' ? COMPUTING_POLL_MS : false),
  })

  const data = computed(() => (query.data.value ? normalizeChecks(query.data.value) : null))
  const busy = ref(null)

  function refresh() {
    queryClient.invalidateQueries({ queryKey: key.value })
  }

  /** Pins a question from the chat (`{ message_id }`) or a defined check. */
  function add(body) {
    busy.value = 'add'
    return studioApi.checks.create(wsId.value, body)
      .then((response) => {
        refresh()
        return response
      })
      .finally(() => {
        busy.value = null
      })
  }

  function remove(checkId) {
    busy.value = checkId
    return studioApi.checks.remove(wsId.value, checkId)
      .then((response) => {
        refresh()
        // A filter on the removed check would now show the whole library.
        queryClient.invalidateQueries({ queryKey: ['studio', wsId.value, 'documents'] })
        return response
      })
      .finally(() => {
        busy.value = null
      })
  }

  return {
    query,
    checks: computed(() => data.value?.checks ?? []),
    computing: computed(() => data.value?.status === 'computing'),
    unavailable: computed(() => isNotFound(query.error.value)),
    busy,
    add,
    remove,
    refresh,
  }
}
