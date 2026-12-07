<template>
  <div class="min-h-screen bg-neutral-50 px-4 py-8">
    <section class="mx-auto max-w-3xl">
      <p v-if="pending" class="mt-10 text-center" role="status">טוענים…</p>

      <div
        v-else-if="notice"
        ref="noticeRef"
        tabindex="-1"
        class="rounded-xl border border-neutral-200 bg-white p-6 outline-none"
        role="status"
        aria-live="polite"
        data-testid="annual-report-notice"
      >
        <h1 class="text-xl font-semibold text-ink-900">{{ notice.title }}</h1>
        <p class="mt-2 text-sm leading-6 text-ink-600">{{ notice.body }}</p>
        <UButton v-if="notice.retry" class="mt-4 min-h-11" color="neutral" variant="outline" @click="loadState">
          ניסיון נוסף
        </UButton>
      </div>

      <template v-else>
        <header class="rounded-xl border border-neutral-200 bg-white p-6">
          <h1 class="text-2xl font-semibold text-ink-900">בקשה לחתימה על דוח שנתי</h1>
          <p class="mt-2 text-sm leading-6 text-ink-600" dir="rtl">
            <bdi>{{ senderName }}</bdi> {{ senderLine }}
          </p>
          <p v-if="alreadySigned" class="mt-2 text-sm font-medium text-green-700">
            הדוח כבר נחתם. כדי להוריד את העותק החתום, הזינו שוב קוד.
          </p>
          <p v-else-if="step === 'verify'" class="mt-2 text-sm text-ink-600">
            הקישור לבדו אינו פותח את הדוח: לפני שתוכן הדוח מוצג יש להזין קוד.
          </p>
        </header>

        <section v-if="step === 'verify'" class="mt-5 rounded-xl border border-neutral-200 bg-white p-6" aria-labelledby="annual-report-verify-title">
          <h2 id="annual-report-verify-title" class="text-lg font-semibold text-ink-900">פתיחת הדוח</h2>
          <div v-if="hasOtp" class="mt-4">
            <p class="text-sm leading-6 text-ink-600">
              {{ statePayload.identity.channel === 'sms'
                ? `קוד חד-פעמי יישלח בהודעת SMS למספר המסתיים ב-${statePayload.identity.destination_hint || ''}.`
                : `קוד חד-פעמי יישלח לכתובת ${statePayload.identity.destination_hint || ''}.` }}
            </p>
            <UButton class="mt-3 min-h-11" :loading="codePending" :disabled="codePending" @click="sendCode">
              {{ codeSent ? 'שליחת קוד חדש' : 'שליחת קוד' }}
            </UButton>
            <p v-if="codeSent" class="mt-2 text-sm text-green-700" role="status">
              {{ codeSentChannel === 'sms'
                ? `שלחנו את הקוד בהודעת SMS למספר המסתיים ב-${codeSentTo}.`
                : `שלחנו קוד חד-פעמי אל ${codeSentTo}.` }}
            </p>
          </div>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <UFormField v-if="hasOtp" label="קוד חד-פעמי">
              <UInput
                v-model="code"
                dir="ltr"
                inputmode="numeric"
                autocomplete="one-time-code"
                :ui="{ base: 'min-h-11 text-lg' }"
                @keyup.enter="verify"
              />
            </UFormField>
            <UFormField v-if="hasPasscode" :label="statePayload.identity.passcode_hint || 'הפרט המזהה שסיכמתם עם המייצג'">
              <UInput v-model="passcode" dir="ltr" autocomplete="off" :ui="{ base: 'min-h-11 text-lg' }" @keyup.enter="verify" />
            </UFormField>
          </div>
          <p v-if="verificationMessage" class="mt-3 text-sm text-red-600" role="alert">{{ verificationMessage }}</p>
          <UButton class="mt-4 min-h-11" color="primary" :loading="verifyPending" :disabled="verifyPending || !canVerify" @click="verify">
            אישור והמשך
          </UButton>
        </section>

        <section v-if="step === 'document'" class="mt-5 rounded-xl border border-neutral-200 bg-white p-6" aria-labelledby="annual-report-document-title">
          <h2 id="annual-report-document-title" class="text-xl font-semibold text-ink-900">{{ documentPayload?.form_title || 'דוח שנתי' }}</h2>
          <p class="mt-1 text-sm text-ink-600" dir="auto">{{ documentPayload?.client_name }}</p>
          <p class="mt-2 text-sm leading-6 text-ink-600">
            הדוח מוצג לקריאה בלבד ואי אפשר לשנות אותו. עברו על כל העמודים לפני החתימה.
          </p>
          <DocumentTemplatePreview
            v-if="documentPayload?.document_template"
            class="mt-4"
            :template="documentPayload.document_template"
            :fields="documentPayload.fields"
            :answers="{}"
            @ready="onDocumentReady"
            @loading="documentReadyHash = null"
            @error="documentReadyHash = null"
          />
          <div class="mt-4 rounded-lg bg-neutral-50 p-4">
            <UCheckbox
              v-model="readChecked"
              :disabled="!documentReady || readPending || readConfirmed"
              :label="documentPayload?.read_confirmation?.text || ''"
              @update:model-value="confirmRead"
            />
            <p v-if="!documentReady && !readConfirmed" class="mt-2 text-xs text-ink-500">
              אפשר לאשר אחרי שהדוח נטען ונבדק.
            </p>
            <p v-if="readConfirmedAt" class="mt-2 text-sm text-green-700" role="status">
              אישור הקריאה נקלט: {{ formatDate(readConfirmedAt) }}
            </p>
            <p v-if="readMessage" class="mt-2 text-sm text-red-600" role="alert">{{ readMessage }}</p>
          </div>
        </section>

        <section v-if="step === 'document'" class="mt-5 rounded-xl border border-neutral-200 bg-white p-6" aria-labelledby="annual-report-sign-title">
          <h2 id="annual-report-sign-title" class="text-lg font-semibold text-ink-900">חתימה</h2>
          <p class="mt-1 text-sm leading-6 text-ink-600">
            בדוח השנתי נדרשת חתימה מצוירת: ציירו את החתימה במסגרת בעזרת העכבר, האצבע או עט.
            מי שאינו יכול לצייר חתימה יכול לפנות למייצג ולחתום אצלו.
          </p>
          <p v-if="!readConfirmed" class="mt-2 text-sm text-amber-700">
            החתימה תיפתח אחרי אישור הקריאה.
          </p>
          <div
            class="annual-report-pad mt-4 rounded-md border border-dashed border-neutral-300 bg-neutral-50"
            :class="{ 'pointer-events-none opacity-50': !readConfirmed }"
            role="img"
            aria-label="משטח לציור החתימה"
          >
            <VueSignaturePad ref="signaturePad" width="100%" height="180px" :options="{ penColor: '#111827' }" />
          </div>
          <UButton class="mt-3 min-h-11" color="neutral" variant="outline" :disabled="!readConfirmed" @click="clearSignature">ניקוי חתימה</UButton>

          <div class="mt-4 rounded-md bg-neutral-50 p-3">
            <p v-for="(paragraph, index) in consentDisclosure.paragraphs" :key="index" class="text-sm leading-6 text-neutral-600" :class="{ 'mt-2': index > 0 }">
              {{ paragraph }}
            </p>
            <UCheckbox v-model="consentAccepted" class="mt-2" :disabled="!readConfirmed" :label="$t('forms.signatureInput.consentLabel')" />
          </div>

          <p v-if="signMessage" class="mt-3 text-sm text-red-600" role="alert">{{ signMessage }}</p>
          <UButton class="mt-4 min-h-11" color="primary" :loading="signPending" :disabled="!canSign" @click="sign">
            חתימה על הדוח
          </UButton>
        </section>

        <section
          v-if="step === 'signed'"
          ref="signedRef"
          tabindex="-1"
          class="mt-5 rounded-xl border border-green-200 bg-white p-6 outline-none"
          aria-labelledby="annual-report-signed-title"
        >
          <h2 id="annual-report-signed-title" class="text-xl font-semibold text-ink-900">הדוח נחתם ונעול לשינויים</h2>
          <p v-if="signedReference" class="mt-2 text-sm text-ink-600">מזהה החתימה: <span dir="ltr" class="font-mono">{{ signedReference }}</span></p>
          <p class="mt-2 text-sm leading-6 text-ink-600">
            עותק חתום, ובסופו דף "נתיב החתימה", נשלח אליכם בדוא"ל ונשלח גם למייצג.
          </p>
          <p class="mt-3 text-sm" role="status" aria-live="polite">
            {{ signedPdfReady ? 'העותק החתום מוכן להורדה.' : (pollGaveUp ? 'העותק החתום עדיין בהכנה.' : 'מכינים את העותק החתום…') }}
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <UButton class="min-h-11" :disabled="!signedPdfReady || downloadPending" :loading="downloadPending" @click="downloadSignedPdf">
              הורדת העותק החתום (PDF)
            </UButton>
            <UButton v-if="!signedPdfReady" color="neutral" variant="outline" class="min-h-11" @click="restartPolling">בדיקה חוזרת</UButton>
          </div>
          <p v-if="downloadMessage" class="mt-3 text-sm text-red-600" role="alert">{{ downloadMessage }}</p>
        </section>
      </template>
    </section>
  </div>
