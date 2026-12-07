<template>
  <div class="min-h-screen bg-neutral-50 text-neutral-900">
    <header class="border-b border-neutral-200 bg-white">
      <div class="mx-auto flex h-16 max-w-[1180px] items-center justify-between px-4 sm:px-6">
        <NuxtLink
          :to="{ name: 'pricing' }"
          class="inline-flex items-center gap-2 text-sm font-medium text-neutral-600 transition-colors hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
        >
          <Icon
            name="i-lucide-arrow-right"
            class="size-4"
            aria-hidden="true"
          />
          <span>חזרה למסלולים</span>
        </NuxtLink>

        <NuxtLink
          :to="{ name: 'home' }"
          class="inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
          aria-label="Formy - חזרה לדף הבית"
        >
          <img
            src="/img/logo.png"
            alt=""
            class="size-7 object-contain"
          >
          <span class="text-lg font-semibold text-neutral-900">Formy</span>
        </NuxtLink>

        <div class="inline-flex items-center gap-2 text-sm font-medium text-emerald-700">
          <Icon
            name="i-lucide-shield-check"
            class="size-4"
            aria-hidden="true"
          />
          <span class="hidden sm:inline">תשלום מאובטח</span>
        </div>
      </div>
    </header>

    <!-- Three blocks, in the order a phone stacks them: what is being bought and
         what it costs, the payment form, then who takes the payment. A wide
         screen puts the first and the last beside the form. -->
    <div class="mx-auto grid min-h-[calc(100vh-4rem)] max-w-[1180px] lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <aside class="px-5 pt-7 sm:px-8 lg:col-start-1 lg:row-start-1 lg:border-e lg:border-neutral-200 lg:pt-10">
        <p
          v-if="checkoutPlanLabel && !orderSummary"
          class="mb-2 text-sm font-semibold text-brand-700"
        >
          {{ checkoutPlanLabel }}
        </p>
        <h1 class="text-2xl font-bold leading-8 text-neutral-950">
          {{ checkoutTitle }}
        </h1>
        <p
          v-if="checkoutDescription"
          class="mt-3 text-sm leading-6 text-neutral-600"
        >
          {{ checkoutDescription }}
        </p>

        <!-- Paddle's inline frame shows no items, totals or renewal terms, and
             Paddle's terms for an inline checkout require the page to. It is
             also the one part of the purchase a Hebrew reader can check
             without reading the English form. -->
        <section
          v-if="orderSummary"
          class="mt-5 rounded-lg border border-neutral-200 bg-white p-4"
          aria-labelledby="checkout-summary-heading"
          data-testid="checkout-summary"
        >
          <h2
            id="checkout-summary-heading"
            class="sr-only"
          >
            סיכום ההזמנה
          </h2>
          <p class="text-sm font-semibold text-brand-700">
            {{ checkoutPlanLabel }}
          </p>
          <ul
            v-if="planHighlights.length"
            class="mt-2 hidden space-y-1 text-sm leading-6 text-neutral-600 lg:block"
          >
            <li
              v-for="highlight in planHighlights"
              :key="highlight"
              class="flex items-start gap-2"
            >
              <Icon
                name="i-lucide-check"
                class="mt-1 size-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{{ highlight }}</span>
            </li>
          </ul>
          <dl class="mt-3 space-y-1.5 border-t border-neutral-100 pt-3 text-sm">
            <div
              v-for="row in orderSummary.rows"
              :key="row.key"
              class="flex items-baseline justify-between gap-4"
            >
              <dt class="text-neutral-600">
                {{ row.label }}
              </dt>
              <dd
                dir="ltr"
                class="tabular-nums text-neutral-800"
              >
                {{ row.value }}
              </dd>
            </div>
            <div
              class="flex items-baseline justify-between gap-4 text-base font-semibold text-neutral-950"
              :class="orderSummary.rows.length ? 'border-t border-neutral-100 pt-2' : ''"
            >
              <dt>לתשלום היום</dt>
              <dd
                dir="ltr"
                class="tabular-nums"
                data-testid="checkout-due-today"
              >
                {{ orderSummary.dueToday }}
              </dd>
            </div>
          </dl>
          <p
            v-if="orderSummary.renewal"
            class="mt-1 text-sm leading-6 text-neutral-600"
            data-testid="checkout-renewal"
          >
            {{ orderSummary.renewal }}
          </p>
          <!-- The approved nonprofit / student discount is on this transaction.
               Said in Hebrew beside Paddle's English total, and said for the
               trial too, where nothing is charged today and the discount
               starts with the first charge. -->
          <p
            v-if="checkoutDiscount"
            class="mt-3 flex items-start gap-2 rounded-md bg-emerald-50 px-2.5 py-2 text-sm leading-6 text-emerald-900"
            data-testid="checkout-discount"
          >
            <Icon
              name="i-lucide-badge-check"
              class="mt-1 size-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <span>{{ checkoutDiscountLine }}</span>
          </p>
        </section>

        <!-- What it takes to walk away, said before the card is asked for.
             Both lines restate the refund policy; the link is the one Paddle
             asks for when a seller's policy differs from its own. -->
        <ul
          v-if="orderSummary"
          class="mt-4 space-y-2 text-sm leading-6 text-neutral-700"
          data-testid="checkout-assurances"
        >
          <li class="flex items-start gap-2">
            <Icon
              name="i-lucide-calendar-x"
              class="mt-1 size-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <span>ביטול בכל עת בהגדרות החיוב. המסלול נשאר פעיל עד סוף התקופה ששולמה, והטפסים נשמרים.</span>
          </li>
          <li class="flex items-start gap-2">
            <Icon
              name="i-lucide-rotate-ccw"
              class="mt-1 size-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <span>
              רכישה ראשונה של מסלול בתשלום? החזר מלא בתוך 14 יום מהחיוב, מכל סיבה.
              <NuxtLink
                :to="{ name: 'refund-policy' }"
                target="_blank"
                class="font-medium text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
              >מדיניות ההחזרים<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></NuxtLink>
            </span>
          </li>
        </ul>

        <!-- Before the card is asked for, not after: a nonprofit or student can
             ask for the 50% from here, with the payment form left open. -->
        <DiscountEligibilityNotice
          v-if="showDiscountNotice"
          class="mt-4"
          variant="checkout"
          :enabled="showDiscountNotice"
          :trial="Boolean(trialDays)"
          hide-approved
          :context="{ planFamily: selectedPlanFamily, planInterval: selectedBillingPeriod, sourceSurface: 'checkout' }"
        />
        <!-- Approved after this checkout was opened: it is at the list price,
             and only a fresh one carries the discount. -->
        <div
          v-if="discountApprovedButMissing"
          class="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-950"
          role="status"
          data-testid="checkout-discount-reload"
        >
          <p class="font-semibold">
            {{ t('discount_request.checkout.approved_reload_title', { percent: discountView.percent }) }}
          </p>
          <p class="mt-0.5">
            {{ t('discount_request.checkout.approved_reload_body') }}
          </p>
          <UButton
            class="mt-2 min-h-11"
            color="primary"
            variant="solid"
            :label="t('discount_request.checkout.approved_reload_action')"
            @click="reloadWithDiscount"
          />
        </div>

        <a
          v-if="checkoutQuestionWhatsappUrl && !showCheckoutActions"
          :href="checkoutQuestionWhatsappUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-4 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
          data-testid="checkout-question-whatsapp"
        >
          <Icon name="i-lucide-message-circle" class="size-4 shrink-0" aria-hidden="true" />
          שאלה לפני התשלום? כתבו לנו בוואטסאפ
        </a>
      </aside>

      <section
        class="min-w-0 bg-white px-1 py-6 sm:px-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:px-10 lg:py-10"
        aria-label="פרטי תשלום"
      >
        <div class="mx-auto w-full max-w-[760px]">
          <!-- Right above the English fields, where the reader meets them. -->
          <section
            v-if="!showCheckoutActions"
            class="mb-4 border-b border-neutral-200 px-3 pb-4 sm:px-0"
            aria-labelledby="checkout-language-heading"
          >
            <h2
              id="checkout-language-heading"
              class="text-sm font-semibold text-neutral-900"
            >
              שדות התשלום מוצגים באנגלית
            </h2>
            <!-- Paddle takes Visa, Mastercard and Amex, among others, but not
                 the domestic-only Isracard brand. Said up front, it is a choice
                 of card; found out from an English decline, it is a dead end. -->
            <p class="mt-1 text-sm leading-6 text-neutral-600">
              ספקית התשלום, Paddle, עדיין לא מציעה טופס בעברית. אפשר לשלם בוויזה, במאסטרקארד או באמריקן אקספרס, אבל לא בכרטיס ישראכרט מקומי.
            </p>

            <details class="group mt-2">
              <summary class="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500">
                <span>תרגום השדות לעברית</span>
                <Icon
                  name="i-lucide-chevron-down"
                  class="size-4 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </summary>
              <dl class="mt-1 max-w-md divide-y divide-neutral-100 border-t border-neutral-100">
                <div
                  v-for="item in checkoutTranslations"
                  :key="item.english"
                  dir="ltr"
                  class="grid grid-cols-2 gap-3 py-2.5 text-xs leading-5"
                >
                  <dt class="text-start font-medium text-neutral-500">
                    {{ item.english }}
                  </dt>
                  <dd
                    dir="rtl"
                    class="text-start text-neutral-800"
                  >
                    {{ item.hebrew }}
                  </dd>
                </div>
              </dl>
            </details>
          </section>

          <div
            class="mb-4 flex min-h-6 items-center gap-2 px-3 text-sm sm:px-0"
            aria-live="polite"
          >
            <Loader
              v-if="isCheckoutBusy"
              class="size-4 text-brand-600"
            />
            <Icon
              v-else-if="showCheckoutActions"
              :name="checkoutStatus === 'cancelled' ? 'i-lucide-circle-x' : (checkoutBillingUpdating ? 'i-lucide-clock' : 'i-lucide-triangle-alert')"
              :class="checkoutStatus === 'cancelled' || checkoutBillingUpdating ? 'text-neutral-500' : 'text-red-600'"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            <Icon
              v-else
              name="i-lucide-badge-check"
              class="size-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <p :class="showCheckoutActions ? 'text-neutral-700' : 'text-neutral-500'">
              {{ statusMessage }}
            </p>
          </div>

          <div
            v-if="showCheckoutActions"
            class="mx-3 mb-6 border border-neutral-200 bg-neutral-50 p-5 sm:mx-0"
            role="alert"
          >
            <div class="flex flex-wrap gap-3">
              <UButton
                v-if="canRetryCheckout"
                color="primary"
                variant="solid"
                label="לנסות שוב"
                @click="retryCheckout"
              />
              <UButton
                v-if="showSupportAction"
                color="primary"
                variant="solid"
                label="פנייה לתמיכה"
                @click="contactSupport"
              />
              <UButton
                :to="{ name: 'pricing' }"
                color="neutral"
                variant="outline"
                label="חזרה למסלולים"
              />
            </div>
            <!-- A card the wallet declined or a checkout closed halfway is the
                 last step before paying; a person can usually finish it. -->
            <a
              v-if="checkoutWhatsappUrl"
              :href="checkoutWhatsappUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-4 hover:text-brand-700"
              data-testid="checkout-whatsapp"
            >
              <Icon name="i-lucide-message-circle" class="size-4 shrink-0" aria-hidden="true" />
              נתקעתם בתשלום? כתבו לנו בוואטסאפ ונעזור לסיים
            </a>
          </div>

          <div
            class="paddle-checkout-container w-full overflow-visible"
            :class="showCheckoutActions ? 'min-h-0' : 'min-h-[760px]'"
            :aria-busy="isCheckoutBusy"
          />

          <!-- Under the frame, next to Paddle's pay button and its English
               error. The frame stays open, so this is a way to finish the
               payment, not a dead end. -->
          <div
            v-if="paymentDeclined && !showCheckoutActions"
            class="mx-3 mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950 sm:mx-0"
            role="alert"
            data-testid="checkout-payment-declined"
          >
            <p class="font-semibold">
              התשלום לא עבר, והחיוב לא בוצע.
            </p>
            <p class="mt-1">
              אפשר לנסות שוב בטופס: לבדוק את פרטי הכרטיס, או לשלם בכרטיס או באמצעי תשלום אחר. כרטיס ישראכרט מקומי לא נתמך, אבל ויזה, מאסטרקארד ואמריקן אקספרס כן.
            </p>
            <a
              v-if="checkoutWhatsappUrl"
              :href="checkoutWhatsappUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-2 inline-flex min-h-11 items-center gap-1.5 font-medium underline decoration-amber-300 underline-offset-4 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
              data-testid="checkout-declined-whatsapp"
            >
              <Icon name="i-lucide-message-circle" class="size-4 shrink-0" aria-hidden="true" />
              נתקעתם? כתבו לנו בוואטסאפ ונעזור לסיים
            </a>
          </div>
        </div>
      </section>

      <div class="px-5 pb-10 pt-6 sm:px-8 lg:col-start-1 lg:row-start-2 lg:border-e lg:border-neutral-200 lg:pt-6">
        <div class="flex items-start gap-3 border-t border-neutral-200 pt-5">
          <Icon
            name="i-lucide-lock-keyhole"
            class="mt-0.5 size-5 shrink-0 text-emerald-700"
            aria-hidden="true"
          />
          <div class="space-y-2 text-sm leading-6 text-neutral-700">
            <p>פרטי הכרטיס עוברים ישירות ל-Paddle ואינם נשמרים ב-Formy.</p>
            <!-- Paddle's English footer says it is the reseller and Merchant of
                 Record, and the card statement says Paddle rather than Formy.
                 Explained in Hebrew, neither reads as someone else charging.
                 The English term is the footer's own words, kept verbatim so
                 the reader can find it there, and isolated left-to-right so
                 the parentheses around it stay put in a right-to-left line. -->
            <p data-testid="checkout-merchant-note">
              התשלום נגבה על ידי Paddle, שמשמשת כמשווקת של Formy (<bdi dir="ltr" lang="en">Merchant of Record</bdi>). לכן שמה מופיע בתחתית הטופס ובפירוט החיובים בכרטיס.
            </p>
            <!-- Paddle is Merchant of Record: the invoice is Paddle's, in
                 shekels, with no Israeli VAT. Said here so a business buyer
                 is not surprised after paying; see pricing.faq.items.payment. -->
            <p data-testid="checkout-invoice-note">
              המחיר שמוצג הוא הסכום הסופי, בלי תוספת מע״מ. חשבונית של Paddle בשקלים תגיע אליכם במייל, ותהיה זמינה גם בהגדרות החיוב.
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { billingApi } from "~/api/billing"
import DiscountEligibilityNotice from '~/components/pricing/discount/DiscountEligibilityNotice.vue'
import { useDiscountEligibility } from '~/composables/query/useDiscountEligibility'
import { whatsappContactUrl } from '~/lib/support/whatsapp.js'
import { readableServerMessage } from '~/lib/server-message.js'
import { billingUpdating } from '~/lib/billing-updating.js'
import { trialFirstChargeDate } from '~/lib/billing/checkout-trial'
import { discountedAmount } from '~/lib/billing/discount-eligibility'
import { checkoutSummary, checkoutTotalsFromEvent, planCheckoutTotals } from '~/lib/billing/checkout-summary'
import { planQuotaRows } from '~/lib/billing/plan-marketing'
import { checkoutDiscountFromBootstrap, partnerDiscountLine, partnerDisplayName } from '~/lib/billing/partner-discount'
import { carriedCreditedRef } from '~/lib/auth/credited-ref'
import {
  CHECKOUT_RECOVERY_FLOWS,
  checkoutRecoveryCompletionRoute,
  checkoutRecoverySuccessPath,
  normalizeCheckoutRecoveryBootstrap,
} from '~/lib/billing/checkout-recovery'

