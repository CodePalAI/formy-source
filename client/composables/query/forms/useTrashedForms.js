import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/vue-query'
import { computed, toValue } from 'vue'
import { formsApi } from '~/api/forms'
import {
  handlePlanLimitError,
  handlePlanLimitWarning,
} from '~/composables/usePlanLimitUpgrade.js'
import { handleEmailVerificationWarning } from '~/composables/useEmailVerificationRequired.js'
import { applySignedAllowanceToCache } from '~/lib/billing/signed-allowance.js'
import {
  TRASHED_FORMS_QUERY_ROOT,
  buildTrashedFormsParams,
  buildTrashedFormsQueryKey,
  TRASHED_FORMS_SORTS,
} from './useTrashedForms.helpers.js'

export {
  TRASHED_FORMS_QUERY_ROOT,
  buildTrashedFormsParams,
  buildTrashedFormsQueryKey,
  TRASHED_FORMS_SORTS,
}

/**
 * Phase 5d — trashed forms list composable.
 *
 * Mirrors `useFormsList`'s infinite-query shape so `pages/trash.vue` can
 * reuse the grid + skeleton + load-more patterns established by the Phase 4
 * dashboard. Cache helpers (`useTrashedFormsCache`) expose optimistic add /
 * remove used by the restore + force-delete mutations below.
 *
 * `options.search` / `options.sort` are reactive (ref/getter) and fold into
 * the query key so changing them refetches against the new filter without
 * leaking results across filter states.
 */
export function useTrashedForms(workspaceId, options = {}) {
  const search = computed(() => toValue(options.search) ?? '')
  const sort = computed(() => toValue(options.sort) ?? 'recent')

  const queryKey = computed(() =>
    buildTrashedFormsQueryKey(workspaceId, { search: search.value, sort: sort.value }),
  )

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam = 1 }) => {
      const params = buildTrashedFormsParams({
        page: pageParam,
        search: search.value,
        sort: sort.value,
      })
      return formsApi.trashed(toValue(workspaceId), { params })
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.meta) return undefined
      const { current_page: current, last_page: last } = lastPage.meta
      return current && last && current < last ? current + 1 : undefined
    },
    enabled: computed(() => {
      if (options.enabled !== undefined) return Boolean(toValue(options.enabled))
      return Boolean(toValue(workspaceId))
    }),
    staleTime: 1000 * 30,
  })

  const forms = computed(() => {
    const pages = query.data.value?.pages ?? []
    return pages.flatMap((page) => page?.data ?? [])
  })

  return {
    ...query,
    forms,
    queryKey,
  }
}

/**
 * Cache utilities for cross-query mutations (restore / force-delete need to
 * touch both the trash cache and the main forms-list / dashboard caches).
 */
export function useTrashedFormsCache() {
  const queryClient = useQueryClient()

  const invalidateAll = () =>
    queryClient.invalidateQueries({ queryKey: TRASHED_FORMS_QUERY_ROOT })

  const removeFormFromCache = (slug) => {
    queryClient.setQueriesData(
      { queryKey: TRASHED_FORMS_QUERY_ROOT },
      (current) => {
        if (!current?.pages) return current
        return {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            data: (page?.data ?? []).filter((form) => form?.slug !== slug),
          })),
        }
      },
    )
  }

  const removeFormsFromCache = (slugs) => {
    const slugSet = new Set(slugs ?? [])
    if (slugSet.size === 0) return
    queryClient.setQueriesData(
      { queryKey: TRASHED_FORMS_QUERY_ROOT },
      (current) => {
        if (!current?.pages) return current
        return {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            data: (page?.data ?? []).filter((form) => !slugSet.has(form?.slug)),
          })),
        }
      },
    )
  }

  return { invalidateAll, removeFormFromCache, removeFormsFromCache }
}

/**
 * Restore mutation — moves a form from trashed → active.
 *
 * Optimistic: remove from trashed cache immediately; on error, invalidate
 * so the row reappears. On success, also invalidate the main forms list +
 * dashboard caches so the restored form shows up there.
 *
 * Plan-limit handling: when the destination workspace is over its
 * `active_forms` cap the backend soft-coerces the restored form to
 * `draft` and embeds a `plan_limit_warning` in the response. We surface
 * that as a conversion-focused toast via `handlePlanLimitWarning` so the
 * user understands why their form came back as draft and gets a clear
 * upgrade CTA instead of a silent demotion.
 */
