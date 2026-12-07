<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-5xl', header: 'sr-only' }"
    :title="modalTitle"
    :description="modalDescription"
    :close="false"
  >
    <template #body>
      <div class="relative overflow-hidden">
        <UButton
          class="absolute end-1 top-1 z-10"
          color="neutral"
          variant="ghost"
          square
          icon="i-heroicons-x-mark"
          :aria-label="t('common.close')"
          :title="t('common.close')"
          @click="closeModal"
        />
        <p
          v-if="billingContextNotice"
          class="mx-4 mb-4 mt-10 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
          role="status"
        >
          {{ billingContextNotice }}
        </p>
        <div class="w-full">
            <!-- The no-card trial, just started from the row under the plans.
                 What was asked for is open now, so the plans step aside. -->
            <div
              v-if="currentStep === 1 && trialAccepted"
              class="flex flex-col items-center px-4 pb-4 pt-12 text-center sm:pt-10"
              data-testid="subscription-trial-accepted"
            >
              <span
                class="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"
                aria-hidden="true"
              >
                <UIcon name="i-heroicons-check-circle" class="size-6" />
              </span>
              <h2
                ref="trialAcceptedHeading"
                tabindex="-1"
                class="mt-4 text-xl font-semibold text-ink-900 text-balance focus:outline-none"
              >
                {{ trialAcceptedTitle }}
              </h2>
              <p class="mt-2 max-w-[52ch] text-base leading-7 text-ink-600 text-pretty">
                {{ hasExplicitRequirement
                  ? t('dashboard.plan_trial.offer.gate_accepted_wall')
                  : t('dashboard.plan_trial.offer.gate_accepted_plan', { plan: trialPlanName }) }}
                {{ t('dashboard.plan_trial.offer.gate_accepted_followup') }}
              </p>
              <p
                v-if="trialAcceptedWithheld"
                class="mt-2 max-w-[52ch] text-sm leading-6 text-ink-500 text-pretty"
              >
                {{ trialAcceptedWithheld }}
              </p>
              <UButton
                class="mt-6 min-h-11 justify-center px-6"
                :label="t('dashboard.plan_trial.offer.gate_continue')"
                data-testid="subscription-trial-continue"
                @click="closeModal"
              />
            </div>
            <div
              v-else-if="currentStep === 1"
              class="flex flex-col items-center px-4 rounded-2xl relative"
            >
              <div class="mt-2 flex w-[591px] max-w-full flex-col text-center max-md:mt-8">
                <img
                  src="/img/subscription-modal-icon.svg"
                  :alt="t('pricing.subscription.icon_alt')"
                  class="aspect-[0.98] w-16 max-w-full self-center"
                >
                <section class="mt-1 flex flex-col max-md:max-w-full">
                  <h1 class="text-2xl font-bold tracking-tight leading-9 text-slate-800 max-md:max-w-full">
                    {{ modalTitle }}
                  </h1>
                  <div
                    v-if="activeFormsQuota"
                    class="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-start ring-1 ring-inset ring-amber-200"
                    role="status"
                  >
                    <div class="flex items-center justify-between gap-4">
                      <div class="flex min-w-0 items-center gap-3">
                        <Icon
                          name="heroicons:exclamation-circle-20-solid"
                          class="h-5 w-5 shrink-0 text-amber-700"
                          aria-hidden="true"
                        />
                        <div class="min-w-0">
                          <p class="text-sm font-semibold text-amber-950">
                            {{ t('plan_limits.quota_label', { plan: currentPlanLabel }) }}
                          </p>
                          <p class="mt-0.5 text-xs leading-5 text-amber-800">
                            {{ t('plan_limits.quota_usage', { current: limit_current, limit: limit_max }) }}
                          </p>
                        </div>
                      </div>
                      <span
                        dir="ltr"
                        class="shrink-0 text-lg font-semibold tabular-nums text-amber-950"
                      >{{ limit_current }} / {{ limit_max }}</span>
                    </div>
                    <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-amber-200" aria-hidden="true">
                      <div
                        class="h-full rounded-full bg-amber-600"
                        :style="quotaProgressStyle"
                      />
                    </div>
                  </div>
                  <p class="mt-2 text-base leading-6 text-slate-500 max-md:max-w-full">
                    {{ modalDescription }}
                  </p>
                </section>
              </div>
              <div v-if="!requiresEnterprise" class="mb-3 mt-5 flex items-center justify-center">
                <MonthlyYearlySelector
                  v-model="isYearly"
                />
              </div>
              <section class="flex flex-col w-full max-w-[820px] max-md:max-w-full">
                <div
                  v-if="requiresEnterprise"
                  class="mx-auto flex max-w-xl flex-col items-center rounded-xl border border-brand-200 bg-brand-50 px-6 py-6 text-center"
                >
                  <Icon
                    name="heroicons:building-office-2"
                    class="h-7 w-7 text-brand-700"
                    aria-hidden="true"
                  />
                  <h2 class="mt-3 text-lg font-semibold text-slate-900">
                    {{ t('pricing.subscription.unlimited_required_title') }}
                  </h2>
                  <p class="mt-2 max-w-md text-sm leading-6 text-slate-600">
                    {{ t('pricing.subscription.unlimited_required_description') }}
                  </p>
                  <UButton
                    class="mt-5"
                    icon="i-heroicons-chat-bubble-left-right"
                    :label="t('pricing.subscription.contact_unlimited')"
                    @click="contactUnlimited"
                  />
                </div>
                <div
                  v-else-if="showFamilyCards"
                  class="grid grid-cols-3 gap-4 max-md:grid-cols-1"
                >
                  <article
                    v-for="fam in familyCards"
                    :key="fam.key"
                    class="relative flex min-h-full flex-col rounded-2xl border bg-white p-4 transition-colors"
                    :class="fam.recommended
                      ? 'border-brand-500 ring-1 ring-brand-500'
                      : 'border-slate-200 hover:border-slate-300'"
                  >
                    <span
                      v-if="fam.recommended"
                      class="absolute -top-3 start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 whitespace-nowrap rounded-full bg-brand-600 px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      {{ t('pricing.subscription.recommended') }}
                    </span>
                    <div class="min-h-11 text-start">
                      <h2 class="text-base font-semibold text-brand-700">
                        {{ fam.name }}
                      </h2>
                      <p class="mt-1 text-sm text-slate-500">
                        {{ fam.tagline }}
                      </p>
                    </div>
                    <div class="mt-3 flex items-baseline gap-1.5 text-start">
                      <p class="text-4xl font-bold tracking-tight text-slate-950 tabular-nums">
                        {{ isYearly ? fam.yearlyLabel : fam.monthlyLabel }}
                      </p>
                      <p class="text-sm font-medium text-slate-500">
                        {{ t('pricing.subscription.per_month_short') }}
                      </p>
                    </div>
                    <p class="mt-1 text-start text-xs text-slate-500">
                      {{ isYearly ? t('pricing.subscription.billed_yearly') : t('pricing.subscription.billed_monthly') }}
                    </p>
                    <p
                      v-if="fam.trialDays"
                      class="mt-1 text-start text-xs font-semibold text-emerald-700"
                      data-testid="subscription-trial-line"
                    >
                      {{ t('pricing.subscription.trial_line', { days: fam.trialDays }) }}
                    </p>
                    <ul class="mt-4 flex-1 space-y-2 text-start">
                      <li
                        v-for="item in fam.benefits"
                        :key="item"
                        class="flex items-start gap-2 text-sm leading-5 text-slate-700"
                      >
                        <Icon
                          name="i-lucide-check"
                          class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
                          aria-hidden="true"
                        />
                        <span>{{ item }}</span>
                      </li>
                    </ul>
                    <TrackClick
                      :name="isSelfServeSubscribed ? 'upgrade_modal_change_plan' : 'upgrade_modal_start_trial'"
                      :properties="{ plan: fam.key, period: isYearly ? 'yearly' : 'monthly' }"
                      class="mt-4 w-full"
                    >
                      <UButton
                        block
                        class="justify-center w-full"
                        :variant="fam.isCurrent ? 'soft' : (fam.recommended ? 'solid' : 'outline')"
                        :color="fam.isCurrent ? 'neutral' : 'primary'"
                        :loading="pendingFamily === fam.key && (loading || changePlanLoading)"
                        :disabled="fam.isCurrent || !fam.meetsRequirement || loading || changePlanLoading || !!billingContextNotice"
                        :label="fam.ctaLabel"
                        @click.prevent="onSelectPlan(fam.key)"
                      />
                    </TrackClick>
                  </article>
                </div>
                <div
                  v-else
                  class="flex justify-center"
                >
                  <UButton
                    :loading="billingLoading"
                    :to="{ name: 'redirect-billing-portal' }"
                    target="_blank"
                    class="h-10 px-6 inline-flex items-center rounded-lg text-sm font-semibold justify-center"
                    :label="t('pricing.subscription.manage_plan')"
                  />
                </div>
              </section>
              <p
                v-if="showFamilyCards && !requiresEnterprise"
                class="mt-4 text-center text-xs leading-5 text-slate-500"
              >
                {{ t('pricing.subscription.meter_footnote') }}
              </p>
              <!-- Secondary on purpose: under the plans, never above them, and
                   only when the trial would open what was just asked for. -->
              <PlanTrialGateOffer
                v-if="showFamilyCards && !requiresEnterprise && !billingContextNotice && !isSelfServeSubscribed"
                class="mt-6 w-full max-w-[820px]"
                :scenario="scenario"
                :plan="plan"
                :workspace="currentWorkspace"
                surface="plan_gate"
                @accepted="onTrialAccepted"
              />
              <footer
                class="mt-5 justify-center py-1.5 text-center text-base font-medium leading-6 text-brand-600"
              >
                <UButton
                  class="font-bold"
                  :to="{ name: 'pricing' }"
                  :trailing-icon="forwardArrowIcon"
                  variant="link"
                  :label="t('pricing.subscription.compare_all_plans')"
                  @click="closeModal"
                />
                <!-- A question before paying used to have nowhere to go but
                     away. A person is one tap away instead. -->
                <a
                  v-if="whatsappUrl"
                  :href="whatsappUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mt-1 flex min-h-11 items-center justify-center gap-1.5 text-sm font-medium text-slate-600 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                  data-testid="subscription-whatsapp"
                  @click="amplitude.logEvent('subscription_modal_whatsapp_click', { plan: currentPlan })"
                >
                  <UIcon name="i-lucide-message-circle" class="size-4" aria-hidden="true" />
                  {{ t('pricing.subscription.whatsapp_question') }}
                </a>
              </footer>
            </div>
            <section
              v-else-if="currentStep === 2"
              class="flex flex-col items-center px-6 pb-4 bg-white rounded-2xl w-full"
            >
              <div class="flex gap-2 max-md:flex-wrap">
                <div class="flex justify-center items-center p-2 rounded-[1000px]">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="md"
                    :icon="backChevronIcon"
                    :aria-label="t('pricing.subscription.back')"
                    @click.prevent="goBackToStep1"
                  />
                </div>
                <h1 class="my-auto flex-1 text-center text-xl font-bold leading-8 text-slate-800 max-md:max-w-full">
                  {{ isSelfServeSubscribed ? t('pricing.subscription.confirm_change_title') : t('pricing.subscription.confirm_title') }}
                </h1>
              </div>
              <div class="flex-grow w-full max-w-sm">
                <div
                  class="bg-brand-50 rounded-md p-4 border border-brand-200 flex flex-col my-4 gap-1"
                >
                  <div class="flex w-full">
                    <p class="text-brand-600 capitalize font-medium flex-grow">
                      {{ t('pricing.subscription.plan_summary', { plan: familyLabel }) }}
                    </p>
                    <UBadge
                      :color="isYearly?'success':'warning'"
                      variant="subtle"
                    >
                      {{ isYearly ? t('pricing.subscription.discount_badge') : t('pricing.subscription.no_discount') }}
                    </UBadge>
                  </div>

                  <!-- Each price is bidi-isolated but keeps the RTL direction: two
                       bare "₪35₪29" runs merge into one left-to-right number run,
                       which put the struck price after the real one with no gap
                       (and bdi's auto direction would flip me-2 to the wrong side).
                       Vue drops the line-break whitespace between these spans, so
                       the period needs its own gap (ms-1). -->
                  <p class="text-sm leading-5 text-slate-500">
                    <span
                      v-if="isYearly || checkoutDiscountPercent"
                      class="font-medium line-through me-2 [unicode-bidi:isolate]"
                      data-testid="subscription-price-before"
                      v-text="checkoutDiscountPercent && isYearly ? selectedYearlyLabel : selectedMonthlyLabel"
                    />
                    <span
                      class="font-medium [unicode-bidi:isolate]"
                      :class="{'text-green-700': isYearly || checkoutDiscountPercent}"
                      data-testid="subscription-price-now"
                      v-text="selectedPriceLabel"
                    />
                    <span
                      class="text-xs ms-1"
                      :class="{'text-green-700': isYearly || checkoutDiscountPercent}"
                      data-testid="subscription-price-period"
                    >
                      {{ isYearly
                        ? t('pricing.subscription.per_month_yearly')
                        : t('pricing.subscription.per_month_monthly') }}
                    </span>
                  </p>
                  <!-- The approved nonprofit / student discount, or a partner's
                       member discount, said before the checkout so the price
                       there is no surprise. -->
                  <p
                    v-if="checkoutDiscountPercent"
                    class="flex items-start gap-1.5 text-sm leading-5 text-emerald-800"
                    data-testid="subscription-discount-line"
                  >
                    <UIcon
                      name="i-lucide-badge-check"
                      class="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{{ checkoutDiscountLabel }}</span>
                  </p>
                  <div>
                    <v-form size="sm">
                      <toggle-switch-input
                        name=""
                        v-model="isYearly"
                        :label="t('pricing.subscription.yearly_discount_toggle')"
                        size="sm"
                        wrapper-class="mb-0"
                      />
                    </v-form>
                  </div>
                  <!-- What the trial costs today, and when and what it
                       costs if kept: said before the card is asked for. -->
                  <div
                    v-if="selectedTrialDays"
                    class="mt-2 border-t border-brand-200 pt-3 text-sm leading-6 text-slate-700"
                    data-testid="subscription-trial-summary"
                  >
                    <p class="font-semibold text-emerald-800">
                      {{ t('pricing.subscription.trial_title', { days: selectedTrialDays }) }}
                    </p>
                    <p>{{ trialTerms }}</p>
                  </div>
                </div>
                <!-- A nonprofit or student can still ask before paying; the
                     approval is reflected above once it lands. -->
                <DiscountEligibilityNotice
                  v-if="showDiscountNotice"
                  class="mb-4"
                  variant="plan"
                  heading-tag="h2"
                  hide-approved
                  :enabled="showDiscountNotice"
                  :trial="Boolean(selectedTrialDays)"
                  :context="{ planFamily: currentPlan, planInterval: isYearly ? 'yearly' : 'monthly', sourceSurface: 'subscription_modal' }"
                />
                <template v-if="!isSelfServeSubscribed">
                  <text-input
                    ref="companyName"
                    :label="t('pricing.subscription.company_name_label')"
                    name="name"
                    :required="true"
                    :form="form"
                    :help="t('pricing.subscription.company_name_help')"
                  />
                  <text-input
                    :label="t('pricing.subscription.billing_email_label')"
                    name="email"
                    native-type="email"
                    :required="true"
                    :form="form"
                    :help="t('pricing.subscription.billing_email_help')"
                  />
                </template>
                <p
                  v-else
                  class="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600 ring-1 ring-inset ring-slate-200"
                >
                  {{ t('pricing.subscription.proration_notice') }}
                </p>
                <div
                  class="flex gap-2 mt-6 w-full"
                >
                  <TrackClick
                    name="upgrade_modal_confirm_submit"
                    class="grow flex"
                    :properties="{plan: currentPlan, period: isYearly?'yearly':'monthly'}"
                  >
                    <UButton
                      block
                      size="md"
                      class="w-auto flex-grow"
                      :loading="form.busy || loading || changePlanLoading"
                      :disabled="form.busy || loading || changePlanLoading || !!billingContextNotice"
                      @click.prevent="confirmSelection"
                    >
                      {{ isSelfServeSubscribed
                        ? t('pricing.subscription.confirm_change_cta')
                        : (selectedTrialDays ? t('pricing.subscription.confirm_trial_cta') : t('pricing.subscription.confirm_checkout_cta')) }}
                    </UButton>
                  </TrackClick>
                  <UButton
                    size="md"
                    color="neutral"
                    variant="outline"
                    @click="goBackToStep1"
                  >
                    {{ t('pricing.subscription.back') }}
                  </UButton>
                </div>
              </div>
            </section>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import TrackClick from '~/components/global/TrackClick.vue'
import PlanTrialGateOffer from '~/components/pages/pricing/PlanTrialGateOffer.vue'
import DiscountEligibilityNotice from '~/components/pricing/discount/DiscountEligibilityNotice.vue'
import { useDiscountEligibility } from '~/composables/query/useDiscountEligibility'
import { usePartnerDiscountOffer } from '~/composables/query/usePartnerDiscountOffer'
import { discountedAmount } from '~/lib/billing/discount-eligibility'
import { partnerDiscountLine, partnerDisplayName, partnerOfferSide } from '~/lib/billing/partner-discount'
import { usePlanTrial } from '~/composables/usePlanTrial'
import { usePlanTrialOffer } from '~/composables/usePlanTrialOffer'

import { useCheckoutRoute } from '@/composables/components/paddle/useCheckoutRoute'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { minimumFamilyForScenario } from '~/lib/plan/feature-gates'
import { whatsappContactUrl } from '~/lib/support/whatsapp.js'
import { MARKETING_TIER_ORDER, planBullets } from '~/lib/billing/plan-marketing'
import { checkoutTrialDays, trialFirstChargeDate } from '~/lib/billing/checkout-trial'
import { buysForWorkspace, isAccountLimitScenario } from '~/lib/billing/quota-owner.js'
import { authApi } from '~/api/auth'
import { billingApi } from '~/api/billing'
import { computed, unref } from 'vue'
import { useBroadcastChannel } from '@vueuse/core'

const { t, locale } = useI18n()
const checkoutEvidence = useCheckoutEvidence()
// A re-seal's entitlement write freeze: "billing is being updated", with a retry.
const { notify: notifyBillingUpdating, billingUpdating } = useBillingUpdating()
let lastObservedSelection = null
const amplitude = useAmplitude()
const { isRtl } = useAppDirection()
const { matrix: planMatrix, pro, paidFamilies, tiersByKey, isPurchasable, formatPlanPrice } = usePlanMatrix()
const customDomainsAvailable = useFeatureFlagRef('custom_domains', null)

// Direction-aware nav icons. Formy ships he (rtl) and en (ltr), so neither
// direction can be hardcoded: "back" points right in Hebrew and left in
// English, and "forward" is the mirror. Same pattern as app/Breadcrumb.vue.
const backChevronIcon = computed(() => isRtl.value ? 'i-heroicons-chevron-right-16-solid' : 'i-heroicons-chevron-left-16-solid')
const forwardArrowIcon = computed(() => isRtl.value ? 'i-heroicons-arrow-small-left' : 'i-heroicons-arrow-small-right')

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  // useAppModals opens the modal through Nuxt UI's useOverlay, which passes
  // `open` (v-model:open) rather than modelValue.
  open: {
    type: Boolean,
    default: false
  },
  // Null rather than a literal default: the fallback is resolved through i18n
  // below, so it follows the active locale instead of being frozen at the
  // module's definition time.
  modal_title: {
    type: String,
    default: null
  },
  modal_description: {
    type: String,
    default: null
  },
  plan: {
    type: String,
    default: null
  },
  // The card to lead with when it is not the cheapest one that unlocks the
  // feature: someone on a trial of Basic is offered Basic, the plan they have
  // been using, while Lite (which also unlocks it) stays selectable.
  recommendedPlan: {
    type: String,
    default: null
  },
  scenario: {
    type: String,
    default: null
  },
  workspaceId: {
    type: [Number, String],
    default: null
  },
  // A limit of the signed-in account itself (AI usage, workspaces), whatever
  // scenario the dialog shows it under.
  accountLimit: {
    type: Boolean,
    default: false
  },
  // Annual is preselected everywhere (matches the pricing page default and the
  // 20% discount we advertise). Callers that need a monthly-first modal must
  // opt out explicitly — a silent monthly default previously made the yearly
  // plan unreachable for anyone who reopened the modal.
  yearly: {
    type: Boolean,
    default: true
  },
  sourceSurface: {
    type: String,
    default: 'upgrade_modal'
  },
  gate: {
    type: String,
    default: 'subscription_modal'
  },
  limit_current: {
    type: Number,
    default: null
  },
  limit_max: {
    type: Number,
    default: null
  }
})

