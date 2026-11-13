<template>
  <UModal
    :open="open"
    :title="title"
    :ui="{ content: 'sm:max-w-lg' }"
    :dismissible="!busy"
    @update:open="onOpenChange"
  >
    <template #body>
      <div class="space-y-4" data-testid="billing-plan-change-dialog">
        <div class="flex items-center justify-between gap-3 rounded-xl border border-ink-100 bg-ink-50/70 p-3">
          <div class="min-w-0 text-center">
            <p class="text-xs text-ink-500">מהמסלול</p>
            <p class="mt-0.5 truncate text-sm font-semibold text-ink-900">{{ fromLabel }}</p>
          </div>
          <UIcon name="i-heroicons-arrow-left" class="size-5 shrink-0 text-ink-400" aria-hidden="true" />
          <div class="min-w-0 text-center">
            <p class="text-xs text-ink-500">למסלול</p>
            <p class="mt-0.5 truncate text-sm font-semibold text-ink-900">{{ toLabel }}</p>
          </div>
        </div>

        <dl class="space-y-1.5 text-sm">
          <div class="flex items-baseline justify-between gap-2">
            <dt class="text-ink-600">מחיר חדש</dt>
            <dd class="font-semibold tabular-nums text-ink-900" dir="ltr">{{ priceLabel }}</dd>
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <dt class="text-ink-600">מחזור חיוב</dt>
            <dd class="font-medium text-ink-900">{{ interval === 'yearly' ? 'שנתי' : 'חודשי' }}</dd>
          </div>
        </dl>

        <p class="rounded-lg bg-brand-50 p-3 text-xs leading-5 text-brand-900">
          <UIcon name="i-heroicons-information-circle" class="me-1 inline-block size-4 align-[-2px]" aria-hidden="true" />
          {{ prorationNote }}
        </p>

        <!--
          A downgrade that silently blocks publishing or uploads is the
          fastest way to turn a saved customer into an angry one. Everything we
          can compute from their own usage is spelled out before they confirm.
        -->
        <div
          v-if="impact.quotas.length || impact.features.length"
          class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900"
          data-testid="billing-downgrade-impact"
        >
          <p class="flex items-center gap-1.5 text-sm font-semibold">
            <UIcon name="i-heroicons-exclamation-triangle" class="size-4 shrink-0" aria-hidden="true" />
            מה משתנה במעבר
          </p>

          <ul v-if="impact.quotas.length" class="mt-2 space-y-1.5 text-xs leading-5">
            <li v-for="quota in impact.quotas" :key="quota.key" class="flex gap-1.5">
              <span aria-hidden="true">•</span>
              <span>{{ quota.message }}</span>
            </li>
          </ul>

          <template v-if="impact.features.length">
            <p class="mt-3 text-xs font-medium">יכולות שלא יהיו זמינות:</p>
            <ul class="mt-1 flex flex-wrap gap-1.5">
              <li
                v-for="feature in impact.features"
                :key="feature"
                class="rounded-full bg-amber-100 px-2 py-0.5 text-[11px]"
              >
                {{ feature }}
              </li>
            </ul>
          </template>
        </div>

        <div
          v-else-if="gains.length"
          class="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900"
          data-testid="billing-upgrade-gains"
        >
          <p class="flex items-center gap-1.5 text-sm font-semibold">
            <UIcon name="i-heroicons-sparkles" class="size-4 shrink-0" aria-hidden="true" />
            מה נפתח לכם
          </p>
          <ul class="mt-2 flex flex-wrap gap-1.5">
            <li
              v-for="gain in gains"
              :key="gain"
              class="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px]"
            >
              {{ gain }}
            </li>
          </ul>
        </div>

        <div
          v-if="error"
          class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
          data-testid="billing-plan-change-error"
        >
          {{ error }}
        </div>

        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            class="min-h-11"
            :disabled="busy"
            label="ביטול"
            @click="close"
          />
          <UButton
            color="primary"
            class="min-h-11"
            :loading="busy"
            :disabled="busy"
            :label="confirmLabel"
            data-testid="billing-plan-change-confirm"
            @click="$emit('confirm')"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed } from 'vue'
import {
  planDowngradeImpact,
  planLabel,
  planUpgradeGains,
} from '~/lib/billing/plan-presentation.js'

/**
 * Confirmation step for an in-app plan swap.
 *
 * The swap itself is immediate and prorated, so this dialog is the last place a
 * customer can see what it costs and — on a downgrade — what it takes away. The
 * warnings are derived from their real workspace usage rather than a generic
 * feature table, because "you have 7 published forms and Lite allows 5" is the
 * only version of that sentence worth reading.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  fromTier: { type: Object, default: null },
  toTier: { type: Object, default: null },
  interval: { type: String, default: 'monthly' },
  direction: { type: String, default: 'upgrade' },
  priceLabel: { type: String, default: '' },
  /** Workspace usage rows from the billing overview. */
  workspaces: { type: Array, default: () => [] },
  // Pooled account meters (signed documents, AI generations).
  account: { type: Object, default: null },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
})

const emit = defineEmits(['update:open', 'confirm'])

const fromLabel = computed(() => planLabel(props.fromTier?.key))
const toLabel = computed(() => planLabel(props.toTier?.key))

const title = computed(() => {
  if (props.direction === 'downgrade') return `מעבר למסלול ${toLabel.value}`
  if (props.direction === 'interval') return 'שינוי מחזור החיוב'
  return `שדרוג למסלול ${toLabel.value}`
})

const confirmLabel = computed(() => {
  if (props.direction === 'downgrade') return 'אישור המעבר'
  if (props.direction === 'interval') return 'אישור השינוי'
  return 'שדרוג עכשיו'
})

// `changePlan` swaps with Paddle's `prorated_immediately`, which settles the
// difference on the spot: an upgrade is charged now, a downgrade turns the
// unused remainder into a credit against the coming invoices. Saying "we'll
// offset it next time" to someone about to be charged is a surprise charge on
// the one screen whose job is to remove them.
const prorationNote = computed(() => (
  props.direction === 'downgrade'
    ? 'המעבר נכנס לתוקף מיד. על התקופה שלא נוצלה במסלול הנוכחי יינתן זיכוי יחסי, שיקוזז מהחיובים הבאים.'
    : 'המעבר נכנס לתוקף מיד, והחיוב מתבצע עכשיו — רק על ההפרש היחסי לימים שנותרו בתקופה הנוכחית.'
))

const impact = computed(() => (  props.direction === 'downgrade'
    ? planDowngradeImpact({
      fromTier: props.fromTier,
      toTier: props.toTier,
      workspaces: props.workspaces,
      account: props.account,
      interval: props.interval,
    })
    : { quotas: [], features: [] }
))

const gains = computed(() => (
  props.direction === 'upgrade'
    ? planUpgradeGains({ fromTier: props.fromTier, toTier: props.toTier, interval: props.interval })
    : []
))

function close() {
  if (props.busy) return
  emit('update:open', false)
}

function onOpenChange(value) {
  // A swap in flight owns the dialog: closing it would hide the only place the
  // result of a real charge is reported.
  if (props.busy && !value) return
  emit('update:open', value)
}
</script>
