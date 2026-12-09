<template>
  <section
    class="space-y-3"
    :aria-label="$t('bulk_send.summary.title')"
  >
    <div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-xl border border-ink-200 bg-white px-4 py-3">
      <div class="min-w-0">
        <p class="text-xs text-ink-500">
          {{ $t('bulk_send.summary.form') }}
        </p>
        <!--
          The chosen form, and a way back into it. By the time the wizard is
          here this line is the only remaining evidence of what is being sent,
          and a title alone does not distinguish four forms that share one.
        -->
        <button
          v-if="form"
          type="button"
          class="mt-0.5 flex min-w-0 items-center gap-1 text-start text-sm font-medium text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :aria-label="$t('bulk_send.step_form.preview_aria', { name: form.title || $t('bulk_send.step_form.untitled') })"
          data-testid="bulk-summary-preview"
          @click="emit('preview', form)"
        >
          <span class="truncate">{{ form.title || $t('bulk_send.step_form.untitled') }}</span>
          <UIcon
            name="i-heroicons-eye"
            class="size-3.5 shrink-0 text-ink-400"
            aria-hidden="true"
          />
        </button>
        <p
          v-else
          class="mt-0.5 text-sm text-ink-500"
        >
          {{ $t('bulk_send.summary.not_chosen') }}
        </p>
      </div>

      <!--
        The cost sits next to what is left of the quota, because those two
        numbers are only meaningful together: 40 signatures is fine on one
        plan and impossible on another, and the difference is not recoverable
        after the fact. The batch's own cost lives in the action bar, where it
        follows the selection from the first step; what this adds is the
        ceiling it is being measured against.
      -->
      <div
        v-if="estimate"
        class="min-w-[11rem] flex-1 sm:max-w-xs"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="flex items-center gap-1 text-xs text-ink-500">
            {{ $t('bulk_send.remaining') }}
            <BulkSendHelpTip
              :title="$t('bulk_send.help.remaining.title')"
              :body="$t('bulk_send.help.remaining.body')"
            />
          </p>
          <p class="text-sm font-medium tabular-nums text-ink-700">
            {{ estimate.remaining === null ? $t('bulk_send.unlimited') : estimate.remaining }}
          </p>
        </div>

        <!--
          How much of the quota this batch eats, as a shape rather than a
          subtraction. "38 of 40" is arithmetic the owner has to do; a bar
          that is nearly full is not.
        -->
        <template v-if="showQuotaBar">
          <div
            class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink-100"
            role="img"
            :aria-label="$t('bulk_send.summary.quota_aria', {
              total: estimate.total,
              remaining: estimate.remaining,
            })"
          >
            <div
              class="h-full rounded-full t-default"
              :class="estimate.fits ? 'bg-brand-500' : 'bg-red-500'"
              :style="{ width: `${quotaPercent}%` }"
            />
          </div>
          <p class="mt-1.5 text-xs text-ink-500">
            {{ $t('bulk_send.summary.quota_hint', {
              total: estimate.total,
              remaining: estimate.remaining,
            }) }}
          </p>
        </template>
      </div>
    </div>

    <div class="space-y-2">
      <!--
        A fill batch commits nothing at the moment it goes out: the quota is
        spent one answer at a time, by whoever actually replies. Saying so is
        the difference between "this will cost 200" and "this may cost up to
        200, and only for the people who answer".
      -->
      <UAlert
        v-if="isFill && estimate && estimate.recipients > 0"
        color="success"
        variant="subtle"
        icon="i-heroicons-check-circle"
        :description="$t('bulk_send.free_fill_batch')"
      />

      <UAlert
        v-else-if="estimate && estimate.total === 0 && estimate.recipients > 0"
        color="success"
        variant="subtle"
        icon="i-heroicons-check-circle"
        :description="$t('bulk_send.free_batch')"
      />

      <!--
        A forecast, not a refusal. The batch is allowed out: nothing is
        reserved, and the overage only materialises if every single person
        answers. Blocking it would refuse a send that may well fit.
      -->
      <UAlert
        v-if="isFill && estimate?.forecast_exceeds_quota"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="$t('bulk_send.forecast_exceeds_title')"
        :description="$t('bulk_send.forecast_exceeds_body', {
          total: estimate.total,
          remaining: estimate.remaining,
        }, estimate.total)"
      />

      <!--
        Nothing to do with quota, and true in both modes. The list is simply
        longer than what is left of this hour's outbound allowance, so it will
        go out in more than one sitting. Said before the send rather than
        after, because a progress bar that stops at 200 with no warning reads
        as a failure.
      -->
      <UAlert
        v-if="estimate?.will_pause"
        color="info"
        variant="subtle"
        icon="i-heroicons-pause-circle"
        :title="$t('bulk_send.will_pause_title')"
        :description="$t('bulk_send.will_pause_body', {
          now: estimate.recipients_before_pause,
          total: estimate.recipients,
        }, estimate.recipients_before_pause)"
      />

      <UAlert
        v-if="!isFill && estimate && !estimate.fits"
        color="error"
        variant="subtle"
        icon="i-heroicons-x-circle"
        :title="$t('bulk_send.does_not_fit_title')"
        :description="$t('bulk_send.does_not_fit_body', {
          total: estimate.total,
          remaining: estimate.remaining,
        }, estimate.total)"
      >
        <template #actions>
          <UButton
            color="error"
            size="xs"
            :label="$t('bulk_send.summary.upgrade')"
            :to="{ name: 'pricing' }"
          />
        </template>
      </UAlert>

      <!--
        The blocker with its fix attached, where one exists. A sign batch on a
        form that routes nowhere is the common case, and the fix is a single
        step — offered here rather than as an instruction to go elsewhere and
        learn what a signing round is.
      -->
      <UAlert
        v-if="firstBlocker"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="$t(`bulk_send.blocker.${firstBlocker}.title`)"
        :description="$t(`bulk_send.blocker.${firstBlocker}.body`)"
        data-testid="bulk-blocker"
      >
        <template
          v-if="estimate?.can_add_recipient_step"
          #actions
        >
          <UButton
            color="warning"
            size="xs"
            icon="i-heroicons-bolt"
            :loading="addingStep"
            :label="$t('bulk_send.add_recipient_step')"
            data-testid="bulk-add-recipient-step"
            @click="emit('addRecipientStep')"
          />
        </template>
      </UAlert>

      <p
        v-else-if="blockedReason"
        class="text-xs text-ink-500"
        data-testid="bulk-blocked-reason"
      >
        {{ blockedReason }}
      </p>
    </div>
  </section>
