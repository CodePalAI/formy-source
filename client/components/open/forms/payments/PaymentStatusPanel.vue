<template>
  <section
    class="payment-status mx-auto flex w-full max-w-md flex-col items-center text-center"
    :aria-busy="isWaitingState ? 'true' : 'false'"
    :data-state="state"
    data-testid="payment-status"
  >
    <!--
      A state change moves focus to its heading, which is read out. This
      region carries what changes without one: the "taking longer" note, and
      the result of a check that found nothing new.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >{{ liveMessage }}</p>

    <Transition
      name="payment-state"
      mode="out-in"
    >
      <div
        :key="state"
        class="flex w-full flex-col items-center"
      >
        <div
          class="payment-status-mark flex size-14 items-center justify-center rounded-full"
          :class="markClass"
          aria-hidden="true"
        >
          <svg
            v-if="isPaidState"
            viewBox="0 0 24 24"
            class="size-7"
            fill="none"
            stroke="currentColor"
            stroke-width="2.25"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path
              class="payment-status-check"
              d="M5 12.5l4.5 4.5L19 7.5"
              pathLength="1"
            />
          </svg>
          <Loader
            v-else-if="isWaitingState"
            class="size-6"
          />
          <UIcon
            v-else
            :name="markIcon"
            class="size-7"
          />
        </div>

        <h2
          :ref="onHeading"
          tabindex="-1"
          class="payment-status-heading mt-4 text-xl font-semibold leading-snug text-balance text-neutral-900 dark:text-white"
          data-testid="payment-status-heading"
        >
          {{ copy.heading }}
        </h2>
        <p
          v-if="copy.body"
          class="mt-2 max-w-[44ch] text-[15px] leading-6 text-pretty text-neutral-600 dark:text-neutral-300"
          data-testid="payment-status-body"
        >
          {{ copy.body }}
        </p>

        <div
          v-if="showsAmount"
          class="mt-5"
          data-testid="payment-status-amount"
        >
          <span class="sr-only">{{ t('forms.payment.cardcom.to_pay') }} </span>
          <bdi
            dir="ltr"
            class="block text-3xl font-semibold tabular-nums tracking-tight text-neutral-900 dark:text-white"
          >{{ amountText }}</bdi>
          <p
            v-if="productName"
            class="mt-1 text-sm text-neutral-700 dark:text-neutral-300"
          >
            {{ productName }}
          </p>
          <p
            v-if="maxInstallments > 1"
            class="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400"
          >
            {{ t('forms.payment.cardcom.installments', { count: maxInstallments }) }}
          </p>
        </div>

        <!-- The payer's own receipt: what they can quote to the business. -->
        <dl
          v-if="isPaidState"
          class="mt-5 w-full divide-y divide-neutral-200 border-y border-neutral-200 text-start text-sm dark:divide-neutral-700 dark:border-neutral-700"
          data-testid="payment-receipt"
        >
          <div class="flex items-baseline justify-between gap-4 py-2.5">
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('forms.payment.cardcom.flow.receipt.amount') }}
            </dt>
            <dd class="font-medium text-neutral-900 dark:text-white">
              <bdi
                dir="ltr"
                class="tabular-nums"
              >{{ amountText }}</bdi>
            </dd>
          </div>
          <div
            v-if="receipt.installments"
            class="flex items-baseline justify-between gap-4 py-2.5"
          >
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('forms.payment.cardcom.flow.receipt.installments') }}
            </dt>
            <dd class="font-medium tabular-nums text-neutral-900 dark:text-white">
              {{ receipt.installments }}
            </dd>
          </div>
          <div
            v-if="receipt.cardLast4"
            class="flex items-baseline justify-between gap-4 py-2.5"
          >
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('forms.payment.cardcom.flow.receipt.card') }}
            </dt>
            <dd class="font-medium text-neutral-900 dark:text-white">
              <bdi
                dir="ltr"
                class="tabular-nums"
              >•••• {{ receipt.cardLast4 }}</bdi>
            </dd>
          </div>
          <div
            v-if="receipt.transactionId"
            class="flex items-baseline justify-between gap-4 py-2.5"
          >
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('forms.payment.cardcom.flow.receipt.transaction') }}
            </dt>
            <dd class="font-medium text-neutral-900 dark:text-white">
              <bdi
                dir="ltr"
                class="tabular-nums"
              >{{ receipt.transactionId }}</bdi>
            </dd>
          </div>
          <div
            v-if="receipt.documentNumber"
            class="flex items-baseline justify-between gap-4 py-2.5"
          >
            <dt class="text-neutral-500 dark:text-neutral-400">
              {{ t('forms.payment.cardcom.flow.receipt.document') }}
            </dt>
            <dd class="flex items-baseline gap-2 font-medium text-neutral-900 dark:text-white">
              <bdi
                dir="ltr"
                class="tabular-nums"
              >{{ receipt.documentNumber }}</bdi>
              <a
                v-if="receipt.documentUrl"
                :href="receipt.documentUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="text-sm font-medium underline underline-offset-4 hover:no-underline"
                :style="{ color: 'var(--form-color)' }"
                data-testid="payment-receipt-document"
              >
                {{ t('forms.payment.cardcom.flow.receipt.view_document') }}<span class="sr-only"> ({{ t('forms.opens_in_new_tab') }})</span>
              </a>
            </dd>
          </div>
        </dl>

        <p
          v-if="newTab && isPaidState"
          class="mt-5 text-sm text-neutral-600 dark:text-neutral-300"
          data-testid="payment-close-tab"
        >
          {{ t('forms.payment.cardcom.flow.close_tab') }}
        </p>

        <div
          v-if="hasActions"
          class="mt-6 flex w-full flex-col items-center gap-2"
        >
          <!--
            A framed form cannot send the payer away, and a browser only lets a
            page open a tab from a real click: so the page is prepared first and
            offered as a link.
          -->
          <template v-if="state === STATE.LINK">
            <OpenFormButton
              :form="form"
              native-type="button"
              :to="checkoutUrl"
              target="_blank"
              class="px-8"
              data-testid="payment-open-link"
              @click="startWaiting"
              @auxclick="startWaiting"
            >
              {{ t('forms.payment.cardcom.flow.go_to_payment') }}<span class="sr-only"> ({{ t('forms.opens_in_new_tab') }})</span>
            </OpenFormButton>
            <!-- The link's own name already says it; this is for the eye. -->
            <p
              class="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400"
              aria-hidden="true"
            >
              <UIcon
                name="i-lucide-external-link"
                class="size-3.5"
                aria-hidden="true"
              />
              {{ t('forms.opens_in_new_tab') }}
            </p>
          </template>

          <OpenFormButton
            v-else-if="offersPayment(state)"
            :form="form"
            native-type="button"
            :loading="busy"
            class="px-8"
            data-testid="payment-pay"
            @click="pay"
          >
            {{ payLabel }}
          </OpenFormButton>

          <OpenFormButton
            v-else-if="checkIsPrimary"
            :form="form"
            native-type="button"
            :loading="checking"
            class="px-8"
            data-testid="payment-check"
            @click="checkAgain"
          >
            {{ t('forms.payment.cardcom.flow.check_again') }}
          </OpenFormButton>

          <a
            v-if="state === STATE.WAITING && checkoutUrl"
            :href="checkoutUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-medium text-neutral-700 underline underline-offset-4 hover:no-underline dark:text-neutral-200"
            data-testid="payment-reopen-link"
          >
            {{ t('forms.payment.cardcom.flow.reopen') }}<span class="sr-only"> ({{ t('forms.opens_in_new_tab') }})</span>
          </a>

          <p
            v-if="checkIsSecondary"
            class="text-sm text-neutral-600 dark:text-neutral-300"
          >
            <span v-if="state === STATE.READY">{{ t('forms.payment.cardcom.flow.paid_already') }} </span>
            <UButton
              variant="link"
              color="neutral"
              class="min-h-11 px-1 font-medium underline underline-offset-4 hover:no-underline"
              :loading="checking"
              data-testid="payment-check"
              @click="checkAgain"
            >
              {{ t('forms.payment.cardcom.flow.check_again') }}
            </UButton>
          </p>
        </div>

        <p
          v-if="state === STATE.OPENING && fallbackUrl"
          class="mt-5 text-sm text-neutral-600 dark:text-neutral-300"
        >
          {{ t('forms.payment.cardcom.flow.not_redirected') }}
          <a
            :href="fallbackUrl"
            class="font-medium underline underline-offset-4 hover:no-underline"
            :style="{ color: 'var(--form-color)' }"
          >{{ t('forms.payment.cardcom.flow.go_to_payment') }}</a>
        </p>
      </div>
    </Transition>
  </section>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import OpenFormButton from '../OpenFormButton.vue'