const emit = defineEmits(['close'])

const router = useRouter()

const currentPlan = ref(props.plan)
const currentStep = ref(1)
const isYearly = ref(props.yearly)
const loading = ref(false)
const billingLoading = ref(false)
const changePlanLoading = ref(false)
const pendingFamily = ref(null)
const checkoutLaunchPending = ref(false)
const form = useForm({
  name: '',
  email: ''
})

// Step-2 (confirm) prices follow the family the visitor actually selected so
// a Basic checkout never displays Pro pricing. Falls back to Pro when no
// family is chosen yet (scenario-triggered open).
const selectedTier = computed(() => tiersByKey.value?.[currentPlan.value] || pro.value)
const selectedMonthlyLabel = computed(() => formatPlanPrice(selectedTier.value.monthly))
const selectedYearlyLabel = computed(() => formatPlanPrice(selectedTier.value.yearly))

// Plan names come from the shared `plan_limits.plan_labels` map rather than a
// private copy, so the modal can never drift from the labels the quota
// warnings and billing settings already show for the same tier.
const familyName = (key) => t(`plan_limits.plan_labels.${key}`)
const familyTagline = (key) => t(`pricing.subscription.taglines.${key}`)
const familyLabel = computed(() => familyName(currentPlan.value || 'pro'))