definePageMeta({
  layout: 'empty',
  middleware: ['auth'],
})

useHead({
  title: 'השלמת תשלום',
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})

const route = useRoute()
const router = useRouter()
const runtimeConfig = useRuntimeConfig()
const { openCheckout, releaseCheckout, setEventHandler } = usePaddleCheckout()
const checkoutEvidence = useCheckoutEvidence()
const { track: trackMarketingConversion } = useMarketingConversions()
const alert = useAlert()
let checkoutAttempt = null
let openingTimer = null
let disposed = false
let requestGeneration = 0

function stopOpeningTimer() {
  clearTimeout(openingTimer)
  openingTimer = null
}

function waitForCheckout() {
  if (checkoutStatus.value !== 'opening') return
  stopOpeningTimer()
  openingTimer = setTimeout(() => {
    checkoutAttempt?.emit('checkout.failed', { stage: 'sdk', reason: 'timeout' })
    releaseCheckout()
    failCheckout(new Error('Checkout load timed out'))
  }, 20000)
}

const checkoutStatus = ref('loading')
// Set by failCheckout; only meaningful while checkoutStatus is 'error'.
const checkoutErrorIsRetryable = ref(true)
// Also set by failCheckout: a re-seal's entitlement write freeze refused the
// checkout (lib/billing-updating.js). Nothing went wrong; it works again in a
// few minutes, so the page says so calmly and offers to try again.
const checkoutBillingUpdating = ref(false)
const recoveryFlow = ref(null)
const selectedPlanFamily = ref(firstQueryValue(route.query.plan))
const selectedBillingPeriod = ref(firstQueryValue(route.query.yearly) === 'true' ? 'yearly' : 'monthly')
const statusMessage = ref('מכינים את התשלום שלכם...')
const isCheckoutBusy = computed(() => ['loading', 'opening'].includes(checkoutStatus.value))
const showCheckoutActions = computed(() => ['cancelled', 'error'].includes(checkoutStatus.value))
// A cancelled checkout is always worth reopening; a failed one only when the
// failure was transient. See isRetryableCheckoutError.
const canRetryCheckout = computed(() => checkoutStatus.value === 'cancelled'
  || (checkoutStatus.value === 'error' && checkoutErrorIsRetryable.value))
