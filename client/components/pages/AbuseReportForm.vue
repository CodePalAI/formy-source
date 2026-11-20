<template>
  <div class="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm sm:p-7">
    <Transition
      name="arf-fade"
      mode="out-in"
    >
      <!-- Success state -->
      <div
        v-if="state === 'success'"
        key="success"
        role="status"
        aria-live="polite"
        class="py-8 text-center"
      >
        <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-8 ring-brand-50/60">
          <svg
            viewBox="0 0 24 24"
            class="h-7 w-7"
            fill="none"
            stroke="currentColor"
            stroke-width="2.4"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12.5l4.5 4.5L19 7" />
          </svg>
        </div>
        <h3 class="mt-4 text-xl font-bold tracking-tight text-ink-950">
          קיבלנו את הדיווח. תודה.
        </h3>
        <p class="mx-auto mt-2 max-w-md text-sm text-ink-600 leading-relaxed">
          {{ successMessage }}
        </p>
        <button
          type="button"
          class="mt-6 inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-semibold text-ink-800 t-default hover:border-ink-300 hover:bg-ink-50"
          @click="resetForm"
        >
          שליחת דיווח נוסף
        </button>
      </div>

      <!-- Form state -->
      <form
        v-else
        key="form"
        novalidate
        class="space-y-5"
        @submit.prevent="onSubmit"
      >
        <!-- Reason -->
        <div>
          <label
            for="arf-reason"
            class="mb-1.5 block text-sm font-medium text-ink-800"
          >
            סיבת הדיווח<span
              class="text-rose-500"
              aria-hidden="true"
            >*</span>
          </label>
          <select
            id="arf-reason"
            v-model="form.reason"
            class="min-h-12 w-full rounded-xl border bg-white px-3 text-sm text-ink-900 t-default focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
            :class="fieldErrors.reason ? 'border-rose-400' : 'border-ink-200'"
            :aria-invalid="!!fieldErrors.reason"
          >
            <option
              value=""
              disabled
            >
              בחרו סיבה…
            </option>
            <option
              v-for="reason in reasons"
              :key="reason"
              :value="reason"
            >
              {{ reason }}
            </option>
          </select>
          <p
            v-if="fieldErrors.reason"
            class="mt-1.5 text-xs font-medium text-rose-600"
          >
            {{ fieldErrors.reason }}
          </p>
        </div>

        <!-- Reported form URL -->
        <LandingContactField
          id="arf-url"
          v-model="form.reported_url"
          label="כתובת הטופס המדווח"
          dir="ltr"
          align="end"
          hint="הכתובת של הטופס שעליו אתם מדווחים."
          :error="fieldErrors.reported_url"
          required
        />

        <!-- Details -->
        <LandingContactField
          id="arf-details"
          v-model="form.details"
          label="פירוט הדיווח"
          type="textarea"
          :rows="4"
          hint="מה הבעיה בטופס? ככל שתפרטו יותר, כך נוכל לטפל מהר יותר."
          :error="fieldErrors.details"
          required
        />

        <!-- Reporter email (optional) -->
        <LandingContactField
          id="arf-email"
          v-model="form.reporter_email"
          type="email"
          label="האימייל שלכם (אופציונלי)"
          dir="ltr"
          align="end"
          inputmode="email"
          hint="נשתמש בו רק אם נצטרך לחזור אליכם לגבי הדיווח."
          :error="fieldErrors.reporter_email"
        />

        <!-- Honeypot — must remain empty. Hidden from sighted users + AT. -->
        <div
          class="arf-hp"
          aria-hidden="true"
        >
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

        <p
          v-if="submitError"
          role="alert"
          class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {{ submitError }}
        </p>

        <div class="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p class="text-xs leading-relaxed text-ink-500">
            הדיווח נשלח לצוות הבטיחות שלנו בלבד ונבדק בהתאם למדיניות השימוש.
          </p>
          <button
            type="submit"
            :disabled="state === 'submitting'"
            class="relative inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-600 px-7 py-3 text-sm font-semibold text-white shadow-sm t-default hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-80"
          >
            <svg
              v-if="state === 'submitting'"
              viewBox="0 0 24 24"
              class="h-4 w-4 animate-spin"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="9"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-opacity="0.25"
              />
              <path
                d="M21 12a9 9 0 0 0-9-9"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
              />
            </svg>
            <span>{{ state === 'submitting' ? 'שולחים…' : 'שליחת הדיווח' }}</span>
          </button>
        </div>
      </form>
    </Transition>
  </div>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import LandingContactField from '~/components/landing/LandingContactField.vue'