</template>

<script setup>
import { VueSignaturePad } from 'vue-signature-pad'
import DocumentTemplatePreview from '~/components/open/forms/document/DocumentTemplatePreview.vue'
import { annualReportsApi } from '~/api/annualReports'
import { createSignatureDisclosure, sha256Hex } from '~/lib/forms/composables/useSignatureCeremony'
import { readableServerMessage } from '~/lib/server-message.js'
import { readStorageItem, removeStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'
import { isLinkToken } from '~/lib/links/link-token.js'

definePageMeta({ layout: 'empty' })

useOpnSeoMeta({
  title: 'Formy',
  robots: 'noindex, nofollow',
})

const { t, locale } = useI18n()
const token = String(useRoute().params.token || '')
// The router hands over a decoded token, so "..%2Fx" arrives as "../x". A
// token the API could not have minted (48 letters and digits, the API route's
// own rule) is the invalid link the API would answer 404 for, so the page
// says so without asking it anything.
const tokenWellFormed = isLinkToken(token)
if (!tokenWellFormed && import.meta.server) {
  setResponseStatus(useRequestEvent(), 404, 'Not Found')
}
// Session storage only: a new browser session needs a new code.
const storageKey = `annual-report:${token}:access`
const POLL_INTERVAL_MS = 3000
const POLL_LIMIT_MS = 120000

const pending = ref(tokenWellFormed)
const statePayload = ref(tokenWellFormed ? null : { state: 'invalid' })
const documentPayload = ref(null)
const step = ref('verify')
const code = ref('')
const passcode = ref('')
const codeSent = ref(false)
const codeSentTo = ref('')
const codeSentChannel = ref('email')
const codePending = ref(false)
const verifyPending = ref(false)
const verificationMessage = ref('')
const accessToken = ref(null)
const documentReadyHash = ref(null)
const readChecked = ref(false)
const readConfirmed = ref(false)
const readConfirmedAt = ref(null)
const readPending = ref(false)
const readMessage = ref('')
const consentAccepted = ref(false)
const signaturePad = ref(null)
const signPending = ref(false)
const signMessage = ref('')
const signedReference = ref('')
const signedPdfReady = ref(false)
const pollGaveUp = ref(false)
const downloadPending = ref(false)
const downloadMessage = ref('')
const noticeRef = ref(null)
const signedRef = ref(null)
let disposed = false
let pollTimer = null
let pollStartedAt = 0

const consentDisclosure = computed(() => createSignatureDisclosure(t, { documentBacked: true }))
const methods = computed(() => statePayload.value?.identity?.methods || [])
const hasOtp = computed(() => methods.value.includes('otp'))
const hasPasscode = computed(() => methods.value.includes('passcode'))
const canVerify = computed(() => Boolean((!hasOtp.value || code.value.trim()) && (!hasPasscode.value || passcode.value.trim())))
const documentReady = computed(() => Boolean(documentPayload.value?.document_template?.revision_hash
  && documentReadyHash.value === documentPayload.value.document_template.revision_hash))
const canSign = computed(() => readConfirmed.value && consentAccepted.value && documentReady.value && !signPending.value)
const alreadySigned = computed(() => statePayload.value?.state === 'signed' && step.value !== 'signed')
const senderName = computed(() => {
  const sender = statePayload.value?.sender || {}
  const who = [sender.name, sender.office && sender.office !== sender.name ? `(${sender.office})` : ''].filter(Boolean).join(' ')
  return who || 'המייצג שלכם'
})
const senderLine = computed(() => {
  const year = statePayload.value?.tax_year ? ` לשנת המס ${statePayload.value.tax_year}` : ''
  return `שלח/ה לכם את הדוח השנתי${year} לחתימה אלקטרונית.`
})

const NOTICES = {
  cancelled: { title: 'בקשת החתימה בוטלה', body: 'המייצג ביטל את הבקשה, ולכן אי אפשר לפתוח את הדוח מהקישור הזה. לשאלות פנו למייצג.' },
  expired: { title: 'תוקף הקישור פג', body: 'אפשר לבקש מהמייצג לשלוח את הדוח שוב. הקישור החדש יגיע אליכם בהודעה נפרדת.' },
  invalid: { title: 'הקישור אינו תקין', body: 'ייתכן שהמייצג שלח קישור חדש במקומו. השתמשו בקישור מההודעה האחרונה שקיבלתם.' },
  document_changed: { title: 'הדוח שונה אחרי שנשלח', body: 'הקובץ שבבקשה כבר אינו הקובץ שנשלח אליכם, ולכן אי אפשר לחתום עליו. פנו למייצג.' },
  unavailable: { title: 'החתימה אינה זמינה כרגע', body: 'נסו שוב מאוחר יותר.', retry: true },
  load_failed: { title: 'לא הצלחנו לטעון את הבקשה', body: 'בדקו את החיבור לאינטרנט ונסו שוב.', retry: true },
}
const notice = computed(() => {
  const state = statePayload.value?.state
  if (state === 'locked') {
    return {
      title: 'הגישה נעולה זמנית',
      body: `הוזנו יותר מדי פרטים שגויים. אפשר לנסות שוב אחרי ${formatDate(statePayload.value?.locked_until)}.`,
      retry: true,
    }
  }
  return NOTICES[state] || null
})

function storedAccessToken() {
  if (!import.meta.client) return null
  return readStorageItem('session', storageKey)
}

function setAccessToken(value) {
  accessToken.value = value
  if (import.meta.client) writeStorageItem('session', storageKey, value)
}

function dropAccessToken() {
  accessToken.value = null
  if (import.meta.client) removeStorageItem('session', storageKey)
}

function statusOf(error) {
  return Number(error?.status || error?.statusCode || error?.response?.status || 0)
}

function serverMessage(error, fallback) {
  return readableServerMessage(error, { locale: locale.value }) || fallback
}

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jerusalem',
  }).format(date)
}

