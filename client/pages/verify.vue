<template>
  <div class="ph-no-capture sentry-block" data-clarity-mask="true">
    <article class="mt-6 flex flex-col">
      <div class="w-full md:max-w-2xl md:mx-auto px-4 md:pt-16 pb-16">
        <header class="mb-8">
          <h1 class="text-3xl sm:text-4xl font-bold text-ink-900">
            {{ $t('verify.title') }}
          </h1>
          <p class="mt-4 text-lg leading-7 text-ink-700">
            {{ $t('verify.intro') }}
          </p>
        </header>

        <form
          class="space-y-5"
          :aria-busy="loading || fileReading"
          @submit.prevent="verify"
        >
          <div>
            <label for="verification-reference" class="mb-2 block text-sm font-medium text-ink-700">
              {{ $t('verify.fields.reference') }}
            </label>
            <UInput
              id="verification-reference"
              v-model="reference"
              size="lg"
              class="w-full"
              :ui="{ base: 'min-h-11 text-lg' }"
              dir="ltr"
              autocomplete="off"
              :placeholder="$t('verify.referencePlaceholder')"
              :disabled="loading"
              :aria-invalid="referenceError ? 'true' : undefined"
              aria-describedby="verification-reference-help"
            />
            <p id="verification-reference-help" class="mt-2 text-sm text-ink-500" :class="{ 'text-red-700': referenceError }">
              {{ referenceError || $t('verify.referenceHelp') }}
            </p>
          </div>
          <div>
            <label for="verification-pdf" class="block text-sm font-medium text-ink-700">
              {{ $t('verify.pdfFileLabel') }}
            </label>
            <input
              id="verification-pdf"
              ref="pdfInput"
              type="file"
              accept=".pdf,application/pdf"
              :disabled="!ready || loading"
              class="mt-2 block min-h-11 w-full max-w-full text-lg file:me-3 file:min-h-11 file:rounded-md file:border file:border-neutral-300 file:bg-white file:px-3 file:text-sm file:text-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
              :aria-invalid="pdfError ? 'true' : undefined"
              aria-describedby="verification-pdf-help verification-pdf-status"
              @change="selectPdf"
            >
            <p id="verification-pdf-help" class="mt-2 text-sm text-ink-500">
              {{ $t('verify.pdfFileHelp') }}
            </p>
            <p id="verification-pdf-status" class="mt-2 text-sm" :class="pdfError ? 'text-red-700' : 'text-ink-700'" role="status" aria-live="polite">
              {{ pdfError || (fileReading ? $t('verify.pdfReading') : (pdfHash ? $t('verify.pdfReady') : '')) }}
            </p>
            <UButton
              v-if="pdfHash || pdfError || fileReading"
              type="button"
              color="neutral"
              variant="link"
              class="min-h-11 px-0"
              :disabled="loading"
              @click="clearPdf()"
            >
              {{ $t('verify.removePdf') }}
            </UButton>
          </div>
          <UButton
            type="submit"
            color="primary"
            size="lg"
            :loading="loading || fileReading"
            class="min-h-11 w-full justify-center sm:w-auto"
            :disabled="!ready || loading || fileReading || !!pdfError || !reference.trim()"
          >
            {{ fileReading ? $t('verify.pdfReading') : (loading ? $t('verify.checking') : $t('verify.verifyButton')) }}
          </UButton>
        </form>

        <!-- Not found -->
        <UAlert
          v-if="notFound"
          class="mt-6"
          color="warning"
          variant="subtle"
          icon="i-heroicons-magnifying-glass"
          :title="$t('verify.notFoundTitle')"
          :description="notFoundMessage || $t('verify.notFoundDescription')"
        />

        <!-- Generic error -->
        <UAlert
          v-else-if="error"
          class="mt-6"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="$t('verify.errorTitle')"
          :description="error"
        />

        <!-- Result -->
        <section
          v-else-if="result"
          class="mt-8"
          role="status"
          aria-live="polite"
        >
          <!-- Verdict banner -->
          <div
            class="flex items-start gap-3 rounded-xl border p-5"
            :class="verdictClass"
          >
            <UIcon
              :name="verdictIcon.name"
              class="h-7 w-7 shrink-0"
              :class="verdictIcon.color"
              aria-hidden="true"
            />
            <div>
              <p class="text-lg font-semibold">
                {{ verdictTitle }}
              </p>
              <p class="mt-1 text-sm opacity-90">
                {{ verdictSubtitle }}
              </p>
            </div>
          </div>

          <!-- Checks -->
          <dl class="mt-6 divide-y divide-ink-100 rounded-xl border border-ink-100">
            <div
              v-for="row in detailRows"
              :key="row.label"
              class="grid min-w-0 gap-1 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-4"
            >
              <dt class="text-sm text-ink-500">
                {{ row.label }}
              </dt>
              <dd
                class="min-w-0 text-start text-sm font-medium text-ink-900 [overflow-wrap:anywhere] sm:text-end"
                :dir="row.ltr ? 'ltr' : undefined"
                :class="{ 'font-mono break-all text-xs': row.mono }"
              >
                <span
                  v-if="row.state"
                  class="inline-flex items-center gap-1.5"
                  :class="row.state === 'verified' ? 'text-emerald-700' : (row.state === 'failed' ? 'text-red-700' : 'text-ink-500')"
                >
                  <UIcon
                    :name="row.state === 'verified' ? 'i-heroicons-check-circle' : (row.state === 'failed' ? 'i-heroicons-x-circle' : 'i-heroicons-minus-circle')"
                    class="h-4 w-4"
                    aria-hidden="true"
                  />
                  {{ row.value }}
                </span>
                <template v-else>
                  {{ row.value }}
                </template>
              </dd>
            </div>
          </dl>

          <p class="mt-4 text-sm leading-6 text-ink-500">
            {{ $t('verify.legalNote') }}
          </p>
          <p
            v-if="['legacy_pdf_capture', 'legacy_reconstruction'].includes(result.pdf_artifact?.provenance)"
            class="mt-3 text-sm text-amber-800"
          >
            {{ $t('verify.legacyPdfNote') }}
          </p>
          <p
            v-if="result.pdf_artifact?.supplied_pdf_superseded === true"
            class="mt-3 text-sm text-amber-800"
          >
            {{ $t('verify.supersededPdfNote') }}
          </p>
        </section>
      </div>
    </article>
    <SiteFooter compact />
  </div>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { opnFetch } from '~/composables/useOpnApi'
