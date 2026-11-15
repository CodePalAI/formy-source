<template>
  <div
    class="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm sm:p-6"
    data-testid="guest-ai-converter"
  >
    <p
      v-if="state === STATES.CHECKING"
      role="status"
      class="text-sm leading-6 text-ink-600"
    >
      {{ copy.checking }}
    </p>

    <div
      v-else-if="signedIn"
      class="space-y-3 text-sm leading-6 text-ink-700"
    >
      <p>אתם מחוברים, אז אפשר להמיר את הטופס ישר בחשבון, בלי המגבלות של הממיר הזה.</p>
      <NuxtLink
        :to="{ name: 'forms-create', query: { ref: 'features_paper_form_guest_signed_in' } }"
        class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
      >
        העלאת טופס קיים
      </NuxtLink>
    </div>

    <div
      v-else-if="state === STATES.CLOSED || state === STATES.PAUSED"
      class="space-y-3 text-sm leading-6 text-ink-700"
    >
      <p ref="pausedNotice" :role="state === STATES.PAUSED ? 'status' : undefined" tabindex="-1">
        {{ state === STATES.PAUSED ? (message || copy.paused) : copy.paused }}
      </p>
      <NuxtLink
        :to="accountRoute('register')"
        class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
      >
        פתיחת חשבון והעלאת טופס
      </NuxtLink>
    </div>

    <form
      v-else-if="state === STATES.IDLE || state === STATES.REFUSED"
      novalidate
      class="space-y-5"
      @submit.prevent="submit"
    >
      <div>
        <label :for="fileId" class="block font-semibold text-ink-900">{{ copy.fileLabel }}</label>
        <p :id="`${fileId}-hint`" class="mt-1 text-sm leading-6 text-ink-600">{{ fileHint }}</p>
        <input
          :id="fileId"
          ref="fileInput"
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          required
          aria-required="true"
          :aria-invalid="errors.file ? 'true' : undefined"
          :aria-describedby="describedBy(fileId, errors.file)"
          class="mt-2 block w-full rounded-lg border border-ink-300 bg-white text-sm text-ink-800 file:me-3 file:min-h-11 file:cursor-pointer file:rounded-s-lg file:border-0 file:bg-brand-50 file:px-4 file:py-2 file:font-semibold file:text-brand-800"
          @change="onFileChange"
        >
        <p v-if="errors.file" :id="`${fileId}-error`" class="mt-2 text-sm text-rose-700">{{ errors.file }}</p>
      </div>

      <div class="flex items-start gap-3">
        <input
          :id="consentId"
          ref="consentInput"
          v-model="consent"
          type="checkbox"
          required
          aria-required="true"
          :aria-invalid="errors.consent ? 'true' : undefined"
          :aria-describedby="describedBy(consentId, errors.consent)"
          class="mt-1 h-5 w-5 shrink-0 rounded border-ink-400 text-brand-700"
        >
        <div class="min-w-0">
          <label :for="consentId" class="font-medium leading-6 text-ink-900">{{ copy.consentLabel }}</label>
          <p :id="`${consentId}-hint`" class="mt-1 text-sm leading-6 text-ink-600">
            {{ copy.consentDetail }}
            פרטים ב<NuxtLink :to="copy.privacyLink.to" class="text-brand-700 underline underline-offset-4">{{ copy.privacyLink.label }}</NuxtLink>.
          </p>
          <p v-if="errors.consent" :id="`${consentId}-error`" class="mt-1 text-sm text-rose-700">{{ errors.consent }}</p>
        </div>
      </div>

      <div
        ref="captchaRegion"
        role="group"
        tabindex="-1"
        :aria-label="copy.captchaLabel"
        :aria-describedby="captchaDescribedBy"
      >
        <CaptchaInput
          v-if="siteKey"
          ref="captcha"
          provider="recaptcha"
          :form="captchaForm"
          :site-key="siteKey"
          language="he"
          size="auto"
        />
        <p v-if="errors.captcha" :id="`${captchaId}-error`" class="mt-2 text-sm text-rose-700">{{ errors.captcha }}</p>
        <p :id="`${captchaId}-alternative`" class="mt-2 text-xs leading-5 text-ink-600">
          {{ copy.captchaAlternative }}
          <NuxtLink :to="accountRoute('register')" class="text-brand-700 underline underline-offset-4">פתיחת חשבון</NuxtLink>
        </p>
      </div>

      <div
        v-if="state === STATES.REFUSED"
        ref="refusalAlert"
        role="alert"
        tabindex="-1"
        class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800"
      >
        <p>{{ message }}</p>
        <NuxtLink
          v-if="offersAccount"
          :to="accountRoute('register')"
          class="mt-1 inline-block font-semibold text-rose-900 underline underline-offset-4"
        >
          פתיחת חשבון חינמי
        </NuxtLink>
      </div>

      <button
        type="submit"
        class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
      >
        {{ copy.submit }}
      </button>
    </form>

    <div
      v-else-if="state === STATES.UPLOADING || state === STATES.WORKING"
      ref="progressStatus"
      role="status"
      tabindex="-1"
      class="flex items-center gap-3 text-sm leading-6 text-ink-700"
    >
      <svg viewBox="0 0 24 24" class="h-5 w-5 shrink-0 animate-spin text-brand-700 motion-reduce:animate-none" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" stroke-opacity="0.25" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
      </svg>
      <p>{{ state === STATES.UPLOADING ? copy.uploading : copy.working }}</p>
    </div>

    <div v-else-if="state === STATES.READY" class="space-y-4">
      <h3 ref="readyHeading" tabindex="-1" class="text-xl font-bold text-ink-950">{{ copy.readyHeading }}</h3>
      <p :id="`${previewId}-note`" class="text-sm leading-6 text-ink-700">{{ copy.readyNote }}</p>
      <!-- Everything in the read-only preview is switched off, so the region
           itself takes focus: that is how a keyboard scrolls it (2.1.1). -->
      <div
        class="max-h-[36rem] overflow-auto rounded-xl border border-ink-200 bg-surface"
        role="group"
        tabindex="0"
        :aria-label="copy.readyHeading"
        data-testid="guest-ai-preview"
      >
        <OpenCompleteForm v-if="previewForm" :form="previewForm" :mode="FormMode.READ_ONLY">
          <!-- Nothing is sent from here, so the form's send button is shown
               as the form will have it, switched off, and says why. -->
          <template #submit-btn>
            <div class="flex w-full flex-col items-center gap-1">
              <OpenFormButton
                :form="previewForm"
                native-type="button"
                disabled
                class="mt-2 px-8 mx-1"
                :aria-describedby="`${previewId}-send ${previewId}-note`"
              >
                {{ previewForm.submit_button_text || copy.previewSendLabel }}
              </OpenFormButton>
              <p :id="`${previewId}-send`" class="text-xs leading-5 text-ink-600">{{ copy.previewSendNote }}</p>
            </div>
          </template>
        </OpenCompleteForm>
      </div>
      <div class="flex flex-wrap gap-3">
        <button
          type="button"
          class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
          @click="saveTo('register')"
        >
          {{ copy.saveNew }}
        </button>
        <button
          type="button"
          class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-300 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
          @click="saveTo('login')"
        >
          {{ copy.saveExisting }}
        </button>
        <button
          type="button"
          class="inline-flex min-h-12 items-center justify-center rounded-lg px-4 py-3 font-semibold text-brand-800 underline underline-offset-4"
          @click="startOver"
        >
          {{ copy.startOver }}
        </button>
      </div>
      <p class="text-xs leading-5 text-ink-600">{{ claimNote }}</p>
    </div>

    <div
      v-else
      ref="failureAlert"
      role="alert"
      tabindex="-1"
      class="space-y-3 text-sm leading-6 text-ink-800"
    >
      <p>{{ state === STATES.EXPIRED ? (message || copy.expired) : (message || copy.failed) }}</p>
      <div class="flex flex-wrap gap-3">
        <button
          type="button"
          class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-300 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
          @click="startOver"
        >
          {{ copy.startOver }}
        </button>
        <NuxtLink
          :to="accountRoute('register')"
          class="inline-flex min-h-12 items-center justify-center rounded-lg px-4 py-3 font-semibold text-brand-800 underline underline-offset-4"
        >
          המרה בחשבון חינמי
        </NuxtLink>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, nextTick, onMounted, reactive, ref, useId, watch } from 'vue'
