import { computed, toValue } from 'vue'
import { useQuery, useMutation, useQueryClient } from '@tanstack/vue-query'
import { contactsApi, bulkSendApi } from '~/api/contacts'

/**
 * The workspace address book.
 *
 * Search and group filter are part of the query key rather than filtered on the
 * client: an address book is the one list in the product that genuinely grows
 * without bound, and a workspace with four thousand suppliers should not ship
 * all of them to the browser to find one.
 *
 * @param {import('vue').Ref<number|string|null>|number|string|null} workspaceId
 * @param {{search?: any, groupId?: any, page?: any}} filters
 */
export function useContacts(workspaceId, filters = {}, options = {}) {
  const queryClient = useQueryClient()

  const wsId = computed(() => toValue(workspaceId) ?? null)
  const search = computed(() => toValue(filters.search) || '')
  const groupId = computed(() => toValue(filters.groupId) || null)
  const page = computed(() => toValue(filters.page) || 1)
  const sort = computed(() => toValue(filters.sort) || 'name')
  const direction = computed(() => toValue(filters.direction) || 'asc')

  const queryKey = computed(() => [
    'contacts',
    wsId.value,
    {
      search: search.value,
      groupId: groupId.value,
      page: page.value,
      sort: sort.value,
      direction: direction.value,
    },
  ])

  const query = useQuery({
    queryKey,
    queryFn: () =>
      contactsApi.list(wsId.value, {
        query: {
          search: search.value || undefined,
          group_id: groupId.value || undefined,
          page: page.value,
          sort: sort.value,
          direction: direction.value,
        },
      }),
    enabled: computed(() => !!wsId.value),
    // Short, because the list changes as the user edits it and a stale book is
    // how somebody sends to an address they just corrected.
    staleTime: 10_000,
    // Paging otherwise blanks the table to skeletons on every click; keeping
    // the previous page on screen makes it feel like a table rather than a
    // series of page loads.
    placeholderData: (previous) => previous,
    ...options,
  })

  const contacts = computed(() => query.data.value?.data ?? [])
  const total = computed(() => query.data.value?.total ?? 0)
  const lastPage = computed(() => query.data.value?.last_page ?? 1)
  // Read back rather than assumed. A pager that hard-codes the page size is
  // wrong the moment the endpoint's default moves, and it is wrong in the
  // direction of showing pages that do not exist.
  const perPage = computed(() => query.data.value?.per_page ?? 25)

  // Groups carry contact counts, so any contact write can change them.
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['contacts', wsId.value] })
    queryClient.invalidateQueries({ queryKey: ['contact-groups', wsId.value] })
  }

  const create = (mutationOptions = {}) =>
    useMutation({
      mutationFn: (data) => contactsApi.create(wsId.value, data),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  const update = (mutationOptions = {}) =>
    useMutation({
      mutationFn: ({ id, data }) => contactsApi.update(wsId.value, id, data),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  const remove = (mutationOptions = {}) =>
    useMutation({
      mutationFn: ({ id }) => contactsApi.delete(wsId.value, id),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  /**
   * One action over a selection.
   *
   * `all` sends the filters instead of ids so the server acts on every match,
   * including the pages nobody scrolled to. Sending the visible ids for a
   * "select all 900 results" would delete 25 of them and report success.
   */
  const bulk = (mutationOptions = {}) =>
    useMutation({
      mutationFn: ({ action, ids, all, groupId: targetGroupId }) =>
        contactsApi.bulk(wsId.value, {
          action,
          ids: all ? undefined : ids,
          all: all || undefined,
          group_id: targetGroupId,
          search: all ? search.value || undefined : undefined,
          filter_group_id: all ? groupId.value || undefined : undefined,
        }),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  const importContacts = (mutationOptions = {}) =>
    useMutation({
      mutationFn: (data) => contactsApi.import(wsId.value, data),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  // Exports whatever the user is currently looking at rather than the whole
  // book: they filtered for a reason, and an export that ignores the filter is
  // a file they have to re-filter by hand.
  const exportCsv = (ids = []) =>
    contactsApi.export(wsId.value, {
      search: search.value || undefined,
      group_id: groupId.value || undefined,
      sort: sort.value,
      direction: direction.value,
      // Absent rather than empty, so "export everything I am looking at" and
      // "export the rows I ticked" stay distinguishable on the server.
      //
      // The brackets are not decoration. ufo serialises an array as a repeated
      // bare key (`ids=3&ids=7`) and PHP keeps only the last one, so ticking
      // three rows would quietly download a file containing the third. The
      // bracketed form survives parse_str as an array.
      'ids[]': ids.length ? ids : undefined,
    })

  return {
    query,
    contacts,
    total,
    lastPage,
    perPage,
    invalidate,
    create,
    update,
    remove,
    bulk,
    importContacts,
    exportCsv,
  }
}

/**
 * One contact, with the history attached to their address.
 *
 * Separate from the list query so opening the detail panel does not refetch
 * the page behind it, and so the activity — which is comparatively expensive —
 * is only ever fetched for the row somebody actually opened.
 */
export function useContact(workspaceId, contactId, options = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(contactId) ?? null)

  const query = useQuery({
    queryKey: computed(() => ['contact', wsId.value, id.value]),
    queryFn: () => contactsApi.get(wsId.value, id.value),
    enabled: computed(() => !!wsId.value && !!id.value),
    staleTime: 10_000,
    ...options,
  })

  return {
    query,
    contact: computed(() => query.data.value?.contact ?? null),
    activity: computed(() => query.data.value?.activity ?? []),
  }
}

export function useContactGroups(workspaceId, options = {}) {
  const queryClient = useQueryClient()
  const wsId = computed(() => toValue(workspaceId) ?? null)

  const query = useQuery({
    queryKey: computed(() => ['contact-groups', wsId.value]),
    queryFn: () => contactsApi.groups.list(wsId.value),
    enabled: computed(() => !!wsId.value),
    staleTime: 30_000,
    ...options,
  })

  const groups = computed(() => query.data.value?.groups ?? [])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['contact-groups', wsId.value] })
    queryClient.invalidateQueries({ queryKey: ['contacts', wsId.value] })
  }

  const create = (mutationOptions = {}) =>
    useMutation({
      mutationFn: (data) => contactsApi.groups.create(wsId.value, data),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  const update = (mutationOptions = {}) =>
    useMutation({
      mutationFn: ({ id, data }) => contactsApi.groups.update(wsId.value, id, data),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  const remove = (mutationOptions = {}) =>
    useMutation({
      mutationFn: ({ id }) => contactsApi.groups.delete(wsId.value, id),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  return { query, groups, invalidate, create, update, remove }
}

/**
 * The forms a batch can actually be addressed to.
 *
 * Separate from the ordinary forms list because that payload is trimmed to
 * id/title, which is not enough to tell a form that routes somewhere from one
 * that does not — and picking the wrong one is otherwise only discovered after
 * the estimate comes back.
 */
export function useBulkSendForms(workspaceId, options = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)

  const query = useQuery({
    queryKey: computed(() => ['bulk-send-forms', wsId.value]),
    queryFn: () => bulkSendApi.forms(wsId.value),
    enabled: computed(() => !!wsId.value),
    staleTime: 30_000,
    // A form that cannot be bulk sent is fixed in the form editor, which the
    // picker opens in a second tab. Coming back to find it still filed under
    // "not ready" — with no way to say "I just fixed that" — is the dead end
    // the not-ready group exists to get people out of.
    refetchOnWindowFocus: true,
    ...options,
  })

  const forms = computed(() => query.data.value?.forms ?? [])
  const sendableForms = computed(() => forms.value.filter((form) => form.has_signing_flow))

  return { query, forms, sendableForms }
}

/**
 * Bulk sends.
 *
 * `estimate` is a mutation rather than a query despite being read-only: it is
 * driven by the user changing a selection, not by a route, and modelling it as
 * a query would cache a cost against a recipient list that has since changed.
 * A stale cost is the one number in this screen that must never be wrong.
 */
export function useBulkSends(workspaceId, options = {}) {
  const queryClient = useQueryClient()
  const wsId = computed(() => toValue(workspaceId) ?? null)

  const query = useQuery({
    queryKey: computed(() => ['bulk-sends', wsId.value]),
    queryFn: () => bulkSendApi.list(wsId.value),
    enabled: computed(() => !!wsId.value),
    staleTime: 10_000,
    // A send runs inside the request that started it, so a batch left on
    // screen finishes without anything telling this tab. Polling only while
    // something is actually moving: an idle history refetching forever is a
    // background cost paid by every workspace that opened the page once.
    refetchInterval: (queryResult) => {
      const batches = queryResult?.state?.data?.bulk_sends ?? []

      return batches.some((batch) => IN_FLIGHT_STATUSES.includes(batch.status)) ? 4_000 : false
    },
    ...options,
  })

  const bulkSends = computed(() => query.data.value?.bulk_sends ?? [])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['bulk-sends', wsId.value] })
    // The open batch too. Its key is a different literal, so prefix matching
    // does not reach it — and because a send runs inside the request, the
    // batch is already finished by the time the response lands and the poll
    // never engages. Without this a retry leaves the modal showing the very
    // failures it just cleared.
    queryClient.invalidateQueries({ queryKey: ['bulk-send', wsId.value] })
    // The quota moved, so anything showing what is left of it is now wrong.
    queryClient.invalidateQueries({ queryKey: ['bulk-send-forms', wsId.value] })
  }

  const estimate = (mutationOptions = {}) =>
    useMutation({
      mutationFn: (data) => bulkSendApi.estimate(wsId.value, data),
      ...mutationOptions,
    })

  const create = (mutationOptions = {}) =>
    useMutation({
      mutationFn: (data) => bulkSendApi.create(wsId.value, data),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  const send = (mutationOptions = {}) =>
    useMutation({
      mutationFn: ({ id }) => bulkSendApi.send(wsId.value, id),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  // Give a sign-mode form the one signing step a bulk send needs. Additive on
  // the server, so a form that already has a chain keeps it.
  const ensureRecipientStep = (mutationOptions = {}) =>
    useMutation({
      mutationFn: (data) => bulkSendApi.ensureRecipientStep(wsId.value, data),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  // Chase the people who have not answered yet. Fill batches only.
  const remind = (mutationOptions = {}) =>
    useMutation({
      mutationFn: ({ id }) => bulkSendApi.remind(wsId.value, id),
      onSuccess: invalidate,
      ...mutationOptions,
    })

  return { query, bulkSends, invalidate, estimate, create, send, ensureRecipientStep, remind }
}

const IN_FLIGHT_STATUSES = ['queued', 'sending']

/**
 * One batch, recipient by recipient.
 *
 * The reason to open a batch is almost always that some of it failed, so this
 * carries the per-recipient rows and their errors rather than the summary
 * counts the list already has.
 *
 * @param {import('vue').Ref<number|string|null>|number|string|null} workspaceId
 * @param {import('vue').Ref<number|string|null>} bulkSendId — null closes the query.
 */
export function useBulkSend(workspaceId, bulkSendId, options = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const id = computed(() => toValue(bulkSendId) ?? null)

  const query = useQuery({
    queryKey: computed(() => ['bulk-send', wsId.value, id.value]),
    queryFn: () => bulkSendApi.get(wsId.value, id.value),
    enabled: computed(() => !!wsId.value && !!id.value),
    staleTime: 5_000,
    refetchInterval: (queryResult) =>
      IN_FLIGHT_STATUSES.includes(queryResult?.state?.data?.bulk_send?.status) ? 3_000 : false,
    ...options,
  })

  const bulkSend = computed(() => query.data.value?.bulk_send ?? null)
  const recipients = computed(() => query.data.value?.recipients ?? [])

  return { query, bulkSend, recipients }
}
