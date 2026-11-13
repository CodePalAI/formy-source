import { useInfiniteQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, toValue, watch } from 'vue'
import { formsApi } from '~/api/forms'

/**
 * Phase 4 dashboard list hook.
 *
 * Lives alongside the upstream `useFormsList` rather than replacing it so the
 * non-MVP `/forms/*` pages keep working with the workspace-scoped endpoint.
 *
 * The query key includes `search` and `status` so toggling tabs/typing
 * produces a fresh infinite query rather than mixing pages from different
 * filters.
 */
export function useDashboardFormsListKey(search, status) {
  return computed(() => ['forms', 'dashboard', toValue(search) ?? '', toValue(status) ?? 'all'])
}

export function useDashboardForms({ search, status, enabled } = {}) {
  const queryClient = useQueryClient()
  const queryKey = useDashboardFormsListKey(search, status)

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam = 1 }) => {
      return formsApi.dashboard.list({
        params: {
          page: pageParam,
          search: toValue(search) || undefined,
          status: toValue(status) || 'all',
        },
      })
    },
    // Dashboard counts should reflect recent publishes/submissions quickly,
    // so this query intentionally opts out of the global 5m stale window.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: 'always',
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.meta) return undefined
      const { current_page, last_page } = lastPage.meta
      return current_page < last_page ? current_page + 1 : undefined
    },
    enabled: computed(() => (enabled ? toValue(enabled) : true)),
  })

  // Cancel in-flight queries when the user changes filters mid-fetch so a late
  // response can't repaint a stale list on top of the new one.
  watch(queryKey, () => {
    queryClient.cancelQueries({ queryKey: queryKey.value, exact: true })
  })

  const forms = computed(() =>
    query.data.value?.pages?.filter(p => p !== null)?.flatMap(p => p.data) ?? []
  )

  // Counts come from the most recent page response; the BE returns them as a
  // top-level `counts` object on every page (workspace-wide, unfiltered).
  const counts = computed(() => {
    const pages = query.data.value?.pages
    if (!pages || pages.length === 0) return { all: 0, public: 0, draft: 0 }
    const last = pages[pages.length - 1]
    return last?.counts ?? { all: 0, public: 0, draft: 0 }
  })

  return {
    ...query,
    forms,
    counts,
    queryKey,
  }
}

/**
 * Cache mutation helpers used by `useForms().togglePublish` /
 * `useForms().rename` so optimistic updates land in every active dashboard
 * query (the user might have a search active when they click).
 */
export function useDashboardFormsCache() {
  const queryClient = useQueryClient()

  const eachDashboardCache = (fn) => {
    const matches = queryClient.getQueriesData({ queryKey: ['forms', 'dashboard'] })
    matches.forEach(([key, data]) => {
      if (!data) return
      const next = fn(data, key)
      if (next !== undefined) {
        queryClient.setQueryData(key, next)
      }
    })
  }

  const updateForm = (formPatch) => {
    eachDashboardCache((data) => {
      if (!data?.pages) return undefined
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          data: (page.data ?? []).map((form) =>
            form.id === formPatch.id ? { ...form, ...formPatch } : form
          ),
        })),
      }
    })
  }

  const cancelInFlight = async () => {
    await queryClient.cancelQueries({ queryKey: ['forms', 'dashboard'] })
  }

  const snapshot = () => queryClient.getQueriesData({ queryKey: ['forms', 'dashboard'] })

  const restore = (snap) => {
    snap.forEach(([key, data]) => queryClient.setQueryData(key, data))
  }

  return { updateForm, cancelInFlight, snapshot, restore }
}
