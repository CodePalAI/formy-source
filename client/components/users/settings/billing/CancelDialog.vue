<template>
  <UModal
    :open="open"
    title="ביטול המנוי"
    :ui="{ content: 'sm:max-w-lg' }"
    :dismissible="!busy"
    @update:open="onOpenChange"
  >
    <template #body>
      <div class="space-y-4" data-testid="billing-cancel-dialog">
        <div class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
          <p class="flex items-center gap-1.5 text-sm font-semibold">
            <UIcon name="i-heroicons-information-circle" class="size-4 shrink-0" aria-hidden="true" />
            הגישה נשמרת עד סוף התקופה
          </p>
          <p class="mt-1 text-xs leading-5">
            <template v-if="accessUntil">
              המנוי לא יתחדש, ותוכלו להמשיך להשתמש במסלול {{ planName }} עד {{ accessUntil }}. אחר כך החשבון יעבור למסלול החינמי.
            </template>
            <template v-else>
              המנוי לא יתחדש. תוכלו להמשיך להשתמש במסלול {{ planName }} עד סוף התקופה ששולמה, ואחר כך החשבון יעבור למסלול החינמי.
            </template>
            אין החזר על התקופה שכבר שולמה.
          </p>
        </div>

        <!--
          Most cancellations are about price, not about the product. Offering the
          cheaper plan here — with its real price — saves the ones that are, and
          costs nothing for the ones that are not.
        -->
        <div
          v-if="retentionPlan"
          class="flex flex-col gap-3 rounded-lg border border-brand-200 bg-brand-50/70 p-3 sm:flex-row sm:items-center sm:justify-between"
          data-testid="billing-cancel-retention"
        >
          <div class="min-w-0">
            <p class="text-sm font-semibold text-brand-900">רק רוצים להוזיל?</p>
            <p class="mt-0.5 text-xs leading-5 text-brand-800">
              מסלול {{ retentionPlan.label }} עולה <span dir="ltr">{{ retentionPlan.priceLabel }}</span> לחודש{{ retentionPlan.intervalNote }} ומשאיר את הטפסים שלכם באוויר.
            </p>
          </div>
          <UButton
            color="primary"
            variant="solid"
            size="sm"
            class="min-h-11 shrink-0"
            :disabled="busy"
            :label="`מעבר ל${retentionPlan.label}`"
            data-testid="billing-cancel-retention-action"
            @click="$emit('switch-plan', retentionPlan.key)"
          />
        </div>

        <div v-if="lostFeatures.length">
          <p class="text-sm font-medium text-ink-800">מה שלא יהיה זמין אחרי סיום המנוי:</p>
          <ul class="mt-1.5 flex flex-wrap gap-1.5">
            <li
              v-for="feature in lostFeatures"
              :key="feature"
              class="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] text-ink-700"
            >
              {{ feature }}
            </li>
          </ul>
        </div>

        <fieldset>
          <legend class="text-sm font-medium text-ink-800">מה גרם לכם לבטל? (לא חובה)</legend>
          <div class="mt-2 space-y-1.5">
            <label
              v-for="option in CANCEL_REASONS"
              :key="option"
              class="flex cursor-pointer items-center gap-2 rounded-lg border border-ink-100 px-3 py-2 text-sm text-ink-700 transition hover:border-ink-200 hover:bg-ink-50"
              :class="{ 'border-brand-300 bg-brand-50/60': reason === option }"
            >
              <input
                v-model="reason"
                type="radio"
                name="billing-cancel-reason"
                :value="option"
                class="size-4 accent-brand-600"
                :disabled="busy"
              >
              <span>{{ option }}</span>
            </label>
          </div>
        </fieldset>

        <div
          v-if="error"
          class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
          data-testid="billing-cancel-error"
        >
          {{ error }}
        </div>

        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            class="min-h-11"
            :disabled="busy"
            label="השארת המנוי"
            @click="close"
          />
          <UButton
            color="error"
            class="min-h-11"
            :loading="busy"
            :disabled="busy"
            label="ביטול המנוי"
            data-testid="billing-cancel-confirm"
            @click="$emit('confirm', reason)"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { ref, watch } from 'vue'

/**
 * Cancellation dialog.
 *
 * Cancelling is always scheduled for the end of the paid period, so the copy
 * leads with what the customer keeps rather than with what they lose. A single
 * retention offer (the cheapest self-serve plan below theirs) sits above the
 * confirm button, and the optional reason is sent along so churn has a signal
 * attached to it instead of being a bare number in a dashboard.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  /** Hebrew name of the plan being cancelled. */
  planName: { type: String, default: '' },
  /** Formatted date the paid access runs out, when known. */
  accessUntil: { type: String, default: null },
  /** `{ key, label, priceLabel, intervalNote }` for the cheaper plan we offer. */
  retentionPlan: { type: Object, default: null },
  lostFeatures: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
})

const emit = defineEmits(['update:open', 'confirm', 'switch-plan'])

const CANCEL_REASONS = [
  'המחיר גבוה מדי',
  'אין לי צורך בטפסים כרגע',
  'חסרה לי יכולת מסוימת',
  'נתקלתי בבעיות טכניות',
  'עברתי לכלי אחר',
]

const reason = ref('')

watch(() => props.open, (isOpen) => {
  if (isOpen) reason.value = ''
})

function close() {
  if (props.busy) return
  emit('update:open', false)
}

function onOpenChange(value) {
  if (props.busy && !value) return
  emit('update:open', value)
}
</script>