/** Back to the code step, with the reason, keeping who-is-asking on screen. */
function requireVerification(message = '') {
  dropAccessToken()
  documentPayload.value = null
  documentReadyHash.value = null
  readChecked.value = false
  readConfirmed.value = false
  readConfirmedAt.value = null
  step.value = 'verify'
  verificationMessage.value = message
}

function applyRefusal(error) {
  const status = statusOf(error)
  const state = error?.data?.state
  if (status === 401) {
    requireVerification('יש להזין קוד חדש כדי להמשיך.')
    return true
  }
  if (state && state !== 'verification_required') {
    statePayload.value = { ...(statePayload.value || {}), state, locked_until: error?.data?.locked_until ?? statePayload.value?.locked_until }
    if (state === 'signed') {
      step.value = accessToken.value ? 'signed' : 'verify'
      if (accessToken.value) pollSignedPdfStatus()
    }
    focusNotice()
    return true
  }
  return false
}

function loadState() {
  if (!tokenWellFormed) {
    pending.value = false
    statePayload.value = { state: 'invalid' }
    return Promise.resolve()
  }
  pending.value = true
  accessToken.value = storedAccessToken()
  return annualReportsApi.signer.state(token, accessToken.value)
    .then((response) => {
      statePayload.value = response
      if (!response?.identity?.verified && accessToken.value) dropAccessToken()
      if (response.state === 'verified') return loadDocument()
      if (response.state === 'signed' && response.identity?.verified) {
        step.value = 'signed'
        pollSignedPdfStatus()
      } else {
        step.value = 'verify'
      }
      return null
    })
    .catch((error) => {
      if (statePayload.value === null) {
        statePayload.value = error?.data?.state ? error.data : { state: statusOf(error) === 404 ? 'invalid' : 'load_failed' }
      } else {
        applyRefusal(error)
      }
    })
    .finally(() => {
      pending.value = false
      focusNotice()
    })
}

