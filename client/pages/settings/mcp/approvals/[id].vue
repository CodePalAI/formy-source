<template>
  <div :dir="direction" class="auth-shell min-h-screen px-4 py-8 sm:py-12 ph-no-capture sentry-block" data-journey-private>
    <div class="mx-auto max-w-3xl">
      <header class="mb-6">
        <p class="text-sm font-medium text-brand-700">{{ t('mcp.approval.first_party') }}</p>
        <h1 ref="heading" tabindex="-1" class="mt-2 text-2xl font-semibold tracking-tight text-ink-950 focus:outline-none">{{ t('mcp.approval.title') }}</h1>
        <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.intro') }}</p>
      </header>
      <div
        v-if="flow.error.value"
        ref="errorNotice"
        role="alert"
        tabindex="-1"
        class="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 focus:outline-none"
      >
        <p class="font-semibold">{{ t('mcp.approval.error_title') }}</p>
        <p class="mt-1 leading-relaxed">{{ t(errorKey) }}</p>
      </div>
      <McpOperationReceipt v-if="flow.receipt.value" :receipt="flow.receipt.value" />
      <div v-else-if="!flow.ready.value" class="auth-card p-6" role="status">{{ t('mcp.loading') }}</div>
      <section v-else-if="!flow.approval.value && !flow.error.value" class="auth-card p-5 sm:p-7">
        <h2 class="text-base font-semibold text-ink-950">{{ t('mcp.confirm_account') }}</h2>
        <p class="mt-3 text-sm text-ink-700">
          {{ t('mcp.acting_as') }} <bdi class="break-words font-medium">{{ flow.session.actor.user.value?.name }}</bdi>
          <span class="text-ink-500">(#{{ flow.session.actor.user.value?.id }})</span>
        </p>
        <p class="mt-3 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.confirm_account_help') }}</p>
        <UButton
          class="mt-5 min-h-11"
          :loading="flow.pending.value === 'bind'"
          :disabled="!!flow.pending.value || !flow.session.available.value"
          :label="t('mcp.approval.review')"
          @click="review"
        />
      </section>
      <div v-else-if="flow.approval.value" class="auth-card space-y-6 p-5 sm:p-7">
        <McpClientIdentity :client="flow.approval.value.client" :actor="flow.approval.value.actor" />
        <div class="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-950">
          <p :role="flow.pending.value ? 'status' : undefined" class="font-semibold">{{ t(flow.pending.value ? 'mcp.approval.submitting' : 'mcp.approval.not_executed') }}</p>
          <p class="mt-1">{{ t('mcp.approval.not_connection_consent') }}</p>
        </div>
        <section aria-labelledby="mcp-preview-title">
          <h2 id="mcp-preview-title" ref="previewHeading" tabindex="-1" class="mb-4 text-lg font-semibold text-ink-950 focus:outline-none">{{ t('mcp.approval.preview_title') }}</h2>
          <McpApprovalPreview :preview="flow.approval.value.preview" />
        </section>
        <div class="space-y-2 border-t border-ink-100 pt-4 text-xs leading-relaxed text-ink-500">
          <p>{{ t('mcp.approval.operation_id') }} <bdi dir="ltr" class="break-all font-mono">{{ flow.approval.value.operation_id }}</bdi></p>
          <p>{{ t('mcp.approval.operation_type') }} <bdi dir="ltr" class="break-all font-mono">{{ flow.approval.value.operation_type }}</bdi> · {{ t('mcp.approval.version', { version: flow.approval.value.operation_version }) }}</p>
          <details>
            <summary class="min-h-11 cursor-pointer">{{ t('mcp.approval.proposal_hash') }}</summary>
            <bdi dir="ltr" class="block break-all font-mono">{{ flow.approval.value.proposal_hash }}</bdi>
          </details>
          <p>
            {{ t('mcp.approval.decision_deadline') }}
            <time :datetime="flow.decisionDeadline.value"><bdi>{{ formatTime(flow.decisionDeadline.value) }}</bdi></time>
          </p>
        </div>
        <McpApprovalVerification
          :verification="flow.approval.value.verification"
          :pending="flow.pending.value"
          :locked="flow.attemptsExhausted.value"
          @decision="flow.decide"
        />
      </div>
      <div class="mt-5 flex flex-wrap gap-5 text-sm">
        <a href="/settings/mcp" class="inline-flex min-h-11 items-center font-medium text-brand-700 underline underline-offset-4">{{ t('mcp.manage_connections') }}</a>
        <a href="/home" class="inline-flex min-h-11 items-center text-ink-600 underline underline-offset-4">{{ t('mcp.back_home') }}</a>
      </div>
      <p class="mt-2 text-xs leading-relaxed text-ink-500">{{ t('mcp.approval.restart_help') }}</p>
    </div>
  </div>
</template>

<script setup>
import { useMcpApproval } from '~/composables/mcp/useMcpApproval'
import { sanitizeMcpError } from '~/lib/mcp/errors.js'

definePageMeta({ layout: 'empty', middleware: ['auth'], pageTransition: false, layoutTransition: false })
const { t, te, locale } = useI18n()
const { direction } = useAppDirection()
const route = useRoute()
const approvalId = computed(() => typeof route.params.id === 'string' ? route.params.id : null)
const flow = useMcpApproval(approvalId)
const heading = ref(null)
const previewHeading = ref(null)
const errorNotice = ref(null)
const errorKey = computed(() => {
  const key = `mcp.approval.errors.${sanitizeMcpError(flow.error.value).code}`
  return te(key) ? key : 'mcp.approval.errors.server_error'
})

function formatTime(value) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function review() {
  return flow.bind().then(() => nextTick(() => previewHeading.value?.focus()))
}

watch(() => flow.error.value?.code, code => {
  if (code) nextTick(() => errorNotice.value?.focus())
})
onMounted(() => heading.value?.focus())
useSeoMeta({ title: () => t('mcp.approval.title'), robots: 'noindex, nofollow, noarchive' })
</script>

<style scoped>
@media (prefers-reduced-motion: reduce) {
  :deep(.animate-spin) {
    animation: none;
  }
}
</style>
