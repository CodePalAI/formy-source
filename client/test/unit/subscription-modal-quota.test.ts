import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const modalSource = readFileSync(
  resolve(__dirname, '../../components/pages/pricing/SubscriptionModal.vue'),
  'utf8',
)
const hebrew = JSON.parse(readFileSync(
  resolve(__dirname, '../../i18n/lang/he.json'),
  'utf8',
))

describe('SubscriptionModal active-form quota explanation', () => {
  it('shows exact usage before the remedy copy', () => {
    const quotaIndex = modalSource.indexOf('v-if="activeFormsQuota"')
    const descriptionIndex = modalSource.indexOf('{{ modalDescription }}')

    expect(quotaIndex).toBeGreaterThan(-1)
    expect(quotaIndex).toBeLessThan(descriptionIndex)
    expect(modalSource).toContain('{{ limit_current }} / {{ limit_max }}')
    expect(modalSource).toContain("t('plan_limits.quota_usage', { current: limit_current, limit: limit_max })")
  })

  it('explains why publishing was blocked and both available remedies', () => {
    const copy = hebrew.plan_limits.scenarios.active_forms

    expect(copy.quota_title).toContain('מכסת הפרסום מלאה')
    expect(copy.quota_description).toContain('לטיוטה')
    expect(copy.quota_description).toContain('שדרגו')
  })
})

describe('SubscriptionModal plan selection', () => {
  it('shows plan-specific benefits and advances to confirmation before checkout', () => {
    const selectHandler = modalSource.slice(
      modalSource.indexOf('const onSelectPlan ='),
      modalSource.indexOf('const contactUnlimited ='),
    )

    expect(modalSource).toContain('v-for="item in fam.benefits"')
    expect(modalSource).toContain("t('pricing.subscription.choose_named', { plan: familyName(key) })")
    expect(selectHandler).toContain('currentStep.value = 2')
    expect(selectHandler).not.toContain('launchCheckout()')
    expect(modalSource).not.toContain('SlidingTransition')
    expect(modalSource).not.toContain('transitionContainerStyle')
  })

  it('uses one in-tab checkout navigation instead of opening a second window', () => {
    const checkoutHandler = modalSource.slice(
      modalSource.indexOf('const launchCheckout ='),
      modalSource.indexOf('const confirmSelection ='),
    )

    expect(checkoutHandler).toContain('return router.push(target)')
    expect(checkoutHandler).not.toContain('window.open(')
    expect(checkoutHandler).not.toContain('window.location')
  })
})
describe('SubscriptionModal on a free grant', () => {
  // A staff gift or the signature-form trial sets is_subscribed, but there is
  // no Paddle subscription to change; plan-change would refuse it. Those users
  // must go through checkout like anyone on Free.
  it('treats a user on a dated grant as not yet subscribed', () => {
    expect(modalSource).toContain('const isSubscribed = computed(() => !!user.value?.is_subscribed && !user.value?.active_plan_grant)')
    expect(modalSource).not.toContain('if (user.value?.is_subscribed) {')
  })
})

describe('SubscriptionModal billing interval', () => {
  it('preselects the discounted annual cycle', () => {
    const props = modalSource.slice(
      modalSource.indexOf('  yearly: {'),
      modalSource.indexOf('  sourceSurface: {'),
    )

    expect(props).toContain('default: true')
  })

  it('treats the billing interval as part of the current plan', () => {
    const cards = modalSource.slice(
      modalSource.indexOf('const familyCards ='),
      modalSource.indexOf('const checkoutRoute ='),
    )

    expect(cards).toContain('isYearly.value === currentIsYearly.value')
    expect(cards).toContain("t('pricing.subscription.switch_to_yearly')")
    expect(modalSource).toContain("currentWorkspace.value?.is_yearly_plan")
  })

  it('swaps an existing subscription in place when only the interval changes', () => {
    const confirm = modalSource.slice(modalSource.indexOf('const confirmSelection ='))

    expect(confirm).toContain('isYearly.value !== currentIsYearly.value')
    expect(confirm).toContain('changeToFamily(currentPlan.value)')
  })

  it('prefers the effective plan owner cadence over a yearly co-admin flag', () => {
    expect(modalSource).toContain('const interval = currentWorkspace.value?.plan_billing_interval')
    expect(modalSource).toContain("return interval ? interval === 'yearly' : Boolean(currentWorkspace.value?.is_yearly_plan)")
  })

  it('always exposes the billing-cycle toggle on the confirmation step', () => {
    expect(modalSource).not.toContain('shouldShowUpsell')
    expect(modalSource).toContain("t('pricing.subscription.yearly_discount_toggle')")
  })

  it('carries the plan choice through registration for guests', () => {
    const selectHandler = modalSource.slice(
      modalSource.indexOf('const onSelectPlan ='),
      modalSource.indexOf('const contactUnlimited ='),
    )

    expect(selectHandler).toContain("query: { plan: family, yearly: isYearly.value ? 'true' : 'false' }")
  })
})

