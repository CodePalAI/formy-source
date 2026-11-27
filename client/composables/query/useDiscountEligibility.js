import { computed, unref } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { billingApi } from '~/api/billing'
import { discountStatusView } from '~/lib/billing/discount-eligibility'

export const DISCOUNT_ELIGIBILITY_QUERY_KEY = ['billing', 'discount-request']

function statusOf(error) {
  return error?.status ?? error?.statusCode ?? error?.response?.status
}

/**
 * The signed-in user's nonprofit / student discount request, shared by every
 * screen that mentions it (pricing, the plan modal, checkout, billing
 * settings, the request page), so a request sent from one is the status shown
 * on all of them.
 *
 * A 404 means this deployment offers no discount at all; it resolves to null
 * and every caller then renders nothing.
 *
 * @param {object} [options]
 * @param {import('vue').MaybeRef<boolean>} [options.enabled] whether to ask the API
 */
export function useDiscountEligibility({ enabled = true } = {}) {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: DISCOUNT_ELIGIBILITY_QUERY_KEY,
    queryFn: () => billingApi.discountRequest.get()
      .then((response) => response?.eligibility ?? null)
      .catch((error) => {
        if (statusOf(error) === 404) return null
        throw error
      }),
    enabled: computed(() => Boolean(unref(enabled))),
    staleTime: 60_000,
    retry: 1,
  })

  const view = computed(() => discountStatusView(query.data.value))

  function remember(response) {
    if (response?.eligibility) {
      queryClient.setQueryData(DISCOUNT_ELIGIBILITY_QUERY_KEY, response.eligibility)
    }
    return response
  }

  const submit = useMutation({
    mutationFn: (formData) => billingApi.discountRequest.submit(formData).then(remember),
    retry: false,
    // An offline attempt must fail visibly, not sit paused with a file in it.
    networkMode: 'always',
    gcTime: 0,
  })

  const withdraw = useMutation({
    mutationFn: () => billingApi.discountRequest.withdraw().then(remember),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
  })

  return {
    eligibility: query.data,
    view,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    submit,
    withdraw,
  }
}
