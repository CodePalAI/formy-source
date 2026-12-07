<template>
  <div
    dir="rtl"
    class="pp bg-white text-ink-800"
  >
    <!--
      One glance: start free, upgrade when needed; four plans, four prices,
      four lines each. The comparison and the questions stay folded below.
    -->
    <section
      id="pricing"
      class="pp-top"
      aria-labelledby="pricing-heading"
    >
      <div class="pp-w">
        <div class="pp-intro">
          <h1
            id="pricing-heading"
            class="pp-h1"
          >
            <span class="pp-ln">{{ t('pricing.page.title_lead') }}</span>{{ ' ' }}<span class="pp-ln">{{ t('pricing.page.title_rest') }}</span>
          </h1>
          <p
            v-if="formsUnlimited"
            class="pp-sub"
          >
            {{ t('pricing.page.sub') }}
          </p>
          <ContentProvenanceNote class="mx-auto mt-2 max-w-2xl text-sm leading-6 text-ink-600" :last-verified="pricingNoteCheckedAt" />
        </div>

        <PricingTiers
          id="plans"
          v-model="isYearly"
          class="pp-tiers"
          :cta-with-ref="ctaWithRef"
          source-surface="pricing_page"
          heading-level="h2"
          :org-quote-ref="isSelfHosted ? null : 'pricing_org_quote'"
          quote-controls="org-quote"
          :quote-expanded="quoteOpen"
          launcher-guard="#org-quote, .pp-trust, .pp-more__row"
          @quote="toggleQuote"
        />

        <!-- The callback form the Unlimited strip opens, right under it. -->
        <section
          v-if="!isSelfHosted"
          id="org-quote"
          ref="quotePanel"
          class="pp-quote"
          tabindex="-1"
          :hidden="!quoteOpen"
          :aria-label="t('pricing.org_quote.label')"
          data-testid="org-quote"
        >
          <PricingOrgCallbackForm
            source="pricing_org_callback"
            tone="light"
          />
        </section>

        <ul
          v-if="!isSelfHosted"
          class="pp-trust"
          :aria-label="t('pricing.trust.title')"
          data-testid="pricing-trust"
        >
          <li
            v-for="item in trustItems"
            :key="item.key"
            class="pp-trust__item"
          >
            <svg
              class="pp-trust__check text-emerald-700"
              viewBox="0 0 20 20"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            ><path d="M5 10.5l3.2 3.2L15 7" /></svg>
            <NuxtLink
              v-if="item.to"
              :to="item.to"
              class="pp-trust__link"
            >
              <PricingKeptText :text="item.text" />
            </NuxtLink>
            <span v-else><PricingKeptText :text="item.text" /></span>
          </li>
        </ul>
      </div>
    </section>

    <!-- Two ways on: the discount, and every capability side by side. -->
    <section
      v-if="!isSelfHosted"
      class="pp-more"
      :aria-label="t('pricing.links.label')"
    >
      <div class="pp-w">
        <div class="pp-more__row">
          <NuxtLink
            v-if="shouldGoDashboard"
            to="/discount-request"
            rel="nofollow"
            class="pp-textlink"
            data-testid="pricing-nonprofit-link"
          >
            {{ t('pricing.links.nonprofit') }}
            <svg
              v-bind="arrowIcon"
              aria-hidden="true"
            ><path d="M12 5l-5 5 5 5" /></svg>
          </NuxtLink>
          <NuxtLink
            v-else
            v-slot="{ href, navigate }"
            :to="discountRegisterTo"
            custom
          >
            <a
              :href="href"
              class="pp-textlink"
              data-testid="pricing-nonprofit-link"
              @click="registerForDiscount($event, navigate)"
            >
              {{ t('pricing.links.nonprofit') }}
              <svg
                v-bind="arrowIcon"
                aria-hidden="true"
              ><path d="M12 5l-5 5 5 5" /></svg>
            </a>
          </NuxtLink>
          <a
            href="#compare"
            class="pp-textlink"
            :class="compareOpen && 'is-open'"
            aria-controls="compare-fold"
            :aria-expanded="compareOpen ? 'true' : 'false'"
            data-testid="pricing-compare-toggle"
            @click="toggleCompare"
          >
            {{ t('pricing.links.compare') }}
            <svg
              v-bind="arrowIcon"
              class="pp-textlink__arrow"
              aria-hidden="true"
            ><path d="M12 5l-5 5 5 5" /></svg>
          </a>
        </div>

        <!-- In the server-rendered page whatever the state, so every row is in
             the document; folded until the visitor asks for it. -->
        <div
          id="compare-fold"
          class="pp-compare"
          :hidden="!compareOpen"
        >
          <PricingCompare
            :yearly="isYearly"
            :cta-with-ref="ctaWithRef"
            :org-quote-ref="isSelfHosted ? null : 'pricing_compare_enterprise'"
            source-surface="pricing_page"
          />
        </div>
      </div>
    </section>

    <!-- FAQ: the questions fold, and every answer stays in the document. -->
    <section
      id="faq"
      class="pp-faq"
      aria-labelledby="pricing-faq-title"
    >
      <div class="pp-w">
        <h2
          id="pricing-faq-title"
          class="pp-faq__title"
        >
          {{ t('pricing.faq.title') }}
        </h2>
        <div
          class="pp-faq__list"
          data-testid="pricing-faq"
        >
          <details
            v-for="q in faqItems"
            :id="q.id"
            :key="q.id"
            class="pp-faq__item"
          >
            <summary class="pp-faq__q">
              <!-- Older links to a section this answer replaced still land
                   here, and open it. -->
              <span
                v-for="alias in q.aliases || []"
                :id="alias"
                :key="alias"
                class="pp-faq__alias"
              />
              <span><PricingKeptText :text="q.question" /></span>
              <svg
                class="pp-faq__chevron"
                viewBox="0 0 20 20"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              ><path d="M5 8l5 5 5-5" /></svg>
            </summary>
            <div class="pp-faq__a">
              <!-- An answer may link a page ([text](/path)); every run keeps
                   a Hebrew prefix beside its Latin word or number. -->
              <p>
                <template
                  v-for="(part, index) in q.parts"
                  :key="index"
                >
                  <NuxtLink
                    v-if="part.type === 'link'"
                    :to="part.to"
                    class="pp-link"
                  ><PricingKeptText :text="part.text" /></NuxtLink>
                  <PricingKeptText
                    v-else
                    :text="part.text"
                  />
                </template>
              </p>
              <div
                v-if="q.id === 'faq-discount' && !isSelfHosted"
                class="pp-faq__actions"
              >
                <template v-if="!shouldGoDashboard">
                  <NuxtLink
                    v-slot="{ href, navigate }"
                    :to="discountRegisterTo"
                    custom
                  >
                    <a
                      :href="href"
                      class="pp-btn"
                      data-testid="pricing-nonprofit-register"
                      @click="registerForDiscount($event, navigate)"
                    >{{ t('pricing.nonprofit.cta_register') }}</a>
                  </NuxtLink>
                  <p class="pp-faq__aside">
                    {{ t('pricing.nonprofit.have_account') }}
                    <NuxtLink
                      to="/discount-request"
                      rel="nofollow"
                      class="pp-link"
                      data-testid="pricing-nonprofit-login"
                    >{{ t('pricing.nonprofit.cta_login') }}</NuxtLink>
                  </p>
                </template>
                <DiscountEligibilityNotice
                  v-else-if="discountView.state !== 'hidden'"
                  :enabled="shouldGoDashboard"
                  variant="pricing"
                  heading-tag="h3"
                  :context="{ sourceSurface: 'pricing_page' }"
                />
                <p
                  v-else-if="!discountLoading"
                  class="pp-faq__aside"
                >
                  {{ t('pricing.nonprofit.fallback') }}
                  <a
                    href="mailto:billing@formy.co.il"
                    class="pp-link"
                  ><bdi>billing{{ '@' }}formy.co.il</bdi></a>
                </p>
              </div>
            </div>
          </details>
        </div>
        <p
          v-if="whatsappUrl"
          class="pp-faq__more"
        >
          {{ t('pricing.faq.more') }}
          <a
            :href="whatsappUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="pp-link"
            data-testid="pricing-whatsapp"
          >{{ t('pricing.faq.whatsapp') }}<span class="sr-only">{{ ' ' + t('pricing.faq.new_window') }}</span></a>
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { PRICING_NOTE_CHECKED_AT } from '~/data/seo/hub-note-dates.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PricingTiers from '~/components/pricing/Tiers.vue'
import PricingCompare from '~/components/pricing/PricingCompare.vue'
import PricingOrgCallbackForm from '~/components/pricing/PricingOrgCallbackForm.vue'
import PricingKeptText from '~/components/pricing/PricingKeptText.vue'
import DiscountEligibilityNotice from '~/components/pricing/discount/DiscountEligibilityNotice.vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { usePricingTiers } from '~/composables/usePricingTiers'
import { useDiscountEligibility } from '~/composables/query/useDiscountEligibility'
import { buildPricingTierOffers } from '~/lib/seo/pricing-offers.js'
import { checkoutTrialRule, pricingTrialPromise } from '~/lib/billing/checkout-trial'
import { formatBulletList, formsAndResponsesUnlimitedOnEveryPlan } from '~/lib/billing/plan-marketing'
import { helpRichTextPlain, parseHelpRichText } from '~/lib/help/rich-text.js'
import { whatsappContactUrl } from '~/lib/support/whatsapp.js'