export function useRestoreFormMutation() {
  const queryClient = useQueryClient()
  const { removeFormFromCache, invalidateAll: invalidateTrashed } = useTrashedFormsCache()

  return useMutation({
    mutationFn: ({ slug, expectedRevision }) => formsApi.restore(slug, expectedRevision),
    onMutate: ({ slug }) => {
      removeFormFromCache(slug)
      return { slug }
    },
    onError: (err) => {
      invalidateTrashed()
      // Rare hard 403 (e.g. workspace permission revoked between restore
      // click and request): route through the shared upgrade-modal handler
      // so any plan-limit payload still surfaces gracefully.
      handlePlanLimitError(err)
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['forms', 'list'] })
      queryClient.invalidateQueries({ queryKey: ['forms', 'dashboard'] })
      // A live signature form back from the trash: the server states the
      // account's fresh balance, which the pages read from here.
      applySignedAllowanceToCache(queryClient, data?.workspace_id, data?.signed_allowance)
      // Show the "restored as draft — upgrade to publish" upsell toast when
      // the BE soft-coerced the restore. No-op when missing.
      handlePlanLimitWarning(data)
      // An unverified owner's public form also comes back as a draft.
      handleEmailVerificationWarning(data)
    },
  })
}

/**
 * Permanent-delete mutation.
 */
export function useForceDeleteFormMutation() {
  const queryClient = useQueryClient()
  const { removeFormFromCache, invalidateAll: invalidateTrashed } = useTrashedFormsCache()

  return useMutation({
    mutationFn: ({ slug, expectedRevision }) => formsApi.forceDelete(slug, expectedRevision),
    onMutate: ({ slug }) => {
      removeFormFromCache(slug)
      return { slug }
    },
    onError: () => {
      invalidateTrashed()
    },
    onSuccess: () => {
      // The form is permanently gone — no other cache has it anymore.
      queryClient.invalidateQueries({ queryKey: ['forms', 'list'] })
    },
  })
}

/**
 * Bulk-restore mutation. Accepts `{ workspaceId, slugs }` where `slugs` is an
 * array of slugs or the string `'all'` (restore the whole trash).
 *
 * Optimistic: remove the targeted rows immediately. On settle, invalidate the
 * trash + forms-list + dashboard caches so counts reconcile (the server may
 * have skipped non-owned forms). Surfaces the first `plan_limit_warning` and
 * `email_verification_warning` the server returns, so a restore that came
 * back as a draft always says why.
 */
export function useBulkRestoreFormsMutation() {
  const queryClient = useQueryClient()
  const { removeFormsFromCache, invalidateAll: invalidateTrashed } = useTrashedFormsCache()

  return useMutation({
    mutationFn: ({ workspaceId, slugs, expectedRevisions }) => formsApi.bulkRestore(workspaceId, slugs, expectedRevisions),
    onMutate: ({ slugs }) => {
      if (Array.isArray(slugs)) removeFormsFromCache(slugs)
    },
    onError: (err) => {
      invalidateTrashed()
      handlePlanLimitError(err)
    },
    onSuccess: (data, { workspaceId }) => {
      invalidateTrashed()
      queryClient.invalidateQueries({ queryKey: ['forms', 'list'] })
      queryClient.invalidateQueries({ queryKey: ['forms', 'dashboard'] })
      applySignedAllowanceToCache(queryClient, workspaceId, data?.signed_allowance)
      handlePlanLimitWarning(data)
      handleEmailVerificationWarning(data)
    },
  })
}

/**
 * Bulk permanent-delete mutation. Accepts `{ workspaceId, slugs }` where
 * `slugs` is an array of slugs or `'all'` (empty the trash).
 */
export function useBulkForceDeleteFormsMutation() {
  const queryClient = useQueryClient()
  const { removeFormsFromCache, invalidateAll: invalidateTrashed } = useTrashedFormsCache()

  return useMutation({
    mutationFn: ({ workspaceId, slugs, expectedRevisions }) => formsApi.bulkForceDelete(workspaceId, slugs, expectedRevisions),
    onMutate: ({ slugs }) => {
      if (Array.isArray(slugs)) removeFormsFromCache(slugs)
    },
    onError: () => {
      invalidateTrashed()
    },
    onSuccess: () => {
      invalidateTrashed()
      queryClient.invalidateQueries({ queryKey: ['forms', 'list'] })
    },
  })
}
