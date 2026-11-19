import { captureException } from '@sentry/core'
import { computed, ref, watch } from 'vue'

/**
 * The one time we say hello.
 *
 * A greeting that reappears stops being a greeting and becomes furniture, so
 * the "have they been welcomed" bit lives on the account rather than in this
 * browser: signing up on a phone and then opening the laptop is still the same
 * first form, and being congratulated twice for it reads as a bug.
 *
 * The claim is a server round-trip that only the first caller wins, which also
 * settles the tab-duplication case — two creation screens open at once produce
 * one celebration, not two. Until it resolves we show nothing. A greeting that
 * appears late is a small letdown; one that appears and then has to be taken
 * back is worse, and the wizard underneath is usable either way.
 */
export function useCreationWelcome({ enabled } = {}) {
  const { user: userQuery, acknowledgeCreationWelcome } = useAuth()
  const { data: user } = userQuery()

  const welcomed = ref(false)
  const claimed = ref(false)
  const { mutate: claim } = acknowledgeCreationWelcome()

  /**
   * Passed per call rather than to the mutation, so the composable's own
   * `onSuccess` — which writes the fresh user into the cache — still runs.
   */
  const onClaimed = (result) => {
    if (!result?.welcomed) return

    // Sticky for this visit. The same response updates the user cache, which
    // would otherwise make `isEligible` false and pull the heading out from
    // under someone in the middle of reading it.
    welcomed.value = true
  }

  /**
   * A failed claim costs the celebration, nothing else.
   *
   * Reset rather than retried: the next eligible visit will ask again, and
   * that is a better outcome than a greeting arriving minutes later over
   * whatever the person is doing by then.
   */
  const onClaimFailed = (error) => {
    claimed.value = false
    captureException(error, { tags: { feature: 'creation-welcome' } })
  }

  const isEligible = computed(() => {
    if (enabled && !enabled.value) return false
    return Boolean(user.value?.id) && !user.value?.creation_welcome_seen_at
  })

  watch(isEligible, (eligible) => {
    if (!eligible || claimed.value || !import.meta.client) return

    claimed.value = true
    claim(undefined, { onSuccess: onClaimed, onError: onClaimFailed })
  }, { immediate: true })

  return { welcomed }
}
