import { computed, toValue } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { normalizeIndex, rowFromDocument } from '~/lib/studio/map'

const INSPECTING_POLL_MS = 5000
const FALLBACK_PER_PAGE = 100
const FALLBACK_MAX_PAGES = 20

/**
 * Every document in the library, compactly, for the map. One call to the
 * index view; an API from before it gets the library read page by page (at
 * most 2,000 documents, the studio's ceiling). Kept under the `documents`
 * key, so whatever refreshes the library refreshes the map.
 */
export function useStudioIndex(workspaceId) {
  const wsId = computed(() => toValue(workspaceId) ?? null)

  function readAllPages(signal) {
    return studioApi.documents.list(wsId.value, { page: 1, per_page: FALLBACK_PER_PAGE }, { signal }).then((first) => {
      const last = Math.min(Number(first?.meta?.last_page) || 1, FALLBACK_MAX_PAGES)
      const rest = []
      for (let page = 2; page <= last; page += 1) {
        rest.push(studioApi.documents.list(wsId.value, { page, per_page: FALLBACK_PER_PAGE }, { signal }))
      }
      return Promise.all(rest).then((pages) => {
        const documents = [first, ...pages].flatMap(page => (Array.isArray(page?.data) ? page.data : []))
        return { rows: documents.map((doc, index) => rowFromDocument(doc, index)).filter(row => row.id), checkBits: normalizeIndex({}).checkBits, complete: true }
      })
    })
  }

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'documents', 'index']),
    queryFn: ({ signal }) => studioApi.documents.index(wsId.value, { signal }).then((response) => {
      const index = normalizeIndex(response)
      return index.complete ? index : readAllPages(signal)
    }),
    enabled: computed(() => Boolean(wsId.value)),
    staleTime: 15_000,
    refetchInterval: current => (current?.state?.data?.rows?.some(row => row.status === 'inspecting') ? INSPECTING_POLL_MS : false),
  })

  return {
    query,
    rows: computed(() => query.data.value?.rows ?? []),
    checkBits: computed(() => query.data.value?.checkBits ?? {}),
    loading: computed(() => query.isLoading.value && !query.data.value),
    failed: computed(() => query.isError.value && !query.data.value),
  }
}