import { readableServerMessage } from '~/lib/server-message'

useOpnSeoMeta({
  title: 'בדיקת רשומת חתימה ב-Formy',
  robots: 'noindex, nofollow',
})

const { t, locale } = useI18n()
const route = useRoute()

const reference = ref(typeof route.query.ref === 'string' ? route.query.ref : '')
const loading = ref(false)
const error = ref(null)
const notFound = ref(false)
const notFoundMessage = ref(null)
const result = ref(null)
const pdfHash = ref(null)
const fileReading = ref(false)
const ready = ref(false)
const pdfInput = ref(null)
const pdfError = ref(null)
const referenceError = ref(null)
let fileVersion = 0
let disposed = false

function clearResult() {
  result.value = null
  error.value = null
  notFound.value = false
  notFoundMessage.value = null
}

function clearPdf(clearInput = true) {
  fileVersion++
  pdfHash.value = null
  pdfError.value = null
  fileReading.value = false
  if (clearInput && pdfInput.value) pdfInput.value.value = ''
  clearResult()
}

watch(reference, () => {
  clearResult()
  referenceError.value = null
})

function selectPdf(event) {
  if (loading.value) return
  const file = event.target.files?.[0]
  clearPdf(false)
  if (!file) return
  const version = fileVersion
  if (!file.name.toLowerCase().endsWith('.pdf') || file.size === 0 || file.size > 50 * 1024 * 1024) {
    pdfError.value = t('verify.pdfFileError')
    return
  }
  fileReading.value = true
  Promise.resolve().then(() => file.arrayBuffer())
    .then((bytes) => {
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') {
        throw new Error('Not a PDF')
      }
      return crypto.subtle.digest('SHA-256', bytes)
    })
    .then((digest) => {
      if (disposed || version !== fileVersion) return
      pdfHash.value = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    })
    .catch(() => {
      if (disposed || version !== fileVersion) return
      pdfError.value = t('verify.pdfFileError')
    })
    .finally(() => {
      if (!disposed && version === fileVersion) fileReading.value = false
    })
}

