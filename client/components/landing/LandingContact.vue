<template>
  <!--
    LandingContact — homepage "צרו קשר" section.

    Replaces the footer contact form with a richer, more
    accessible RTL-first surface: two-column desktop layout, glassmorphic
    form card, real-time validation, drag-and-drop multi-file uploads
    with previews, animated submit + success states, and a honeypot.

    Submissions go to `POST /sales/contact` (api/routes/api.php) which
    relays a queued mail to the configured FORMY_SALES_EMAIL recipient
    (or the ADMIN_EMAILS fallback). All copy is Hebrew-first.
  -->
  <section
    id="contact"
    ref="root"
    class="lpc relative scroll-mt-24 px-5 py-20 sm:px-6 sm:py-24 lg:px-10 lg:py-32"
    aria-labelledby="lpc-heading"
  >
    <!-- Atmosphere — subtle aurora glows, bound to the section -->
    <div aria-hidden="true" class="lpc-aurora pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div class="lpc-glow lpc-glow-brand" />
      <div class="lpc-glow lpc-glow-accent" />
    </div>

    <div class="mx-auto max-w-7xl">
      <div class="lpc-header mx-auto max-w-2xl text-center">
        <h2
          id="lpc-heading"
          class="text-2xl md:text-4xl font-bold text-ink-900"
        >
          ספרו לנו על העסק שלכם.
        </h2>
        <p class="mt-4 text-base md:text-lg text-ink-600 leading-relaxed">
          צוות המומחים שלנו יודע להקשיב לצרכים העסקיים שלכם, לבחור את המבנה הנכון
          ולחזור עם הצעה ברורה — בעברית, מהר, ובלי שיחות מיותרות.
        </p>
      </div>

      <div class="lpc-grid mt-10 grid grid-cols-1 gap-5 sm:mt-14 lg:grid-cols-12 lg:gap-8">
        <!-- Sidebar — contact channels + value props -->
        <div class="lpc-aside lg:col-span-5 order-2 lg:order-1">
          <div class="lpc-info relative overflow-hidden rounded-2xl border border-ink-100 bg-white p-5 shadow-sm sm:p-9">
            <div aria-hidden="true" class="lpc-info-glow absolute inset-0 -z-10 opacity-70" />
            <h3 class="text-lg font-semibold text-ink-950">למה לפנות אלינו?</h3>
            <p class="mt-2 text-sm text-ink-600 leading-relaxed">
              אתם מתארים מטרה, אנחנו ממפים שדות, לוגיקה, אינטגרציות ואוטומציות —
              ושולחים בחזרה הצעת בנייה ברורה ולוחות זמנים אמיתיים.
            </p>

            <ul class="mt-7 space-y-4">
              <li v-for="item in highlights" :key="item.key" class="flex items-start gap-3">
                <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                  <LandingIcon :name="item.icon" class="h-[18px] w-[18px]" />
                </span>
                <div>
                  <p class="text-sm font-semibold text-ink-900">{{ item.title }}</p>
                  <p class="mt-0.5 text-sm text-ink-600 leading-relaxed">{{ item.desc }}</p>
                </div>
              </li>
            </ul>

            <div class="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <a
                v-for="channel in channels"
                :key="channel.key"
                :href="channel.href"
                :target="channel.external ? '_blank' : undefined"
                :rel="channel.external ? 'noopener noreferrer' : undefined"
                class="lpc-channel group flex items-center gap-3 rounded-xl border border-ink-100 bg-white px-4 py-3 t-default hover:border-brand-300 hover:shadow-md hover:-translate-y-0.5"
              >
                <span class="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-50 text-ink-700 group-hover:bg-brand-50 group-hover:text-brand-600 t-default">
                  <LandingIcon :name="channel.icon" class="h-[18px] w-[18px]" />
                </span>
                <div class="min-w-0">
                  <p class="text-xs font-medium text-ink-500">{{ channel.label }}</p>
                  <p class="truncate text-sm font-semibold text-ink-900 group-hover:text-brand-700 t-default">{{ channel.value }}</p>
                </div>
                <span v-if="channel.external" class="sr-only">(נפתח בכרטיסייה חדשה)</span>
              </a>
            </div>
          </div>
        </div>

        <!-- Form card -->
        <div class="lpc-card lg:col-span-7 order-1 lg:order-2">
          <div class="lpc-form-card relative overflow-hidden rounded-2xl border border-ink-100 bg-white/95 p-5 shadow-md shadow-brand-900/5 backdrop-blur sm:p-9">
            <div aria-hidden="true" class="lpc-card-glow absolute inset-x-0 -top-px h-px bg-gradient-to-r from-transparent via-brand-500 to-transparent opacity-80" />

            <Transition name="lpc-fade" mode="out-in">
              <!-- Success state -->
              <div
                v-if="state === 'success'"
                key="success"
                role="status"
                aria-live="polite"
                class="lpc-success py-10 text-center"
              >
                <div class="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-8 ring-brand-50/60">
                  <svg viewBox="0 0 24 24" class="h-8 w-8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7" />
                  </svg>
                </div>
                <h3 class="mt-5 text-2xl font-bold text-ink-950">קיבלנו! תודה.</h3>
                <p class="mx-auto mt-2 max-w-md text-base text-ink-600 leading-relaxed">
                  {{ successMessage }}
                </p>
                <button
                  type="button"
                  class="mt-7 inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-semibold text-ink-800 t-default hover:border-ink-300 hover:bg-ink-50"
                  @click="resetForm"
                >
                  שליחת פנייה נוספת
                </button>
              </div>

              <!-- Form state -->
              <form
                v-else
                key="form"
                ref="formEl"
                method="POST"
                :aria-busy="!isReady || state === 'submitting'"
                novalidate
                class="lpc-form space-y-5"
                @submit.prevent="onSubmit"
              >
                <fieldset :disabled="!isReady || state === 'submitting'" class="m-0 min-w-0 space-y-5 border-0 p-0">
                <fieldset :disabled="retryLocked" class="m-0 min-w-0 space-y-5 border-0 p-0">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <LandingContactField
                    id="lpc-name"
                    v-model="form.name"
                    label="שם מלא"
                    autocomplete="name"
                    :error="fieldErrors.name"
                    required
                  />
                  <LandingContactField
                    id="lpc-phone"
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
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <LandingContactField
                    id="lpc-email"
                    v-model="form.email"
                    type="email"
                    label="אימייל"
                    autocomplete="email"
                    inputmode="email"
                    dir="ltr"
                    align="end"
                    :error="fieldErrors.email"
                    required
                  />
                  <LandingContactField
                    id="lpc-company"
                    v-model="form.company"
                    label="חברה / ארגון"
                    autocomplete="organization"
                    :error="fieldErrors.company"
                  />
                </div>

                <LandingContactField
                  id="lpc-subject"
                  v-model="form.subject"
                  label="נושא הפנייה (אופציונלי)"
                  :error="fieldErrors.subject"
                />

                <LandingContactField
                  id="lpc-message"
                  v-model="form.message"
                  label="ספרו לנו במילים שלכם"
                  type="textarea"
                  :rows="4"
                  hint="לאיזה סוג טופס אתם זקוקים? איפה הוא יופיע? אילו אינטגרציות חשובות לכם?"
                  :error="fieldErrors.message"
                  required
                />

                <!-- Drag-drop attachments -->
                <div
                  class="lpc-drop relative rounded-2xl border-2 border-dashed bg-ink-50/40 p-4 t-default sm:p-5"
                  :class="[
                    isDragging
                      ? 'border-brand-500 bg-brand-50/60 ring-4 ring-brand-100'
                      : 'border-ink-200 hover:border-ink-300',
                    fieldErrors.attachments ? 'border-rose-400 bg-rose-50/40' : '',
                  ]"
                  @dragover.prevent="isDragging = true"
                  @dragenter.prevent="isDragging = true"
                  @dragleave.prevent="isDragging = false"
                  @drop.prevent="onDrop"
                >
                  <div class="flex flex-wrap items-center gap-4">
                    <span class="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-ink-100">
                      <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 16V4" />
                        <path d="M6 10l6-6 6 6" />
                        <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                      </svg>
                    </span>
                    <div class="min-w-0 flex-1">
                      <p class="text-sm font-semibold text-ink-900">צרפו קבצים (אופציונלי)</p>
                      <p class="lpc-drop-copy mt-0.5 text-sm text-ink-600 leading-relaxed">
                        גררו לכאן מסמכים, סקיצות או דוגמאות — או
                        <button
                          type="button"
                          class="rounded text-brand-600 underline-offset-4 hover:underline"
                          @click="openFilePicker"
                        >
                          בחרו מהמחשב
                        </button>.
                      </p>
                      <p class="lpc-drop-limit mt-1 text-xs text-ink-500">
                        עד {{ maxAttachments }} קבצים, עד {{ maxAttachmentMb }}MB כל אחד.
                      </p>
                    </div>
                  </div>

                  <input
                    ref="fileInputRef"
                    type="file"
                    multiple
                    class="sr-only"
                    tabindex="-1"
                    aria-hidden="true"
                    :accept="acceptAttribute"
                    @change="onFileInputChange"
                  >

                  <ul v-if="attachments.length > 0" class="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <li
                      v-for="(item, index) in attachments"
                      :key="item.id"
                      class="lpc-chip group flex items-center gap-3 rounded-xl border border-ink-100 bg-white p-2.5 pe-3 shadow-sm"
                    >
                      <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-600 overflow-hidden">
                        <img
                          v-if="item.thumb"
                          :src="item.thumb"
                          :alt="item.file.name"
                          class="h-full w-full object-cover"
                        >
                        <svg v-else viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <path d="M14 2v6h6" />
                        </svg>
                      </span>
                      <div class="min-w-0 flex-1">
                        <p class="truncate text-sm font-semibold text-ink-900">{{ item.file.name }}</p>
                        <p class="text-xs text-ink-500">{{ humanSize(item.file.size) }}</p>
                      </div>
                      <button
                        type="button"
                        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-500 t-default hover:bg-rose-50 hover:text-rose-600 sm:h-8 sm:w-8"
                        :aria-label="`הסרת הקובץ ${item.file.name}`"
                        @click="removeAttachment(index)"
                      >
                        <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M6 6l12 12" />
                          <path d="M18 6L6 18" />
                        </svg>
                      </button>
                    </li>
                  </ul>

                  <p v-if="fieldErrors.attachments" class="mt-3 text-sm text-rose-600">
                    {{ fieldErrors.attachments }}
                  </p>
                </div>

                <!-- Honeypot — must remain empty. Hidden from sighted users + AT. -->
                <div class="lpc-hp" aria-hidden="true">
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
                  class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                >
                  {{ submitError }}
                </p>

                <div class="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p class="text-xs text-ink-500 leading-relaxed">
                    בלחיצה על שליחה אתם מסכימים שניצור איתכם קשר לגבי הפנייה.
                    הטיפול בפרטים כפוף
                    ל<NuxtLink to="/privacy-policy" class="text-brand-600 underline">מדיניות הפרטיות</NuxtLink>.
                    מדידת פרסום תלויה בהעדפות העוגיות שלכם ואינה תנאי לשליחת הפנייה.
                  </p>
                  <button
                    type="submit"
                    :disabled="state === 'submitting'"
                    class="lpc-submit relative inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-brand-gradient-strong px-7 py-3 text-sm font-semibold text-white shadow-glow-brand t-default hover:shadow-lg hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-80"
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
                    <span>{{ state === 'submitting' ? 'שולחים…' : 'שליחת הפנייה' }}</span>
                    <svg
                      v-if="state !== 'submitting'"
                      viewBox="0 0 24 24"
                      class="h-4 w-4 -scale-x-100"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12h14" />
                      <path d="M13 6l6 6-6 6" />
                    </svg>
                  </button>
                </div>
                </fieldset>
              </form>
            </Transition>
          </div>
        </div>
      </div>

      <div class="lpc-cta-row mt-10 flex justify-center">
        <LandingSceneCta
          :to="ctaWithRef('home_contact_cta')"
          :label="primaryCta.label"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import LandingContactField from '~/components/landing/LandingContactField.vue'