definePageMeta({
  layout: 'default',
})

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const dashboardTargetName = computed(() => (router.hasRoute('home') ? 'home' : 'forms-create'))
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
// Read once, in setup: these flags never change while a page is open, and a
// composable called later from inside a computed has no Nuxt instance to
// reach (the structured data below is resolved after the render).
const selfHostedFlag = !!useFeatureFlag('self_hosted', false)
const publicRegistrationFlag = !!useFeatureFlag('allow_public_registration', false)
const isSelfHosted = computed(() => selfHostedFlag && !publicRegistrationFlag)
// Connecting Claude or ChatGPT (MCP) is switched per installation, never per
// plan: NUXT_PUBLIC_MCP_ENABLED, from Terraform's mcp_enabled.
const mcpEnabled = computed(() => [true, 'true'].includes(runtimeConfig.public.mcp?.enabled))

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) return { to: { name: dashboardTargetName.value } }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: 'pricing_hero' } } }
  return { to: { name: 'register', query: { ref: 'pricing_hero' } } }
})

const ctaWithRef = (refName) => {
  const base = primaryCta.value.to
  if (typeof base === 'string') return { path: base, query: { ref: refName } }
  return { ...base, query: { ...(base.query || {}), ref: refName } }
}

// The cycle the cards show, shared with the comparison table.
const isYearly = ref(true)

