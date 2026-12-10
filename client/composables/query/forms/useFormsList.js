import { useInfiniteQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, toValue, watchEffect } from 'vue'
import { formsApi } from '~/api/forms'
import {
  FORMS_LIST_DEFAULT_COUNTS,
  FORMS_LIST_DEFAULT_STATS,
  FORMS_LIST_DEFAULT_FOLDERS,
  buildFormsListQueryKey,
  normalizeFormsListSearch,
  normalizeFormsListSort,
  normalizeFormsListStatus,
  normalizeFormsListFolder,
  normalizeFormsListTag,
  normalizeFormsListFavorite,
  keepWorkspaceFormsData,
} from './useFormsList.helpers.js'

// Re-export the pure helpers so callers / tests have a single import path.
export {
  FORMS_LIST_DEFAULT_COUNTS,
  FORMS_LIST_DEFAULT_STATS,
  FORMS_LIST_DEFAULT_FOLDERS,
  buildFormsListQueryKey,
  normalizeFormsListSearch,
  normalizeFormsListSort,
  normalizeFormsListStatus,
  normalizeFormsListFolder,
  normalizeFormsListTag,
  normalizeFormsListFavorite,
}

/**
 * Upstream workspace-scoped forms list, extended for Phase 4 to accept
 * reactive `search` + `status` filters and to expose workspace-wide tab
 * `counts` alongside the paginated pages.
 *
 * The query key is `['forms', 'list', workspaceId, { search, status }]` so
 * toggling tabs / typing into the search box produces a fresh infinite query
 * rather than mixing pages from different filters. Cache helpers
 * (`useFormsListCache`) fan out to every active `{search, status}` variant so
 * mutations land in all visible caches.
 *
 * @param {import('vue').Ref<string>|null} workspaceId
 * @param {object} [options]
 * @param {import('vue').Ref<string>|string} [options.search] — reactive title search (trimmed).
 * @param {import('vue').Ref<string>|string} [options.status] — one of `all|public|draft`.
 * @param {boolean} [options.fetchAll] — auto-fetch all pages for callers that need the full list.
 * @param {import('vue').Ref<boolean>|boolean} [options.enabled]
 */
export function useFormsList(workspaceId, options = {}) {
  // Separate API filters and custom options from TanStack Query options
  const { fetchAll, search, status, sort, folder, tag, favorite, ...queryOptions } = options

  const normalizedSearch = computed(() => normalizeFormsListSearch(search))
  const normalizedStatus = computed(() => normalizeFormsListStatus(status))
  const normalizedSort = computed(() => normalizeFormsListSort(sort))
  const normalizedFolder = computed(() => normalizeFormsListFolder(folder))
  const normalizedTag = computed(() => normalizeFormsListTag(tag))
  const normalizedFavorite = computed(() => normalizeFormsListFavorite(favorite))

  const queryKey = computed(() =>
    buildFormsListQueryKey(toValue(workspaceId), normalizedSearch.value, normalizedStatus.value, normalizedSort.value, {
      folder: normalizedFolder.value,
      tag: normalizedTag.value,
      favorite: normalizedFavorite.value,
    })
  )

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ queryKey: requestKey, pageParam = 1, signal }) => {
      // A multi-page refetch can outlive the UI's current workspace or filters.
      const [, , requestWorkspaceId, filters] = requestKey
      const params = { page: pageParam }
      if (filters.search !== '') params.search = filters.search
      if (filters.status !== 'all') params.status = filters.status
      if (filters.sort !== 'recent') params.sort = filters.sort
      if (filters.folder !== undefined) params.folder_id = filters.folder
      if (filters.tag) params.tag = filters.tag
      if (filters.favorite) params.favorite = 1
      // Note: List endpoint returns lightweight form data (no properties).
      // Individual form detail queries will fetch the full form when needed.
      return formsApi.list(requestWorkspaceId, { params, signal })
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.meta) {
        console.warn('`meta` property not found in lastPage response. Cannot determine next page.')
        return undefined
      }
      const { current_page, last_page } = lastPage.meta
      const nextPage = current_page < last_page ? current_page + 1 : undefined
      return nextPage
    },
    // Keep the previously-resolved page visible while a new filter variant
    // (tab / search / sort → new query key) loads, instead of dropping to
    // `undefined`. Without this the list collapses to zero height and the
    // loading skeletons flash on every tab/search/sort change, causing a
    // jarring layout jump. `isPlaceholderData` lets the UI gently dim the
    // stale list until the fresh data arrives. Matches the pattern already
    // used by `useFormSubmissions` / `useBackoffice`.
    // Preserve rows between filters, never between different workspaces.
    placeholderData: (data, previousQuery) => keepWorkspaceFormsData(data, previousQuery?.queryKey, workspaceId),
    ...queryOptions,
  })

  // If fetchAll is true, automatically fetch all pages
  if (fetchAll) {
    watchEffect(() => {
      if (
        query.isSuccess.value &&
        query.hasNextPage.value &&
        !query.isFetchingNextPage.value
      ) {
        query.fetchNextPage()
      }
    })
  }

  // Computed values for easier access
  const forms = computed(() =>
    query.data.value?.pages?.filter(page => page !== null)?.flatMap(page => page.data) || []
  )
  const currentPage = computed(() => {
    const pages = query.data.value?.pages
    if (!pages || pages.length === 0) return 0
    const lastPage = pages[pages.length - 1]
    return lastPage?.meta?.current_page || pages.length
  })
  const totalPages = computed(() => query.data.value?.pages?.[0]?.meta?.last_page || 1)
  const isComplete = computed(() => !query.hasNextPage.value)

  // Phase 4 — workspace-wide tab counts flow as a top-level field on every
  // paginated response. Read from the most recent page so we stay fresh
  // after load-more fetches.
  const counts = computed(() => {
    const pages = query.data.value?.pages
    if (!pages || pages.length === 0) return { ...FORMS_LIST_DEFAULT_COUNTS }
    const last = pages[pages.length - 1]
    return last?.counts ?? { ...FORMS_LIST_DEFAULT_COUNTS }
  })

  // Workspace-wide aggregate stats (forms / submissions / views) for the
  // dashboard summary strip. Same freshness model as `counts` — read from the
  // most recent page so load-more / refetch keep the totals current.
  const stats = computed(() => {
    const pages = query.data.value?.pages
    if (!pages || pages.length === 0) return { ...FORMS_LIST_DEFAULT_STATS }
    const last = pages[pages.length - 1]
    return last?.stats ?? { ...FORMS_LIST_DEFAULT_STATS }
  })

  // Dashboard-redesign — organiser folders (with live form counts) flow on the
  // same paginated payload. Read from the most recent page so folder counts
  // stay fresh after load-more / refetch.
  const folders = computed(() => {
    const pages = query.data.value?.pages
    if (!pages || pages.length === 0) return [...FORMS_LIST_DEFAULT_FOLDERS]
    const last = pages[pages.length - 1]
    return Array.isArray(last?.folders) ? last.folders : [...FORMS_LIST_DEFAULT_FOLDERS]
  })

  const tags = computed(() => query.data.value?.pages?.at(-1)?.tags ?? [])
  const total = computed(() => query.data.value?.pages?.at(-1)?.meta?.total ?? 0)

  return {
    ...query,
    forms,
    counts,
    stats,
    folders,
    tags,
    total,
    currentPage,
    totalPages,
    isComplete,
    isFetched: query.isFetched,
    isPlaceholderData: query.isPlaceholderData,
    queryKey,
  }
}

