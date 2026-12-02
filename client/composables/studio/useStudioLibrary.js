import { computed, toValue } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { normalizeDocument, normalizePage } from '~/lib/studio/normalize'

export const STUDIO_PAGE_SIZE = 50

/** While anything is still being read, the list refreshes itself this often. */
const INSPECTING_POLL_MS = 4000

/**
 * The document library: one server-side page plus the whole library's health.
 *
 * Filters are part of the query key rather than applied in the browser: a
 * ministry archive is six hundred documents today and several thousand after
 * the Arabic and legacy sets arrive, and "select all 412 matching" has to mean
 * the 412 the server counted.
 *
 * @param {import('vue').MaybeRefOrGetter<number|string|null>} workspaceId
 * @param {Record<string, import('vue').MaybeRefOrGetter<any>>} filters
 */
export function useStudioLibrary(workspaceId, filters = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)

  const params = computed(() => ({
    search: toValue(filters.search) || undefined,
    format: toValue(filters.format) || undefined,
    language: toValue(filters.language) || undefined,
    health: toValue(filters.health) || undefined,
    check: toValue(filters.check) || undefined,
    folder: toValue(filters.folder) || undefined,
    sort: toValue(filters.sort) || undefined,
    page: toValue(filters.page) || 1,
    per_page: STUDIO_PAGE_SIZE,
  }))

  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'documents', params.value]),
    queryFn: ({ signal }) => studioApi.documents.list(wsId.value, params.value, { signal }),
    enabled: computed(() => Boolean(wsId.value)),
    staleTime: 15_000,
    // Paging and filtering keep the previous rows on screen until the next
    // ones land, instead of blanking the table to skeletons on every click.
    placeholderData: previous => previous,
    refetchInterval: (current) => {
      const data = current?.state?.data
      const inspecting = Number(data?.stats?.inspecting) > 0
        || (Array.isArray(data?.data) && data.data.some(doc => doc?.status === 'inspecting'))
      return inspecting ? INSPECTING_POLL_MS : false
    },
  })

  const pageData = computed(() => normalizePage(query.data.value))
  const documents = computed(() => pageData.value.items.map(normalizeDocument).filter(Boolean))
  const stats = computed(() => query.data.value?.stats ?? null)
  const folders = computed(() => (Array.isArray(query.data.value?.folders) ? query.data.value.folders : []))

  return {
    query,
    params,
    documents,
    stats,
    folders,
    total: computed(() => pageData.value.total),
    lastPage: computed(() => pageData.value.lastPage),
    perPage: computed(() => pageData.value.perPage || STUDIO_PAGE_SIZE),
  }
}

/** Everything under the studio for one workspace, after something changed it. */
export function useStudioInvalidate() {
  const queryClient = useQueryClient()
  return (workspaceId, ...scope) => queryClient.invalidateQueries({ queryKey: ['studio', workspaceId, ...scope] })
}