// When retrying cannot help (e.g. a plan with no price behind it), offer a way
// out instead of leaving the user staring at a dead end.
const showSupportAction = computed(() => checkoutStatus.value === 'error' && !checkoutErrorIsRetryable.value)
const checkoutWhatsappUrl = computed(() => whatsappContactUrl(checkoutPlanName.value
  ? `היי, ניסיתי לשלם על מסלול ${checkoutPlanName.value} ב-Formy ונתקעתי`
  : 'היי, ניסיתי לשלם ב-Formy ונתקעתי'))
// Before paying, not only after a failure: the floating help button is kept
// off this page, where it covered the payment form on phones.
const checkoutQuestionWhatsappUrl = computed(() => whatsappContactUrl(checkoutPlanName.value
  ? `היי, יש לי שאלה לפני שאני משלם/ת על מסלול ${checkoutPlanName.value} ב-Formy`
  : 'היי, יש לי שאלה לפני שאני משלם/ת ב-Formy'))
const isPaymentMethodUpdate = computed(() => recoveryFlow.value === CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE)
// Set by the server when this checkout opens on the plan's free-trial price.
const trialDays = ref(null)
// The discount the server put on this checkout's transaction: the approved
// nonprofit / student one (`{ percent, kind }`), a partner's member discount
// (`kind: 'partner'`, with `payments`, `yearly` and the partner's `name`), or
// null for a list-price checkout.
const checkoutDiscount = ref(null)
// The totals Paddle last reported, in the customer's currency, after tax and
// any discount. Null until its first checkout event.
const liveTotals = ref(null)
// Paddle declined the last payment attempt; its form stays open for another.
const paymentDeclined = ref(false)
const { t, locale } = useI18n()
const { tiersByKey, formatPlanPrice, currency: planCurrency } = usePlanMatrix()
const selectedTier = computed(() => tiersByKey.value?.[selectedPlanFamily.value] || null)
const orderSummary = computed(() => {
  if (isPaymentMethodUpdate.value) return null
  // A checkout that cannot go ahead (a subscription already active, a plan
  // with no price) has nothing to add up.
  if (checkoutStatus.value === 'error' && !checkoutErrorIsRetryable.value) return null

  return checkoutSummary({
    live: liveTotals.value,
    estimate: planCheckoutTotals(selectedTier.value, {
      yearly: selectedBillingPeriod.value === 'yearly',
      trialDays: trialDays.value,
      currency: planCurrency.value,
      discountPercent: checkoutDiscount.value?.percent ?? null,
      discountPayments: checkoutDiscount.value?.payments ?? null,
    }),
  })
})
const checkoutDiscountLine = computed(() => {
  const discount = checkoutDiscount.value
  if (!discount) return ''
  if (discount.kind === 'partner') {
    const line = partnerDiscountLine({
      percent: discount.percent,
      payments: discount.payments,
      yearly: discount.yearly,
      partner: partnerDisplayName(discount.name, locale.value),
    })
    return t(trialDays.value ? 'partner_discount.checkout.after_trial' : 'partner_discount.checkout.after', { line: t(line.key, line.params) })
  }
  const kind = ['nonprofit', 'student'].includes(discount.kind)
    ? t(`discount_request.types_short.${discount.kind}`)
    : t('discount_request.types_short.nonprofit')
  return trialDays.value
    ? t('discount_request.checkout.applied_trial', { percent: discount.percent, kind })
    : t('discount_request.checkout.applied', { percent: discount.percent, kind })
})
// Asking for the discount is offered on a new subscription's checkout only:
// updating a card has nothing to discount.
const showDiscountNotice = computed(() => !isPaymentMethodUpdate.value
  && !['completed'].includes(checkoutStatus.value))