import Loader from '~/components/global/Loader.vue'
import { paymentsApi } from '~/api/payments.js'
import { getStorageArea } from '~/lib/browser/safe-storage'
import { isPageFramed } from '~/lib/signing/evidence.js'
import { readableServerMessage } from '~/lib/server-message.js'
import { formatShekels } from '~/lib/forms/payments/resolvePaymentAmount.js'
import {
  HINT_SUCCESS,
  STATE,
  STATUS_AWAITING,
  VERIFY_DELAYS_MS,
  WAITING_POLL_LIMIT_MS,
  WAITING_POLL_MS,
  checkoutFailure,
  forgetPayment,
  isMissingPayment,
  isSafeCheckoutUrl,
  leavePageFor,
  offersPayment,
  paidReceipt,
  paymentPageUrl,
  recentlyOpened,
  rememberPayment,
  returnState,
  settlePayment,
} from '~/lib/forms/payments/respondent-payment.js'

/**
 * The payer's way through a payment, from the moment the form is sent to the
 * verified receipt: the hand-off to Cardcom's page, the way back from it, and
 * a resume link opened later. Every outcome comes from the server, which asks
 * Cardcom itself; this decides only what to say and what the payer can do.
 */
const props = defineProps({
  // The form's look: its colour, button radius and size, and its title.
  form: { type: Object, required: true },
  slug: { type: String, required: true },
  token: { type: String, required: true },
  // `submit`: just sent, on to the payment page. `return`: back from
  // Cardcom's page, or on the payment's own link. `resume`: picked up from
  // this device's unfinished payment, on to the payment page.
  entry: {
    type: String,
    default: 'return',
    validator: (value) => ['submit', 'return', 'resume'].includes(value),
  },
  // How Cardcom's page sent the payer back: success, failed or cancelled.
  hint: { type: String, default: null },
  // This page was opened in a tab of its own by a framed form.
  newTab: { type: Boolean, default: false },
  // What the response owes, as the submit answered it.
  payment: { type: Object, default: null },
  // Whether this page sits in a frame; detected when not given.
  framed: { type: Boolean, default: null },
})

