<template>
  <div class="min-w-0 space-y-3">
    <div
      class="flex flex-wrap gap-2"
      role="group"
      :aria-label="t('admin.backoffice.lookup.actions_label')"
    >
      <ImpersonateUser
        :user="user"
        confirm
        :confirm-message="t('admin.backoffice.lookup.confirm_impersonate', { name: user.name || user.email })"
      />

      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-key-16-solid"
        :loading="pending === 'password_reset'"
        :disabled="Boolean(pending)"
        data-testid="lookup-action-password-reset"
        @click="ask('password_reset')"
      >
        {{ t('admin.backoffice.lookup.action_password_reset') }}
      </UButton>

      <UButton
        v-if="!user.email_verified_at"
        variant="outline"
        color="neutral"
        icon="i-heroicons-envelope-16-solid"
        :loading="pending === 'verification_email'"
        :disabled="Boolean(pending)"
        data-testid="lookup-action-verification-email"
        @click="ask('verification_email')"
      >
        {{ t('admin.backoffice.lookup.action_verification_email') }}
      </UButton>

      <UButton
        :variant="user.is_blocked ? 'solid' : 'outline'"
        :color="user.is_blocked ? 'primary' : 'error'"
        :icon="user.is_blocked ? 'i-heroicons-lock-open-20-solid' : 'i-heroicons-no-symbol-20-solid'"
        :loading="pending === 'block' || pending === 'unblock'"
        :disabled="Boolean(pending)"
        data-testid="lookup-action-block"
        @click="ask(user.is_blocked ? 'unblock' : 'block')"
      >
        {{ user.is_blocked ? t('admin.backoffice.lookup.action_unblock') : t('admin.backoffice.lookup.action_block') }}
      </UButton>

      <UButton
        v-if="user.two_factor_enabled"
        variant="outline"
        color="error"
        icon="i-heroicons-shield-exclamation-20-solid"
        :loading="pending === 'disable_2fa'"
        :disabled="Boolean(pending)"
        data-testid="lookup-action-disable-2fa"
        @click="ask('disable_2fa')"
      >
        {{ t('admin.backoffice.lookup.action_disable_2fa') }}
      </UButton>

      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-gift-16-solid"
        :loading="pending === 'grant_plan'"
        :disabled="Boolean(pending)"
        data-testid="lookup-action-grant-plan"
        @click="ask('grant_plan')"
      >
        {{ t('admin.backoffice.lookup.action_grant_plan') }}
      </UButton>

      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-tag-16-solid"
        :loading="pending === 'discount'"
        :disabled="Boolean(pending)"
        data-testid="lookup-action-discount"
        @click="ask('discount')"
      >
        {{ t('admin.backoffice.lookup.action_apply_discount') }}
      </UButton>

      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-arrow-path-20-solid"
        :loading="pending === 'clear_cache'"
        :disabled="Boolean(pending)"
        data-testid="lookup-action-clear-cache"
        @click="ask('clear_cache')"
      >
        {{ t('admin.backoffice.lookup.action_clear_cache') }}
      </UButton>

      <UButton
        v-if="clarityLink"
        variant="ghost"
        color="neutral"
        icon="i-heroicons-arrow-top-right-on-square"
        :to="clarityLink"
        target="_blank"
        rel="noopener"
      >
        {{ t('admin.backoffice.lookup.action_clarity') }}
      </UButton>
    </div>

    <!--
      Trial extension and refunds are still payment-provider-only. Stated up
      front instead of failing after the click.
    -->
    <p
      class="flex items-start gap-2 text-xs text-neutral-500"
      data-testid="lookup-unavailable-notice"
    >
      <UIcon
        name="i-heroicons-information-circle"
        class="mt-px size-4 shrink-0"
        aria-hidden="true"
      />
      <span>{{ t('admin.backoffice.lookup.billing_actions_unavailable') }}</span>
    </p>

    <BackofficeLookupConfirm
      v-model:open="confirmOpen"
      :title="dialog.title"
      :subject="subject"
      :consequence="dialog.consequence"
      :confirm-label="dialog.confirmLabel"
      :color="dialog.color"
      :tone="dialog.tone"
      :icon="dialog.icon"
      :busy="Boolean(pending)"
      :error="dialogError"
      :require-reason="dialog.requireReason"
      :reason-label="dialog.reasonLabel"
      :reason-help="dialog.reasonHelp"
      @confirm="run"
    >
      <template
        v-if="activeAction === 'grant_plan'"
        #fields
      >
        <div class="space-y-3" data-testid="lookup-grant-plan-fields">
          <UAlert
            v-if="checkoutIntent"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="t('admin.backoffice.lookup.grant_plan_checkout_intent_title')"
            :description="t('admin.backoffice.lookup.grant_plan_checkout_intent', {
              count: checkoutIntent.count,
              date: checkoutIntentDate,
            }, checkoutIntent.count)"
            data-testid="lookup-grant-plan-checkout-intent"
          />
          <div>
            <label
              :for="`${grantFieldId}-tier`"
              class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200"
            >
              {{ t('admin.backoffice.lookup.grant_plan_tier_label') }}
            </label>
            <USelect
              :id="`${grantFieldId}-tier`"
              v-model="grant.tier"
              :items="tierOptions"
              value-key="value"
              class="w-full"
              :disabled="Boolean(pending)"
              data-lookup-confirm-autofocus
              data-testid="lookup-grant-plan-tier"
            />
          </div>

          <div>
            <span class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200">
              {{ t('admin.backoffice.lookup.grant_plan_duration_label') }}
            </span>
            <div class="flex gap-2">
              <UInput
                :id="`${grantFieldId}-amount`"
                v-model="grant.amount"
                type="number"
                dir="ltr"
                min="1"
                :max="maxAmountForUnit"
                class="w-24"
                :disabled="Boolean(pending)"
                :aria-label="t('admin.backoffice.lookup.grant_plan_amount_aria')"
                data-testid="lookup-grant-plan-amount"
              />
              <USelect
                :id="`${grantFieldId}-unit`"
                v-model="grant.unit"
                :items="unitOptions"
                value-key="value"
                class="flex-1"
                :disabled="Boolean(pending)"
                :aria-label="t('admin.backoffice.lookup.grant_plan_unit_aria')"
                data-testid="lookup-grant-plan-unit"
              />
            </div>
            <!--
              Presets, because the three lengths we actually hand out account
              for nearly every grant and typing "1" then picking "months" for
              the hundredth time is how a 2 ends up next to "months".
            -->
            <div class="mt-2 flex flex-wrap gap-1.5">
              <UButton
                v-for="preset in durationPresets"
                :key="`${preset.amount}-${preset.unit}`"
                size="xs"
                variant="soft"
                color="neutral"
                type="button"
                :disabled="Boolean(pending)"
                @click="applyPreset(preset)"
              >
                {{ preset.label }}
              </UButton>
            </div>
            <p class="mt-2 text-xs text-neutral-500" data-testid="lookup-grant-plan-summary">
              {{ grantSummary }}
            </p>
          </div>
        </div>
      </template>
    </BackofficeLookupConfirm>
  </div>
