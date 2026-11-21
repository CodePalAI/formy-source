<template>
  <div
    v-if="safeUrl"
    ref="root"
    class="mt-6 flex flex-col items-center gap-3 text-center"
    data-testid="payment-redirect"
  >
    <!--
      Said once, when the countdown starts: a number read out every second
      would drown the receipt the payer is listening to.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >{{ announcement }}</p>
    <p
      v-if="counting"
      class="text-sm text-neutral-600 tabular-nums dark:text-neutral-300"
      data-testid="payment-redirect-countdown"
    >
      {{ countdown(remaining) }}
    </p>
    <div class="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
      <OpenFormButton
        :form="form"
        native-type="button"
        :to="safeUrl"
        :external="true"
        class="px-8"
        data-testid="payment-redirect-now"
      >
        {{ t('forms.payment.cardcom.redirect.now') }}
      </OpenFormButton>
      <UButton
        v-if="counting"
        variant="link"
        color="neutral"
        class="min-h-11 px-3 font-medium underline underline-offset-4 hover:no-underline"
        data-testid="payment-redirect-stay"
        @click="stay"
      >
        {{ t('forms.payment.cardcom.redirect.stay') }}
      </UButton>
    </div>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import OpenFormButton from '../OpenFormButton.vue'
import { sanitizeExternalUrl } from '~/lib/utils.js'
import { leavePageFor } from '~/lib/forms/payments/respondent-payment.js'

/**
 * The form's "redirect after sending", once its payment is verified. The
 * payer reads what they paid before they are taken away, and can stay. The
 * wait is long enough to find the way to stay with a screen reader.
 */
const props = defineProps({
  form: { type: Object, required: true },
  url: { type: String, default: null },
  seconds: { type: Number, default: 20 },
})

const { t } = useI18n()

// The address is the form owner's, so only a web address is followed.
const safeUrl = computed(() => sanitizeExternalUrl(props.url) || null)
const remaining = ref(props.seconds)
const counting = ref(false)
const announcement = ref('')
const root = ref(null)
let ticker = null

function countdown(count) {
  return t('forms.payment.cardcom.redirect.countdown', { count }, count)
}

function stop() {
  if (ticker !== null) clearInterval(ticker)
  ticker = null
  counting.value = false
}

// The "stay" button goes away with the countdown, so focus moves on to the
// way forward rather than falling back to the top of the page.
function stay() {
  stop()
  announcement.value = ''
  nextTick(() => {
    root.value?.querySelector('[data-testid="payment-redirect-now"]')?.focus()
  })
}

onMounted(() => {
  if (!safeUrl.value) return
  counting.value = true
  announcement.value = countdown(remaining.value)
  ticker = setInterval(() => {
    remaining.value -= 1
    if (remaining.value > 0) return
    stop()
    leavePageFor(safeUrl.value)
  }, 1000)
})

onBeforeUnmount(stop)
</script>
