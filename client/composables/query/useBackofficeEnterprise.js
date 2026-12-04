import { computed, toValue } from 'vue'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { backofficeApi } from '~/api/backoffice'

/**
 * TanStack Query composables for the enterprise console (/admin/enterprise).
 *
 * Everything is keyed under `['backoffice', 'enterprise', ...]` so a write can
 * invalidate the whole customer at once: selling a pack moves the meters, the
 * overview, the list row and the profitability figure together, and an
 * operator reading any of them right after must see the new number.
 */
const STALE_TIME = 30 * 1000
const ROOT = ['backoffice', 'enterprise']

export function enterpriseKey(...parts) {
  return [...ROOT, ...parts]
}

export function useBackofficeEnterpriseCustomers(options = {}) {
  return useQuery({
    queryKey: enterpriseKey('customers'),
    queryFn: ({ signal }) => backofficeApi.enterprise.customers({ signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseCustomer(slug, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('customer', toValue(slug))),
    queryFn: ({ signal }) => backofficeApi.enterprise.customer(toValue(slug), { signal }),
    select: (response) => response?.data || null,
    enabled: computed(() => Boolean(toValue(slug))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseActivity(slug, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('customer', toValue(slug), 'activity')),
    queryFn: ({ signal }) => backofficeApi.enterprise.activity(toValue(slug), { signal }),
    select: (response) => response?.data || [],
    enabled: computed(() => Boolean(toValue(slug))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseWorkspaces(slug, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('customer', toValue(slug), 'workspaces')),
    queryFn: ({ signal }) => backofficeApi.enterprise.workspaces(toValue(slug), { signal }),
    select: (response) => response?.data || [],
    enabled: computed(() => Boolean(toValue(slug))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseResponses(slug, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('customer', toValue(slug), 'responses')),
    queryFn: ({ signal }) => backofficeApi.enterprise.responses(toValue(slug), { signal }),
    enabled: computed(() => Boolean(toValue(slug))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseNotes(slug, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('customer', toValue(slug), 'notes')),
    queryFn: ({ signal }) => backofficeApi.enterprise.notes(toValue(slug), { signal }),
    select: (response) => response?.data || [],
    enabled: computed(() => Boolean(toValue(slug))),
    staleTime: STALE_TIME,
    ...options,
  })
}

function contractQuery(name, contractId, fetcher, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('contract', toValue(contractId), name)),
    queryFn: ({ signal }) => fetcher(toValue(contractId), { signal }),
    enabled: computed(() => Boolean(toValue(contractId))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseContract(contractId, options = {}) {
  return contractQuery('detail', contractId, (id, opts) => backofficeApi.enterprise.contract(id, opts), {
    select: (response) => response?.data || null,
    ...options,
  })
}

export function useBackofficeEnterpriseUsage(contractId, options = {}) {
  return contractQuery('usage', contractId, (id, opts) => backofficeApi.enterprise.usage(id, opts), {
    select: (response) => response?.data || null,
    ...options,
  })
}

export function useBackofficeEnterpriseBreakdown(contractId, params, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('contract', toValue(contractId), 'breakdown', toValue(params))),
    queryFn: ({ signal }) => backofficeApi.enterprise.breakdown(toValue(contractId), toValue(params), { signal }),
    select: (response) => response?.data || [],
    enabled: computed(() => Boolean(toValue(contractId))),
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseLedger(contractId, params, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('contract', toValue(contractId), 'ledger', toValue(params))),
    queryFn: ({ signal }) => backofficeApi.enterprise.ledger(toValue(contractId), toValue(params), { signal }),
    enabled: computed(() => Boolean(toValue(contractId))),
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEnterpriseGrants(contractId, options = {}) {
  return contractQuery('grants', contractId, (id, opts) => backofficeApi.enterprise.grants(id, opts), {
    select: (response) => response?.data || [],
    ...options,
  })
}

export function useBackofficeEnterpriseHours(contractId, options = {}) {
  return contractQuery('hours', contractId, (id, opts) => backofficeApi.enterprise.hours(id, opts), options)
}

export function useBackofficeEnterpriseAlerts(contractId, options = {}) {
  return contractQuery('alerts', contractId, (id, opts) => backofficeApi.enterprise.alerts(id, opts), options)
}

export function useBackofficeEnterpriseProfitability(contractId, options = {}) {
  return contractQuery('profitability', contractId, (id, opts) => backofficeApi.enterprise.profitability(id, opts), {
    select: (response) => response?.data || null,
    ...options,
  })
}

/** Every quarter of the contract's years, each with its report if one was made. */
export function useBackofficeEnterpriseReports(contractId, options = {}) {
  return contractQuery('reports', contractId, (id, opts) => backofficeApi.enterprise.reports(id, opts), options)
}

/** A linked workspace's studio profile as the console edits it, the emblem included. */
export function useBackofficeEnterpriseStudioProfile(slug, workspaceId, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('customer', toValue(slug), 'studio', toValue(workspaceId), 'profile')),
    queryFn: ({ signal }) => backofficeApi.enterprise.studioProfile(toValue(slug), toValue(workspaceId), { signal }),
    select: (response) => response?.data || null,
    enabled: computed(() => Boolean(toValue(slug) && toValue(workspaceId))),
    staleTime: STALE_TIME,
    ...options,
  })
}

/** A linked workspace's studio templates, read as they are. */
export function useBackofficeEnterpriseStudioTemplates(slug, workspaceId, options = {}) {
  return useQuery({
    queryKey: computed(() => enterpriseKey('customer', toValue(slug), 'studio', toValue(workspaceId), 'templates')),
    queryFn: ({ signal }) => backofficeApi.enterprise.studioTemplates(toValue(slug), toValue(workspaceId), { signal }),
    select: (response) => response?.data || [],
    enabled: computed(() => Boolean(toValue(slug) && toValue(workspaceId))),
    staleTime: STALE_TIME,
    ...options,
  })
}

/**
 * Every write on the console. Each invalidates the whole enterprise tree:
 * the screens are small, the reads are cheap, and a figure left stale after
 * a money action is exactly the kind of mismatch an operator stops trusting.
 */
export function useBackofficeEnterpriseMutations() {
  const queryClient = useQueryClient()
  const api = backofficeApi.enterprise
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ROOT })
  // A refused write (422, 403, a cancelled step-up) changed nothing, and a
  // refetch could reset an open form. A server error or a lost response may
  // have landed part of the write (activation commits the contract before the
  // entitlements), so those reload the figures too. A keyed step-up failure
  // with no status (a cancelled key prompt) never reached the write.
  const refreshAfterError = (error) => {
    const status = Number(error?.response?.status ?? error?.status ?? error?.statusCode ?? 0)
    if (status >= 500 || (!status && !error?.i18nKey)) invalidate()
  }

  const write = (mutationFn) => useMutation({ mutationFn, retry: false, onSuccess: invalidate, onError: refreshAfterError })

  return {
    createCustomer: write((data) => api.createCustomer(data)),
    updateCustomer: write(({ slug, data }) => api.updateCustomer(slug, data)),
    createContract: write(({ slug, data }) => api.createContract(slug, data)),
    updateContract: write(({ contractId, data }) => api.updateContract(contractId, data)),
    activateContract: write(({ contractId, data }) => api.activateContract(contractId, data)),
    cancelContract: write(({ contractId, data }) => api.cancelContract(contractId, data)),
    renewContract: write(({ contractId, data }) => api.renewContract(contractId, data)),
    uploadDocument: write(({ contractId, formData }) => api.uploadDocument(contractId, formData)),
    linkWorkspace: write(({ slug, data }) => api.linkWorkspace(slug, data)),
    unlinkWorkspace: write(({ slug, linkId, data }) => api.unlinkWorkspace(slug, linkId, data)),
    addPerson: write(({ slug, data }) => api.addPerson(slug, data)),
    updatePerson: write(({ slug, personId, data }) => api.updatePerson(slug, personId, data)),
    removePerson: write(({ slug, personId, data }) => api.removePerson(slug, personId, data)),
    addContact: write(({ slug, data }) => api.addContact(slug, data)),
    updateContact: write(({ slug, contactId, data }) => api.updateContact(slug, contactId, data)),
    removeContact: write(({ slug, contactId }) => api.removeContact(slug, contactId)),
    addNote: write(({ slug, data }) => api.addNote(slug, data)),
    updateNote: write(({ slug, noteId, data }) => api.updateNote(slug, noteId, data)),
    removeNote: write(({ slug, noteId }) => api.removeNote(slug, noteId)),
    addGrant: write(({ contractId, data }) => api.addGrant(contractId, data)),
    pauseAi: write(({ contractId, data }) => api.pauseAi(contractId, data)),
    resumeAi: write(({ contractId }) => api.resumeAi(contractId)),
    addHours: write(({ contractId, data }) => api.addHours(contractId, data)),
    updateHours: write(({ entryId, data }) => api.updateHours(entryId, data)),
    transitionHours: write(({ entryId, data }) => api.transitionHours(entryId, data)),
    removeHours: write(({ entryId, data }) => api.removeHours(entryId, data)),
    resendAlert: write((alertId) => api.resendAlert(alertId)),
    testAlert: write(({ contractId, data }) => api.testAlert(contractId, data)),
    evaluateAlerts: write((contractId) => api.evaluateAlerts(contractId)),
    generateReport: write(({ contractId, data }) => api.generateReport(contractId, data)),
    sendReport: write(({ reportId, data }) => api.sendReport(reportId, data)),
    updateStudioProfile: write(({ slug, workspaceId, data }) => api.updateStudioProfile(slug, workspaceId, data)),
    applyStudioProfile: write(({ slug, data }) => api.applyStudioProfile(slug, data)),
    copyStudioTemplate: write(({ slug, data }) => api.copyStudioTemplate(slug, data)),
  }
}