// Callers may pass their own copy (the plan-limit gates do, naming the exact
// quota that was hit); otherwise fall back to the generic upgrade pitch.
const modalTitle = computed(() => props.modal_title || t('pricing.subscription.default_title'))
const modalDescription = computed(
  () => props.modal_description || t('pricing.subscription.default_description')
)

const isOpen = computed({
  get: () => props.open || props.modelValue,
  set: (value) => emit('close', value)
})

const closeModal = () => {
  isOpen.value = false
}

const subscribeBroadcast = useBroadcastChannel({ name: 'subscribe' })
const broadcastData = subscribeBroadcast.data
const confetti = useConfetti()
const { isAuthenticated: authenticated } = useIsAuthenticated()
// Resolved once, here in setup. Both composables reach for the vue-query
// client, which throws as soon as it is requested outside an injection context
// — watch callbacks, `.then()` handlers, or anything after an `await`.
const auth = useAuth()
const { invalidateUser } = auth
const { invalidateAll: invalidateAllWorkspaces } = useWorkspaces()
const { data: user } = auth.user()
// A staff gift or the signature-form trial makes `is_subscribed` true, but
// nobody is paying and there is no Paddle subscription to change. Those users
// buy through checkout like anyone on Free, before the free access runs out.
const isSubscribed = computed(() => !!user.value?.is_subscribed && !user.value?.active_plan_grant)
const { current: activeWorkspace, currentId: activeWorkspaceId, workspaces } = useCurrentWorkspace()
const currentWorkspace = computed(() => {
  if (props.workspaceId === null) return activeWorkspace.value
  if (String(activeWorkspace.value?.id) === String(props.workspaceId)) return activeWorkspace.value
  return workspaces?.value?.find(workspace => String(workspace.id) === String(props.workspaceId)) || null
})
const isAccountLimit = computed(() => props.scenario === 'workspaces')
const changePlanWorkspaceId = computed(() => {
  if (isAccountLimit.value && activeWorkspace.value?.is_admin === false) {
    return workspaces?.value?.find(workspace => workspace.is_admin === true)?.id || null
  }
  return currentWorkspace.value?.id || (props.workspaceId === null ? activeWorkspaceId.value : null)
})
// Opened for a workspace's feature or quota, a plan is the workspace's
// account owner's to buy: a member's purchase would not change the workspace,
// and a co-admin's would start a second subscription beside the owner's and
// move the workspace onto it. Account limits (new workspaces, AI usage) and a
// plain look at the plans are bought by whoever is signed in, for themselves.
const opensForWorkspace = computed(() => !props.accountLimit
  && !isAccountLimitScenario(props.scenario)
  && (props.workspaceId !== null || Boolean(props.scenario)))