const emit = defineEmits(['paid', 'view', 'state'])

const { t, locale } = useI18n()

const state = ref(props.entry === 'return' ? STATE.VERIFYING : STATE.OPENING)
const view = ref(null)
const busy = ref(false)
const checking = ref(false)
const checkoutUrl = ref(null)
const fallbackUrl = ref(null)
const offline = ref(false)
const serverMessage = ref(null)
const slowness = ref(0)
const liveMessage = ref('')
const inFrame = ref(Boolean(props.framed))

let disposed = false
let paidAnnounced = false
let focusPending = props.entry !== 'return'
let waitingSince = 0
let lastCheckAt = 0
const timers = new Set()

function later(callback, ms) {
  const id = setTimeout(() => {
    timers.delete(id)
    callback()
  }, ms)
  timers.add(id)
  return id
}

function cancelTimer(id) {
  if (id === null || id === undefined) return
  clearTimeout(id)
  timers.delete(id)
}

const PAID_STATES = new Set([STATE.PAID, STATE.ALREADY_PAID])
const WAITING_STATES = new Set([STATE.OPENING, STATE.VERIFYING, STATE.WAITING])
const FORGETTING_STATES = new Set([STATE.PAID, STATE.ALREADY_PAID, STATE.EXPIRED, STATE.WITHDRAWN, STATE.NOT_FOUND])
const AMOUNTLESS_STATES = new Set([STATE.VERIFYING, STATE.PAID, STATE.ALREADY_PAID, STATE.NOT_FOUND, STATE.CHECK_FAILED])