import { readableMessage } from '~/lib/server-message.js'

const props = defineProps({
  // Pre-filled URL of the reported form (from the ?form=<slug> query param).
  reportedUrl: { type: String, default: '' },
})

const reasons = [
  'הסתה, גזענות או דברי שנאה',
  'הטרדה, בריונות או איומים',
  'תוכן מיני או פגיעה בקטינים',
  'הונאה, פישינג או ניסיון לגניבת פרטים',
  'הפרת זכויות יוצרים או פגיעה בפרטיות',
  'ספאם או שימוש לרעה בשירות',
  'אחר',
]

const initialForm = () => ({
  reason: '',
  reported_url: props.reportedUrl || '',
  details: '',
  reporter_email: '',
  website: '',
})

const form = reactive(initialForm())
const fieldErrors = reactive({})
const submitError = ref('')
const state = ref('idle') // idle | submitting | success
const successMessage = ref('נבדוק את הדיווח ונפעל בהתאם למדיניות השימוש שלנו — לרוב תוך יום עסקים אחד.')

// Keep the URL field in sync if the reported form resolves after mount.
watch(() => props.reportedUrl, (next) => {
  if (next && !form.reported_url) form.reported_url = next
})

function clearFieldError(key) {
  if (fieldErrors[key]) delete fieldErrors[key]
}

watch(() => form.reason, () => clearFieldError('reason'))
watch(() => form.reported_url, () => clearFieldError('reported_url'))
watch(() => form.details, () => clearFieldError('details'))
watch(() => form.reporter_email, () => clearFieldError('reporter_email'))

function validate() {
  const errors = {}
  if (!form.reason.trim()) errors.reason = 'בחרו את סיבת הדיווח.'
  if (!form.reported_url.trim()) {
    errors.reported_url = 'כתובת הטופס המדווח היא שדה חובה.'
  }
  if (form.details.trim().length < 10) {
    errors.details = 'פרטו לפחות במשפט קצר מה הבעיה בטופס.'
  }
  if (form.reporter_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.reporter_email.trim())) {
    errors.reporter_email = 'הזינו כתובת אימייל תקינה.'
  }
  Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key])
  Object.assign(fieldErrors, errors)
  return Object.keys(errors).length === 0
}

async function onSubmit() {
  submitError.value = ''
  if (!validate()) return
  state.value = 'submitting'

  try {
    const body = new FormData()
    body.append('reason', form.reason.trim())
    body.append('reported_url', form.reported_url.trim())
    body.append('details', form.details.trim())
    if (form.reporter_email.trim()) body.append('reporter_email', form.reporter_email.trim())
    body.append('website', form.website || '')

    const response = await opnFetch('/abuse-report', {
      method: 'POST',
      body,
    })

    if (response?.message) successMessage.value = response.message
    state.value = 'success'
  } catch (error) {
    state.value = 'idle'
    const status = error?.response?.status || error?.statusCode
    const data = error?.response?._data || error?.data || {}
    if (status === 422 && data.errors && typeof data.errors === 'object') {
      Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key])
      for (const [key, messages] of Object.entries(data.errors)) {
        const pretty = Array.isArray(messages) ? messages[0] : String(messages)
        const root = key.replace(/\..*/, '').replace(/\[.*/, '')
        fieldErrors[root] = pretty
      }
      submitError.value = 'יש לתקן את השדות המסומנים ולנסות שוב.'
    } else if (status === 429) {
      submitError.value = 'נשלחו יותר מדי דיווחים מהמכשיר הזה. נסו שוב בעוד מספר דקות.'
    } else if (status === 503) {
      submitError.value = readableMessage(data?.message) || 'טופס הדיווח אינו זמין כרגע. נסו שוב מאוחר יותר.'
    } else {
      submitError.value = 'לא הצלחנו לשלוח את הדיווח. בדקו את החיבור ונסו שוב.'
    }
  }
}

function resetForm() {
  Object.assign(form, initialForm())
  Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key])
  submitError.value = ''
  state.value = 'idle'
}
</script>

<style scoped>
.arf-fade-enter-active,
.arf-fade-leave-active {
  transition: opacity 200ms ease, transform 200ms ease;
}
.arf-fade-enter-from,
.arf-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

/* Honeypot — visually hidden but still present in the DOM for bots.
   Uses the clip technique rather than a large negative offset: `left: -9999px`
   is not clipped by any ancestor, so it made the whole document scrollable
   9999px sideways. Clipping keeps it invisible without affecting layout. */
.arf-hp {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
</style>
