import { toValue } from 'vue'

/**
 * Phase 4 — pure helpers for the forms-list query.
 *
 * Lives in a separate module so unit tests can import it without pulling in
 * `@tanstack/vue-query` or the `~/api/forms` alias (the unit project runs in
 * a plain Node environment without Vite alias resolution).
 */

export const FORMS_LIST_STATUS_TABS = Object.freeze(['all', 'public', 'draft'])
export const FORMS_LIST_DEFAULT_COUNTS = Object.freeze({ all: 0, public: 0, draft: 0 })

// Dashboard summary-strip aggregates (workspace-wide, computed server-side
// across ALL forms so they stay correct under pagination).
export const FORMS_LIST_DEFAULT_STATS = Object.freeze({ forms: 0, submissions: 0, views: 0 })

// Dashboard-redesign organiser folders returned alongside the paginated page.
export const FORMS_LIST_DEFAULT_FOLDERS = Object.freeze([])

// Whitelisted sort modes mirrored from MvpDashboardFormController::SORT_OPTIONS.
// `recent` (last updated) is the default and matches the legacy ordering.
export const FORMS_LIST_SORT_OPTIONS = Object.freeze(['recent', 'created', 'submissions'])

export function keepWorkspaceFormsData(previousData, previousQueryKey, workspaceId) {
  const id = toValue(workspaceId)
  return id != null && previousQueryKey?.[2] === id ? previousData : undefined
}

export function normalizeFormsListStatus(status) {
  const raw = typeof status === 'string' ? status : (toValue(status) ?? 'all')
  return FORMS_LIST_STATUS_TABS.includes(raw) ? raw : 'all'
}

export function normalizeFormsListSort(sort) {
  const raw = typeof sort === 'string' ? sort : (toValue(sort) ?? 'recent')
  return FORMS_LIST_SORT_OPTIONS.includes(raw) ? raw : 'recent'
}

export function normalizeFormsListSearch(search) {
  const raw = typeof search === 'string' ? search : (toValue(search) ?? '')
  return String(raw).trim()
}

export function normalizeFormsListFolder(folder) {
  const raw = toValue(folder)
  if (raw === null || raw === undefined || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

export function normalizeFormsListTag(tag) {
  const raw = typeof tag === 'string' ? tag : (toValue(tag) ?? '')
  return String(raw).trim()
}

export function normalizeFormsListFavorite(favorite) {
  return Boolean(toValue(favorite))
}

/**
 * Pure query-key builder for the Phase 4 forms list. Exposed so unit tests
 * can pin the key shape without instantiating TanStack Query.
 *
 * Shape: `['forms', 'list', workspaceId, { search, status, sort }]`.
 *
 * The dashboard-redesign filters (`folder` / `tag` / `favorite`) are only
 * merged into the filter object when they are set to a non-default value, so
 * the canonical default shape stays `{ search, status, sort }` and existing
 * cache lookups / tests are unaffected.
 *
 * @param {object} [extra] — `{ folder, tag, favorite }` organisation filters.
 */
export function buildFormsListQueryKey(workspaceId, search, status, sort, extra = {}) {
  const filters = {
    search: normalizeFormsListSearch(search),
    status: normalizeFormsListStatus(status),
    sort: normalizeFormsListSort(sort),
  }

  const folder = normalizeFormsListFolder(extra.folder)
  const tag = normalizeFormsListTag(extra.tag)
  const favorite = normalizeFormsListFavorite(extra.favorite)

  if (folder !== null) filters.folder = folder
  if (tag !== '') filters.tag = tag
  if (favorite) filters.favorite = true

  return ['forms', 'list', toValue(workspaceId) ?? null, filters]
}