const isPaidState = computed(() => PAID_STATES.has(state.value))
const isWaitingState = computed(() => WAITING_STATES.has(state.value))

const amountMinor = computed(() => {
  const amount = view.value?.amount_minor ?? props.payment?.amount_minor
  return Number.isInteger(amount) ? amount : null
})
const amountText = computed(() => formatShekels(amountMinor.value))
const showsAmount = computed(() => amountMinor.value !== null && !AMOUNTLESS_STATES.has(state.value))

// Cardcom's page shows the form's title when the owner named no product, so
// the payer is told the same thing here.
const productName = computed(() => {
  const name = view.value?.product_name ?? props.payment?.product_name
  if (typeof name === 'string' && name.trim() !== '') return name.trim()
  const title = props.form?.title
  return typeof title === 'string' ? title.trim() : ''
})

const maxInstallments = computed(() => {
  const count = Number(view.value?.max_installments ?? props.payment?.max_installments)
  return Number.isInteger(count) ? count : 1
})

const receipt = computed(() => paidReceipt(view.value))

// Static names, so the icon bundle finds them in this file.
const MARK_ICONS = {
  [STATE.LINK]: 'i-lucide-lock',
  [STATE.READY]: 'i-lucide-lock',
  [STATE.DECLINED]: 'i-lucide-circle-x',
  [STATE.CANCELLED]: 'i-lucide-rotate-ccw',
  [STATE.PENDING]: 'i-lucide-clock',
  [STATE.EXPIRED]: 'i-lucide-calendar-x',
  [STATE.WITHDRAWN]: 'i-lucide-ban',
  [STATE.IN_REVIEW]: 'i-lucide-hourglass',
  [STATE.UNAVAILABLE]: 'i-lucide-pause',
  [STATE.EXHAUSTED]: 'i-lucide-shield-alert',
  [STATE.NOT_FOUND]: 'i-lucide-search-x',
}

const markIcon = computed(() => {
  if (state.value === STATE.OPEN_FAILED || state.value === STATE.CHECK_FAILED) {
    return offline.value ? 'i-lucide-wifi-off' : 'i-lucide-triangle-alert'
  }
  return MARK_ICONS[state.value] ?? 'i-lucide-lock'
})

// The form's own colour for the way forward and the receipt; a quiet neutral
// for everything that is not the payer's to fix; red only for a decline.
const markClass = computed(() => {
  if (state.value === STATE.DECLINED) return 'bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400'
  if ([STATE.LINK, STATE.READY, STATE.OPENING, STATE.VERIFYING, STATE.WAITING].includes(state.value) || isPaidState.value) {
    return 'payment-status-mark--form'
  }
  return 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
})

const K = 'forms.payment.cardcom.flow'

