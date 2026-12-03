<template>
  <!--
    One control surface for the whole wizard.

    The page used to carry three: a Next button under the step, a sticky cost
    rail down the side of the desktop layout, and a second fixed bar on mobile
    that repeated the send button and the count. They said overlapping things
    in three places and each one cost chrome. This is all of it, in the one
    place the eye already goes for "what happens next", at every width.

    Opaque rather than glass: content scrolls underneath it, and without a
    blur (older Safari, low-power mode) the glass let that text read through
    the bar and its disabled button.
    Sticky rather than fixed, so it participates in the layout and the last
    row of the step is never hidden behind it.

    That covers the document flow, but not the browser's own scrolling -
    focusing a field, following an anchor, the mobile keyboard pushing the
    caret into view. Those measure against the scrollport, which a sticky
    element does not shrink, so the field you just tapped could settle
    underneath the bar. The script below reserves the bar's measured height as
    scroll padding for as long as it is on screen.
  -->
  <div
    ref="bar"
    data-bottom-action-bar
    class="surface-glass sticky bottom-4 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-white! px-3 py-2.5 dark:bg-neutral-900!"
    data-tour="bulk-cost"
    data-testid="bulk-action-bar"
  >
    <!--
      Two rows on a phone: the numbers get the full width above, and the two
      buttons share the row below with the primary one taking whatever is left.
      Three items across 343px otherwise crushed the send button to its icon.
    -->
    <UButton
      v-if="step > 0"
      class="order-2 sm:order-1"
      color="neutral"
      variant="ghost"
      :icon="isRtl ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'"
      :label="$t('bulk_send.back')"
      data-testid="bulk-back"
      @click="emit('back')"
    />

    <!--
      The cost, never behind a button. A batch that exhausts the quota part-way
      leaves some recipients committed to a document the rest can never
      receive, so the number follows the selection instead of waiting for the
      review step to disclose it.
    -->
    <!--
      Collapsed to nothing when there is nothing to say, so an empty status
      region does not reserve a full dead row above the button on a phone.
    -->
    <div
      class="order-1 min-w-0 sm:order-2 sm:basis-0 sm:flex-1"
      :class="(showHint || hasStats) && 'basis-full'"
      role="status"
    >
      <!--
        What is missing beats what is counted. A disabled button can only say
        "no"; when there is a reason it goes here, in the same place the
        numbers would be, rather than stacking a second line onto the bar.
      -->
      <div
        v-if="showHint"
        class="flex min-w-0 items-center gap-x-2"
      >
        <p
          id="bulk-bar-hint"
          class="min-w-0 flex-1 truncate text-sm text-ink-500"
          :title="hint"
          data-testid="bulk-bar-hint"
        >
          {{ hint }}
        </p>
        <!--
          Where the reason has a place to go - the row check's first problem -
          the bar takes the sender there rather than only saying no.
        -->
        <UButton
          v-if="hintAction"
          class="min-h-11 shrink-0"
          color="primary"
          variant="link"
          size="sm"
          :label="hintAction"
          data-testid="bulk-bar-hint-action"
          @click="emit('hint-action')"
        />
      </div>

      <dl
        v-else-if="hasStats"
        class="flex min-w-0 items-center gap-x-4 gap-y-0.5"
      >
        <!--
          Named here for as long as it is the only thing chosen, and dropped on
          the last step where the summary directly above already carries it
          with its preview button.
        -->
        <div
          v-if="showFormTitle"
          class="min-w-0 flex-1"
        >
          <dt class="text-xs text-ink-500">
            {{ $t('bulk_send.summary.form') }}
          </dt>
          <dd class="truncate text-sm font-medium text-ink-900">
            {{ formTitle }}
          </dd>
        </div>

        <div
          v-if="estimating || estimate"
          class="min-w-0 shrink-0"
        >
          <dt class="text-xs text-ink-500">
            {{ groupedEstimate ? $t('bulk_send.documents_stat') : $t('bulk_send.recipients') }}
          </dt>
          <dd class="text-sm font-semibold tabular-nums text-ink-900">
            <USkeleton
              v-if="estimating"
              class="h-5 w-8"
            />
            <span
              v-else
              data-testid="bulk-bar-recipients"
            >{{ estimate?.recipients ?? 0 }}</span>
          </dd>
        </div>

        <!--
          Omitted for a fill batch until there is something to forecast: it
          reserves no quota at the moment it goes out, and a zero next to
          "cost" reads as a promise rather than as "not yet spent".
        -->
        <div
          v-if="showCost"
          class="min-w-0 shrink-0"
        >
          <dt class="text-xs text-ink-500">
            {{ isFill ? $t('bulk_send.cost_forecast') : $t('bulk_send.cost') }}
          </dt>
          <dd
            class="text-sm font-semibold tabular-nums"
            :class="overQuota ? 'text-red-600' : 'text-ink-900'"
          >
            <USkeleton
              v-if="estimating"
              class="h-5 w-8"
            />
            <span
              v-else
              data-testid="bulk-bar-cost"
            >{{ estimate?.total ?? 0 }}</span>
          </dd>
        </div>
      </dl>
    </div>

    <!--
      The reason a disabled button is disabled, bound to the button itself:
      the status region announces it on change, but somebody who tabs onto a
      dead button afterwards has to be able to hear why.
    -->
    <UButton
      v-if="!isLastStep"
      class="order-3 flex-1 justify-center sm:flex-none"
      color="primary"
      size="lg"
      :trailing-icon="isRtl ? 'i-heroicons-arrow-left' : 'i-heroicons-arrow-right'"
      :disabled="!canAdvance"
      :aria-describedby="showHint ? 'bulk-bar-hint' : undefined"
      :label="$t('bulk_send.next')"
      data-testid="bulk-next"
      @click="emit('next')"
    />

    <UButton
      v-else
      class="order-3 flex-1 justify-center sm:flex-none"
      color="primary"
      size="lg"
      icon="i-heroicons-paper-airplane"
      :loading="sending"
      :disabled="sending || (!upgradeAvailable && !canSend)"
      :aria-describedby="showHint ? 'bulk-bar-hint' : undefined"
      data-testid="bulk-send-btn"
      @click="emit(upgradeAvailable ? 'upgrade' : 'send')"
    >
      <!--
        A signing batch names what it sends once the row check has counted
        it: documents, not people, and how many the check is holding back.
      -->
      <template v-if="isFill">
        {{ $t('bulk_send.send_fill_now') }}
      </template>
      <template v-else-if="sendCount !== null">
        {{ $t('bulk_send.send_documents', { count: sendCount }, sendCount) }}
        <template v-if="rejected">
          {{ $t('bulk_send.send_rejected', { count: rejected }, rejected) }}
        </template>
      </template>
      <template v-else>
        {{ $t('bulk_send.send_now') }}
      </template>
      <ProTag
        v-if="upgradeAvailable"
        :feature="planLocked ? 'bulk_send' : null"
        :scenario="planLocked ? 'bulk_send' : 'signed_submissions'"
        :plan="upgradePlan"
        :allowed="false"
        :interactive="false"
      />
    </UButton>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ProTag from '~/components/app/ProTag.vue'