// Same cards the page renders, reused to build the schema.org offers so the
// structured data can never advertise a price the page does not show.
const tiers = usePricingTiers()
const { tiersByKey, matrix: planMatrix } = usePlanMatrix()

// The sub line is a claim about every plan, so it holds only while the
// matrix still leaves forms and responses unmetered everywhere.
const formsUnlimited = computed(() => formsAndResponsesUnlimitedOnEveryPlan(tiersByKey.value))

const trustItems = computed(() => [
  { key: 'no_card', text: t('pricing.trust.no_card') },
  { key: 'cancel', text: t('pricing.trust.cancel') },
  { key: 'refund', text: t('pricing.trust.refund'), to: '/refund-policy' },
  { key: 'vat', text: t('pricing.trust.vat') },
])

const arrowIcon = {
  viewBox: '0 0 20 20',
  width: 16,
  height: 16,
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2.2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
}

const whatsappUrl = whatsappContactUrl('היי, יש לי שאלה על המסלולים של Formy')

// ── The nonprofit and student discount ─────────────────────────────────
// A guest goes through sign-up straight to the request; a signed-in visitor
// asks from the app, or sees where their request stands.
const discountRegisterTo = { name: 'register', query: { ref: 'pricing_nonprofit' } }
const registerForDiscount = (event, navigate) => {
  // Read by the post-auth redirect, which takes a brand-new account to the
  // request rather than to form creation (lib/auth/post-auth-destination.js).
  useCookie('intended_url').value = '/discount-request'
  navigate(event)
}
const { view: discountView, isLoading: discountLoading } = useDiscountEligibility({ enabled: computed(() => shouldGoDashboard.value) })

