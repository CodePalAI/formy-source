import { computed, toValue } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { checkoutTrialDays, pricingTrialPromise } from '~/lib/billing/checkout-trial'
import { formatBulletList } from '~/lib/billing/plan-marketing'

/**
 * usePlanCta — what a plan's call to action says, where it goes, and what a
 * click does. Shared by the pricing cards and the comparison table, so the
 * button a visitor presses behaves the same wherever the plan was offered.
 *
 * Presentation stays with the page: the guest destination comes from the
 * caller's `ctaWithRef` (which the marketing pages personalise after hydration).
 * Authentication is read here only at action time: a signed-in visitor belongs
 * in the Paddle checkout modal, not on the dashboard home a register link would
 * send them to.
 *
 * Options may be plain values, refs or getters.
 *
 * @param {object} options
 * @param {boolean|import('vue').Ref<boolean>|(() => boolean)} options.yearly
 * @param {Function|(() => Function)} options.ctaWithRef builds the guest destination for a ref
 * @param {object|(() => object)} [options.contactTo] where a contact-priced plan points without a band
 * @param {string|(() => string)} [options.sourceSurface] analytics attribution for the in-app checkout
 */
export function usePlanCta({
  yearly,
  ctaWithRef,
  contactTo = () => ({ path: '/', hash: '#contact' }),
  sourceSurface = 'pricing_page',
} = {}) {
  const { t, locale } = useI18n()
  const checkoutEvidence = useCheckoutEvidence()

  const { isAuthenticated, isLocalActorMode } = useCurrentActor()
  const isSignedIn = computed(() => isLocalActorMode.value || isAuthenticated.value)

  // The first-time-buyer trial, promised only to a guest: every account they
  // could create qualifies. A signed-in visitor is told in the plan modal,
  // which knows whether their account still does.
  const { matrix: planMatrix } = usePlanMatrix()
  const trialDays = tier => (isSignedIn.value || !tier?.upgradeIntent ? null : checkoutTrialDays({
    matrix: planMatrix.value,
    family: tier.upgradeIntent,
    interval: toValue(yearly) ? 'yearly' : 'monthly',
    guest: true,
  }))

  // The line under a card's button: the trial a guest can actually get on
  // that plan, whether the checkout opens with one or the account can start
  // one from inside the app after its first form.
  const cardTrialDays = (tier) => {
    if (isSignedIn.value || !tier?.upgradeIntent) return null
    const offer = pricingTrialPromise({ matrix: planMatrix.value, yearly: Boolean(toValue(yearly)) })
    if (offer?.kind === 'checkout') return offer.families.includes(tier.upgradeIntent) ? offer.days : null
    if (offer?.kind === 'plan') return offer.tier === tier.upgradeIntent ? offer.days : null
    return null
  }

  // The words on that line. A checkout trial opens the whole plan; the plan
  // trial started inside the account holds a few features back, and the card
  // names them as the pricing FAQ does, next to the lines that list them.
  const cardTrialNote = (tier) => {
    const days = cardTrialDays(tier)
    if (!days) return ''
    const offer = pricingTrialPromise({ matrix: planMatrix.value, yearly: Boolean(toValue(yearly)) })
    const withheld = offer?.kind === 'plan' ? offer.withheld : []
    if (!withheld.length) return t('pricing.cards.trial', { days })
    const items = withheld.map(key => t(`dashboard.plan_trial.offer.withheld_items.${key}`))
    return t('pricing.cards.trial_plan', { days, items: formatBulletList(items, toValue(locale)) })
  }

  // Which pricing CTA sent a visitor to the organisation band; the callback
  // request carries it as `source_cta`.
  const orgQuoteSource = useState('org-quote-source', () => null)

  const ctaLabel = (tier) => {
    if (tier.isContactSales) return t('pricing.cards.strip.cta')
    if (tier.isFree) return t('pricing.cards.cta.free')
    return t('pricing.cards.cta.paid', { plan: tier.name })
  }

  const ctaTarget = (tier, refName = tier.ref) => {
    if (tier.isContactSales) return toValue(contactTo)

    const base = toValue(ctaWithRef)(refName)
    if (!tier.upgradeIntent || typeof base === 'string') return base

    // Guests keep their plan choice through registration so the post-auth
    // redirect drops them into the right checkout instead of the default
    // landing page.
    return {
      ...base,
      query: {
        ...(base.query || {}),
        plan: tier.upgradeIntent,
        yearly: toValue(yearly) ? 'true' : 'false',
      },
    }
  }

  // A modified or non-primary click is the browser's (new tab, new window).
  const isPlainClick = event => !event
    || (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && (event.button ?? 0) === 0)

  const onCtaClick = async (tier, event, navigate) => {
    if (!isPlainClick(event)) return
    if (!tier.upgradeIntent) return navigate?.(event)
    const surface = toValue(sourceSurface)
    const isYearly = Boolean(toValue(yearly))
    checkoutEvidence.track('checkout.plan_selected', {
      provider: 'paddle',
      flow: 'new_subscription',
      plan_family: tier.upgradeIntent,
      billing_interval: isYearly ? 'yearly' : 'monthly',
      source_surface: surface,
      gate: `${surface}_cta`,
    }, surface === 'home_pricing' ? '/' : '/pricing')
    if (!isSignedIn.value) return navigate?.(event)

    // The modal stack is imported on click so it stays out of the marketing
    // bundle, where almost every visitor is a guest who will never open it.
    // A tab left open across a deploy may no longer find that code; a fresh
    // load of this page picks up the live build, so the next click works.
    event?.preventDefault?.()
    const modals = await import('~/composables/useAppModals').catch((error) => {
      console.warn('[plan-cta] Reloading: the checkout code did not load.', error)
      reloadNuxtApp({ persistState: true })
      return null
    })
    if (!modals) return
    const { openSubscriptionModal } = modals.useAppModals()
    openSubscriptionModal({
      plan: tier.upgradeIntent,
      yearly: isYearly,
      sourceSurface: surface,
      gate: `${surface}_cta`,
    })
  }

  /** The organisation band is the target; remember which CTA sent the visitor. */
  const onQuoteClick = (refName) => {
    orgQuoteSource.value = refName
  }

  return { isSignedIn, trialDays, cardTrialDays, cardTrialNote, ctaLabel, ctaTarget, onCtaClick, onQuoteClick }
}