const props = defineProps({
  step: { type: Number, default: 0 },
  isLastStep: { type: Boolean, default: false },
  mode: { type: String, default: 'fill' },
  formTitle: { type: String, default: '' },
  estimate: { type: Object, default: null },
  estimating: { type: Boolean, default: false },
  canAdvance: { type: Boolean, default: false },
  canSend: { type: Boolean, default: false },
  sending: { type: Boolean, default: false },
  planLocked: { type: Boolean, default: false },
  upgradePlan: { type: String, default: null },
  // What is missing, when something is. Named here rather than left to the
  // disabled button, which can only say "no".
  hint: { type: String, default: '' },
  // A way to act on the hint, when there is one: the label of a link beside
  // it that emits `hint-action`.
  hintAction: { type: String, default: '' },
})

const emit = defineEmits(['back', 'next', 'send', 'upgrade', 'hint-action'])

const { isRtl } = useAppDirection()

const isFill = computed(() => props.mode === 'fill')
const upgradeAvailable = computed(() => props.planLocked || Boolean(props.upgradePlan))

const preflight = computed(() => props.estimate?.preflight ?? null)
const groupedEstimate = computed(() => !!preflight.value?.grouping?.enabled)
const sendCount = computed(() =>
  preflight.value && !props.estimating ? (props.estimate?.recipients ?? 0) : null,
)
const rejected = computed(() => preflight.value?.summary?.error ?? 0)

const showFormTitle = computed(() => !!props.formTitle && !props.isLastStep)

// Numbers appear once there are numbers; before that the chosen form stands in
// for them, so the bar is never a wide empty pane with a button at one end.
const hasStats = computed(
  () => props.estimating || !!props.estimate || showFormTitle.value,
)

// The reason wins wherever the primary action is refused: at that moment the
// count is not what the user needs to read.
const showHint = computed(
  () => !!props.hint && !(props.isLastStep ? props.canSend : props.canAdvance),
)

const showCost = computed(() => {
  if (!props.estimating && !props.estimate) return false

  return !isFill.value || (props.estimate?.total ?? 0) > 0
})

const overQuota = computed(
  () => !!props.estimate && (props.estimate.fits === false || props.estimate.forecast_exceeds_quota === true),
)

// The bar's height is measured rather than assumed: it wraps to two rows on a
// phone, and the hint line appears and disappears as the step becomes valid.
// A hard-coded number would be wrong in exactly the states that matter.
const bar = ref(null)
const BAR_OFFSET = 24 // bottom-4 (16px) plus a little air

let observer = null

const applyScrollPadding = () => {
  if (!bar.value) return

  const height = Math.round(bar.value.getBoundingClientRect().height)
  document.documentElement.style.scrollPaddingBottom = `${height + BAR_OFFSET}px`
}

onMounted(() => {
  applyScrollPadding()

  if (typeof ResizeObserver === 'undefined') return

  observer = new ResizeObserver(applyScrollPadding)
  observer.observe(bar.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  document.documentElement.style.scrollPaddingBottom = ''
})
</script>