const billingContextNotice = computed(() => {
  if (props.workspaceId !== null && !currentWorkspace.value) return t('pricing.subscription.errors.no_workspace')
  if (opensForWorkspace.value && currentWorkspace.value && !buysForWorkspace(currentWorkspace.value)) {
    return t('signed_allowance.ask_owner')
  }
  return null
})
// Feature limits belong to the workspace; the workspace-count limit belongs
// to the account creating it, even when another admin supplies the active tier.
const currentFamily = computed(() => (isAccountLimit.value ? user.value?.plan_tier : currentWorkspace.value?.plan_tier)
  || user.value?.plan_tier || 'free')
const currentPlanLabel = computed(() => t(`plan_limits.plan_labels.${currentFamily.value}`))
const whatsappUrl = computed(() => whatsappContactUrl(t('pricing.subscription.whatsapp_prefill', {
  plan: t(`plan_limits.plan_labels.${currentPlan.value || 'lite'}`),
})))
const activeFormsQuota = computed(() => (
  ['active_forms', 'active_forms_soft'].includes(props.scenario)
  && Number.isFinite(props.limit_current)
  && Number.isFinite(props.limit_max)
  && props.limit_max > 0
))
const quotaProgressStyle = computed(() => ({
  width: `${Math.min(100, Math.max(0, (props.limit_current / props.limit_max) * 100))}%`,
}))
const isSelfServeSubscribed = computed(
  () => isSubscribed.value && ['lite', 'basic', 'pro'].includes(currentFamily.value)
)
// Billing interval the workspace is actually on. Needed so "current plan" is
// judged on family *and* cycle — otherwise a Lite-monthly subscriber sees the
// Lite card disabled and has no way to move to Lite-yearly.
const currentIsYearly = computed(() => {
  const interval = currentWorkspace.value?.plan_billing_interval
  return interval ? interval === 'yearly' : Boolean(currentWorkspace.value?.is_yearly_plan)
})
// Free users and self-serve subscribers pick from the family cards; an
// Unlimited (contact-managed) subscriber gets the billing-portal button.
const showFamilyCards = computed(() => (!isSubscribed.value || isSelfServeSubscribed.value)
  && !(isAccountLimit.value && isSubscribed.value && !changePlanWorkspaceId.value))

