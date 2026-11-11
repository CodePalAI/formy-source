<template>
  <section class="rounded-2xl border border-neutral-200 bg-white/95 p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950/80" data-testid="evidence-copy-panel">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500">{{ t('evidence.copy.kicker') }}</p>
        <h2 class="mt-1 text-lg font-semibold text-neutral-950 dark:text-neutral-50">{{ t('evidence.copy.title') }}</h2>
        <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{{ statusText }}</p>
      </div>
      <UBadge :color="copy?.status === 'completed' ? 'primary' : 'neutral'" variant="subtle">
        {{ profileLabel }}
      </UBadge>
    </div>

    <UAlert
      v-if="errorMessage"
      class="mt-4"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="errorMessage"
      data-testid="evidence-copy-error"
    />

    <div v-if="isLoading && !copy" class="mt-4 space-y-2" aria-hidden="true">
      <USkeleton class="h-4 w-2/3" />
      <USkeleton class="h-10 w-full" />
    </div>

    <dl v-if="copy" class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
      <div class="min-w-0">
        <dt class="text-neutral-500">{{ t('evidence.copy.form') }}</dt>
        <dd class="font-medium text-neutral-900 [overflow-wrap:anywhere] dark:text-neutral-100">{{ copy.form_title || '—' }}</dd>
      </div>
      <div class="min-w-0">
        <dt class="text-neutral-500">{{ t('evidence.copy.expires_at') }}</dt>
        <dd class="tabular-nums text-neutral-900 dark:text-neutral-100">
          <span dir="ltr">{{ expiresAtLabel || '—' }}</span>
        </dd>
      </div>
    </dl>

    <div v-if="copy" class="mt-4 flex flex-wrap gap-2">
      <UButton
        :disabled="!copy.files?.package"
        color="neutral"
        variant="outline"
        icon="i-heroicons-archive-box-arrow-down"
        :label="t('evidence.copy.download_package')"
        @click="download('package')"
      />
      <UButton
        :disabled="!copy.files?.certificate"
        color="neutral"
        variant="outline"
        icon="i-heroicons-document-arrow-down"
        :label="t('evidence.copy.download_certificate')"
        @click="download('certificate')"
      />
      <UButton
        v-if="copy.email_copy?.available"
        color="primary"
        variant="soft"
        icon="i-heroicons-envelope"
        :loading="emailPending"
        :label="t('evidence.copy.email_button')"
        @click="sendEmailCopy"
      />
    </div>

    <!-- A separate live line, so the full address wraps instead of being cut off inside the button. -->
    <div v-if="copy?.email_copy?.available" role="status" aria-live="polite" class="mt-2 text-sm text-neutral-600 [overflow-wrap:anywhere] dark:text-neutral-300">
      <i18n-t v-if="copy.email_copy.sent_at && copy.email_copy.recipient_masked" keypath="evidence.copy.email_sent_to" tag="p">
        <template #recipient>
          <bdi dir="ltr">{{ copy.email_copy.recipient_masked }}</bdi>
        </template>
      </i18n-t>
    </div>
  </section>
</template>

<script setup>
import { evidenceApi } from '~/api/evidence'
import { createEvidenceCopyPoller } from '~/lib/signing/evidence-copy-polling.js'
import { evidenceStatusKey } from '~/lib/signing/evidence.js'
import { formatHeDateTimeSlash } from '~/lib/formatDate.js'
import { readableServerMessage } from '~/lib/server-message.js'

const props = defineProps({
  token: { type: String, required: true },
  initialCopy: { type: Object, default: null },
})

const { t, locale } = useI18n()
const copy = ref(props.initialCopy)
const isLoading = ref(!props.initialCopy)
const errorMessage = ref('')
const emailPending = ref(false)
let poller = null

const profileLabel = computed(() => copy.value?.profile === 'protected' ? t('evidence.labels.protected') : t('evidence.labels.standard'))
const statusText = computed(() => t(`evidence.status.${evidenceStatusKey(copy.value?.status)}`))
const expiresAtLabel = computed(() => formatHeDateTimeSlash(copy.value?.expires_at))

function loadCopy() {
  isLoading.value = true
  return evidenceApi.copies.get(props.token)
    .then((data) => {
      copy.value = data
      errorMessage.value = ''
      return data
    })
    .catch((error) => {
      errorMessage.value = readableServerMessage(error, { locale: locale.value }) ?? t('evidence.copy.load_failed')
      throw error
    })
    .finally(() => { isLoading.value = false })
}

function startPolling() {
  poller?.stop()
  poller = createEvidenceCopyPoller({
    fetchCopy: loadCopy,
    onUpdate: (data) => { copy.value = data },
    onError: (error) => {
      const status = error?.response?.status || error?.status
      if ([404, 423].includes(status)) errorMessage.value = t('evidence.copy.expired')
    },
  })
  poller.start()
}

function download(kind) {
  const request = kind === 'package'
    ? evidenceApi.copies.package(props.token)
    : evidenceApi.copies.certificate(props.token)
  request.then((blob) => {
    if (!import.meta.client) return
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = kind === 'package' ? 'formy-evidence.zip' : 'completion-certificate.pdf'
    link.click()
    URL.revokeObjectURL(href)
  }).catch(() => { errorMessage.value = t('evidence.copy.load_failed') })
}

function sendEmailCopy() {
  emailPending.value = true
  evidenceApi.copies.email(props.token)
    .then((result) => {
      copy.value = {
        ...copy.value,
        email_copy: {
          ...copy.value?.email_copy,
          sent_at: new Date().toISOString(),
          recipient_masked: result.recipient_masked || copy.value?.email_copy?.recipient_masked,
        },
      }
    })
    .catch((error) => { errorMessage.value = readableServerMessage(error, { locale: locale.value }) ?? t('evidence.copy.email_failed') })
    .finally(() => { emailPending.value = false })
}

onMounted(startPolling)
onBeforeUnmount(() => poller?.stop())
</script>