// ── FAQ ─────────────────────────────────────────────────────────────────
const planName = key => t(`pricing.plans.tiers.${key}.name`)
const trialPlans = families => (families.length === 3
  ? t('pricing.promise.all_paid_plans')
  : t('pricing.promise.some_paid_plans', { plans: formatBulletList(families.map(planName)) }))

// Answered whatever the state, so the page never leaves the question open,
// and as the standing rule rather than for the cycle on screen: a monthly-only
// trial is not denied while the annual prices happen to be showing.
const trialAnswer = computed(() => {
  const rule = isSelfHosted.value ? null : checkoutTrialRule({ matrix: planMatrix.value })
  const plan = isSelfHosted.value ? null : pricingTrialPromise({ matrix: { ...planMatrix.value, trial: null } })
  if (rule) {
    const cycle = rule.intervals.length === 1 ? t(`pricing.faq.items.trial.cycle_${rule.intervals[0]}`) : ''
    return t('pricing.faq.items.trial.checkout_answer', { days: rule.days, plans: trialPlans(rule.families), cycle })
  }
  if (plan?.kind === 'plan') {
    const items = plan.withheld.map(key => t(`dashboard.plan_trial.offer.withheld_items.${key}`))
    const except = items.length ? t('pricing.faq.items.trial.plan_answer_except', { items: formatBulletList(items) }) : ''
    return t('pricing.faq.items.trial.plan_answer', { days: plan.days, plan: planName(plan.tier), except })
  }
  return t('pricing.faq.items.trial.none_answer')
})

// The annual pools quoted from the matrix, so the answer moves with a limit.
const formatCount = value => Number(value).toLocaleString('en-US')
const annualAnswer = computed(() => {
  const pool = key => formatCount((tiersByKey.value?.[key]?.signedLimit || 0) * 12)
  return t('pricing.faq.items.annual.answer', {
    lite: pool('lite'),
    basic: pool('basic'),
    pro: pool('pro'),
    free: formatCount(tiersByKey.value?.free?.signedLimit || 0),
  })
})

// An answer may link a page with the help center's markup, [text](/path)
// (lib/help/rich-text.js). The page renders its parts; the structured data
// carries the same words without the markup.
const faqItem = item => ({ ...item, parts: parseHelpRichText(item.answer), answer: helpRichTextPlain(item.answer) })

const faqItems = computed(() => [
  { id: 'faq-free', question: t('pricing.faq.items.free.question'), answer: t('pricing.faq.items.free.answer') },
  { id: 'faq-signed-docs', question: t('pricing.faq.items.signed_docs.question'), answer: t('pricing.faq.items.signed_docs.answer') },
  { id: 'faq-quota-counts', question: t('pricing.faq.items.quota_counts.question'), answer: t('pricing.faq.items.quota_counts.answer') },
  { id: 'faq-trial', question: t('pricing.faq.items.trial.question'), answer: trialAnswer.value },
  { id: 'faq-annual', question: t('pricing.faq.items.annual.question'), answer: annualAnswer.value },
  { id: 'faq-seats', question: t('pricing.faq.items.seats.question'), answer: t('pricing.faq.items.seats.answer') },
  ...(mcpEnabled.value ? [{ id: 'faq-ai-assistants', question: t('pricing.faq.items.ai_assistants.question'), answer: t('pricing.faq.items.ai_assistants.answer') }] : []),
  { id: 'faq-discount', aliases: ['nonprofit-discount'], question: t('pricing.faq.items.discount.question'), answer: t('pricing.faq.items.discount.answer') },
  { id: 'faq-cancel', question: t('pricing.faq.items.cancel.question'), answer: t('pricing.faq.items.cancel.answer') },
  ...(isSelfHosted.value ? [] : [{ id: 'faq-checkout', aliases: ['before-you-pay'], question: t('pricing.faq.items.payment.question'), answer: t('pricing.faq.items.payment.answer') }]),
].map(faqItem))