import { readableServerMessage } from '~/lib/server-message.js'
import { marketingConsentHeader, readCookieConsent } from '~/lib/privacy/cookie-consent.js'
import LandingSceneCta from '~/components/landing/LandingSceneCta.vue'
import opnformConfig from '~/opnform.config.js'

const props = defineProps({
  appName: { type: String, default: 'Formy' },
  primaryCta: { type: Object, required: true },
  ctaWithRef: { type: Function, required: true },
  // Prefills "נושא הפנייה", so a page can say what the inquiry is about.
  subject: { type: String, default: '' },
})

const runtimeConfig = useRuntimeConfig()
const { track: trackMarketingConversion } = useMarketingConversions()
const { getPayload: getAcquisitionPayload } = useAttribution()

// Mirror server-side limits from api/config/formy.php so client-side
// validation feels instant. Keep these conservative defaults aligned.
const maxAttachments = 5
const maxAttachmentMb = 10
const maxAttachmentBytes = maxAttachmentMb * 1024 * 1024
const allowedExtensions = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.txt', '.csv',
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg',
]
const acceptAttribute = allowedExtensions.join(',')

const highlights = [
  { key: 'fast', icon: 'bolt', title: 'תגובה תוך יום עסקים', desc: 'נחזור אליכם עם פגישת ייעוץ קצרה ושאלות הבהרה ממוקדות.' },
  { key: 'fit', icon: 'gem', title: 'התאמה מדויקת', desc: 'שדות, לוגיקה ואינטגרציות שמתאימות לתהליך העסקי שלכם — לא רק לטופס.' },
  { key: 'rtl', icon: 'language', title: 'עברית מלאה ופריסה מימין לשמאל', desc: 'טיפוגרפיה, נגישות ודקויות שפה בעברית.' },
]

