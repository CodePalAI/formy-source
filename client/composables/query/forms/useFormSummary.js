import { useQuery } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'

export function useFormSummary() {
  const summary = (workspaceId, formId, options = {}) => {
    const dateFrom = options.dateFrom || ref(null)
    const dateTo = options.dateTo || ref(null)
    const status = options.status || ref('completed')
    // Formy: the picked days are the viewer's days, so the API needs the zone.
    const timezone = options.timezone || ref(null)

    return useQuery({
      queryKey: computed(() => [
        'forms',
        toValue(formId),
        'summary',
        toValue(dateFrom),
        toValue(dateTo),
        toValue(status),
        toValue(timezone)
      ]),
      queryFn: () => formsApi.summary(toValue(workspaceId), toValue(formId), {
        params: {
          date_from: toValue(dateFrom),
          date_to: toValue(dateTo),
          status: toValue(status),
          tz: toValue(timezone) || undefined
        }
      }),
      staleTime: 5 * 60 * 1000, // 5 minutes
      enabled: computed(() => !!toValue(formId) && !!toValue(workspaceId)),
      ...options.queryOptions
    })
  }

  const fieldValues = (workspaceId, formId, fieldId, offset, filters = {}) => {
    return formsApi.summaryFieldValues(
      toValue(workspaceId),
      toValue(formId),
      toValue(fieldId),
      {
        params: {
          offset: toValue(offset),
          ...filters
        }
      }
    )
  }

  // Formy: one numeric field's total split by another field or by month.
  const breakdown = (workspaceId, formId, fieldId, by, filters, options = {}) => useQuery({
    queryKey: computed(() => [
      'forms',
      toValue(formId),
      'summary',
      'breakdown',
      toValue(fieldId),
      toValue(by),
      toValue(filters)
    ]),
    queryFn: () => formsApi.summaryFieldBreakdown(toValue(workspaceId), toValue(formId), toValue(fieldId), {
      params: { by: toValue(by), ...toValue(filters) }
    }),
    staleTime: 5 * 60 * 1000,
    retry: 1,
    enabled: computed(() => !!toValue(formId) && !!toValue(workspaceId) && !!toValue(by)),
    ...options.queryOptions
  })

  return {
    summary,
    fieldValues,
    breakdown
  }
}