const FAMILY_RANK = { free: 0, lite: 1, basic: 2, pro: 3, enterprise: 4 }
// The plan the modal leads with when nothing forced it open. A gate-triggered
// open recommends whatever actually unlocks the feature instead, so this only
// applies to the generic upgrade pitch.
const DEFAULT_RECOMMENDED_FAMILY = 'basic'
const hasExplicitRequirement = computed(() => Boolean(props.plan || props.scenario))
const requiredFamily = computed(() => props.plan || minimumFamilyForScenario(props.scenario))
const requiresEnterprise = computed(() => requiredFamily.value === 'enterprise')
const recommendedFamily = computed(() => {
  let target = hasExplicitRequirement.value ? requiredFamily.value : DEFAULT_RECOMMENDED_FAMILY
  if (props.recommendedPlan && (FAMILY_RANK[props.recommendedPlan] || 0) >= (FAMILY_RANK[target] || 0)) {
    target = props.recommendedPlan
  }
  // For existing subscribers, never highlight their current tier or lower —
  // nudge to the next self-serve tier up so the recommendation is actionable.
  if (isSelfServeSubscribed.value) {
    const currentRank = FAMILY_RANK[currentFamily.value] || 0
    if ((FAMILY_RANK[target] || 0) <= currentRank) {
      target = paidFamilies.find((fam) => (FAMILY_RANK[fam] || 0) > currentRank) || target
    }
  }
  return target
})
// The first-time-buyer trial the checkout would open with, per plan, for the
// cycle on screen. Only for someone who would go through checkout at all.
const trialDaysFor = (family) => (isSelfServeSubscribed.value ? null : checkoutTrialDays({
  matrix: planMatrix?.value,
  family,
  interval: isYearly.value ? 'yearly' : 'monthly',
  user: user.value,
}))
const selectedTrialDays = computed(() => trialDaysFor(currentPlan.value))

