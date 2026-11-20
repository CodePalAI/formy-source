<template>
  <div class="pocf relative">
    <div :class="['rounded-2xl bg-white p-5 text-ink-800 sm:p-7', tone === 'night' ? 'shadow-xl shadow-black/20' : 'border border-ink-200']">
      <div
        v-if="state === 'success'"
        role="status"
        class="py-6 text-center"
        data-testid="org-quote-success"
      >
        <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-8 ring-brand-50/60">
          <LandingIcon name="check" class="h-6 w-6" stroke-width="2.4" />
        </span>
        <p class="mt-4 text-xl font-bold text-ink-950">
          קיבלנו, תודה.
        </p>
        <p class="mx-auto mt-2 max-w-sm text-base leading-7 text-ink-600">
          {{ successMessage }}
        </p>
      </div>

      <form
        v-else
        ref="formEl"
        method="POST"
        novalidate
        :aria-busy="!isReady || state === 'submitting'"
        data-testid="org-quote-form"
        @submit.prevent="onSubmit"
      >
        <fieldset
          :disabled="!isReady || state === 'submitting'"
          class="m-0 min-w-0 border-0 p-0"
        >
          <legend class="text-base font-semibold text-ink-900">
            {{ legend }}
          </legend>
          <fieldset
            :disabled="retryLocked"
            class="m-0 mt-4 grid min-w-0 grid-cols-1 gap-4 border-0 p-0 sm:grid-cols-2"
          >
            <LandingContactField
              :id="`${uid}-name`"
              v-model="form.name"
              label="שם"
              autocomplete="name"
              :error="fieldErrors.name"
              required
            />
            <LandingContactField
              :id="`${uid}-phone`"
              v-model="form.phone"
              type="tel"
              label="טלפון"
              autocomplete="tel"
              inputmode="tel"
              dir="ltr"
              align="end"
              :error="fieldErrors.phone"
              required
            />
            <LandingContactField
              :id="`${uid}-company`"
              v-model="form.company"
              :label="companyLabel"
              autocomplete="organization"
              :error="fieldErrors.company"
            />
            <LandingContactField
              :id="`${uid}-email`"
              v-model="form.email"
              type="email"
              label="אימייל (לא חובה)"
              autocomplete="email"
              inputmode="email"
              dir="ltr"
              align="end"
              :error="fieldErrors.email"
            />

            <div class="pocf-hp" aria-hidden="true">
              <label>
                אל תמלאו שדה זה
                <input
                  v-model="form.website"
                  type="text"
                  tabindex="-1"
                  autocomplete="off"
                  name="website"
                >
              </label>
            </div>
          </fieldset>

          <p
            v-if="submitError"
            role="alert"
            class="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700"
          >
            {{ submitError }}
          </p>

          <div class="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <p class="text-xs leading-5 text-ink-500">
              נשתמש בפרטים רק כדי לחזור אליכם לגבי הפנייה, לפי
              <NuxtLink to="/privacy-policy" class="font-medium text-brand-700 underline underline-offset-2">מדיניות הפרטיות</NuxtLink>.
            </p>
            <button
              type="submit"
              class="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white t-fast hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-80"
              data-testid="org-quote-submit"
            >
              <svg
                v-if="state === 'submitting'"
                viewBox="0 0 24 24"
                class="h-4 w-4 animate-spin motion-reduce:animate-none"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" stroke-opacity="0.25" />
                <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
              </svg>
              {{ state === 'submitting' ? 'שולחים…' : 'חזרו אליי' }}
            </button>
          </div>
        </fieldset>
      </form>
    </div>

    <p
      v-if="briefTo || whatsappUrl"
      :class="['mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm', tone === 'night' ? 'text-ink-200' : 'text-ink-600']"
    >
      <span>מעדיפים לכתוב?</span>
      <NuxtLink
        v-if="briefTo"
        :to="briefTo"
        :class="['inline-flex min-h-11 items-center rounded-md px-1 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2', linkTone]"
        data-testid="org-quote-brief"
      >
        שליחת פנייה מפורטת
      </NuxtLink>
      <a
        v-if="whatsappUrl"
        :href="whatsappUrl"
        target="_blank"
        rel="noopener noreferrer"
        :class="['inline-flex min-h-11 items-center rounded-md px-1 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2', linkTone]"
        data-testid="org-quote-whatsapp"
      >
        כתבו לנו בוואטסאפ<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span>
      </a>
    </p>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import LandingContactField from '~/components/landing/LandingContactField.vue'
