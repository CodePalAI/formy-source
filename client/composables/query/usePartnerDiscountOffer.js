import { computed, unref } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { billingApi } from '~/api/billing'
import { carriedCreditedRef } from '~/lib/auth/credited-ref'
import { readPartnerOffer } from '~/lib/billing/partner-discount'

/**
 * The partner member discount the signed-in user's first checkout would open
 * with, said in the plan modal before checkout. The server decides, from the
 * account's own partner signup and the partner link kept in this tab; any
 * failure reads as no offer, and the checkout's own totals still tell the truth.
 *
 * @param {object} [options]
 * @param {import('vue').MaybeRef<boolean>} [options.enabled] whether to ask the API
 */
export function usePartnerDiscountOffer({ enabled = true } = {}) {
  const ref = import.meta.client ? carriedCreditedRef() : null
  const query = useQuery({
    queryKey: ['billing', 'partner-offer', ref],
    queryFn: () => billingApi.getPartnerOffer(ref)
      .then(readPartnerOffer)
      .catch(() => null),
    enabled: computed(() => Boolean(unref(enabled))),
    staleTime: 60_000,
    retry: false,
  })

  return {
    offer: computed(() => query.data.value ?? null),
  }
}