// The approved nonprofit / student discount, for a purchase through checkout
// only: a plan swap keeps whatever discount the subscription already has.
const showDiscountNotice = computed(() => isOpen.value && Boolean(authenticated.value)
  && currentStep.value === 2 && !isSelfServeSubscribed.value)
const { view: discountView } = useDiscountEligibility({ enabled: showDiscountNotice })
const eligibilityDiscountPercent = computed(() => (showDiscountNotice.value && discountView.value.state === 'approved'
  ? discountView.value.percent
  : null))
// A partner's member discount, for the cycle on screen. The server sends none
// to an approved nonprofit or student, whose discount wins; checked here too
// so the two can never be quoted together.
const { offer: partnerOffer } = usePartnerDiscountOffer({ enabled: showDiscountNotice })
const partnerDiscount = computed(() => {
  if (!showDiscountNotice.value || eligibilityDiscountPercent.value) return null
  const side = partnerOfferSide(partnerOffer.value, isYearly.value)
  return side ? { ...side, name: partnerOffer.value.name } : null
})
const checkoutDiscountPercent = computed(() => eligibilityDiscountPercent.value ?? partnerDiscount.value?.percent ?? null)
const checkoutDiscountLabel = computed(() => {
  if (eligibilityDiscountPercent.value) {
    return t('discount_request.plan_modal.applied', { percent: eligibilityDiscountPercent.value })
  }
  const discount = partnerDiscount.value
  if (!discount) return ''
  const line = partnerDiscountLine({
    percent: discount.percent,
    payments: discount.payments,
    yearly: isYearly.value,
    partner: partnerDisplayName(discount.name, locale.value),
  })
  return t(line.key, line.params)
})
const discounted = (amount) => discountedAmount(amount, checkoutDiscountPercent.value)
const selectedPriceLabel = computed(() => {
  const monthly = isYearly.value ? selectedTier.value.yearly : selectedTier.value.monthly
  return formatPlanPrice(checkoutDiscountPercent.value ? discounted(monthly) : monthly)
})