describe('SubscriptionModal query-client injection context', () => {
  const scriptBody = modalSource.slice(modalSource.indexOf('<script setup'))

  it('resolves the auth and workspace composables exactly once, in setup', () => {
    // Both wrap useQueryClient(), which throws outside an injection context.
    // Calling them after an await made a *successful* plan swap surface as a
    // generic "failed" toast.
    expect(scriptBody.match(/useAuth\(\)/g)).toHaveLength(1)
    expect(scriptBody.match(/useWorkspaces\(\)/g)).toHaveLength(1)

    const firstWatcher = scriptBody.indexOf('watch(broadcastData')
    expect(firstWatcher).toBeGreaterThan(-1)
    const setupHead = scriptBody.slice(0, firstWatcher)
    expect(setupHead).toContain('const auth = useAuth()')
    expect(setupHead).toContain('const { invalidateAll: invalidateAllWorkspaces } = useWorkspaces()')
  })

  it('never re-invokes them after an await or inside a callback', () => {
    const changePlan = modalSource.slice(
      modalSource.indexOf('async function changeToFamily'),
      modalSource.indexOf('const onSelectPlan ='),
    )

    expect(changePlan).not.toMatch(/useAuth\(\)|useWorkspaces\(\)/)
    expect(changePlan).toContain('invalidateUser()')
    expect(changePlan).toContain('invalidateAllWorkspaces()')
  })

  it('reports failure only when the swap request itself failed', () => {
    const changePlan = modalSource.slice(
      modalSource.indexOf('async function changeToFamily'),
      modalSource.indexOf('const onSelectPlan ='),
    )
    const afterRequest = changePlan.slice(changePlan.indexOf("useAlert().success"))

    // Cache refresh and confetti run after the success toast, so a throw there
    // can no longer be mistaken for a failed plan change.
    expect(afterRequest).not.toContain('שינוי המסלול נכשל')
    expect(changePlan.indexOf('שינוי המסלול נכשל')).toBeLessThan(
      changePlan.indexOf('invalidateUser()'),
    )
  })
})

describe('SubscriptionModal checkout-success reporting', () => {
  const successHandler = modalSource.slice(
    modalSource.indexOf("if (broadcastData.value.type === 'success')"),
    modalSource.indexOf('onMounted(() =>'),
  )

  it('reports access observation rather than a payment or referral conversion', () => {
    expect(successHandler).toContain("amplitude.logEvent('subscription.access_observed'")
    expect(successHandler).toContain("evidence_source: 'refetched_account'")
    expect(successHandler).not.toMatch(/logEvent\('subscribed'|pushEvent\('subscribed'|useGtm\(|rewardful/)
  })

  it('reads the refetched user rather than the stale pre-checkout cache', () => {
    // `user` still holds the free-tier record at this point: the vue-query
    // cache has only just been invalidated.
    expect(successHandler).toContain('const freshUser = userData?.data || userData')
    expect(successHandler).not.toContain('const freshUser = userData?.data || userData || user.value')
    expect(successHandler).not.toContain('freshUser?.email')
    expect(successHandler).toContain("selectedFamily === 'enterprise'")
  })

  it('never surfaces a post-payment refresh failure as a failed subscription', () => {
    // The payment already went through by the time this runs.
    const tail = successHandler.slice(successHandler.indexOf('authApi.user.get()'))
    expect(tail).toContain('.catch(')
    expect(tail.slice(0, tail.indexOf('.catch('))).not.toContain('useAlert().error')
  })

  it('keeps developer noise out of the production success path', () => {
    expect(successHandler).not.toContain('console.log')
  })
})

describe('SubscriptionModal price line in RTL', () => {
  const spanWith = (testId: string) => {
    const at = modalSource.indexOf(`data-testid="${testId}"`)
    const open = modalSource.lastIndexOf('<span', at)
    return modalSource.slice(open, modalSource.indexOf('>', at) + 1)
  }

  it('isolates each price so the struck one is read first with a gap', () => {
    // Two adjacent "₪35" "₪29" runs with no whitespace merge into one
    // left-to-right number run: the struck price landed after the real one,
    // touching it. bdi is not enough either: its auto direction turns the
    // me-2 gap into a right margin, on the outside.
    for (const testId of ['subscription-price-before', 'subscription-price-now']) {
      const tag = spanWith(testId)
      expect(tag).toContain('[unicode-bidi:isolate]')
      expect(tag).not.toMatch(/\bdir=/)
    }
    expect(spanWith('subscription-price-before')).toContain('me-2')
  })

  it('keeps a gap between the price and its billing period', () => {
    // Vue drops the line-break whitespace between the spans.
    expect(spanWith('subscription-price-period')).toMatch(/\bms-1\b/)
  })
})