function sendCode() {
  if (codePending.value) return
  codePending.value = true
  verificationMessage.value = ''
  annualReportsApi.signer.sendCode(token)
    .then((response) => {
      codeSent.value = true
      codeSentChannel.value = response?.channel || 'email'
      codeSentTo.value = response?.destination_hint || statePayload.value?.identity?.destination_hint || ''
    })
    .catch((error) => {
      if (applyRefusal(error)) return
      verificationMessage.value = serverMessage(error, 'לא הצלחנו לשלוח קוד.')
      if (error?.data?.retry_after) verificationMessage.value += ` אפשר לבקש קוד חדש בעוד ${error.data.retry_after} שניות.`
    })
    .finally(() => {
      codePending.value = false
    })
}

function verify() {
  if (verifyPending.value || !canVerify.value) return Promise.resolve()
  verifyPending.value = true
  verificationMessage.value = ''
  return annualReportsApi.signer.verify(token, {
    ...(hasOtp.value ? { code: code.value.trim() } : {}),
    ...(hasPasscode.value ? { passcode: passcode.value.trim() } : {}),
  })
    .then((response) => {
      setAccessToken(response.access_token)
      code.value = ''
      passcode.value = ''
      if (response.state === 'signed') {
        step.value = 'signed'
        pollSignedPdfStatus()
        return null
      }
      return loadDocument()
    })
    .catch((error) => {
      if (statusOf(error) === 423) {
        statePayload.value = { ...statePayload.value, state: 'locked', locked_until: error?.data?.locked_until }
        return
      }
      if (statusOf(error) === 409 && applyRefusal(error)) return
      verificationMessage.value = serverMessage(error, 'הקוד לא אושר.')
      if (error?.data?.attempts_left !== undefined) verificationMessage.value += ` נותרו ${error.data.attempts_left} ניסיונות.`
    })
    .finally(() => {
      verifyPending.value = false
      focusNotice()
    })
}