const channels = [
  { key: 'email', icon: 'mail', label: 'אימייל', value: 'sales@formy.co.il', href: 'mailto:sales@formy.co.il', external: false },
  { key: 'whatsapp', icon: 'chat', label: 'WhatsApp', value: 'דברו איתנו עכשיו', href: opnformConfig.links.whatsapp, external: true },
]

const initialForm = () => ({
  name: '',
  email: '',
  phone: '',
  company: '',
  subject: props.subject,
  message: '',
  website: '',
})

const form = reactive(initialForm())
const attachments = ref([])
const fieldErrors = reactive({})
const formEl = ref(null)
const isReady = ref(false)
const retryLocked = ref(false)
let pendingSubmission = null
onMounted(() => { isReady.value = true })

function focusFirstInvalidField() {
  nextTick(() => {
    const target = formEl.value?.querySelector?.('[aria-invalid="true"]')
    if (typeof target?.focus === 'function') target.focus()
  })
}
const submitError = ref('')
const uncertainSubmissionMessage = 'לא ניתן לאשר אם הפנייה התקבלה. הפרטים נשמרו בעמוד; נסו שוב ללא שינוי. אם הבעיה נמשכת, פנו דרך פרטי הקשר לצד הטופס.'
const state = ref('idle') // idle | submitting | success
const successMessage = ref('נחזור אליכם עם הצעת בנייה והערכת זמנים בהקדם, לרוב תוך יום עסקים.')
const isDragging = ref(false)
const fileInputRef = ref(null)