const { view: discountView } = useDiscountEligibility({ enabled: showDiscountNotice })
const discountApprovedButMissing = computed(() => discountView.value.state === 'approved'
  && !checkoutDiscount.value
  && !recoveryFlow.value
  && ['open', 'cancelled'].includes(checkoutStatus.value))

function reloadWithDiscount() {
  if (import.meta.client) window.location.reload()
}
// The plan's headline allowances, from the builder the pricing page uses, so
// the checkout cannot describe the plan differently from the page that sold it.
const planHighlights = computed(() => planQuotaRows(selectedTier.value, {
  t,
  formatCount: (value) => Number(value).toLocaleString('en-US'),
  yearly: selectedBillingPeriod.value === 'yearly',
}).slice(0, 3))
// What keeping the plan will cost and when, named before the card is taken:
// "no charge today" is only honest next to the charge that follows it.
const trialTerms = computed(() => {
  const tier = tiersByKey.value?.[selectedPlanFamily.value]
  if (!trialDays.value || !tier) return null
  const date = trialFirstChargeDate(trialDays.value)
    .toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })
  // The first charge after the trial is already the discounted one.
  const percent = checkoutDiscount.value?.percent ?? null
  const charge = selectedBillingPeriod.value === 'yearly'
    ? `${formatPlanPrice(discountedAmount(Number(tier.yearly) * 12, percent))} לשנה`
    : `${formatPlanPrice(discountedAmount(tier.monthly, percent))} לחודש`
  return { date, charge }
})
const checkoutTitle = computed(() => {
  if (isPaymentMethodUpdate.value) return 'עדכון אמצעי התשלום'
  return trialDays.value ? `${trialDays.value} ימים חינם` : 'השלמת המנוי'
})
const checkoutDescription = computed(() => {
  if (isPaymentMethodUpdate.value) return 'עדכנו את פרטי התשלום כדי שהמנוי ימשיך לפעול ללא הפרעה.'
  if (trialTerms.value) {
    return `לא תחויבו היום. אם תמשיכו, ב-${trialTerms.value.date} יחל חיוב של ${trialTerms.value.charge}. ביטול עד אז, בהגדרות החיוב, לא יעלה דבר.`
  }
  // The order summary says what is bought and what it costs.
  if (orderSummary.value) return null
  return 'עוד רגע מסיימים. השלימו את התשלום בטופס המאובטח.'
})
// Named as Paddle's own checkout names the product, in English, so the page
// and the payment form beside it agree.
const checkoutPlanName = computed(() => {
  const family = selectedPlanFamily.value
  return family ? ({ lite: 'Lite', basic: 'Basic', pro: 'Pro' })[family] || family : null
})
const checkoutPlanLabel = computed(() => {
  if (!checkoutPlanName.value) return null

  const period = selectedBillingPeriod.value === 'yearly' ? 'חיוב שנתי' : 'חיוב חודשי'
  return `מסלול ${checkoutPlanName.value} · ${period}`
})
const checkoutTranslations = [
  { english: 'Name on card', hebrew: 'שם בעל/ת הכרטיס' },
  { english: 'Card details', hebrew: 'פרטי הכרטיס' },
  { english: 'MM / YY', hebrew: 'חודש / שנה' },
  { english: 'CVV', hebrew: 'קוד האבטחה בכרטיס' },
  { english: 'Country', hebrew: 'מדינה' },
  { english: 'Subscribe now', hebrew: 'אישור המנוי והתשלום' },
]

