import { toValue } from 'vue'

/**
 * Phase 5d — pure helpers for the trashed-forms surface.
 *
 * The composable `useTrashedForms` composes these helpers with
 * `@tanstack/vue-query` but the query-key shape + param builder must be
 * trivially testable without vue-query's react context — hence the split.
 */

export const TRASHED_FORMS_QUERY_ROOT = ['forms', 'trashed']

/**
 * Canonical trashed-forms infinite-query key.
 * Ties the cache to a workspace id so switching workspaces doesn't leak
 * trashed entries across dashboards.
 */
export const buildTrashedFormsQueryKey = (workspaceId, filters = {}) => {
  const { search = '', sort = 'recent' } = filters
  return [
    ...TRASHED_FORMS_QUERY_ROOT,
    toValue(workspaceId) ?? null,
    { search: toValue(search) || '', sort: toValue(sort) || 'recent' },
  ]
}

/**
 * Whitelisted sort tokens for the trashed-forms surface. Mirrors the
 * server-side `applySort` switch so the FE never sends an unsupported value.
 */
export const TRASHED_FORMS_SORTS = ['recent', 'oldest', 'name']

/**
 * Build the outbound query-params for the trashed-list endpoint. Centralized
 * so the search + sort filters (and any future ones) pick up cache-key
 * coverage automatically. Empty/default values are omitted to keep URLs clean.
 */
export const buildTrashedFormsParams = ({ page = 1, search = '', sort = 'recent' } = {}) => {
  const params = { page: Math.max(1, Number(page) || 1) }
  const trimmedSearch = String(toValue(search) ?? '').trim()
  if (trimmedSearch !== '') {
    params.search = trimmedSearch
  }
  const sortValue = toValue(sort)
  if (sortValue && sortValue !== 'recent' && TRASHED_FORMS_SORTS.includes(sortValue)) {
    params.sort = sortValue
  }
  return params
}