const trialTerms = computed(() => {
  const days = selectedTrialDays.value
  if (!days) return ''
  const date = trialFirstChargeDate(days).toLocaleDateString(locale.value === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'long' })
  return isYearly.value
    ? t('pricing.subscription.trial_terms_yearly', { date, price: formatPlanPrice(discounted(Number(selectedTier.value.yearly) * 12)) })
    : t('pricing.subscription.trial_terms_monthly', { date, price: formatPlanPrice(discounted(selectedTier.value.monthly)) })
})
const formatBenefitCount = (value) => Number(value).toLocaleString('en-US')
// Bullets come from the same matrix-derived builder the public pricing pages
// use, so the modal cannot describe a plan differently from the page that sold
// it. The limit is lower here because the modal shows three cards in a dialog.
//
// `yearly` has to be threaded through: without it the builder falls back to the
// monthly wording and an annual visitor is shown "25 a month" for an allowance
// that actually pools to 300 a year — understating the offer by a factor of
// twelve on the exact screen where they are deciding to pay for it.
const planCardBenefits = (key, yearly) => {
  const index = MARKETING_TIER_ORDER.indexOf(key)
  const previousKey = index > 0 ? MARKETING_TIER_ORDER[index - 1] : null

  return planBullets(
    tiersByKey.value?.[key],
    previousKey ? tiersByKey.value?.[previousKey] : null,
    {
      t,
      formatCount: formatBenefitCount,
      limit: 6,
      yearly,
      customDomainsAvailable: customDomainsAvailable.value,
    },
  )
}
const familyCards = computed(() =>
  paidFamilies.map((key) => {
    const tier = tiersByKey.value?.[key] || {}
    const isSameFamily = isSelfServeSubscribed.value && key === currentFamily.value
    const isCurrent = isSameFamily && (isAccountLimit.value || isYearly.value === currentIsYearly.value)
    const isIntervalSwitch = isSameFamily && !isCurrent
    const meetsRequirement = !hasExplicitRequirement.value
      || FAMILY_RANK[key] >= FAMILY_RANK[requiredFamily.value]
    // A plan with no Paddle price behind it can be shown, but sending someone
    // to checkout would dead-end them, so route to sales instead.
    const purchasable = isPurchasable(key)
    return {
      key,
      name: familyName(key) || tier.name || key,
      tagline: familyTagline(key),
      monthlyLabel: formatPlanPrice(tier.monthly),
      yearlyLabel: formatPlanPrice(tier.yearly),
      benefits: planCardBenefits(key, isYearly.value),
      trialDays: trialDaysFor(key),
      recommended: !isCurrent && key === recommendedFamily.value,
      isCurrent,
      meetsRequirement,
      purchasable,
      ctaLabel: isCurrent
        ? t('pricing.subscription.current_plan')
        : isIntervalSwitch
          ? (isYearly.value
            ? t('pricing.subscription.switch_to_yearly')
            : t('pricing.subscription.switch_to_monthly'))
        : !meetsRequirement
          ? t('pricing.subscription.does_not_unlock')
        : !purchasable
          ? t('pricing.subscription.contact_us')
        : isSelfServeSubscribed.value
          ? t('pricing.subscription.switch_named', { plan: familyName(key) })
          : t('pricing.subscription.choose_named', { plan: familyName(key) })
    }
  })
)

const checkoutRoute = useCheckoutRoute(
  currentPlan,
  isYearly,
  computed(() => props.sourceSurface),
  computed(() => props.gate)
)

// The no-card trial, when it is started from the row under the plans.
const { isTrial, planName: trialPlanName, endsAtLabel: trialEndsAtLabel } = usePlanTrial()
const { withheldLabel: trialWithheldLabel } = usePlanTrialOffer()
const trialAccepted = ref(false)
const trialAcceptedWithheld = ref('')
const trialAcceptedHeading = ref(null)
const trialAcceptedTitle = computed(() => (isTrial.value
  ? t('dashboard.plan_trial.offer.accepted_title', { plan: trialPlanName.value, date: trialEndsAtLabel.value })
  : ''))
// Read before the account swaps in: once the trial is on there is no offer
// left to say what it holds back.
watch(trialWithheldLabel, (label) => {
  if (label) trialAcceptedWithheld.value = label
}, { immediate: true })

const onTrialAccepted = () => {
  trialAccepted.value = true
  // The button that was clicked is gone. Focus the news itself, so it is
  // read out and the next Tab reaches "back to work".
  nextTick(() => trialAcceptedHeading.value?.focus?.())
}

watch(broadcastData, () => {
  if (import.meta.server || !isOpen.value || !broadcastData.value || !broadcastData.value.type) {
    return
  }

  if (broadcastData.value.type === 'success') {
    const selectedFamily = currentPlan.value || currentFamily.value || null

    authApi.user.get().then((userData) => {
      invalidateUser()

      // Read the freshly fetched user rather than `user.value`: the vue-query
      // cache has only just been invalidated, so the ref still holds the
      // pre-checkout record (free tier, no subscription) at this point.
      const freshUser = userData?.data || userData
      if (typeof freshUser?.is_subscribed !== 'boolean' && typeof freshUser?.is_pro !== 'boolean') {
        console.error('Subscription access observation unavailable: invalid account response')
        return
      }

      try {
        // A success URL/broadcast can be visited with an old grant or trial.
        // Access is observable here; a new payment or referral conversion is not.
        amplitude.logEvent('subscription.access_observed', {
          access_active: Boolean(freshUser?.is_subscribed || freshUser?.is_pro),
          evidence_source: 'refetched_account',
        })
      } catch (error) {
        console.error('Failed to register subscription event 😔', error)
      }
    }).catch((error) => {
      // A refresh failure is not evidence of a payment failure.
      console.error('Failed to refresh user after subscription', error)
    })
    invalidateAllWorkspaces() // Refresh all workspace data

    if (selectedFamily === 'enterprise' || user.value?.has_enterprise_subscription) {
      useAlert().success(
        t('pricing.subscription.confirmed_team')
      )
    } else {
      useAlert().success(
        t('pricing.subscription.confirmed_pro')
      )
    }
    confetti.play()
    closeModal()
  } else {
    useAlert().error(
      t('pricing.subscription.confirm_failed')
    )
    currentStep.value = 1
  }
})

onMounted(() => {
  updateUser()
})

onBeforeUnmount(() => {
  subscribeBroadcast.close()
})

// Update form with user data - sets company name to user name by default
const updateUser = () => {
  if (user.value) {
    // Set company name to user name by default
    if (user.value.name && !form.name) {
      form.name = user.value.name
    }
    
    // Set email if available
    if (user.value.email && !form.email) {
      form.email = user.value.email
    }
  }
}

// Watch for user changes
watch(user, () => {
  updateUser()
}, { immediate: true })

