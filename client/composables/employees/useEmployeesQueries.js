import { computed, toValue } from 'vue'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/vue-query'
import { employeesApi } from '~/api/employees'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'

/**
 * Every read the HR console makes, keyed under `['employees', workspaceId, …]`.
 *
 * The gate's access query lives at `['employees', ws, 'access']` and is never
 * invalidated from here: a mutation refreshes the data it changed, not who
 * may see it.
 */
export const employeesKeys = {
  overview: (ws) => ['employees', ws, 'overview'],
  cases: (ws) => ['employees', ws, 'cases'],
  caseList: (ws, filters) => ['employees', ws, 'cases', filters],
  case: (ws, id) => ['employees', ws, 'case', String(id)],
  summary: (ws, id) => ['employees', ws, 'summary', String(id)],
  events: (ws) => ['employees', ws, 'events'],
  caseEvents: (ws, id) => ['employees', ws, 'events', String(id)],
  reviewQueue: (ws) => ['employees', ws, 'review-queue'],
  reviewQueueList: (ws, filters) => ['employees', ws, 'review-queue', filters],
  settings: (ws) => ['employees', ws, 'settings'],
  documentTypes: (ws) => ['employees', ws, 'document-types'],
  contractTypes: (ws) => ['employees', ws, 'contract-types'],
  contractFile: (ws, id) => ['employees', ws, 'contract-file', String(id)],
  members: (ws) => ['employees', ws, 'members'],
}

export const CASES_PER_PAGE = 50

function useScope(ability = 'view') {
  const gate = useEmployeesGate()
  const active = computed(() => gate.enabled.value && Boolean(gate.workspaceId.value) && gate.can(ability))
  return { gate, ws: gate.workspaceId, active }
}

export function useEmployeesOverview() {
  const { ws, active } = useScope()
  return useQuery({
    queryKey: computed(() => employeesKeys.overview(ws.value)),
    queryFn: ({ signal }) => employeesApi.overview(ws.value, { signal }),
    enabled: active,
    staleTime: 30_000,
    retry: 1,
  })
}

