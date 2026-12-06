<template>
  <USlideover
    v-model:open="isOpen"
    :side="isRtl ? 'left' : 'right'"
    :modal="isMobile"
    :overlay="isMobile"
    :transition="!reducedMotion"
    :title="message?.subject || t('admin.backoffice.emails.detail_title')"
    :description="message?.to_email || t('admin.backoffice.email_workbench.message_description')"
    :ui="{ content: 'email-inspector w-full sm:max-w-2xl', title: 'pe-10 text-lg leading-snug sm:text-xl', description: 'pe-10 break-words', body: 'space-y-5' }"
    @after:leave="restoreFocus"
  >
    <template #body>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <UButtonGroup>
          <UButton color="neutral" variant="outline" class="min-h-11" :icon="backIcon" :disabled="position <= 0 || confirming" data-testid="email-previous" @click="navigate(-1)">
            {{ t('admin.backoffice.email_workbench.previous') }}
          </UButton>
          <UButton color="neutral" variant="outline" class="min-h-11" :trailing-icon="forwardIcon" :disabled="position < 0 || position >= rows.length - 1 || confirming" data-testid="email-next" @click="navigate(1)">
            {{ t('admin.backoffice.email_workbench.next') }}
          </UButton>
        </UButtonGroup>
        <UButton color="neutral" variant="ghost" class="min-h-11" icon="i-heroicons-arrow-path" :loading="isFetching" data-testid="email-detail-refresh" @click="refetch()">
          {{ t('admin.backoffice.email_workbench.refresh_message') }}
        </UButton>
      </div>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        :title="t('admin.backoffice.email_workbench.message_error')"
        :description="t('admin.backoffice.email_workbench.message_error_help')"
        data-testid="email-detail-error"
      />
      <div v-else-if="isLoading || !message" class="space-y-3" aria-busy="true">
        <USkeleton class="h-8 w-2/3" />
        <USkeleton class="h-32 w-full" />
        <USkeleton class="h-48 w-full" />
      </div>
      <template v-else>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge :color="emailStatusColor(message.status)" :icon="emailStatusIcon(message.status)" variant="subtle">
            {{ statusLabel(message.status) }}
          </UBadge>
          <UBadge color="neutral" variant="outline" :icon="emailCategoryIcon(message.category)">
            {{ categoryLabel(message.category) }}
          </UBadge>
          <span v-if="dataUpdatedAt" class="ms-auto text-xs text-neutral-600 dark:text-neutral-400">
            {{ t('admin.backoffice.email_workbench.read_at') }} <BackofficeTimeAgo :value="new Date(dataUpdatedAt).toISOString()" />
          </span>
        </div>

        <p v-if="message.status === 'sent'" class="text-sm text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.email_workbench.accepted_not_delivered') }}
        </p>
        <dl class="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div v-for="field in fields" :key="field.label" class="min-w-0">
            <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ field.label }}</dt>
            <dd class="mt-1 break-words text-neutral-900 dark:text-neutral-100" :dir="field.ltr ? 'ltr' : undefined">{{ field.value || '—' }}</dd>
          </div>
        </dl>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="message.provider_message_id" size="sm" color="neutral" variant="outline" class="min-h-11" icon="i-heroicons-clipboard-document" data-testid="email-copy-provider" @click="copyValue(message.provider_message_id)">
            {{ t('admin.backoffice.email_workbench.copy_provider_id') }}
          </UButton>
          <UButton size="sm" color="neutral" variant="outline" class="min-h-11" icon="i-heroicons-link" data-testid="email-copy-link" @click="copyLink">
            {{ t('admin.backoffice.email_workbench.copy_message_link') }}
          </UButton>
        </div>
        <UAlert v-if="message.error" color="error" variant="subtle" :title="message.error" />

        <section v-if="relatedLinks.length" class="space-y-2">
          <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{{ t('admin.backoffice.emails.related_title') }}</h3>
          <div class="flex flex-wrap gap-2">
            <UButton v-for="link in relatedLinks" :key="link.to" :to="link.to" :icon="link.icon" size="sm" color="neutral" variant="soft" class="min-h-11">
              {{ link.label }}
            </UButton>
          </div>
        </section>
        <section class="space-y-2" data-testid="email-body">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{{ t('admin.backoffice.emails.body_title') }}</h3>
            <UButtonGroup v-if="hasHtmlBody && hasTextBody" size="xs">
              <UButton :color="bodyView === 'html' ? 'primary' : 'neutral'" :variant="bodyView === 'html' ? 'solid' : 'outline'" @click="bodyView = 'html'">
                {{ t('admin.backoffice.emails.body_tab_html') }}
              </UButton>
              <UButton :color="bodyView === 'text' ? 'primary' : 'neutral'" :variant="bodyView === 'text' ? 'solid' : 'outline'" @click="bodyView = 'text'">
                {{ t('admin.backoffice.emails.body_tab_text') }}
              </UButton>
            </UButtonGroup>
          </div>

          <!--
            Sandboxed with no allowances at all, and the document carries a
            content policy that permits nothing remote. Two separate reasons:
            template HTML is authored content and must not run script next to an
            admin session, and every marketing email carries an open-tracking
            pixel — loading it here would record the recipient as having opened
            a message an operator was merely reading.
          -->
          <iframe
            v-if="bodyView === 'html' && hasHtmlBody"
            :srcdoc="sandboxedBody"
            sandbox=""
            referrerpolicy="no-referrer"
            loading="lazy"
            :title="t('admin.backoffice.emails.body_frame_title')"
            class="h-96 w-full rounded-lg border border-neutral-200 bg-white dark:border-neutral-800"
          />
          <pre
            v-else-if="bodyView === 'text' && hasTextBody"
            class="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-neutral-200 p-3 text-xs text-neutral-800 dark:border-neutral-800 dark:text-neutral-200"
            dir="auto"
          >{{ message.body.text }}</pre>
          <p v-else class="rounded-lg border border-dashed border-neutral-200 p-4 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
            {{ t('admin.backoffice.emails.body_empty') }}
          </p>

          <p v-if="message.body?.truncated" class="text-xs text-neutral-500">{{ t('admin.backoffice.emails.body_truncated') }}</p>
          <p v-if="hasHtmlBody && bodyView === 'html'" class="text-xs text-neutral-500">{{ t('admin.backoffice.emails.body_images_blocked') }}</p>
        </section>

        <section class="space-y-3">
          <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{{ t('admin.backoffice.emails.timeline') }}</h3>
          <ol class="space-y-4" data-testid="email-timeline">
            <li v-for="event in message.events || []" :key="event.id" class="flex items-start gap-3">
              <UIcon :name="emailEventIcon(event.type)" class="mt-0.5 size-4 shrink-0 text-neutral-500" aria-hidden="true" />
              <div class="min-w-0 space-y-1">
                <p class="text-sm text-neutral-900 dark:text-neutral-100">{{ eventLabel(event.type) }}</p>
                <p class="text-xs text-neutral-600 dark:text-neutral-400" dir="ltr">{{ absoluteTime(event.occurred_at) }}</p>
                <p v-if="eventDetail(event)" class="break-words text-xs text-neutral-600 dark:text-neutral-400">{{ eventDetail(event) }}</p>
              </div>
            </li>
            <li v-if="!message.events?.length" class="text-sm text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.emails.timeline_empty') }}</li>
          </ol>
        </section>
      </template>
    </template>
    <template #footer>
      <div class="w-full space-y-2">
        <p v-if="resendHint" class="text-xs text-neutral-600 dark:text-neutral-400">{{ resendHint }}</p>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span v-if="message?.resend" class="text-xs text-neutral-600 dark:text-neutral-400">
            {{ t('admin.backoffice.emails.resend_count', { count: message.resend.count, limit: message.resend.limit }) }}
          </span>
          <UButton class="ms-auto min-h-11" color="primary" icon="i-heroicons-paper-airplane" :disabled="!canResend" data-testid="email-resend" @click="confirming = true">
            {{ t('admin.backoffice.emails.resend') }}
          </UButton>
        </div>
      </div>
    </template>
  </USlideover>

  <UModal
    v-model:open="confirming"
    :title="t('admin.backoffice.email_workbench.resend_title')"
    :description="t('admin.backoffice.email_workbench.resend_help')"
    :dismissible="!resend.isPending.value"
    :ui="{ content: 'email-send-review' }"
  >
    <template #body>
      <p class="break-words text-sm font-semibold" dir="ltr">{{ message?.to_email }}</p>
      <p class="mt-2 text-sm">{{ message?.subject }}</p>
      <p v-if="!canResend && !resend.isPending.value" role="alert" class="mt-3 text-sm text-red-700 dark:text-red-300">{{ t('admin.backoffice.email_workbench.message_error_help') }}</p>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="outline" class="min-h-11" :disabled="resend.isPending.value" @click="confirming = false">{{ t('admin.backoffice.email_workbench.cancel') }}</UButton>
        <UButton color="primary" class="min-h-11" :disabled="!canResend" :loading="resend.isPending.value" data-testid="email-confirm-resend" @click="resendMessage">
          {{ t('admin.backoffice.email_workbench.confirm_resend') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { useClipboard, useMediaQuery, usePreferredReducedMotion } from '@vueuse/core'
import { useBackofficeEmail, useBackofficeEmailResend } from '~/composables/query/useBackoffice.js'
import { emailCategoryIcon, emailEventIcon, emailStatusColor, emailStatusIcon } from '~/lib/backoffice/emails.js'
import { formatAbsolute } from '~/lib/backoffice/time.js'

const props = defineProps({
  modelValue: { type: String, default: '' },
  rows: { type: Array, default: () => [] },
  returnFocus: { type: Function, default: null },
})
const emit = defineEmits(['update:modelValue'])
const { t, locale } = useI18n()
const { isRtl, backIcon, forwardIcon } = useAppDirection()
const isMobile = useMediaQuery('(max-width: 639px)')
const motion = usePreferredReducedMotion()
const reducedMotion = computed(() => motion.value === 'reduce')
const alert = useAlert()
const { copy } = useClipboard({ legacy: true })
const uuid = computed(() => props.modelValue || null)
const isOpen = computed({ get: () => Boolean(uuid.value), set: value => { if (!value) emit('update:modelValue', '') } })
const { data, isLoading, isFetching, error, dataUpdatedAt, refetch } = useBackofficeEmail(uuid, {
  staleTime: 0,
  refetchOnWindowFocus: false,
})
const message = computed(() => data.value?.uuid === uuid.value ? data.value : null)
const confirming = ref(false)
const resend = useBackofficeEmailResend()
const canResend = computed(() => Boolean(message.value?.resend?.can) && !error.value && !isFetching.value && !resend.isPending.value)
const position = computed(() => props.rows.findIndex(row => row.uuid === uuid.value))
watch(uuid, () => { confirming.value = false })

const hasHtmlBody = computed(() => Boolean(message.value?.body?.html))
const hasTextBody = computed(() => Boolean(message.value?.body?.text))
const bodyView = ref('html')
watch(message, () => { bodyView.value = hasHtmlBody.value ? 'html' : 'text' })

/**
 * The stored email wrapped in a document that can reach nothing.
 *
 * `default-src 'none'` with only inline styles allowed is what makes the
 * preview safe to render and, just as importantly, silent: no request leaves
 * the frame, so the recipient's open count is not moved by an operator reading
 * their mail. `img-src data:` keeps embedded logos visible without letting a
 * remote pixel fire.
 */
const sandboxedBody = computed(() => {
  const html = message.value?.body?.html
  if (!html) return ''

  const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:;">'
  return `<!doctype html><html><head><meta charset="utf-8">${policy}</head><body>${html}</body></html>`
})

function navigate(offset) {
  const row = props.rows[position.value + offset]
  if (row) emit('update:modelValue', row.uuid)
}
function restoreFocus() { props.returnFocus?.() }
const statusLabel = status => t(`admin.backoffice.emails.status_${status}`, String(status || '—'))
const categoryLabel = category => t(`admin.backoffice.emails.category_${category}`, String(category || '—'))
const eventLabel = type => t(`admin.backoffice.emails.event_${type}`, String(type || '—'))
const absoluteTime = value => formatAbsolute(value, { locale: locale.value })
const fields = computed(() => [
  { label: t('admin.backoffice.emails.col_recipient'), value: message.value?.to_email, ltr: true },
  { label: t('admin.backoffice.emails.field_template'), value: message.value?.template_key, ltr: true },
  { label: t('admin.backoffice.emails.field_sent_at'), value: absoluteTime(message.value?.sent_at) },
  { label: t('admin.backoffice.emails.field_delivered_at'), value: absoluteTime(message.value?.delivered_at) },
  { label: t('admin.backoffice.emails.field_provider'), value: message.value?.provider, ltr: true },
  { label: t('admin.backoffice.emails.field_provider_id'), value: message.value?.provider_message_id, ltr: true },
])
const relatedLinks = computed(() => {
  const related = message.value?.related
  return [
    { value: related?.broadcast, path: 'broadcasts', icon: 'i-heroicons-megaphone' },
    { value: related?.automation, path: 'automations', icon: 'i-heroicons-bolt' },
    { value: related?.template, path: 'templates', icon: 'i-heroicons-document-text' },
  ].filter(item => item.value?.uuid).map(item => ({
    to: `/admin/emails/${item.path}/${item.value.uuid}`,
    icon: item.icon,
    label: item.value.name || item.value.key,
  }))
})
const resendHint = computed(() => {
  const state = message.value?.resend
  if (!state) return ''
  if (state.can) return state.original_uuid ? t('admin.backoffice.emails.resend_is_copy') : ''
  return t(`admin.backoffice.emails.resend_blocked_${state.reason}`, t('admin.backoffice.emails.resend_blocked_generic'))
})

function eventDetail(event) {
  const meta = event?.metadata
  if (!meta) return ''
  if (meta.bounce_type) return [meta.bounce_type, meta.bounce_subtype].filter(Boolean).join(' · ')
  return meta.feedback_type || meta.link || meta.delay_type || ''
}
function copyValue(value) {
  return copy(value).then(() => alert.success(t('admin.backoffice.email_workbench.copied')))
    .catch(() => alert.error(t('admin.backoffice.email_workbench.copy_failed')))
}
function copyLink() {
  const url = new URL('/admin/emails', window.location.origin)
  url.searchParams.set('message', uuid.value)
  return copyValue(url.href)
}
function resendMessage() {
  if (!canResend.value) return
  return resend.mutateAsync(uuid.value)
    .then(result => {
      confirming.value = false
      alert.success(t('admin.backoffice.emails.resend_queued'))
      if (result?.uuid) emit('update:modelValue', result.uuid)
    })
    .catch(error => alert.error(error?.data?.message || t('admin.backoffice.emails.resend_failed')))
}
</script>