// ── Folds and the links that open them ──────────────────────────────────
const quoteOpen = ref(false)
const compareOpen = ref(false)
const quotePanel = ref(null)

const prefersReducedMotion = () => typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const scrollBehavior = () => (prefersReducedMotion() ? 'auto' : 'smooth')

const toggleQuote = () => {
  quoteOpen.value = !quoteOpen.value
  if (!quoteOpen.value) return
  nextTick(() => quotePanel.value?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() }))
}

const toggleCompare = (event) => {
  event?.preventDefault?.()
  compareOpen.value = !compareOpen.value
  if (!compareOpen.value) return
  nextTick(() => document.getElementById('compare')?.scrollIntoView({ block: 'start', behavior: scrollBehavior() }))
}

// A link to a fold, an answer or an older section opens it: on arrival and
// on every in-page jump.
const openTarget = (hash, { behavior = 'auto' } = {}) => {
  const id = decodeURIComponent(String(hash || '').replace(/^#/, ''))
  if (!id) return
  if (id === 'org-quote') {
    if (isSelfHosted.value) return
    quoteOpen.value = true
  }
  if (id === 'compare' || id === 'compare-fold') compareOpen.value = true
  nextTick(() => {
    const target = document.getElementById(id)
    if (!target) return
    const answer = target.tagName === 'DETAILS' ? target : target.closest('details')
    if (answer) answer.open = true
    const focusable = answer || target
    focusable.scrollIntoView({ block: 'start', behavior })
    if (id === 'org-quote') target.focus({ preventScroll: true })
  })
}

const onHashChange = () => openTarget(window.location.hash, { behavior: scrollBehavior() })
onMounted(() => {
  openTarget(route.hash || window.location.hash)
  window.addEventListener('hashchange', onHashChange)
})
onBeforeUnmount(() => window.removeEventListener('hashchange', onHashChange))
watch(() => route.hash, hash => openTarget(hash, { behavior: scrollBehavior() }))

// SEO -----------------------------------------------------------------
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/pricing` : '/pricing'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const refundPolicyUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/refund-policy` : '/refund-policy'))

const seoTitle = computed(() => `${t('pricing.seo_title')} | ${appName.value}`)
const seoDescription = computed(() => t('pricing.seo_description'))

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: () => `${appName.value} — ${t('pricing.seo_title')}`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
})

// Map a marketing card to schema.org Offers. Paid tiers emit one Offer per
// billing cycle, and every card states both of its prices whichever cycle is
// on screen (`tierCyclePrices`, shared with the cards), so each offer restates
// a price in the server HTML. Contact-priced tiers have no public offer.
const merchantReturnPolicy = computed(() => ({
  '@type': 'MerchantReturnPolicy',
  applicableCountry: 'IL',
  returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
  merchantReturnDays: 14,
  returnFees: 'https://schema.org/FreeReturn',
  refundType: 'https://schema.org/FullRefund',
  merchantReturnLink: refundPolicyUrl.value,
}))
const digitalDeliveryDetails = computed(() => ({
  '@type': 'OfferShippingDetails',
  shippingDestination: {
    '@type': 'DefinedRegion',
    addressCountry: 'IL',
  },
  shippingRate: {
    '@type': 'MonetaryAmount',
    value: '0',
    currency: 'ILS',
  },
  deliveryTime: {
    '@type': 'ShippingDeliveryTime',
    handlingTime: {
      '@type': 'QuantitativeValue',
      minValue: 0,
      maxValue: 0,
      unitCode: 'DAY',
    },
    transitTime: {
      '@type': 'QuantitativeValue',
      minValue: 0,
      maxValue: 0,
      unitCode: 'DAY',
    },
  },
}))
const tierOffers = (tier) => buildPricingTierOffers(tier, {
  canonicalUrl: canonicalUrl.value,
  monthlyLabel: t('pricing.billing_cycle.monthly'),
  yearlyLabel: t('pricing.billing_cycle.yearly'),
  returnPolicy: merchantReturnPolicy.value,
  shippingDetails: digitalDeliveryDetails.value,
})

