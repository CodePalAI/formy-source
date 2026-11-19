import { createCheckoutEvidence } from '~/lib/billing/checkout-evidence'
import { isFormUrl } from '~/lib/audit/routes'

export function useCheckoutEvidence() {
  const amplitude = useAmplitude()
  const actor = useCurrentActor()
  const auth = useAuthStore()
  const isIframe = useIsIframe()

  return createCheckoutEvidence({
    logEvent: amplitude.logEvent,
    allowed: () => {
      if (import.meta.server || isIframe || isFormUrl(window.location.href)) return false
      const user = actor.user.value
      return !auth.isImpersonating
        && !(user?.admin || user?.moderator || user?.template_editor || user?.is_blocked)
        && !(actor.token.value && !user)
    },
  })
}