function firstQueryValue(value) {
  return Array.isArray(value) ? value[0] : value
}

function checkoutSuccessUrl(path = '/subscriptions/success') {
  const origin = runtimeConfig.public.appUrl || window.location.origin
  return new URL(path, origin).toString()
}

// Paddle.js sends the browser to `successUrl` itself, a moment after
// `checkout.completed`, so what the success page should say travels in it.
function withTrialQuery(path) {
  if (!trialDays.value || path !== '/subscriptions/success') return path
  return `${path}?trial=${trialDays.value}`
}

function handlePaddleEvent(event) {
  if (disposed) return
  const totals = checkoutTotalsFromEvent(event)
  if (totals) liveTotals.value = totals

  if (event?.name === 'checkout.payment.failed') {
    paymentDeclined.value = true
    return
  }
  if (event?.name === 'checkout.payment.initiated') {
    paymentDeclined.value = false
    return
  }

  if (event?.name === 'checkout.loaded') {
    stopOpeningTimer()
    checkoutStatus.value = 'open'
    statusMessage.value = 'השלימו את פרטי התשלום בשדות המאובטחים.'
    return
  }

  if (event?.name === 'checkout.completed') {
    stopOpeningTimer()
    checkoutStatus.value = 'completed'
    const flow = recoveryFlow.value
    if (flow === CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE) {
      statusMessage.value = 'אמצעי התשלום עודכן בהצלחה.'
      alert.success('אמצעי התשלום עודכן בהצלחה.')
      router.replace(checkoutRecoveryCompletionRoute(flow))
      return
    }

    statusMessage.value = trialDays.value
      ? 'תקופת הניסיון התחילה. מעבירים לעמוד האישור...'
      : 'התשלום נקלט. מעבירים לעמוד האישור...'
    const completion = flow ? checkoutRecoveryCompletionRoute(flow) : { name: 'subscriptions-success' }
    router.replace(completion.name === 'subscriptions-success' && trialDays.value
      ? { ...completion, query: { trial: String(trialDays.value) } }
      : completion)
    return
  }

  if (event?.name === 'checkout.closed') {
    stopOpeningTimer()
    if (['completed', 'error'].includes(checkoutStatus.value)) {
      return
    }

    checkoutStatus.value = 'cancelled'
    statusMessage.value = 'התשלום נסגר לפני השלמה.'
  }

  if (event?.name === 'checkout.error') {
    stopOpeningTimer()
    checkoutStatus.value = 'error'
    checkoutErrorIsRetryable.value = true
    statusMessage.value = 'לא הצלחנו לפתוח את חלון התשלום. נסו שוב בעוד רגע.'
  }
}