const verify = () => {
  const value = reference.value.trim()
  if (!value || loading.value || fileReading.value || pdfError.value) return
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) {
    referenceError.value = t('verify.referenceError')
    return
  }

  loading.value = true
  clearResult()

  return opnFetch('/signature/verify', {
    method: 'POST',
    body: { reference: value, ...(pdfHash.value ? { pdf_sha256: pdfHash.value } : {}) },
  })
    .then((res) => {
      if (disposed) return
      const verification = res?.verification
      if (!verification || typeof verification !== 'object' || Array.isArray(verification)) {
        error.value = t('verify.errorDescription')
      } else {
        result.value = verification
      }
    })
    .catch((e) => {
      if (disposed) return
      if (e?.response?.status === 404 || e?.data?.found === false) {
        notFound.value = true
        notFoundMessage.value = readableServerMessage(e, { locale: locale.value }) || null
      } else {
        error.value = e?.response?.status === 429
          ? t('verify.rateLimited')
          : (readableServerMessage(e, { locale: locale.value }) || t('verify.errorDescription'))
      }
    })
    .finally(() => {
      loading.value = false
    })
}

const formatStamp = (iso) => {
  if (!iso || !Number.isFinite(new Date(iso).getTime())) return stateLabel('unavailable')
  return formatDateTime(iso, locale.value === 'he' ? 'he-IL' : 'en-US', {
    dateStyle: 'long',
    timeStyle: 'long',
  })
}

const stateLabel = (state) => {
  if (state === 'verified') return t('verify.state.verified')
  if (state === 'failed') return t('verify.state.failed')
  if (state === 'absent') return t('verify.state.absent')
  return t('verify.state.unavailable')
}

const verdictState = computed(() => {
  const record = result.value
  const documentState = record?.checks?.document_integrity
  const auditState = record?.checks?.audit_trail
  if ([documentState, auditState, record?.checks?.pdf_integrity, record?.checks?.evidence_authentication, record?.checks?.signing_chain, record?.checks?.stamp_integrity].includes('failed')) return 'invalid'
  if (pdfHash.value && record?.pdf_artifact?.matches_supplied_pdf === false) return 'invalid'
  if (record?.found !== true || record?.is_signed !== true || documentState !== 'verified') return 'unavailable'
  if (pdfHash.value && record?.pdf_artifact?.matches_supplied_pdf !== true) return 'unavailable'
  if (record.valid === false) return 'invalid'
  if (record.valid !== true) return 'unavailable'
  if (auditState === 'verified' || record?.checks?.signing_chain === 'verified') return 'valid'
  if (auditState === 'absent' || auditState === 'unavailable' || auditState == null) return 'partial'
  return 'unavailable'
})

const verdictClass = computed(() => ({
  valid: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  invalid: 'border-red-200 bg-red-50 text-red-800',
  partial: 'border-amber-200 bg-amber-50 text-amber-800',
  unavailable: 'border-ink-200 bg-ink-50 text-ink-700',
})[verdictState.value])
const verdictIcon = computed(() => ({
  valid: { name: 'i-heroicons-check-circle', color: 'text-emerald-600' },
  invalid: { name: 'i-heroicons-x-circle', color: 'text-red-600' },
  partial: { name: 'i-heroicons-exclamation-triangle', color: 'text-amber-600' },
  unavailable: { name: 'i-heroicons-question-mark-circle', color: 'text-ink-500' },
})[verdictState.value])
const pdfMismatch = computed(() => pdfHash.value && result.value?.pdf_artifact?.matches_supplied_pdf === false)
const verdictTitle = computed(() => t(pdfMismatch.value ? 'verify.pdfMismatchTitle' : `verify.verdict.${verdictState.value}Title`))
const verdictSubtitle = computed(() => t(pdfMismatch.value ? 'verify.pdfMismatchHelp' : `verify.verdict.${verdictState.value}Subtitle`))