let attachmentSeq = 0

const phoneDigits = computed(() => (form.phone || '').replace(/\D+/g, ''))

function clearFieldError(key) {
  if (fieldErrors[key]) {
    delete fieldErrors[key]
  }
}

watch(() => form.name, () => clearFieldError('name'))
watch(() => form.email, () => clearFieldError('email'))
watch(() => form.phone, () => clearFieldError('phone'))
watch(() => form.message, () => clearFieldError('message'))

function openFilePicker() {
  fileInputRef.value?.click()
}

function onFileInputChange(event) {
  const files = Array.from(event.target.files || [])
  acceptFiles(files)
  // Allow re-selecting the same file later
  event.target.value = ''
}

function onDrop(event) {
  isDragging.value = false
  const files = Array.from(event.dataTransfer?.files || [])
  acceptFiles(files)
}

function acceptFiles(files) {
  if (!isReady.value || retryLocked.value || state.value === 'submitting') return
  clearFieldError('attachments')
  for (const file of files) {
    if (attachments.value.length >= maxAttachments) {
      fieldErrors.attachments = `אפשר לצרף עד ${maxAttachments} קבצים.`
      break
    }
    if (file.size > maxAttachmentBytes) {
      fieldErrors.attachments = `הקובץ "${file.name}" גדול מ-${maxAttachmentMb}MB.`
      continue
    }
    const id = ++attachmentSeq
    const item = { id, file, thumb: null }
    attachments.value.push(item)
    if (file.type.startsWith('image/')) {
      const reader = new FileReader()
      reader.onload = (e) => {
        item.thumb = String(e.target?.result || '')
      }
      reader.readAsDataURL(file)
    }
  }
}