import { FormMode } from '~/lib/forms/FormModeStrategy.js'
import { buildCreateFormData } from '~/lib/forms/createFlow.js'
import { initForm } from '~/composables/forms/initForm.js'
import { GUEST_AI_STATES as STATES, useGuestAiConverter } from '~/composables/forms/useGuestAiConverter.js'
import { GUEST_AI_CLAIM_PATH } from '~/lib/forms/guest-ai-capability.js'
import { GUEST_CONVERTER as copy, GUEST_LIMITS } from '~/data/seo/paper-form-to-digital.js'
import CaptchaInput from '~/components/forms/heavy/components/CaptchaInput.vue'
import OpenFormButton from '~/components/open/forms/OpenFormButton.vue'

/**
 * The converter a visitor can try without an account, on
 * /features/paper-form-to-digital. One file in, a read-only form out; saving
 * it takes an account, and the form moves into the account on arrival
 * (pages/forms/create, `?from=guest-ai`).
 *
 * Client-only: it asks the API whether it is open, live, because the page
 * around it is cached.
 */
const OpenCompleteForm = defineAsyncComponent(() => import('~/components/open/forms/OpenCompleteForm.vue'))

const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
const ACCEPTED_NAME = /\.(pdf|jpe?g|png)$/i
const SIGNUP_REF = 'features_paper_form_guest_save'

const { state, status, reason, message, structure, check, convert, reset } = useGuestAiConverter({
  fallbackMessage: copy.failed,
})
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const signedInActor = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const signedIn = computed(() => signedInActor.value && state.value !== STATES.CHECKING)

