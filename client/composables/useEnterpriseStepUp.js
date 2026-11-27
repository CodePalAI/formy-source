import { toValue } from 'vue'
import { useAdminStepUp } from '~/composables/useAdminStepUp'
import { dateTime } from '~/lib/backoffice/enterprise.js'
import { readableServerMessage } from '~/lib/server-message.js'

/**
 * Guarded writes on the enterprise console.
 *
 * Money (activating a contract, changing its price or entitlements, selling a
 * pack) and destruction (unlinking a workspace, removing a customer admin or
 * an hours entry) need a security-key step-up over the exact request body.
 * Every guarded body names its `target` — `contract:12`, `link:4` — so a
 * step-up taken for one record cannot be spent on another.
 *
 * `required` comes from the server (`step_up_required`): a local stack without
 * security keys turns the step-up off there, and the screen follows.
 */
export function useEnterpriseStepUp(required) {
  const { withStepUp } = useAdminStepUp()
  const { t, locale } = useI18n()

  function guarded(purpose, target, payload, action) {
    const body = { ...(payload || {}), target }
    if (!toValue(required)) return action(body)
    return withStepUp(purpose, body, action)
  }

  /**
   * A failure as one sentence an operator can act on. A key still cooling
   * off says when it can approve (`notBefore`).
   */
  function errorMessage(error, fallbackKey = 'admin.backoffice.enterprise.errors.generic') {
    if (error?.i18nKey) return t(error.i18nKey, { not_before: error.notBefore ? dateTime(error.notBefore, locale.value) : '' })
    return readableServerMessage(error, { locale: locale.value }) || t(fallbackKey)
  }

  return { guarded, errorMessage }
}