const copy = computed(() => {
  switch (state.value) {
    case STATE.OPENING:
      return {
        heading: props.entry === 'submit' ? t(`${K}.saved_title`) : t(`${K}.opening_title`),
        body: inFrame.value ? t(`${K}.preparing`) : t(`${K}.redirecting`),
      }
    case STATE.LINK:
      return {
        heading: props.entry === 'submit' ? t(`${K}.saved_title`) : t(`${K}.link_title`),
        body: t(`${K}.link_body`),
      }
    case STATE.WAITING:
      return { heading: t(`${K}.waiting_title`), body: t(`${K}.waiting_body`) }
    case STATE.VERIFYING:
      return {
        heading: t(`${K}.verifying_title`),
        body: slowness.value >= 2 ? t(`${K}.verifying_very_slow`) : (slowness.value === 1 ? t(`${K}.verifying_slow`) : null),
      }
    case STATE.PAID:
      return { heading: t(`${K}.paid_title`), body: null }
    case STATE.ALREADY_PAID:
      return { heading: t(`${K}.already_paid_title`), body: t(`${K}.already_paid_body`) }
    case STATE.DECLINED:
      return { heading: t(`${K}.declined_title`), body: t(`${K}.declined_body`) }
    case STATE.CANCELLED:
      return { heading: t(`${K}.cancelled_title`), body: t(`${K}.cancelled_body`) }
    case STATE.READY:
      return { heading: t(`${K}.ready_title`), body: t(`${K}.ready_body`) }
    case STATE.PENDING:
      return { heading: t(`${K}.pending_title`), body: t(`${K}.pending_body`) }
    case STATE.CHECK_FAILED:
      return { heading: t(`${K}.check_failed_title`), body: t(`${K}.check_failed_body`) }
    case STATE.EXPIRED:
      return { heading: t(`${K}.expired_title`), body: t(`${K}.expired_body`) }
    case STATE.WITHDRAWN:
      return { heading: t(`${K}.withdrawn_title`), body: t(`${K}.withdrawn_body`) }
    case STATE.IN_REVIEW:
      return { heading: t(`${K}.in_review_title`), body: t(`${K}.in_review_body`) }
    case STATE.UNAVAILABLE:
      return { heading: t(`${K}.unavailable_title`), body: serverMessage.value || t(`${K}.unavailable_body`) }
    case STATE.EXHAUSTED:
      return { heading: t(`${K}.exhausted_title`), body: serverMessage.value || t(`${K}.exhausted_body`) }
    case STATE.OPEN_FAILED:
      return {
        heading: t(`${K}.open_failed_title`),
        body: offline.value ? t(`${K}.open_failed_offline`) : t(`${K}.open_failed_body`),
      }
    case STATE.NOT_FOUND:
    default:
      return { heading: t(`${K}.not_found_title`), body: t(`${K}.not_found_body`) }
  }
})

const payLabel = computed(() => {
  if (state.value === STATE.DECLINED || state.value === STATE.OPEN_FAILED) return t(`${K}.retry`)
  if (state.value === STATE.CANCELLED) return t(`${K}.back_to_payment`)
  return t(`${K}.go_to_payment`)
})

const checkIsPrimary = computed(() => [STATE.PENDING, STATE.CHECK_FAILED].includes(state.value))
const checkIsSecondary = computed(() => state.value === STATE.WAITING
  || (state.value === STATE.READY && recentlyOpened(view.value)))
const hasActions = computed(() => state.value === STATE.LINK
  || offersPayment(state.value)
  || checkIsPrimary.value
  || checkIsSecondary.value)

// The heading belongs to the state's own keyed block, which is built before it
// is put in the page: a node outside the document cannot take focus, so the
// move waits until it is in.
function onHeading(element) {
  if (!element || !focusPending) return
  if (element.isConnected) {
    focusHeading(element)
    return
  }
  nextTick(() => {
    if (focusPending && element.isConnected) focusHeading(element)
  })
}

function focusHeading(element) {
  focusPending = false
  element.focus({ preventScroll: true })
}

function receive(next) {
  view.value = next
  emit('view', next)
}

function forget() {
  forgetPayment(getStorageArea('local'), props.slug, props.token)
}

function remember() {
  rememberPayment(getStorageArea('local'), props.slug, {
    token: props.token,
    amountMinor: amountMinor.value,
    expiresAt: view.value?.resume_expires_at ?? props.payment?.resume_expires_at ?? null,
  })
}

function setState(next) {
  if (disposed) return
  if (state.value === next) return
  state.value = next
  focusPending = true
  emit('state', next)

  if (FORGETTING_STATES.has(next)) forget()
  if (PAID_STATES.has(next) && !paidAnnounced) {
    paidAnnounced = true
    emit('paid', { view: view.value, fresh: next === STATE.PAID })
  }
}