import { readableServerMessage } from '~/lib/server-message.js'
import { marketingConsentHeader, readCookieConsent } from '~/lib/privacy/cookie-consent.js'
import { whatsappContactUrl } from '~/lib/support/whatsapp.js'

/**
 * PricingOrgCallbackForm — the short callback request (name and phone, the
 * rest optional) behind every organisation path: the night bands on the
 * homepage and the partner page, and the light panel under the Unlimited strip
 * on /pricing. It goes through the same `/sales/contact` pipeline as the long
 * brief, tagged so sales can tell the two apart: `request_type=callback`,
 * `source` names the page and `source_cta` names the pricing button that sent
 * the visitor here, when one did.
 */
const props = defineProps({
  /** Which page's form sent the request, e.g. `home_org_callback` or `pricing_org_callback`. */
  source: { type: String, required: true },
  /** The long brief form, kept as the secondary path; null hides it. */
  briefTo: { type: [String, Object], default: () => ({ path: '/', hash: '#contact' }) },
  legend: { type: String, default: 'נחזור אליכם בטלפון' },
  companyLabel: { type: String, default: 'ארגון (לא חובה)' },
  /** Recorded on the request so the sales email says what it is about. */
  subject: { type: String, default: '' },
  whatsappMessage: { type: String, default: 'היי, אשמח לשמוע על מסלול לארגון' },
  /** `night` on a dark band, `light` on the page's own ground. */
  tone: { type: String, default: 'night' },
})

// One form per page, so the source names its ids. `useId()` would not do:
// on the homepage the band renders inside a lazily hydrated section, where
// the server and the client count a different id path.
const uid = `org-quote-${props.source.replace(/_/g, '-')}`

const { track: trackMarketingConversion } = useMarketingConversions()
const { getPayload: getAcquisitionPayload } = useAttribution()

// Set by the pricing card's "get a quote" button, so the request records
// which CTA brought the visitor here.
const quoteSource = useState('org-quote-source', () => null)

const whatsappUrl = whatsappContactUrl(props.whatsappMessage)
const linkTone = computed(() => (props.tone === 'night'
  ? 'text-white hover:text-brand-200 focus-visible:ring-brand-300'
  : 'text-brand-700 hover:text-brand-800 focus-visible:ring-brand-500'))

const initialForm = () => ({ name: '', phone: '', company: '', email: '', website: '' })
const form = reactive(initialForm())
const fieldErrors = reactive({})
const formEl = ref(null)
const isReady = ref(false)
const retryLocked = ref(false)
const state = ref('idle')
const submitError = ref('')
const successMessage = ref('נחזור אליכם בהקדם.')
let pendingSubmission = null

onMounted(() => { isReady.value = true })

const uncertainSubmissionMessage = 'לא ניתן לאשר אם הבקשה התקבלה. הפרטים נשמרו בעמוד; נסו שוב בלי לשנות אותם.'

for (const key of ['name', 'phone', 'email']) {
  watch(() => form[key], () => { delete fieldErrors[key] })
}

function validate() {
  const errors = {}
  if (!form.name.trim()) errors.name = 'כתבו את השם שלכם.'
  const digits = form.phone.replace(/\D+/g, '')
  if (!form.phone.trim()) errors.phone = 'כתבו מספר טלפון לחזרה.'
  else if (digits.length < 9) errors.phone = 'מספר הטלפון נראה קצר מדי.'
  const email = form.email.trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'כתובת האימייל לא נראית תקינה.'
  Object.keys(fieldErrors).forEach(key => delete fieldErrors[key])
  Object.assign(fieldErrors, errors)
  return Object.keys(errors).length === 0
}

function focusFirstInvalidField() {
  nextTick(() => formEl.value?.querySelector?.('[aria-invalid="true"]')?.focus?.())
}