useHead({
  link: [{ rel: 'canonical', href: canonicalUrl, key: 'canonical' }],
  script: [
    {
      type: 'application/ld+json',
      key: 'pricing-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        mainEntity: faqItems.value.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
        inLanguage: 'he-IL',
        ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'pricing-product-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Product',
        '@id': `${canonicalUrl.value}#product`,
        name: appName.value,
        description: seoDescription.value,
        url: canonicalUrl.value,
        inLanguage: 'he-IL',
        brand: { '@type': 'Brand', name: appName.value },
        offers: tiers.value.flatMap(tierOffers),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'pricing-breadcrumb-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl.value}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: appName.value,
            item: seoOrigin.value ? `${seoOrigin.value}/` : '/',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: t('pricing.seo_title'),
            item: canonicalUrl.value,
          },
        ],
      })),
    },
  ],
})

const pricingNoteCheckedAt = PRICING_NOTE_CHECKED_AT
</script>

<style scoped>
.pp {
  -webkit-font-smoothing: antialiased;
}

.pp-w {
  max-width: 73.75rem;
  margin-inline: auto;
  padding-inline: 1rem;
}

@media (min-width: 768px) {
  .pp-w {
    padding-inline: 1.5rem;
  }
}

/* ── The first screen ─────────────────────────────────────────────────── */

.pp-top {
  padding-block: 1.875rem 2.25rem;
  background: #fff;
}

.pp-intro {
  max-width: 62.5rem;
  margin-inline: auto;
  text-align: center;
}

.pp-h1 {
  margin: 0;
  color: var(--color-ink-950);
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.18;
  text-wrap: balance;
}

/* Each sentence stays whole: one line from 1024px, two below it. */
.pp-ln {
  display: inline-block;
}

.pp-sub {
  margin: 0.5rem 0 0;
  color: var(--color-ink-600);
  font-size: 1rem;
  line-height: 1.6;
}

.pp-tiers {
  margin-top: 1.125rem;
}

.pp-quote {
  margin-top: 0.75rem;
  scroll-margin-top: 7rem;
}

.pp-quote:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 4px;
  border-radius: 1rem;
}

.pp-trust {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: 0.5rem 1rem;
  margin: 1.75rem 0 0;
  padding: 0;
  color: var(--color-ink-600);
  font-size: 0.8125rem;
  list-style: none;
}

.pp-trust__item {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
}

.pp-trust__check {
  flex: none;
}

/* A 44px target that leaves the row's line box as it is. */
.pp-trust__link {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  margin-block: -0.6875rem;
  color: inherit;
  text-decoration: underline;
  text-decoration-color: var(--color-ink-300);
  text-underline-offset: 4px;
}

@media (hover: hover) and (pointer: fine) {
  .pp-trust__link:hover {
    color: var(--color-ink-900);
    text-decoration-color: currentColor;
  }
}

.pp-trust__link:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

@media (min-width: 768px) {
  .pp-top {
    padding-block: 4.5rem 3.5rem;
  }

  .pp-h1 {
    font-size: 3.5rem;
    line-height: 1.08;
  }

  .pp-sub {
    margin-top: 0.875rem;
    font-size: 1.1875rem;
  }

  .pp-tiers {
    margin-top: 1.75rem;
  }

  .pp-trust {
    justify-content: center;
    gap: 0.5rem 1.5rem;
    font-size: 0.875rem;
  }
}