const GENERIC_CHECKOUT_ERROR = 'לא הצלחנו לפתוח את עמוד התשלום. נסו שוב, ואם הבעיה נמשכת פנו לתמיכה.'

/**
 * Whether retrying could plausibly change the outcome.
 *
 * The server answers 4xx for states that are settled — an already-active
 * subscription, a past-due one that must be paid from the billing page, an
 * unknown price. Offering "try again" there sends the user round a loop that
 * can never succeed and hides the real next step. A missing status means the
 * request never reached us (network/offline), which is worth retrying, as are
 * 5xx and the 429 we return while a parallel checkout holds the lock.
 */
function isRetryableCheckoutError(error) {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status

  if (typeof status !== 'number') return true

  return status >= 500 || status === 429
}

function failCheckout(error) {
  if (disposed) return
  stopOpeningTimer()
  checkoutAttempt?.emit('checkout.failed', { stage: 'bootstrap', reason: 'bootstrap_failed' })
  checkoutStatus.value = 'error'
  if (billingUpdating(error)) {
    checkoutBillingUpdating.value = true
    statusMessage.value = `${t('billing_updating.title')}. ${t('billing_updating.description')}`
    checkoutErrorIsRetryable.value = true
    return
  }
  checkoutBillingUpdating.value = false
  console.error(error)
  // Prefer the server's explanation: it is already localized and specific
  // ("you already have an active subscription", "your subscription is past
  // due — update your billing details"), where the generic copy would tell a
  // user to retry something that cannot succeed.
  statusMessage.value = readableServerMessage(error) || GENERIC_CHECKOUT_ERROR
  checkoutErrorIsRetryable.value = isRetryableCheckoutError(error)
}