const uid = useId()
const fileId = `guest-ai-file-${uid}`
const consentId = `guest-ai-consent-${uid}`
const captchaId = `guest-ai-captcha-${uid}`
const previewId = `guest-ai-preview-${uid}`
const fileInput = ref(null)
const consentInput = ref(null)
const captcha = ref(null)
const captchaRegion = ref(null)
const progressStatus = ref(null)
const pausedNotice = ref(null)
const refusalAlert = ref(null)
const failureAlert = ref(null)
const readyHeading = ref(null)

const file = ref(null)
const consent = ref(false)
const errors = reactive({ file: null, consent: null, captcha: null })
const captchaForm = useForm({ 'g-recaptcha-response': null })

const limits = computed(() => status.value?.limits ?? null)
const maxBytes = computed(() => limits.value?.max_bytes ?? GUEST_LIMITS.fileMb * 1024 * 1024)
const siteKey = computed(() => status.value?.captcha?.site_key ?? null)
const fileHint = computed(() => {
  const mb = Math.round(maxBytes.value / (1024 * 1024))
  const pages = limits.value?.max_pages ?? GUEST_LIMITS.pages
  return `PDF, ‏JPG או PNG, עד ${mb}MB ועד ${pages} עמודים.`
})
const claimNote = computed(() => `אפשר להעביר את הטופס לחשבון עד ${status.value?.claim_minutes ?? GUEST_LIMITS.claimMinutes} דקות מההמרה. אחר כך הוא נמחק, וממירים מחדש.`)
// Every refusal a free account gets past says so; a bad file or a failed check does not.
const offersAccount = computed(() => ['device_limit', 'ip_limit', 'too_long', 'busy', 'budget_exhausted', 'burst_limit'].includes(reason.value))

// Focused when it is missing: the reason first, then the way around it.
const captchaDescribedBy = computed(() => [errors.captcha ? `${captchaId}-error` : null, `${captchaId}-alternative`].filter(Boolean).join(' '))

const previewForm = computed(() => {
  if (!structure.value || !Array.isArray(structure.value.properties)) return null
  return buildCreateFormData({
    baseFormData: initForm({ visibility: 'draft', title: structure.value.title || copy.readyHeading }, false).data(),
    structure: structure.value,
    presentationStyle: 'classic',
    seedImage: false,
  })
})

function describedBy(id, error) {
  return [`${id}-hint`, error ? `${id}-error` : null].filter(Boolean).join(' ')
}

function accountRoute(name) {
  return { name, query: { ref: SIGNUP_REF } }
}

function onFileChange(event) {
  file.value = event.target?.files?.[0] ?? null
  errors.file = null
}

function validate() {
  const chosen = file.value
  errors.file = !chosen
    ? copy.needsFile
    : (!ACCEPTED_TYPES.includes(chosen.type) && !ACCEPTED_NAME.test(chosen.name))
        ? copy.wrongType
        : chosen.size > maxBytes.value ? copy.tooLarge : null
  errors.consent = consent.value ? null : copy.needsConsent
  errors.captcha = siteKey.value && !captchaForm['g-recaptcha-response'] ? copy.needsCaptcha : null

  const firstInvalid = errors.file ? fileInput.value : errors.consent ? consentInput.value : errors.captcha ? captchaRegion.value : null
  firstInvalid?.focus()

  return firstInvalid === null
}

function submit() {
  if (!validate()) return

  const token = captchaForm['g-recaptcha-response']
  convert(file.value, token)
}

function resetCaptcha() {
  captchaForm['g-recaptcha-response'] = null
  captcha.value?.reset?.()
}

function startOver() {
  file.value = null
  consent.value = false
  errors.file = null
  errors.consent = null
  errors.captcha = null
  resetCaptcha()
  reset()
  nextTick(() => fileInput.value?.focus())
}

/**
 * Hand the form to an account. The capability is already in this tab's
 * storage; the cookie tells sign-up and login where to come back to.
 */
function saveTo(name) {
  useCookie('intended_url', { maxAge: 60 * 60, sameSite: 'lax', path: '/' }).value = GUEST_AI_CLAIM_PATH
  navigateTo(accountRoute(name))
}

watch(state, (next, previous) => {
  // A token is good for one check; whatever happened, the next attempt needs a new one.
  if (next === STATES.REFUSED || next === STATES.FAILED || next === STATES.EXPIRED) resetCaptcha()

  // Each step after a submit replaces the part of the widget that had focus, so
  // focus moves to the news; left alone, it would fall to the top of the page.
  const afterSubmit = previous === STATES.UPLOADING || previous === STATES.WORKING
  nextTick(() => {
    if (next === STATES.UPLOADING) progressStatus.value?.focus()
    if (next === STATES.READY) readyHeading.value?.focus()
    if (next === STATES.REFUSED) refusalAlert.value?.focus()
    if (next === STATES.FAILED || next === STATES.EXPIRED) failureAlert.value?.focus()
    if (next === STATES.PAUSED && afterSubmit) pausedNotice.value?.focus()
  })
})

onMounted(() => {
  check()
})
</script>