</template>

<script setup>
import { computed, reactive, ref, useId, watch } from 'vue'
import { adminApi } from '~/api/admin'
import { lookupErrorMessage, isPermissionError } from '~/lib/backoffice/lookup.js'

/**
 * Every privileged support action, behind one confirmation contract.
 *
 * Before, each control had its own idea of safety: some confirmed with a
 * dismissible toast, some did not confirm at all (clearing a cache, applying a
 * discount), and several reported success from `.then()` without checking that
 * the server had agreed. All of them now name the account in the dialog, block
 * a second submit while one is in flight, keep the dialog open on failure with
 * the server's own message, and hand the refreshed user back to the page so
 * the badge next to the name changes the moment the state does.
 */
const props = defineProps({
  user: { type: Object, required: true },
  /** The lookup `context` block; `checkout_intent` warns before a gift. */
  context: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['user-updated', 'refresh'])

const { t } = useI18n()
const alert = useAlert()
const runtimeConfig = useRuntimeConfig()

const pending = ref(null)
const confirmOpen = ref(false)
const dialogError = ref('')
const activeAction = ref(null)
const grantFieldId = useId()

// Gifts have gone to people who were already on the checkout page, where a
// free plan does not rescue a sale but replaces it. The dialog says so.
const checkoutIntent = computed(() => props.context?.checkout_intent || null)
const checkoutIntentDate = computed(() => {
  const value = checkoutIntent.value?.last_at
  if (!value) return ''
  try {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long' }).format(new Date(value))
  } catch {
    return ''
  }
})

/**
 * What a moderator can gift, and for how long. Mirrors the server:
 * `BillingHelper::grantableTiers()` and `GrantDuration`'s per-unit ceilings.
 * `free` is absent because it is the absence of a grant.
 */
const GRANTABLE_TIERS = ['lite', 'basic', 'pro', 'enterprise']
const DURATION_MAX = { day: 365, week: 52, month: 24 }

/** Server-side `ProGrantOffer::OFFER_VALID_DAYS` — how long the email link lives. */
const GRANT_OFFER_VALID_DAYS = 3

// One month is the house default: long enough to be a real trial of the plan,
// short enough that nobody has to remember to take it away.
const grant = reactive({ tier: 'pro', amount: 1, unit: 'month' })

const tierOptions = computed(() => GRANTABLE_TIERS.map((tier) => ({
  value: tier,
  label: t(`pricing.plans.tiers.${tier}.name`),
})))

const unitOptions = computed(() => Object.keys(DURATION_MAX).map((unit) => ({
  value: unit,
  label: t(`admin.backoffice.lookup.grant_plan_unit_${unit}`),
})))

const durationPresets = computed(() => [
  { amount: 2, unit: 'week', label: t('admin.backoffice.lookup.grant_plan_preset_two_weeks') },
  { amount: 1, unit: 'month', label: t('admin.backoffice.lookup.grant_plan_preset_one_month') },
  { amount: 3, unit: 'month', label: t('admin.backoffice.lookup.grant_plan_preset_three_months') },
])

const maxAmountForUnit = computed(() => DURATION_MAX[grant.unit] ?? 1)

/**
 * The number actually sent. `UInput type="number"` hands back a string, and an
 * emptied field hands back '', so the request is built from a clamped integer
 * rather than from whatever is in the box.
 */
const normalizedAmount = computed(() => {
  const parsed = Number.parseInt(grant.amount, 10)
  if (!Number.isFinite(parsed)) return 1
  return Math.min(Math.max(parsed, 1), maxAmountForUnit.value)
})

const grantSummary = computed(() => t('admin.backoffice.lookup.grant_plan_summary', {
  plan: t(`pricing.plans.tiers.${grant.tier}.name`),
  duration: t(
    `admin.backoffice.lookup.grant_plan_duration_${grant.unit}`,
    normalizedAmount.value,
    { count: normalizedAmount.value },
  ),
}))

function applyPreset(preset) {
  grant.amount = preset.amount
  grant.unit = preset.unit
}

// Switching to a shorter-ceilinged unit must not leave an out-of-range number
// sitting in the box for the operator to submit.
watch(() => grant.unit, () => {
  grant.amount = normalizedAmount.value
})

const clarityLink = computed(() => {
  const projectId = runtimeConfig.public.clarityProjectId
  if (!projectId) return null
  return `https://clarity.microsoft.com/projects/view/${projectId}/impressions?CustomUserId=is%3B${props.user.id}`
})

const subject = computed(() => t('admin.backoffice.lookup.confirm_subject', {
  name: props.user.name || t('admin.backoffice.lookup.unnamed'),
  email: props.user.email,
}))

/**
 * One descriptor per action: what to say, and what to call. Keeping the
 * request next to the copy is what stops a dialog from describing one
 * consequence while the button performs another.
 */
const actions = computed(() => ({
  password_reset: {
    title: t('admin.backoffice.lookup.action_password_reset'),
    consequence: t('admin.backoffice.lookup.confirm_password_reset'),
    confirmLabel: t('admin.backoffice.lookup.action_password_reset'),
    color: 'primary',
    tone: 'info',
    icon: 'i-heroicons-key-16-solid',
    request: () => adminApi.sendPasswordResetEmail({ user_id: props.user.id }),
  },
  verification_email: {
    title: t('admin.backoffice.lookup.action_verification_email'),
    consequence: t('admin.backoffice.lookup.confirm_verification_email', { email: props.user.email }),
    confirmLabel: t('admin.backoffice.lookup.action_verification_email'),
    color: 'primary',
    tone: 'info',
    icon: 'i-heroicons-envelope-16-solid',
    request: () => adminApi.sendVerificationEmail({ user_id: props.user.id }),
  },
  block: {
    title: t('admin.backoffice.lookup.action_block'),
    consequence: t('admin.backoffice.lookup.confirm_block'),
    confirmLabel: t('admin.backoffice.lookup.action_block'),
    color: 'error',
    tone: 'danger',
    icon: 'i-heroicons-no-symbol-20-solid',
    requireReason: true,
    reasonLabel: t('admin.backoffice.lookup.reason_label'),
    reasonHelp: t('admin.backoffice.lookup.reason_help'),
    request: (reason) => adminApi.blockUser({ user_id: props.user.id, reason }),
    refreshesUser: true,
  },
  unblock: {
    title: t('admin.backoffice.lookup.action_unblock'),
    consequence: t('admin.backoffice.lookup.confirm_unblock'),
    confirmLabel: t('admin.backoffice.lookup.action_unblock'),
    color: 'primary',
    tone: 'warning',
    icon: 'i-heroicons-lock-open-20-solid',
    requireReason: true,
    reasonLabel: t('admin.backoffice.lookup.reason_label'),
    reasonHelp: t('admin.backoffice.lookup.reason_help'),
    request: (reason) => adminApi.unblockUser({ user_id: props.user.id, reason }),
    refreshesUser: true,
  },
  disable_2fa: {
    title: t('admin.backoffice.lookup.action_disable_2fa'),
    consequence: t('admin.backoffice.lookup.confirm_disable_2fa'),
    confirmLabel: t('admin.backoffice.lookup.action_disable_2fa'),
    color: 'error',
    tone: 'danger',
    icon: 'i-heroicons-shield-exclamation-20-solid',
    requireReason: true,
    reasonLabel: t('admin.backoffice.lookup.reason_label'),
    reasonHelp: t('admin.backoffice.lookup.reason_2fa_help'),
    request: (reason) => adminApi.disableTwoFactor({ user_id: props.user.id, reason }),
    refreshesUser: true,
  },
  grant_plan: {
    title: t('admin.backoffice.lookup.action_grant_plan'),
    consequence: t('admin.backoffice.lookup.confirm_grant_plan', {
      days: GRANT_OFFER_VALID_DAYS,
    }),
    confirmLabel: t('admin.backoffice.lookup.grant_plan_send'),
    color: 'primary',
    tone: 'info',
    icon: 'i-heroicons-gift-16-solid',
    request: () => adminApi.offerPlanSubscription({
      user_id: props.user.id,
      tier: grant.tier,
      duration_amount: normalizedAmount.value,
      duration_unit: grant.unit,
    }),
    refreshesUser: true,
  },
  discount: {
    title: t('admin.backoffice.lookup.action_apply_discount'),
    consequence: t('admin.backoffice.lookup.confirm_apply_discount'),
    confirmLabel: t('admin.backoffice.lookup.action_apply_discount'),
    color: 'primary',
    tone: 'info',
    icon: 'i-heroicons-tag-16-solid',
    request: () => adminApi.applyDiscount({ user_id: props.user.id }),
    reloadsProfile: true,
  },
  clear_cache: {
    title: t('admin.backoffice.lookup.action_clear_cache'),
    consequence: t('admin.backoffice.lookup.confirm_clear_cache'),
    confirmLabel: t('admin.backoffice.lookup.action_clear_cache'),
    color: 'primary',
    tone: 'info',
    icon: 'i-heroicons-arrow-path-20-solid',
    request: () => adminApi.clearUserCache({ user_id: props.user.id }),
    reloadsProfile: true,
  },
}))

const dialog = computed(() => actions.value[activeAction.value] || {})

function ask(action) {
  if (pending.value) return
  activeAction.value = action
  dialogError.value = ''
  confirmOpen.value = true
}

async function run(reason) {
  const action = actions.value[activeAction.value]
  // Guards both a double click on the confirm button and a stale dialog.
  if (!action || pending.value) return

  pending.value = activeAction.value
  dialogError.value = ''

  try {
    const response = await action.request(reason)
    confirmOpen.value = false
    alert.success(response?.message || t('admin.backoffice.lookup.action_done'))

    if (action.refreshesUser && response?.user) emit('user-updated', response.user)
    // Anything that can change derived state (plan, cache, verification) asks
    // the page to re-read the profile, so the summary stops disagreeing with
    // what just happened.
    if (action.refreshesUser || action.reloadsProfile) emit('refresh')
  } catch (error) {
    dialogError.value = isPermissionError(error)
      ? lookupErrorMessage(error, t('admin.backoffice.lookup.action_forbidden'))
      : lookupErrorMessage(error, t('admin.backoffice.lookup.action_failed'))
  } finally {
    pending.value = null
  }
}
</script>