function loadDocument() {
  return annualReportsApi.signer.document(token, accessToken.value)
    .then((response) => {
      documentPayload.value = response
      readConfirmed.value = response.read_confirmation?.confirmed === true
      readChecked.value = readConfirmed.value
      readConfirmedAt.value = response.read_confirmation?.confirmed_at || null
      step.value = 'document'
    })
    .catch((error) => {
      if (!applyRefusal(error)) {
        verificationMessage.value = serverMessage(error, 'לא הצלחנו לטעון את הדוח. נסו שוב.')
        step.value = 'verify'
      }
    })
}

function onDocumentReady(evidence) {
  const template = documentPayload.value?.document_template
  if (template && evidence?.revisionHash === template.revision_hash && evidence?.sha256 === template.sha256) {
    documentReadyHash.value = evidence.revisionHash
  }
}

function confirmRead(value) {
  if (!value || readConfirmed.value || !documentReady.value || readPending.value) return Promise.resolve()
  readPending.value = true
  readMessage.value = ''
  const confirmation = documentPayload.value.read_confirmation
  return annualReportsApi.signer.confirmRead(token, accessToken.value, {
    version: confirmation.version,
    sha256: confirmation.sha256,
    document_sha256: documentPayload.value.document_template.sha256,
  })
    .then((response) => {
      readConfirmed.value = true
      readConfirmedAt.value = response.confirmed_at
    })
    .catch((error) => {
      readChecked.value = false
      if (applyRefusal(error)) return
      readMessage.value = serverMessage(error, 'אישור הקריאה לא נקלט. נסו שוב.')
    })
    .finally(() => {
      readPending.value = false
    })
}