/**
 * Cache helpers for mutations. Fan out across every active
 * `['forms','list', workspaceId, {…}]` variant so rename/duplicate/delete
 * optimistic updates land in the cache the user is currently looking at
 * regardless of which tab / search term is active.
 */
export function useFormsListCache() {
  const queryClient = useQueryClient()

  const matchingEntries = (workspaceId) =>
    queryClient.getQueriesData({ queryKey: ['forms', 'list', workspaceId] })

  const forEachMatch = (workspaceId, mutate) => {
    // Cancel any in-flight queries across all variants so a late response
    // from `/open/workspaces/{id}/forms?…` can't overwrite the optimistic
    // update when it resolves.
    queryClient.cancelQueries({ queryKey: ['forms', 'list', workspaceId] })

    matchingEntries(workspaceId).forEach(([key, data]) => {
      if (!data) return
      const next = mutate(data, key)
      if (next !== undefined) {
        queryClient.setQueryData(key, next)
      }
    })
  }

  // Only the server can place a new form correctly in every filtered,
  // pinned-first, paginated variant. Blind prepends also corrupt page boundaries.
  const add = (workspaceId) =>
    queryClient.invalidateQueries({ queryKey: ['forms', 'list', workspaceId] })

  const update = (workspaceId, updatedForm) => {
    forEachMatch(workspaceId, (oldData) => {
      if (!oldData?.pages) return undefined

      const newPages = oldData.pages.map((page) => ({
        ...page,
        data: (page.data ?? []).map((form) =>
          form.id === updatedForm.id ? { ...form, ...updatedForm } : form
        ),
      }))

      return {
        ...oldData,
        pages: newPages,
        pageParams: oldData.pageParams,
      }
    })
  }

  const remove = (workspaceId, formId) => {
    forEachMatch(workspaceId, (oldData) => {
      if (!oldData?.pages) return undefined

      const newPages = oldData.pages.map((page) => ({
        ...page,
        data: (page.data ?? []).filter((form) => form.id !== formId),
      }))

      return {
        ...oldData,
        pages: newPages,
        pageParams: oldData.pageParams,
      }
    })
  }

  // Workspace-agnostic removal: strip the form from every active
  // `['forms', 'list', *]` variant regardless of workspace. Used when a
  // mutation only knows the form id (e.g. deleting straight from the
  // dashboard, where the per-form `['forms', id]` detail cache — and thus
  // the form's `workspace_id` — was never populated).
  const removeEverywhere = (formId) => {
    queryClient.cancelQueries({ queryKey: ['forms', 'list'] })

    queryClient.getQueriesData({ queryKey: ['forms', 'list'] }).forEach(([key, data]) => {
      if (!data?.pages) return

      queryClient.setQueryData(key, {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          data: (page.data ?? []).filter((form) => form.id !== formId),
        })),
        pageParams: data.pageParams,
      })
    })
  }

  // Snapshot / restore across every active variant so `onError` rollbacks
  // can undo an optimistic patch that fanned out across tabs.
  const snapshot = (workspaceId) => matchingEntries(workspaceId)

  const restore = (snap) => {
    if (!Array.isArray(snap)) return
    snap.forEach(([key, data]) => queryClient.setQueryData(key, data))
  }

  const cancelInFlight = (workspaceId) =>
    queryClient.cancelQueries({ queryKey: ['forms', 'list', workspaceId] })

  return { add, update, remove, removeEverywhere, snapshot, restore, cancelInFlight }
}
