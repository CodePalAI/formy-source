<template>
  <section
    class="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
    :aria-label="t('admin.backoffice.lookup.summary_label')"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="truncate text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            {{ user.name || t('admin.backoffice.lookup.unnamed') }}
          </h2>
          <UBadge
            v-if="user.is_blocked"
            color="error"
            variant="subtle"
            icon="i-heroicons-no-symbol"
            data-testid="lookup-badge-blocked"
          >{{ t('admin.backoffice.lookup.badge_blocked') }}</UBadge>
          <UBadge
            :color="user.email_verified_at ? 'success' : 'warning'"
            variant="subtle"
            :icon="user.email_verified_at ? 'i-heroicons-check-badge' : 'i-heroicons-exclamation-circle'"
          >
            {{ user.email_verified_at ? t('admin.backoffice.lookup.badge_verified') : t('admin.backoffice.lookup.badge_unverified') }}
          </UBadge>
          <UBadge
            v-if="user.two_factor_enabled"
            color="neutral"
            variant="subtle"
            icon="i-heroicons-shield-check"
          >{{ t('admin.backoffice.lookup.badge_2fa') }}</UBadge>
          <UBadge
            :color="planColor"
            variant="subtle"
            icon="i-heroicons-sparkles"
            data-testid="lookup-badge-plan"
          >{{ planLabel }}</UBadge>
          <UBadge
            v-if="sourceBadge"
            :color="sourceBadge.color"
            variant="subtle"
            :icon="sourceBadge.icon"
            data-testid="lookup-badge-billing-source"
          >{{ sourceBadge.label }}</UBadge>
        </div>

        <!--
          Email and id are Latin/numeric runs inside a Hebrew page. Without an
          explicit `dir` the leading `#` and the trailing dot of an address jump
          to the wrong side of the string.
        -->
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-500">
          <span
            class="select-all font-mono"
            dir="ltr"
          >{{ user.email }}</span>
          <span
            class="select-all font-mono"
            dir="ltr"
          >#{{ user.id }}</span>
          <BackofficeUserPhone
            :user="user"
            empty="label"
            data-testid="lookup-summary-phone"
          />
          <a
            v-if="user.paddle_id"
            :href="`https://vendors.paddle.com/customers-v2/${user.paddle_id}`"
            target="_blank"
            rel="noopener"
            class="inline-flex items-center gap-1 font-mono text-primary-600 hover:underline dark:text-primary-400"
            dir="ltr"
          >
            <UIcon
              name="i-heroicons-credit-card"
              class="size-3.5"
              aria-hidden="true"
            />
            {{ user.paddle_id }}
          </a>
        </div>
      </div>

      <!--
        No `shrink-0` here: it pins the row to the intrinsic width of nine
        action buttons, so `flex-wrap` never fires and the whole page scrolls
        sideways on a 390px phone.
      -->
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <slot name="actions" />
      </div>
    </div>

    <dl class="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-neutral-200 pt-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-neutral-800">
      <div
        v-for="fact in facts"
        :key="fact.key"
        class="min-w-0"
      >
        <dt class="text-xs font-medium text-neutral-500">
          {{ fact.label }}
        </dt>
        <dd
          class="mt-0.5 truncate text-sm text-neutral-900 dark:text-neutral-100"
          :dir="fact.ltr ? 'ltr' : undefined"
          :class="fact.ltr ? 'text-start' : ''"
          :title="fact.title || fact.value"
        >
          {{ fact.value }}
        </dd>
      </div>
    </dl>

    <p
      v-if="blockNotice"
      class="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
      data-testid="lookup-block-notice"
    >
      {{ blockNotice }}
    </p>
  </section>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import { computed } from 'vue'
import { formatDateTime } from '~/lib/utils.js'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { billingSourceBadge } from '~/lib/backoffice/billing.js'

/**
 * The one-glance answer to "who am I talking to?".
 *
 * Everything a support agent reads back to a customer in the first thirty
 * seconds — verification state, when they signed up, where from, which plan,
 * whether the account is blocked and why — in one block, instead of scattered
 * across five collapsible cards further down the page.
 */
const props = defineProps({
  user: { type: Object, required: true },
  workspaces: { type: Array, default: () => [] },
  context: { type: Object, default: () => ({}) },
})

const { t, locale } = useI18n()

const planTier = computed(() => {
  if (props.context?.plan_tier) return props.context.plan_tier
  // Fall back to the best workspace plan when the context block is absent —
  // a child action re-emits the bare user row without it.
  const plans = props.workspaces.map((workspace) => workspace.plan)
  if (plans.includes('enterprise')) return 'enterprise'
  if (plans.includes('pro')) return 'pro'
  if (plans.includes('trialing')) return 'trialing'
  return 'free'
})

const planLabel = computed(() => translateEnum(t, 'admin.backoffice.workspaces.plan_', planTier.value))

// A trial or a staff grant reads the same as a paid plan by tier alone.
const sourceBadge = computed(() => billingSourceBadge(t, {
  billing_source: props.context?.billing_source,
  trial: props.context?.trial,
}))

const planColor = computed(() => {
  switch (planTier.value) {
    case 'enterprise':
      return 'primary'
    case 'pro':
      return 'success'
    case 'trialing':
      return 'warning'
    default:
      return 'neutral'
  }
})

function dateOrDash(value) {
  if (!value) return '—'
  return formatDateTime(value, locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
}

const facts = computed(() => {
  const signupSource = props.context?.signup_source

  return [
    {
      key: 'signup',
      label: t('admin.backoffice.lookup.fact_signed_up'),
      value: dateOrDash(props.user.created_at),
    },
    {
      key: 'source',
      label: t('admin.backoffice.lookup.fact_source'),
      value: signupSource
        ? translateEnum(t, 'admin.backoffice.lookup.source_', signupSource)
        : t('admin.backoffice.lookup.fact_source_unknown'),
    },
    {
      key: 'last_seen',
      label: t('admin.backoffice.lookup.fact_last_seen'),
      value: props.context?.last_seen_at || props.user.last_seen_at
        ? dateOrDash(props.context?.last_seen_at || props.user.last_seen_at)
        : t('admin.backoffice.lookup.fact_never'),
    },
    {
      key: 'verified',
      label: t('admin.backoffice.lookup.fact_verified_at'),
      value: props.user.email_verified_at
        ? dateOrDash(props.user.email_verified_at)
        : t('admin.backoffice.lookup.fact_not_verified'),
    },
    {
      key: 'workspaces',
      label: t('admin.backoffice.lookup.fact_workspaces'),
      value: String(props.workspaces.length),
    },
    {
      key: 'billing',
      label: t('admin.backoffice.lookup.fact_billing'),
      value: props.user.paddle_id
        ? t('admin.backoffice.lookup.fact_billing_linked')
        : t('admin.backoffice.lookup.fact_billing_none'),
    },
  ]
})

const blockNotice = computed(() => {
  if (!props.user.is_blocked) return ''
  const history = props.user.meta?.blocking_history
  const last = Array.isArray(history) && history.length ? history[history.length - 1] : null
  return t('admin.backoffice.lookup.blocked_since', {
    date: dateOrDash(props.user.blocked_at),
    reason: last?.reason || t('admin.backoffice.lookup.no_reason_recorded'),
  })
})
</script>