function removeAttachment(index) {
  attachments.value.splice(index, 1)
  clearFieldError('attachments')
}

function humanSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  let value = bytes / 1024
  for (const unit of ['KB', 'MB', 'GB']) {
    if (value < 1024) {
      const formatted = value < 10 ? value.toFixed(1) : value.toFixed(0)
      return `${formatted} ${unit}`
    }
    value /= 1024
  }
  return `${value.toFixed(1)} TB`
}

function validate() {
  const errors = {}
  if (!form.name.trim()) errors.name = 'שם מלא הוא שדה חובה.'
  if (!form.email.trim()) {
    errors.email = 'אימייל הוא שדה חובה.'
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = 'הזינו כתובת אימייל תקינה.'
  }
  if (!form.phone.trim()) {
    errors.phone = 'טלפון הוא שדה חובה.'
  } else if (phoneDigits.value.length < 7) {
    errors.phone = 'מספר טלפון נראה קצר מדי.'
  }
  if (form.message.trim().length < 5) {
    errors.message = 'ספרו לנו לפחות במשפט קצר.'
  }
  Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key])
  Object.assign(fieldErrors, errors)
  return Object.keys(errors).length === 0
}

function onSubmit() {
  if (!isReady.value || state.value !== 'idle') return
  submitError.value = ''
  const marketingConsent = marketingConsentHeader(readCookieConsent(document.cookie))
  if (pendingSubmission && pendingSubmission.marketingConsent !== marketingConsent) {
    submitError.value = 'העדפות הפרסום השתנו ולא ניתן לאשר אם הפנייה הקודמת התקבלה. לא שלחנו אותה שוב. פנו דרך פרטי הקשר לצד הטופס; אין צורך לאשר פרסום.'
    return
  }
  if (pendingSubmission && Date.now() - pendingSubmission.startedAt >= 900_000) {
    submitError.value = 'חלון הניסיון החוזר הסתיים ולא ניתן לאשר אם הפנייה התקבלה. פנו דרך פרטי הקשר לצד הטופס לפני שליחה נוספת.'
    return
  }
  if (!validate()) {
    // The 422 branch below shows this same banner. Without it here a failed
    // client-side validation is silent for screen readers: focus stays on the
    // submit button, so the per-field messages are never announced.
    submitError.value = 'יש לתקן את השדות המסומנים ולנסות שוב.'
    focusFirstInvalidField()
    return
  }
  state.value = 'submitting'

  return Promise.resolve().then(() => {
    if (pendingSubmission) {
      return opnFetch('/sales/contact', { method: 'POST', body: pendingSubmission.body })
    }
    const body = new FormData()
    body.append('request_id', crypto.randomUUID())
    body.append('name', form.name.trim())
    body.append('email', form.email.trim())
    body.append('phone', form.phone.trim())
    if (form.company.trim()) body.append('company', form.company.trim())
    if (form.subject.trim()) body.append('subject', form.subject.trim())
    body.append('message', form.message.trim())
    body.append('website', form.website || '')
    const acquisition = getAcquisitionPayload()
    for (const [key, value] of Object.entries(acquisition || {})) {
      if (marketingConsent !== 'granted' && ['fbp', 'fbc'].includes(key)) continue
      if (typeof value === 'string' && value.trim()) {
        body.append(`acquisition[${key}]`, value)
      }
    }
    attachments.value.forEach((item) => {
      body.append('attachments[]', item.file, item.file.name)
    })

    // Freeze submitted fields/files for retries, never in browser storage.
    pendingSubmission = { body, marketingConsent, startedAt: Date.now(), uncertain: false }
    retryLocked.value = true
    return opnFetch('/sales/contact', {
      method: 'POST',
      body,
    })
  }).then((response) => {
    if (response?.message) {
      successMessage.value = response.message
    }
    if (response?.marketing_event) {
      trackMarketingConversion(response.marketing_event)
    }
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
      Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key])
      for (const [key, messages] of Object.entries(data.errors)) {
        const pretty = Array.isArray(messages) ? messages[0] : String(messages)
        const root = key.replace(/\..*/, '').replace(/\[.*/, '')
        fieldErrors[root] = pretty
      }
      submitError.value = 'יש לתקן את השדות המסומנים ולנסות שוב.'
    } else if (['sales_retry_pending', 'sales_retry_conflict', 'sales_retry_uncertain'].includes(data.code)) {
      submitError.value = uncertainSubmissionMessage
    } else if (status === 429) {
      submitError.value = 'נשלחו יותר מדי פניות מהמכשיר הזה. נסו שוב בעוד מספר דקות.'
    } else if (status === 503) {
      // Only display product copy, not infrastructure exception details.
      submitError.value = readableServerMessage(error)
        ?? 'טופס יצירת הקשר אינו זמין כרגע. נסו שוב מאוחר יותר.'
    } else {
      submitError.value = 'לא ניתן לאשר אם הפנייה התקבלה. בדקו את החיבור ונסו שוב ללא שינוי הפרטים.'
    }
    if (pendingSubmission) pendingSubmission.uncertain = true
  })
}