function buildBody(marketingConsent) {
  const body = new FormData()
  body.append('request_id', crypto.randomUUID())
  body.append('request_type', 'callback')
  body.append('source', props.source)
  if (quoteSource.value) body.append('source_cta', quoteSource.value)
  body.append('name', form.name.trim())
  body.append('phone', form.phone.trim())
  if (form.company.trim()) body.append('company', form.company.trim())
  if (form.email.trim()) body.append('email', form.email.trim())
  if (props.subject) body.append('subject', props.subject)
  body.append('website', form.website || '')
  for (const [key, value] of Object.entries(getAcquisitionPayload() || {})) {
    if (marketingConsent !== 'granted' && ['fbp', 'fbc'].includes(key)) continue
    if (typeof value === 'string' && value.trim()) body.append(`acquisition[${key}]`, value)
  }
  return body
}

function onSubmit() {
  if (!isReady.value || state.value !== 'idle') return
  submitError.value = ''
  const marketingConsent = marketingConsentHeader(readCookieConsent(document.cookie))
  if (pendingSubmission && pendingSubmission.marketingConsent !== marketingConsent) {
    submitError.value = 'העדפות הפרסום השתנו ולא ניתן לאשר אם הבקשה הקודמת התקבלה. לא שלחנו אותה שוב; אפשר לפנות אלינו בפנייה המפורטת.'
    return
  }
  if (pendingSubmission && Date.now() - pendingSubmission.startedAt >= 900_000) {
    submitError.value = 'עבר יותר מדי זמן ולא ניתן לאשר אם הבקשה הקודמת התקבלה. אפשר לפנות אלינו בפנייה המפורטת.'
    return
  }
  if (!pendingSubmission && !validate()) {
    submitError.value = 'יש לתקן את השדות המסומנים.'
    focusFirstInvalidField()
    return
  }
  state.value = 'submitting'

  return Promise.resolve().then(() => {
    if (!pendingSubmission) {
      // Frozen for a retry of the same request, never kept in browser storage.
      pendingSubmission = { body: buildBody(marketingConsent), marketingConsent, startedAt: Date.now(), uncertain: false }
      retryLocked.value = true
    }
    return opnFetch('/sales/contact', { method: 'POST', body: pendingSubmission.body })
  }).then((response) => {
    if (response?.message) successMessage.value = response.message
    if (response?.marketing_event) trackMarketingConversion(response.marketing_event)
    pendingSubmission = null
    state.value = 'success'
  }).catch((error) => {
    state.value = 'idle'
    const status = error?.response?.status || error?.statusCode
    const data = error?.response?._data || error?.data || {}
    if (status === 422 && pendingSubmission?.uncertain) {
      submitError.value = uncertainSubmissionMessage
    } else if (status === 422 && data.errors && typeof data.errors === 'object') {
      pendingSubmission = null
      retryLocked.value = false
      Object.keys(fieldErrors).forEach(key => delete fieldErrors[key])
      for (const [key, messages] of Object.entries(data.errors)) {
        fieldErrors[key.replace(/\..*/, '')] = Array.isArray(messages) ? messages[0] : String(messages)
      }
      submitError.value = 'יש לתקן את השדות המסומנים.'
      focusFirstInvalidField()
    } else if (['sales_retry_pending', 'sales_retry_conflict', 'sales_retry_uncertain'].includes(data.code)) {
      submitError.value = uncertainSubmissionMessage
    } else if (status === 429) {
      submitError.value = 'נשלחו יותר מדי בקשות מהמכשיר הזה. נסו שוב בעוד כמה דקות.'
    } else if (status === 503) {
      submitError.value = readableServerMessage(error) ?? 'הטופס לא זמין כרגע. נסו שוב מאוחר יותר.'
    } else {
      submitError.value = 'לא ניתן לאשר אם הבקשה התקבלה. בדקו את החיבור ונסו שוב בלי לשנות את הפרטים.'
    }
    if (pendingSubmission) pendingSubmission.uncertain = true
  })
}
</script>

<style scoped>
/* Honeypot: off-screen for people and assistive technology, there for bots. */
.pocf-hp {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
