<template>
  <section v-if="visible" class="rounded-2xl border border-neutral-200 bg-white p-4 text-start dark:border-neutral-800 dark:bg-neutral-950" data-testid="submission-evidence-panel">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500">{{ t('evidence.submission.kicker') }}</p>
        <h3 class="mt-1 font-semibold text-neutral-950 dark:text-neutral-50">{{ t('evidence.submission.title') }}</h3>
      </div>
      <UButton color="neutral" variant="ghost" size="xs" icon="i-heroicons-arrow-path" :loading="isFetching" @click="loadEvidence" />
    </div>
    <div v-if="isLoading" class="mt-4 space-y-2"><USkeleton class="h-4 w-full" /><USkeleton class="h-20 w-full" /></div>
    <UAlert v-else-if="error" class="mt-4" color="warning" variant="subtle" :title="t('evidence.submission.load_failed')" />
    <template v-else-if="isProtected">
      <UAlert v-if="evidence.status === 'attention_required'" class="mt-4" color="neutral" variant="subtle" icon="i-heroicons-clock" :title="t('evidence.submission.attention_required')" />
      <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div v-for="row in rows" :key="row.key" class="rounded-xl bg-neutral-50 p-3 dark:bg-neutral-900">
          <dt class="text-neutral-500">{{ row.label }}</dt>
          <dd :dir="row.ltr ? 'ltr' : 'auto'" :class="row.ltr ? 'font-mono text-xs break-all' : 'font-medium'">{{ row.value || '—' }}</dd>
        </div>
      </dl>
      <p v-if="evidence.capacity && evidence.capacity !== 'self'" class="mt-3 text-xs text-neutral-500">{{ t('evidence.capacity_declared') }}</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <UButton :disabled="!evidence.files?.package" color="neutral" variant="outline" icon="i-heroicons-archive-box-arrow-down" :label="t('evidence.copy.download_package')" @click="download('package')" />
        <UButton :disabled="!evidence.files?.certificate" color="neutral" variant="outline" icon="i-heroicons-document-arrow-down" :label="t('evidence.copy.download_certificate')" @click="download('certificate')" />
        <UButton color="primary" variant="soft" icon="i-heroicons-envelope" :loading="copyPending" :label="copyResult ? t('evidence.submission.copy_sent', { recipient: copyResult }) : t('evidence.submission.copy_links')" @click="issueCopyLinks" />
        <UButton v-if="evidence.can_cancel" color="warning" variant="soft" icon="i-heroicons-no-symbol" :loading="cancelPending" :label="t('evidence.submission.cancel')" @click="cancelEvidence" />
      </div>
    </template>
  </section>
</template>

<script setup>
import { evidenceApi } from '~/api/evidence.js'
import { evidenceLevelLabelKey } from '~/lib/signing/evidence.js'

const props = defineProps({
  formId: { type: [String, Number], required: true },
  submissionId: { type: [String, Number], required: true },
  // Loading and error states only make sense where protected evidence is in
  // use; elsewhere a standard submission must not grow an empty panel.
  expected: { type: Boolean, default: false },
})
const { t } = useI18n()
const evidence = ref(null)
const error = ref(null)
const isLoading = ref(true)
const isFetching = ref(false)
const copyPending = ref(false)
const cancelPending = ref(false)
const copyResult = ref('')
const isProtected = computed(() => evidence.value?.profile === 'protected')
const visible = computed(() => isProtected.value || (props.expected && (isLoading.value || !!error.value)))
const labelForProfile = computed(() => t(`evidence.labels.${evidenceLevelLabelKey(evidence.value)}`))

const rows = computed(() => [
  { key: 'profile', label: t('evidence.submission.profile'), value: labelForProfile.value },
  { key: 'status', label: t('evidence.submission.status'), value: evidence.value?.status },
  { key: 'purpose', label: t('evidence.submission.purpose'), value: evidence.value?.purpose },
  { key: 'capacity', label: t('evidence.submission.capacity'), value: evidence.value?.capacity },
  { key: 'verification', label: t('evidence.submission.verification'), value: evidence.value?.verification_channel },
  { key: 'recorded', label: t('evidence.submission.recorded_at'), value: evidence.value?.recorded_at, ltr: true },
  { key: 'completed', label: t('evidence.submission.completed_at'), value: evidence.value?.completed_at, ltr: true },
  { key: 'request', label: t('evidence.submission.request_id'), value: evidence.value?.request_id, ltr: true },
  { key: 'completion', label: t('evidence.submission.completion_id'), value: evidence.value?.completion_id, ltr: true },
  { key: 'digest', label: t('evidence.submission.digest'), value: evidence.value?.completion_digest || evidence.value?.digest, ltr: true },
  { key: 'root', label: t('evidence.submission.root_date'), value: evidence.value?.inventory_date || evidence.value?.root_date, ltr: true },
])

let loadSequence = 0
function loadEvidence() {
  const sequence = ++loadSequence
  isFetching.value = true
  return evidenceApi.submission.get(props.formId, props.submissionId)
    .then((data) => {
      if (sequence !== loadSequence) return
      evidence.value = data
      error.value = null
    })
    .catch((err) => {
      if (sequence === loadSequence) error.value = err
    })
    .finally(() => {
      if (sequence !== loadSequence) return
      isLoading.value = false
      isFetching.value = false
    })
}
function download(kind) {
  const request = kind === 'package'
    ? evidenceApi.submission.package(props.formId, props.submissionId)
    : evidenceApi.submission.certificate(props.formId, props.submissionId)
  request.then((blob) => {
    if (!import.meta.client) return
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = kind === 'package' ? 'formy-evidence.zip' : 'completion-certificate.pdf'
    link.click()
    URL.revokeObjectURL(href)
  })
}
function issueCopyLinks() {
  copyPending.value = true
  evidenceApi.submission.copyLinks(props.formId, props.submissionId)
    .then((result) => { copyResult.value = result.recipient_masked || '' })
    .finally(() => { copyPending.value = false })
}
function cancelEvidence() {
  if (!window.confirm(t('evidence.submission.cancel_confirm'))) return
  cancelPending.value = true
  evidenceApi.submission.cancel(props.formId, props.submissionId)
    .then(loadEvidence)
    .finally(() => { cancelPending.value = false })
}

// A different submission starts empty, so one response's evidence is never
// shown under the next one while it loads.
watch(() => [props.formId, props.submissionId], () => {
  evidence.value = null
  error.value = null
  isLoading.value = true
  copyResult.value = ''
  loadEvidence()
}, { immediate: true })
</script>