let slowTimers = []
function startSlowness() {
  stopSlowness()
  slowness.value = 0
  slowTimers = [
    later(() => { slowness.value = 1 }, 5000),
    later(() => {
      slowness.value = 2
      liveMessage.value = t(`${K}.verifying_very_slow`)
    }, 20000),
  ]
}
function stopSlowness() {
  slowTimers.forEach(cancelTimer)
  slowTimers = []
}

/** Ask the server what became of the payment, and keep asking after a success. */
async function settle() {
  setState(STATE.VERIFYING)
  startSlowness()
  const outcome = await settlePayment({
    check: () => paymentsApi.respondent.verify(props.slug, props.token),
    decide: (answer, { exhausted }) => returnState(answer, { hint: props.hint, exhausted }),
    delays: props.hint === HINT_SUCCESS ? VERIFY_DELAYS_MS : [],
    wait: (ms) => new Promise((resolve) => later(resolve, ms)),
    cancelled: () => disposed,
    onView: receive,
  })
  stopSlowness()
  if (!outcome) return
  conclude(outcome.state)
}

function conclude(next) {
  // In a frame the payer can only reach the payment page through a link, so
  // a payable state goes straight to preparing one.
  if (next === STATE.READY && inFrame.value) {
    startCheckout()
    return
  }
  // Still to be paid: kept on this device, so the form offers it next time.
  if (!FORGETTING_STATES.has(next)) remember()
  setState(next)
}

async function startCheckout() {
  if (busy.value) return
  busy.value = true
  serverMessage.value = null
  offline.value = false
  try {
    const result = await paymentsApi.respondent.checkout(props.slug, props.token, {
      newTab: inFrame.value || props.newTab,
    })
    if (disposed) return
    const url = result?.redirect_url
    if (!isSafeCheckoutUrl(url)) throw new Error('unsafe_checkout_url')

    if (inFrame.value) {
      checkoutUrl.value = url
      setState(STATE.LINK)
      return
    }
    leaveFor(url)
  } catch (error) {
    if (disposed) return
    onCheckoutFailure(error)
  } finally {
    busy.value = false
  }
}

function leaveFor(url) {
  setState(STATE.OPENING)
  // The address the back button and a reload come back to: this payment,
  // not an empty form inviting a second response.
  try {
    window.history.replaceState(window.history.state, '', paymentPageUrl(window.location, props.token))
  } catch {
    // An address that cannot be replaced only loses the way back.
  }
  leavePageFor(url)
  later(() => { fallbackUrl.value = url }, 4000)
}

function onCheckoutFailure(error) {
  const failure = checkoutFailure(error)
  if (failure.state === STATE.VERIFYING) {
    settle()
    return
  }
  offline.value = Boolean(failure.offline)
  if (failure.state === STATE.UNAVAILABLE || failure.state === STATE.EXHAUSTED) {
    serverMessage.value = readableServerMessage(error, { locale: locale.value })
  }
  setState(failure.state)
}

function pay() {
  startCheckout()
}

/** While paying in another tab: the state the server's answer moves to. */
function waitingState(answer) {
  if (answer?.status === STATUS_AWAITING) return STATE.WAITING
  return returnState(answer, { hint: HINT_SUCCESS, exhausted: true })
}

async function checkAgain() {
  if (checking.value) return
  checking.value = true
  lastCheckAt = Date.now()
  const from = state.value
  try {
    const answer = await paymentsApi.respondent.verify(props.slug, props.token)
    if (disposed) return
    receive(answer)
    const next = from === STATE.WAITING
      ? waitingState(answer)
      : returnState(answer, { hint: props.hint, exhausted: true })
    if (next === from) {
      liveMessage.value = t(`${K}.still_${from === STATE.READY ? 'unpaid' : 'pending'}`)
      return
    }
    if (from === STATE.WAITING) stopWaiting()
    conclude(next)
  } catch (error) {
    if (disposed) return
    if (isMissingPayment(error)) {
      stopWaiting()
      setState(STATE.NOT_FOUND)
      return
    }
    liveMessage.value = t(`${K}.check_failed_title`)
  } finally {
    checking.value = false
  }
}