function openPaddleCheckout(transactionId) {
  const generation = ++requestGeneration
  liveTotals.value = null
  paymentDeclined.value = false
  checkoutDiscount.value = null
  checkoutAttempt = checkoutEvidence.begin({
    provider: 'paddle', flow: 'recovery_unknown',
    source_surface: 'checkout_recovery', gate: 'paddle_recovery_email',
  })
  checkoutAttempt.emit('checkout.open_requested')
  checkoutStatus.value = 'opening'
  checkoutErrorIsRetryable.value = true
  checkoutBillingUpdating.value = false
  statusMessage.value = 'פותחים את חלון התשלום...'

  return billingApi.getCheckoutRecoveryBootstrap(transactionId)
    .then((response) => {
      if (disposed || generation !== requestGeneration) return false
      const bootstrap = normalizeCheckoutRecoveryBootstrap(response, transactionId)
      recoveryFlow.value = bootstrap.flow
      selectedPlanFamily.value = bootstrap.plan_family
      selectedBillingPeriod.value = bootstrap.plan
      trialDays.value = bootstrap.trial?.days ?? null
      checkoutAttempt.update({
        flow: bootstrap.flow, plan_family: bootstrap.plan_family,
        billing_interval: bootstrap.plan, transaction_id: bootstrap.transaction_id,
      })
      waitForCheckout()
      return openCheckout({
        attempt: checkoutAttempt,
        config: bootstrap,
        transactionId: bootstrap.transaction_id,
        successUrl: checkoutSuccessUrl(withTrialQuery(checkoutRecoverySuccessPath(bootstrap.flow))),
        context: {
          planFamily: bootstrap.plan_family,
          plan: bootstrap.plan,
          sourceSurface: 'checkout_recovery',
          gate: 'paddle_recovery_email',
          flow: bootstrap.flow,
        },
      })
    })
    .catch((error) => {
      if (generation === requestGeneration) failCheckout(error)
    })
}

