import { useQueryClient, useQuery } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'

// Wrap the request promise so a 403 plan_limit response routes into the
// shared upgrade modal before the error bubbles into the query state.
const withPlanLimitHandler = (promise) => promise.catch((err) => {
  handlePlanLimitError(err)
  throw err
})

export function useFormStats() {
  const queryClient = useQueryClient()

  const stats = (workspaceId, formId, fromDate, toDate, options = {}) => {
    return useQuery({
      queryKey: ['forms', formId, 'stats', fromDate, toDate],
      queryFn: () => withPlanLimitHandler(formsApi.stats(workspaceId, formId, {...options, params: {date_from: fromDate.value, date_to: toDate.value}})),
      ...options
    })
  }

  const statsDetails = (workspaceId, formId, options = {}) => {
    return useQuery({
      queryKey: ['forms', formId, 'stats-details'],
      queryFn: () => withPlanLimitHandler(formsApi.statsDetails(workspaceId, formId, options)),
      ...options
    })
  }

  const summary = (workspaceId, formId, fromDate, toDate, options = {}) => {
    return useQuery({
      queryKey: ['forms', formId, 'summary', fromDate, toDate],
      queryFn: () => withPlanLimitHandler(formsApi.summary(workspaceId, formId, {...options, params: {date_from: fromDate?.value, date_to: toDate?.value}})),
      ...options
    })
  }

  // Utility functions
  const invalidateStats = (formId) => {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ['forms', formId, 'stats'] }),
      queryClient.invalidateQueries({ queryKey: ['forms', formId, 'stats-details'] }),
      queryClient.invalidateQueries({ queryKey: ['forms', formId, 'summary'] }),
      // The header uses a separate private detail query, keyed by slug or ID.
      queryClient.invalidateQueries({
        queryKey: ['forms', 'private'],
        predicate: ({ state }) => state.data?.id === formId,
      }),
    ])
  }

  return {
    // Queries
    stats,
    statsDetails,
    summary,

    // Utilities
    invalidateStats,
  }
} 