/* ── The links row and the folded comparison ─────────────────────────── */

.pp-more {
  padding-block: 2.25rem 2.5rem;
  border-top: 1px solid var(--color-ink-100);
  background: #fff;
}

.pp-more__row {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
}

.pp-textlink {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  color: var(--color-brand-700);
  font-size: 1rem;
  font-weight: 600;
}

.pp-textlink:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

@media (hover: hover) and (pointer: fine) {
  .pp-textlink:hover {
    color: var(--color-brand-800);
  }
}

/* Open, the comparison link's arrow turns to point at what it opened. */
.pp-textlink__arrow {
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.pp-textlink.is-open .pp-textlink__arrow {
  transform: rotate(-90deg);
}

.pp-compare {
  margin-top: 1.5rem;
}

@media (min-width: 768px) {
  .pp-more__row {
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem 2.5rem;
  }
}

/* ── FAQ ──────────────────────────────────────────────────────────────── */

.pp-faq {
  padding-block: 2.75rem 3.5rem;
  border-top: 1px solid var(--color-ink-100);
  background: var(--color-surface-muted);
}

.pp-faq__title {
  margin: 0;
  color: var(--color-ink-900);
  font-size: 1.375rem;
  font-weight: 700;
  text-align: center;
}

.pp-faq__list {
  max-width: 47.5rem;
  margin: 1.75rem auto 0;
  border-top: 1px solid var(--color-ink-200);
}

.pp-faq__item {
  border-bottom: 1px solid var(--color-ink-200);
  scroll-margin-top: 7rem;
}

.pp-faq__q {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 3.5rem;
  color: var(--color-ink-900);
  font-size: 1rem;
  font-weight: 600;
  list-style: none;
  cursor: pointer;
}

.pp-faq__q::-webkit-details-marker {
  display: none;
}

.pp-faq__q:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

/* An older anchor's landing point, sized to nothing. */
.pp-faq__alias {
  position: absolute;
  inset-block-start: 0;
  width: 0;
  height: 0;
  scroll-margin-top: 7rem;
}

.pp-faq__chevron {
  flex: none;
  color: var(--color-ink-500);
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.pp-faq__item[open] > .pp-faq__q .pp-faq__chevron {
  transform: rotate(180deg);
}

.pp-faq__a {
  padding-bottom: 1.25rem;
  color: var(--color-ink-600);
  line-height: 1.75;
}

.pp-faq__a p {
  margin: 0;
}

.pp-faq__actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.5rem;
  margin-top: 1rem;
}

.pp-faq__aside {
  margin: 0;
  font-size: 0.9375rem;
}

.pp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 2.75rem;
  padding-inline: 1.25rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 9999px;
  background-color: #fff;
  color: var(--color-ink-800);
  font-size: 0.9375rem;
  font-weight: 600;
  transition:
    transform 160ms cubic-bezier(0.23, 1, 0.32, 1),
    background-color 200ms ease,
    border-color 200ms ease;
}

.pp-btn:active {
  transform: scale(0.97);
}

.pp-btn:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .pp-btn:hover {
    border-color: var(--color-brand-300);
    background-color: var(--color-brand-50);
  }
}

.pp-link {
  color: var(--color-brand-700);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 4px;
}

.pp-link:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

.pp-faq__more {
  margin: 1.5rem 0 0;
  color: var(--color-ink-600);
  text-align: center;
}

@media (min-width: 768px) {
  .pp-faq {
    padding-block: 4rem 5rem;
  }

  .pp-faq__title {
    font-size: 1.75rem;
  }

  .pp-faq__q {
    min-height: 3.75rem;
    font-size: 1.0625rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pp-faq__chevron,
  .pp-textlink__arrow,
  .pp-btn {
    transition: none;
  }

  .pp-btn:active {
    transform: none;
  }
}
</style>