function clearSignature() {
  signaturePad.value?.clearSignature()
}

function collectSignature() {
  const drawn = signaturePad.value?.saveSignature()
  return drawn && !drawn.isEmpty ? drawn.data : null
}

function sign() {
  if (!canSign.value) return Promise.resolve()
  const signature = collectSignature()
  if (!signature) {
    signMessage.value = 'יש לצייר חתימה במסגרת.'
    return Promise.resolve()
  }
  signPending.value = true
  signMessage.value = ''
  const disclosure = consentDisclosure.value
  return sha256Hex(disclosure.text)
    .then(disclosureHash => annualReportsApi.signer.sign(token, accessToken.value, {
      signature,
      document_template_hash: documentReadyHash.value,
      consent: {
        accepted: true,
        disclosure_version: disclosure.version,
        disclosure_hash: disclosureHash,
        agreement_locale: locale.value,
        accepted_at: new Date().toISOString(),
      },
    }))
    .then((response) => {
      step.value = 'signed'
      statePayload.value = { ...statePayload.value, state: 'signed', signed_at: response?.signed_at }
      signedReference.value = response?.reference || ''
      nextTick(() => signedRef.value?.focus?.())
      pollSignedPdfStatus()
    })
    .catch((error) => {
      if (statusOf(error) === 401) {
        requireVerification('תוקף הכניסה פג. הזינו קוד חדש וחתמו שוב.')
        return
      }
      if (statusOf(error) === 409 && error?.data?.state && error.data.state !== 'signing') {
        applyRefusal(error)
        return
      }
      signMessage.value = serverMessage(error, 'לא הצלחנו לחתום על הדוח. נסו שוב.')
    })
    .finally(() => {
      signPending.value = false
    })
}

function pollSignedPdfStatus() {
  clearTimeout(pollTimer)
  pollStartedAt = pollStartedAt || Date.now()
  pollGaveUp.value = false
  return annualReportsApi.signer.signedPdfStatus(token, accessToken.value)
    .then((response) => {
      signedPdfReady.value = response?.ready === true
    })
    .catch((error) => {
      if (statusOf(error) === 401) requireVerification('כדי להוריד את העותק החתום, הזינו קוד חדש.')
    })
    .finally(() => {
      if (signedPdfReady.value || disposed || step.value !== 'signed') return
      if (Date.now() - pollStartedAt < POLL_LIMIT_MS) {
        pollTimer = setTimeout(pollSignedPdfStatus, POLL_INTERVAL_MS)
      } else {
        pollGaveUp.value = true
      }
    })
}

function restartPolling() {
  pollStartedAt = 0
  pollSignedPdfStatus()
}

function downloadSignedPdf() {
  downloadPending.value = true
  downloadMessage.value = ''
  return annualReportsApi.signer.signedPdf(token, accessToken.value)
    .then((blob) => {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = statePayload.value?.tax_year ? `annual-report-${statePayload.value.tax_year}-signed.pdf` : 'annual-report-signed.pdf'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
    .catch((error) => {
      if (statusOf(error) === 401) {
        requireVerification('כדי להוריד את העותק החתום, הזינו קוד חדש.')
        return
      }
      downloadMessage.value = serverMessage(error, 'ההורדה לא הצליחה. נסו שוב.')
    })
    .finally(() => {
      downloadPending.value = false
    })
}

function focusNotice() {
  nextTick(() => noticeRef.value?.focus?.())
}

watch(() => documentPayload.value?.document_template?.revision_hash, () => {
  documentReadyHash.value = null
  readChecked.value = readConfirmed.value
})

onMounted(loadState)
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(pollTimer)
})
</script>

<style scoped>
/* Without this a finger-drag scrolls the page instead of drawing. */
.annual-report-pad :deep(canvas) {
  touch-action: none;
}
</style>