const detailRows = computed(() => {
  const r = result.value
  if (!r) return []
  const rows = []

  if (r.form_title) {
    rows.push({ label: t('verify.fields.document'), value: r.form_title })
  }
  rows.push({ label: t('verify.fields.reference'), value: r.reference, mono: true, ltr: true })
  rows.push({
    label: t('verify.fields.documentIntegrity'),
    value: stateLabel(r.checks?.document_integrity),
    state: r.checks?.document_integrity,
  })
  for (const [field, check] of [['evidenceAuthentication', 'evidence_authentication'], ['pdfIntegrity', 'pdf_integrity']]) {
    rows.push({ label: t(`verify.fields.${field}`), value: stateLabel(r.checks?.[check]), state: r.checks?.[check] })
  }
  if (r.checks?.signing_chain && r.checks.signing_chain !== 'absent') {
    rows.push({ label: t('verify.fields.signingChain'), value: stateLabel(r.checks.signing_chain), state: r.checks.signing_chain })
  }
  // Present only when somebody signed over a company stamp.
  if (r.checks?.stamp_integrity) {
    rows.push({ label: t('verify.fields.stampIntegrity'), value: stateLabel(r.checks.stamp_integrity), state: r.checks.stamp_integrity })
  }
  if (r.pdf_artifact?.pdf_sha256) {
    rows.push({ label: t('verify.fields.pdfHash'), value: r.pdf_artifact.pdf_sha256, mono: true, ltr: true })
  }
  if (pdfHash.value) {
    const match = r.pdf_artifact?.matches_supplied_pdf
    const state = match === true ? 'verified' : (match === false ? 'failed' : 'unavailable')
    rows.push({ label: t('verify.fields.pdfMatch'), value: stateLabel(state), state })
  }
  rows.push({
    label: t('verify.fields.auditTrail'),
    value: ['verified', 'failed'].includes(r.checks?.audit_trail) && Number.isInteger(r.audit_event_count) && r.audit_event_count >= 0
      ? `${stateLabel(r.checks.audit_trail)} · ${t('verify.fields.steps', { count: r.audit_event_count })}`
      : stateLabel(r.checks?.audit_trail),
    state: r.checks?.audit_trail,
  })
  if (r.signed_at) {
    rows.push({ label: t('verify.fields.signedAt'), value: formatStamp(r.signed_at) })
  }
  rows.push({
    label: t('verify.fields.verifiedSigner'),
    value: r.identity?.present === true && typeof r.identity.email === 'string' && r.identity.email
      ? r.identity.email
      : stateLabel(r.identity?.present === false ? 'absent' : 'unavailable'),
    ltr: r.identity?.present === true,
  })
  rows.push({
    label: t('verify.fields.consent'),
    value: r.consent?.present === true
      ? t('verify.state.recorded')
      : stateLabel(r.consent?.present === false ? 'absent' : 'unavailable'),
  })
  // The API reports stored seal metadata; it does not independently verify it.
  rows.push({
    label: t('verify.fields.seal'),
    value: r.seal?.status === 'sealed'
      ? [t('verify.state.sealed'), r.seal.provider, formatStamp(r.seal.sealed_at)].filter(Boolean).join(' · ')
      : t(r.seal?.status === 'unsealed' ? 'verify.state.unsealed' : 'verify.state.sealUnknown'),
  })
  if (r.document_hash) {
    rows.push({ label: t('verify.fields.fingerprint'), value: r.document_hash, mono: true, ltr: true })
  }

  return rows
})

// Auto-verify when arriving with a ?ref= query (e.g. from a certificate link).
onMounted(() => {
  ready.value = true
  if (reference.value.trim()) verify()
})

onBeforeUnmount(() => {
  disposed = true
  fileVersion++
})
</script>