/** The register: one infinite list per filter set, 50 rows a page. */
export function useEmployeeCases(filters) {
  const { ws, active } = useScope()
  const normalized = computed(() => {
    const value = toValue(filters) ?? {}
    return {
      status: value.status || '',
      q: String(value.q ?? '').trim(),
      contract_type_id: value.contract_type_id ?? '',
      site: value.site ?? '',
      sort: value.sort || 'recent',
      attention: value.attention ? 1 : '',
    }
  })
  return useInfiniteQuery({
    queryKey: computed(() => employeesKeys.caseList(ws.value, normalized.value)),
    queryFn: ({ pageParam, signal }) => employeesApi.cases.list(ws.value, {
      ...normalized.value,
      page: pageParam,
      per_page: CASES_PER_PAGE,
    }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => {
      const meta = last?.meta
      if (!meta) return undefined
      return meta.current_page < meta.last_page ? meta.current_page + 1 : undefined
    },
    enabled: active,
    staleTime: 15_000,
    placeholderData: (previous) => previous,
    retry: 1,
  })
}

export function useEmployeeCase(id) {
  const { ws, active } = useScope()
  return useQuery({
    queryKey: computed(() => employeesKeys.case(ws.value, toValue(id))),
    queryFn: ({ signal }) => employeesApi.cases.get(ws.value, toValue(id), { signal }),
    enabled: computed(() => active.value && Boolean(toValue(id))),
    staleTime: 10_000,
    retry: (count, error) => error?.status !== 404 && error?.status !== 403 && count < 1,
  })
}

export function useEmployeeSummary(id) {
  const { ws, active } = useScope()
  return useQuery({
    queryKey: computed(() => employeesKeys.summary(ws.value, toValue(id))),
    queryFn: ({ signal }) => employeesApi.cases.summary(ws.value, toValue(id), { signal }),
    enabled: computed(() => active.value && Boolean(toValue(id))),
    staleTime: 30_000,
    retry: (count, error) => error?.status !== 404 && error?.status !== 403 && count < 1,
  })
}

/** A case's activity, newest first, 50 a page. */
export function useEmployeeEvents(caseId, { enabled = true } = {}) {
  const { ws, active } = useScope()
  return useInfiniteQuery({
    queryKey: computed(() => employeesKeys.caseEvents(ws.value, toValue(caseId))),
    queryFn: ({ pageParam, signal }) => employeesApi.events(ws.value, { case_id: toValue(caseId), page: pageParam }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => {
      const meta = last?.meta
      if (!meta) return undefined
      return meta.current_page < meta.last_page ? meta.current_page + 1 : undefined
    },
    enabled: computed(() => active.value && Boolean(toValue(caseId)) && toValue(enabled) !== false),
    staleTime: 15_000,
    retry: 1,
  })
}

export function useReviewQueue(filters) {
  // The queue is read under `files`; approving and returning need `review`.
  const { ws, active } = useScope('files')
  const normalized = computed(() => {
    const value = toValue(filters) ?? {}
    return {
      contract_type_id: value.contract_type_id ?? '',
      document_type_id: value.document_type_id ?? '',
      q: String(value.q ?? '').trim(),
    }
  })
  return useQuery({
    queryKey: computed(() => employeesKeys.reviewQueueList(ws.value, normalized.value)),
    queryFn: ({ signal }) => employeesApi.reviewQueue(ws.value, normalized.value, { signal }),
    enabled: active,
    staleTime: 10_000,
    retry: 1,
  })
}

export function useEmployeesSettings({ enabled = true } = {}) {
  const { ws, active } = useScope()
  return useQuery({
    queryKey: computed(() => employeesKeys.settings(ws.value)),
    queryFn: ({ signal }) => employeesApi.settings.get(ws.value, { signal }),
    enabled: computed(() => active.value && toValue(enabled) !== false),
    staleTime: 60_000,
    retry: 1,
  })
}

export function useDocumentTypes({ enabled = true } = {}) {
  const { ws, active } = useScope()
  return useQuery({
    queryKey: computed(() => employeesKeys.documentTypes(ws.value)),
    queryFn: ({ signal }) => employeesApi.documentTypes.list(ws.value, { signal }),
    enabled: computed(() => active.value && toValue(enabled) !== false),
    staleTime: 60_000,
    retry: 1,
    select: (response) => response?.data ?? [],
  })
}

export function useContractTypes({ enabled = true } = {}) {
  const { ws, active } = useScope()
  return useQuery({
    queryKey: computed(() => employeesKeys.contractTypes(ws.value)),
    queryFn: ({ signal }) => employeesApi.contractTypes.list(ws.value, { signal }),
    enabled: computed(() => active.value && toValue(enabled) !== false),
    staleTime: 60_000,
    retry: 1,
    select: (response) => response?.data ?? [],
  })
}

export function useContractFile(id, { enabled = true } = {}) {
  const { ws, active } = useScope('settings')
  return useQuery({
    queryKey: computed(() => employeesKeys.contractFile(ws.value, toValue(id))),
    queryFn: ({ signal }) => employeesApi.contractTypes.file(ws.value, toValue(id), { signal }),
    enabled: computed(() => active.value && Boolean(toValue(id)) && toValue(enabled) !== false),
    // Page image URLs are signed for ten minutes.
    staleTime: 5 * 60_000,
    retry: 1,
  })
}

export function useEmployeeMembers({ enabled = true } = {}) {
  const { ws, active } = useScope()
  return useQuery({
    queryKey: computed(() => employeesKeys.members(ws.value)),
    queryFn: ({ signal }) => employeesApi.members.list(ws.value, { signal }),
    enabled: computed(() => active.value && toValue(enabled) !== false),
    staleTime: 60_000,
    retry: 1,
    select: (response) => response?.data ?? [],
  })
}

/**
 * Cache refreshes after a mutation. Each names what changed so only those
 * lists refetch; the case detail is patched in place first when the response
 * carries the new item, so a station morphs at once instead of after a
 * round trip.
 */
export function useEmployeesCache() {
  const queryClient = useQueryClient()
  const { workspaceId } = useEmployeesGate()

  const invalidate = (key) => queryClient.invalidateQueries({ queryKey: key })

  function patchCase(caseId, { item, case: row, items } = {}) {
    const key = employeesKeys.case(workspaceId.value, caseId)
    queryClient.setQueryData(key, (current) => {
      if (!current) return current
      const changed = [...(items ?? []), ...(item ? [item] : [])]
      const byId = new Map(changed.map((entry) => [entry.id, entry]))
      return {
        ...current,
        case: row ? { ...current.case, ...row } : current.case,
        items: (current.items ?? []).map((entry) => (byId.has(entry.id) ? { ...entry, ...byId.get(entry.id) } : entry)),
      }
    })
  }

  /**
   * Moves a page in the cached file at once (smart filing): out of the tray
   * or another station, into `toItemId` (null leaves it out of every
   * station). Returns the previous data, for `restoreCase` on failure.
   */
  function movePageLocally(caseId, page, toItemId) {
    const key = employeesKeys.case(workspaceId.value, caseId)
    const before = queryClient.getQueryData(key)
    queryClient.setQueryData(key, (current) => {
      if (!current) return current
      const without = (pages) => (pages ?? []).filter((entry) => entry.id !== page.id)
      return {
        ...current,
        unfiled_pages: without(current.unfiled_pages),
        items: (current.items ?? []).map((entry) => {
          const pages = without(entry.pages)
          if (toItemId == null || String(entry.id) !== String(toItemId)) {
            return pages.length === (entry.pages ?? []).length ? entry : { ...entry, pages }
          }
          return { ...entry, pages: [...pages, { ...page, item_id: entry.id, confirmed: true }] }
        }),
      }
    })
    return before
  }

  function restoreCase(caseId, data) {
    if (data) queryClient.setQueryData(employeesKeys.case(workspaceId.value, caseId), data)
  }

  return {
    queryClient,
    patchCase,
    movePageLocally,
    restoreCase,
    caseChanged(caseId) {
      const ws = workspaceId.value
      return Promise.all([
        invalidate(employeesKeys.overview(ws)),
        invalidate(employeesKeys.cases(ws)),
        invalidate(employeesKeys.reviewQueue(ws)),
        caseId ? invalidate(employeesKeys.case(ws, caseId)) : null,
        caseId ? invalidate(employeesKeys.summary(ws, caseId)) : null,
        caseId ? invalidate(employeesKeys.caseEvents(ws, caseId)) : null,
      ])
    },
    casesChanged() {
      const ws = workspaceId.value
      return Promise.all([
        invalidate(employeesKeys.overview(ws)),
        invalidate(employeesKeys.cases(ws)),
        invalidate(employeesKeys.reviewQueue(ws)),
      ])
    },
    settingsChanged() {
      const ws = workspaceId.value
      return Promise.all([invalidate(employeesKeys.settings(ws)), invalidate(employeesKeys.overview(ws))])
    },
    catalogChanged() {
      const ws = workspaceId.value
      return Promise.all([invalidate(employeesKeys.documentTypes(ws)), invalidate(employeesKeys.overview(ws))])
    },
    contractTypesChanged() {
      const ws = workspaceId.value
      return Promise.all([invalidate(employeesKeys.contractTypes(ws)), invalidate(employeesKeys.overview(ws))])
    },
    contractFileChanged(id) {
      return invalidate(employeesKeys.contractFile(workspaceId.value, id))
    },
    membersChanged() {
      return invalidate(employeesKeys.members(workspaceId.value))
    },
    everything() {
      return queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] === 'employees'
          && query.queryKey[1] === workspaceId.value
          && query.queryKey[2] !== 'access',
      })
    },
  }
}