let pollTimer = null

function startWaiting() {
  if (state.value === STATE.WAITING) return
  setState(STATE.WAITING)
  waitingSince = Date.now()
  schedulePoll()
  window.addEventListener('focus', onReturnToPage)
  document.addEventListener('visibilitychange', onReturnToPage)
}

function stopWaiting() {
  cancelTimer(pollTimer)
  pollTimer = null
  if (!import.meta.client) return
  window.removeEventListener('focus', onReturnToPage)
  document.removeEventListener('visibilitychange', onReturnToPage)
}

// The webhook settles the payment within seconds of paying, so a cheap read
// is enough here; Cardcom itself is asked when the payer comes back.
function schedulePoll() {
  if (Date.now() - waitingSince > WAITING_POLL_LIMIT_MS) return
  pollTimer = later(async () => {
    try {
      const answer = await paymentsApi.respondent.show(props.slug, props.token)
      if (disposed || state.value !== STATE.WAITING) return
      receive(answer)
      const next = waitingState(answer)
      if (next !== STATE.WAITING) {
        stopWaiting()
        setState(next)
        return
      }
    } catch (error) {
      if (disposed || state.value !== STATE.WAITING) return
      if (isMissingPayment(error)) {
        stopWaiting()
        setState(STATE.NOT_FOUND)
        return
      }
    }
    schedulePoll()
  }, WAITING_POLL_MS)
}

function onReturnToPage() {
  if (state.value !== STATE.WAITING || document.visibilityState === 'hidden') return
  if (Date.now() - lastCheckAt < WAITING_POLL_MS) return
  checkAgain()
}

// Back from Cardcom's page with the browser's back button, to a page the
// browser kept in memory: it still says it is on the way to pay.
function onPageShow(event) {
  if (!event.persisted || state.value !== STATE.OPENING) return
  fallbackUrl.value = null
  settle()
}

onMounted(() => {
  inFrame.value = props.framed ?? isPageFramed()
  window.addEventListener('pageshow', onPageShow)

  // Sent just now, or picked up on this device: the payer asked to pay, so
  // the page is opened at once. The server says if it is no longer payable.
  if (props.entry === 'submit' || props.entry === 'resume') {
    remember()
    startCheckout()
    return
  }
  settle()
})

onBeforeUnmount(() => {
  disposed = true
  timers.forEach((id) => clearTimeout(id))
  timers.clear()
  stopWaiting()
  window.removeEventListener('pageshow', onPageShow)
})

defineExpose({ state, checkAgain, pay })
</script>

<style scoped>
.payment-status-mark--form {
  color: var(--form-color, var(--color-brand-600));
  background-color: color-mix(in srgb, var(--form-color, var(--color-brand-600)) 12%, transparent);
}

/*
  The heading takes focus only so a screen reader reads the new state out; it
  is not a control. A payer back from Cardcom lands on a fresh page, where the
  browser shows that focus, and the app's focus ring is unlayered CSS that
  outranks a `focus:outline-none` utility.
*/
.payment-status-heading:focus {
  outline: none;
  box-shadow: none;
}

/* The one authored moment: the receipt's check draws itself in. */
.payment-status-check {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: payment-status-check-draw 300ms cubic-bezier(0.23, 1, 0.32, 1) 120ms forwards;
}

@keyframes payment-status-check-draw {
  to {
    stroke-dashoffset: 0;
  }
}

.payment-state-enter-active {
  transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1), transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.payment-state-leave-active {
  transition: opacity 120ms ease-in;
}

.payment-state-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.payment-state-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .payment-status-check {
    stroke-dashoffset: 0;
    animation: none;
  }

  .payment-state-enter-active {
    transition: opacity 120ms linear;
  }

  .payment-state-enter-from {
    transform: none;
  }
}
</style>