// Every open starts afresh, and an open with a plan already (and user not
// subscribed yet) skips the first step. Keyed on isOpen: the overlay passes
// `open`, never modelValue, and keeps this instance mounted between opens.
// Immediate, because the overlay mounts the modal already open. Reset on open
// rather than on close, so the closing dialog does not swap content while it
// fades out. Declared after updateUser, which the immediate run calls.
watch(isOpen, (open) => {
  if (!open) return

  currentStep.value = 1
  trialAccepted.value = false
  lastObservedSelection = null
  updateUser()

  if (props.plan) {
    currentPlan.value = props.plan
  }

  if (props.plan && !props.scenario && props.plan !== 'enterprise') {
    if (isSubscribed.value) {
      return
    }
    isYearly.value = props.yearly
    currentStep.value = 2
  }
}, { immediate: true })

// Existing self-serve subscribers swap plans in place (prorated immediately
// server-side) rather than going through a fresh checkout. Refreshes the
// cached user + workspace tier so the UI reflects the new plan at once.
async function changeToFamily(family) {
  const workspaceId = changePlanWorkspaceId.value
  if (!workspaceId) {
    useAlert().error(t('pricing.subscription.errors.no_workspace'))
    return
  }
  pendingFamily.value = family
  changePlanLoading.value = true
  try {
    await billingApi.changePlan({
      workspace_id: workspaceId,
      plan: family,
      interval: isYearly.value ? 'yearly' : 'monthly'
    })
  } catch (error) {
    if (!notifyBillingUpdating(error, { retry: () => changeToFamily(family) })) {
      useAlert().error(
        error?.data?.message
        || error?.response?.data?.message
        || t('pricing.subscription.errors.change_failed')
      )
    }
    changePlanLoading.value = false
    pendingFamily.value = null
    return
  }

  // The swap already went through at this point. Cache refresh / confetti are
  // best-effort cosmetics — never let them turn a completed plan change into a
  // "failed" toast that sends the user back to retry an already-applied swap.
  try {
    invalidateUser()
    invalidateAllWorkspaces()
  } catch (error) {
    console.error('Failed to refresh cached plan state after plan change', error)
  }
  useAlert().success(t('pricing.subscription.plan_changed'))
  try {
    confetti.play()
  } catch (error) {
    console.error('Confetti failed after plan change', error)
  }
  changePlanLoading.value = false
  pendingFamily.value = null
  closeModal()
}

const observePlanSelection = (family) => {
  const interval = isYearly.value ? 'yearly' : 'monthly'
  const selection = `${family}:${interval}`
  if (lastObservedSelection === selection) return
  if (checkoutEvidence.track('checkout.plan_selected', {
    provider: 'paddle', flow: 'new_subscription', plan_family: family,
    billing_interval: interval, source_surface: props.sourceSurface, gate: props.gate,
  }, window.location.pathname)) {
    lastObservedSelection = selection
  }
}

const onSelectPlan = (family) => {
  if (billingContextNotice.value) {
    useAlert().warning(billingContextNotice.value)
    return
  }
  if (hasExplicitRequirement.value && FAMILY_RANK[family] < FAMILY_RANK[requiredFamily.value]) return
  // Never walk a customer into a checkout that cannot complete.
  if (!isPurchasable(family)) {
    contactUnlimited()
    return
  }
  if (!isSelfServeSubscribed.value) {
    observePlanSelection(family)
  }
  if (!authenticated.value) {
    closeModal()
    // Carry the chosen plan + billing cycle through registration so the
    // intent isn't silently dropped on the way in.
    router.push({
      name: "register",
      query: { plan: family, yearly: isYearly.value ? 'true' : 'false' }
    })
    return
  }

  currentPlan.value = family
  updateUser()
  currentStep.value = 2
}

const contactUnlimited = () => {
  closeModal()
  useCrisp().contactSales()
}

const launchCheckout = () => {
  if (checkoutLaunchPending.value || !import.meta.client) return

  checkoutLaunchPending.value = true
  loading.value = true
  const target = unref(checkoutRoute)

  const updateDetails = form.name && form.email
    ? billingApi.updateCustomerDetails({ name: form.name, email: form.email }).catch((error) => {
      // While billing is being updated the checkout would be refused too, so
      // it is not opened: the customer is told, and can try again from here.
      if (notifyBillingUpdating(error, { retry: launchCheckout })) throw error
      useAlert().error(t('pricing.subscription.errors.billing_details_failed'))
    })
    : Promise.resolve()

  updateDetails.then(() => {
    closeModal()
    return router.push(target)
  }).catch((error) => {
    if (billingUpdating(error)) return
    console.error(error)
    useAlert().error(t('pricing.subscription.errors.checkout_open_failed'))
  }).finally(() => {
    checkoutLaunchPending.value = false
    loading.value = false
    pendingFamily.value = null
  })
}

const confirmSelection = () => {
  if (billingContextNotice.value) {
    useAlert().warning(billingContextNotice.value)
    return
  }
  // Step 2 can be reached directly via `props.plan`, so re-check that the
  // selected family is actually sellable before launching checkout.
  if (!isPurchasable(currentPlan.value)) {
    contactUnlimited()
    return
  }
  // Existing self-serve subscribers never re-checkout: any change of family
  // *or* of billing interval is an in-place prorated Paddle swap. Going
  // through checkout would be rejected server-side with "already_active".
  if (isSelfServeSubscribed.value
    && (currentPlan.value !== currentFamily.value || isYearly.value !== currentIsYearly.value)) {
    changeToFamily(currentPlan.value)
    return
  }
  observePlanSelection(currentPlan.value)
  launchCheckout()
}

const goBackToStep1 = () => {
  currentStep.value = 1
}
</script>
