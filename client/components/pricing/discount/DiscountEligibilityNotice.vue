<template>
  <section
    v-if="visible"
    class="rounded-lg border px-4 py-3"
    :class="tone.container"
    :aria-labelledby="`${uid}-title`"
    data-testid="discount-notice"
    :data-state="view.state"
  >
    <div class="flex items-start gap-2.5">
      <Icon
        :name="tone.icon"
        class="mt-0.5 size-5 shrink-0"
        :class="tone.iconColor"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <component
          :is="headingTag"
          :id="`${uid}-title`"
          class="text-sm font-semibold leading-6 text-ink-900"
        >
          {{ title }}
        </component>
        <p class="mt-0.5 text-sm leading-6 text-ink-700">
          {{ body }}
        </p>
        <button
          v-if="action"
          type="button"
          class="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :aria-haspopup="'dialog'"
          data-testid="discount-notice-action"
          @click="dialogOpen = true"
        >
          {{ action }}
        </button>
      </div>
    </div>

    <DiscountRequestDialog
      v-model:open="dialogOpen"
      :context="context"
    />
  </section>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import DiscountRequestDialog from '~/components/pricing/discount/DiscountRequestDialog.vue'
import { useDiscountEligibility } from '~/composables/query/useDiscountEligibility'

/**
 * Where the nonprofit / student discount stands, said right where someone is
 * about to pay: the checkout, the plan modal, billing settings. Renders
 * nothing when the deployment offers no discount.
 */
const props = defineProps({
  /** `{ planFamily, planInterval, sourceSurface }`, passed on to the request. */
  context: { type: Object, default: () => ({}) },
  /** Whether to ask the API at all (signed in, pricing on). */
  enabled: { type: Boolean, default: true },
  /** Which screen it sits on; changes what an approval is said to mean. */
  variant: { type: String, default: 'checkout' },
  /** The checkout opened on a trial price, so a later approval still counts from the first charge. */
  trial: { type: Boolean, default: false },
  /** Hide the approved state where the page already shows the discount itself. */
  hideApproved: { type: Boolean, default: false },
  headingTag: { type: String, default: 'h2' },
})

const { t } = useI18n()
const uid = useId()
const dialogOpen = ref(false)
const { view } = useDiscountEligibility({ enabled: computed(() => props.enabled) })

const visible = computed(() => {
  if (!props.enabled || view.value.state === 'hidden') return false
  if (view.value.state === 'approved' && props.hideApproved) return false
  return true
})

const kindLabel = computed(() => (view.value.type ? t(`discount_request.types_short.${view.value.type}`) : ''))

const title = computed(() => {
  const percent = view.value.percent
  switch (view.value.state) {
    case 'pending': return t('discount_request.notice.pending_title')
    case 'approved': return kindLabel.value
      ? t('discount_request.notice.approved_title', { percent, kind: kindLabel.value })
      : t('discount_request.notice.approved_title_plain', { percent })
    case 'rejected': return t('discount_request.notice.rejected_title')
    case 'expired': return t('discount_request.notice.expired_title')
    default: return t('discount_request.notice.none_title', { percent })
  }
})

const body = computed(() => {
  switch (view.value.state) {
    case 'pending':
      return props.trial
        ? t('discount_request.notice.pending_body_trial')
        : t('discount_request.notice.pending_body')
    case 'approved':
      if (view.value.subscriptionDiscounted) return t('discount_request.notice.approved_applied')
      if (['active', 'trialing'].includes(view.value.subscriptionState)) return t('discount_request.notice.approved_subscription')
      return props.variant === 'checkout'
        ? t('discount_request.notice.approved_checkout')
        : t('discount_request.notice.approved_body')
    case 'rejected':
      return view.value.reason || t('discount_request.dialog.rejected_no_reason')
    case 'expired':
      return t('discount_request.notice.expired_body')
    default:
      return t('discount_request.notice.none_body')
  }
})

const action = computed(() => {
  switch (view.value.state) {
    case 'pending': return t('discount_request.notice.pending_action')
    case 'approved': return null
    case 'rejected':
    case 'expired':
      return view.value.canSubmit ? t('discount_request.notice.resubmit_action') : null
    default:
      return view.value.canSubmit ? t('discount_request.notice.none_action') : null
  }
})

const tone = computed(() => {
  switch (view.value.state) {
    case 'pending': return { container: 'border-amber-200 bg-amber-50', icon: 'i-lucide-hourglass', iconColor: 'text-amber-700' }
    case 'approved': return { container: 'border-emerald-200 bg-emerald-50', icon: 'i-lucide-badge-check', iconColor: 'text-emerald-700' }
    case 'rejected': return { container: 'border-ink-200 bg-white', icon: 'i-lucide-circle-alert', iconColor: 'text-amber-700' }
    case 'expired': return { container: 'border-ink-200 bg-white', icon: 'i-lucide-clock', iconColor: 'text-ink-500' }
    default: return { container: 'border-brand-100 bg-brand-50/60', icon: 'i-lucide-heart-handshake', iconColor: 'text-brand-700' }
  }
})
</script>