</template>

<script setup>
/**
 * What the batch costs, measured against what is left, before the commitment.
 *
 * A batch that runs out of quota part-way leaves some recipients legally
 * committed to a document the rest can never receive, and nothing after the
 * fact can unwind that.
 *
 * This used to be a sticky rail down the side of the whole wizard, which meant
 * two thirds of its life was spent showing "not chosen — — —" beside a form
 * picker. The running numbers moved to the action bar, where they follow the
 * selection from the first keystroke; what stayed here is the part that only
 * matters once there is a real list to commit: the ceiling, the shape of what
 * this batch eats out of it, and whatever stands in the way.
 */
import { computed } from 'vue'
import BulkSendHelpTip from '~/components/bulk-send/BulkSendHelpTip.vue'

const props = defineProps({
  form: { type: Object, default: null },
  estimate: { type: Object, default: null },
  estimating: { type: Boolean, default: false },
  blockedReason: { type: String, default: '' },
  // See BulkSendFormStep: added after the fact, so an omitted `mode` has to
  // keep meaning what it meant before the prop existed.
  mode: { type: String, default: 'sign' },
  addingStep: { type: Boolean, default: false },
})

const emit = defineEmits(['preview', 'addRecipientStep'])

const isFill = computed(() => props.mode === 'fill')

// Only the first: they are ordered by the server, and a stack of four alerts
// buries the one the owner has to act on.
const firstBlocker = computed(() => (props.estimate?.blockers ?? [])[0] ?? null)

const showQuotaBar = computed(
  () => !!props.estimate && props.estimate.remaining !== null && props.estimate.total > 0,
)

const quotaPercent = computed(() => {
  if (!showQuotaBar.value) return 0

  const { total, remaining } = props.estimate

  // Against remaining rather than the plan's whole allowance: what the owner
  // is deciding is whether this batch fits in what they still have.
  if (remaining <= 0) return 100

  return Math.min(100, Math.round((total / remaining) * 100))
})
</script>