function createCheckout() {
  const generation = ++requestGeneration
  liveTotals.value = null
  paymentDeclined.value = false
  checkoutDiscount.value = null
  checkoutStatus.value = 'loading'
  checkoutErrorIsRetryable.value = true
  checkoutBillingUpdating.value = false
  recoveryFlow.value = null
  const plan = firstQueryValue(route.query.plan)
  const yearly = firstQueryValue(route.query.yearly)
  const sourceSurface = firstQueryValue(route.query.source_surface)
  const checkoutGate = firstQueryValue(route.query.gate)
  checkoutAttempt = checkoutEvidence.begin({
    provider: 'paddle', flow: 'new_subscription', plan_family: plan,
    billing_interval: yearly === 'true' ? 'yearly' : 'monthly',
    source_surface: sourceSurface || 'upgrade_modal', gate: checkoutGate || 'subscription_modal',
  })
  checkoutAttempt.emit('checkout.open_requested')

  if (!plan) {
    checkoutAttempt.emit('checkout.failed', { stage: 'bootstrap', reason: 'invalid_plan' })
    checkoutStatus.value = 'error'
    // The plan comes from the URL, so re-running this resolves to the same
    // missing parameter. Retrying is a loop, not a recovery.
    checkoutErrorIsRetryable.value = false
    statusMessage.value = 'חסרים פרטי מסלול.'
    return Promise.resolve()
  }

  const subscription = yearly === 'true' ? 'yearly' : 'monthly'
  selectedPlanFamily.value = plan
  selectedBillingPeriod.value = subscription
  const params = {
    source_surface: sourceSurface || 'upgrade_modal',
    gate: checkoutGate || 'subscription_modal',
  }
  // The partner link kept in this tab, for a partner's member discount. The
  // server decides whether it applies.
  const creditedRef = carriedCreditedRef()
  const bootstrapParams = creditedRef ? { ...params, ref: creditedRef } : params

  return billingApi.getCheckoutBootstrap(plan, subscription, bootstrapParams)
    .then((bootstrap) => {
      if (disposed || generation !== requestGeneration) return false
      if (!bootstrap?.price_id || !bootstrap?.customer_id) {
        throw new Error('Invalid checkout bootstrap response')
      }
      if (bootstrap.marketing_event) {
        trackMarketingConversion(bootstrap.marketing_event)
      }
      const days = Number(bootstrap.trial?.days)
      trialDays.value = Number.isInteger(days) && days > 0 ? days : null
      checkoutDiscount.value = checkoutDiscountFromBootstrap(bootstrap)
      if (bootstrap.transaction_id) {
        checkoutAttempt.update({ transaction_id: bootstrap.transaction_id })
      }
      checkoutStatus.value = 'opening'
      waitForCheckout()
      return openCheckout({
        attempt: checkoutAttempt,
        config: bootstrap,
        bootstrap,
        successUrl: checkoutSuccessUrl(withTrialQuery('/subscriptions/success')),
        context: {
          planFamily: plan,
          plan: subscription,
          sourceSurface: params.source_surface,
          gate: params.gate,
          flow: 'new_subscription',
        },
      })
    })
    .catch((error) => {
      if (generation === requestGeneration) failCheckout(error)
    })
}

function retryCheckout() {
  const transactionId = firstQueryValue(route.query._ptxn)

  checkoutErrorIsRetryable.value = true

  if (transactionId) {
    openPaddleCheckout(transactionId)
    return
  }

  createCheckout()
}

function contactSupport() {
  useCrisp().openChat()
}

setEventHandler(handlePaddleEvent)

onMounted(() => {
  const transactionId = firstQueryValue(route.query._ptxn)

  if (transactionId) {
    openPaddleCheckout(transactionId)
    return
  }

  createCheckout()
})

onBeforeUnmount(() => {
  disposed = true
  requestGeneration++
  stopOpeningTimer()
  releaseCheckout()
})
</script>