function resetForm() {
  pendingSubmission = null
  retryLocked.value = false
  Object.assign(form, initialForm())
  attachments.value = []
  Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key])
  submitError.value = ''
  state.value = 'idle'
}

// Surface the appName for any future copy hooks (currently unused but
// preserved so the parent can pass branded labels without prop churn).
void props
void runtimeConfig
</script>

<style scoped>
.lpc {
  background: linear-gradient(180deg, transparent 0%, var(--lpc-soft, color-mix(in srgb, var(--color-brand-500) 4%, transparent)) 60%, transparent 100%);
}

.lpc-glow {
  position: absolute;
  inset: auto;
  width: 38rem;
  height: 38rem;
  border-radius: 9999px;
  filter: blur(110px);
  opacity: 0.55;
  transform: translate3d(0, 0, 0);
}
.lpc-glow-brand {
  top: -10rem;
  inset-inline-end: -8rem;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--color-brand-500) 40%, transparent), transparent 70%);
}
.lpc-glow-accent {
  bottom: -12rem;
  inset-inline-start: -10rem;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--color-accent-500) 28%, transparent), transparent 70%);
}

.lpc-info-glow {
  background: radial-gradient(120% 80% at 100% 0%, color-mix(in srgb, var(--color-brand-500) 10%, transparent), transparent 70%);
}

.lpc-submit,
.lpc-channel,
.lpc-drop button,
.lpc-success button {
  touch-action: manipulation;
}

.lpc-fade-enter-active,
.lpc-fade-leave-active {
  transition: opacity 220ms ease, transform 220ms ease;
}
.lpc-fade-enter-from,
.lpc-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

/* Honeypot — visually hidden but reachable by bots that fill all fields. */
.lpc-hp {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (prefers-reduced-motion: reduce) {
  .lpc-fade-enter-active,
  .lpc-fade-leave-active {
    transition: none;
  }
  .lpc-glow {
    display: none;
  }
}

@media (max-width: 639px) {
  .lpc-info,
  .lpc-form-card {
    border-radius: 1.25rem;
  }

  .lpc-info ul {
    margin-top: 1.25rem;
  }

  .lpc-drop > div:first-child {
    align-items: flex-start;
  }

  .lpc-chip {
    padding-inline-end: 0.5rem;
  }
}

@media (min-width: 1024px) and (max-height: 860px) {
  .lpc {
    padding-top: 3rem;
    padding-bottom: 3rem;
  }

  .lpc h2 {
    font-size: 2rem;
  }

  .lpc-header > p:last-child {
    margin-top: 0.75rem;
    font-size: 0.95rem;
    line-height: 1.55;
  }

  .lpc-grid {
    gap: 1rem;
    margin-top: 1.35rem;
  }

  .lpc-info,
  .lpc-form-card {
    border-radius: 1.25rem;
    padding: 1.25rem;
  }

  .lpc-info ul {
    margin-top: 1rem;
  }

  .lpc-info .mt-8 {
    grid-template-columns: minmax(0, 1fr);
    margin-top: 1rem;
  }

  .lpc-form > :not([hidden]) ~ :not([hidden]) {
    margin-top: 0.65rem;
  }

  .lpc-form .grid {
    gap: 0.75rem;
  }

  .lpc-drop {
    border-radius: 1rem;
    padding: 1rem;
  }

  .lpc-drop .h-11 {
    width: 2.25rem;
    height: 2.25rem;
  }

  .lpc-submit {
    padding: 0.7rem 1.35rem;
  }
}

@media (min-width: 1024px) and (max-height: 740px) {
  .lpc {
    padding-top: 3.5rem;
    padding-bottom: 3.75rem;
  }
}
</style>
