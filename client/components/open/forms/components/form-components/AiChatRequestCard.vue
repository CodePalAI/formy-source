<!--
  A connection or a change to whether the form is open, waiting for the owner.

  Both reach past the questions: a connection sends every future response
  somewhere outside Formy, and publishing, closing or a password decide who
  can reach the form at all. So the card says exactly what would change — the
  address, the date, the password as the owner typed it — and only their yes
  carries it out. The modal does that and tells the card how it went.
-->
<template>
  <div
    class="mt-2.5 rounded-xl border p-3"
    :class="open ? 'border-amber-300 bg-amber-50' : 'border-ink-200 bg-white'"
    :data-testid="`ai-chat-request-${request.action}`"
  >
    <p class="flex items-start gap-1.5 text-xs font-semibold leading-5" :class="open ? 'text-amber-900' : 'text-ink-700'">
      <UIcon :name="titleIcon" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span data-testid="ai-chat-request-title">{{ title }}</span>
    </p>

    <template v-if="isConnection">
      <p class="mt-1 text-xs leading-5 text-ink-700">{{ t('editor.ai_chat.requests.connection_body') }}</p>
      <code
        v-if="request.url"
        dir="ltr"
        class="mt-1.5 block max-h-16 overflow-y-auto rounded-lg bg-ink-50 px-2.5 py-1.5 text-start font-mono text-[0.75rem] leading-5 text-ink-800 [overflow-wrap:anywhere]"
        data-testid="ai-chat-request-url"
      >{{ request.url }}</code>
      <p v-else class="mt-1 text-xs leading-5 text-ink-600" dir="ltr">{{ request.host }}</p>
    </template>

    <ul
      v-else-if="isNumbering"
      class="mt-1.5 space-y-0.5 text-xs leading-5 text-ink-800"
      data-testid="ai-chat-request-numbering"
    >
      <li v-for="field in numberingRows" :key="field.id" class="flex items-start gap-1.5">
        <UIcon name="i-heroicons-hashtag" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
        <span class="min-w-0 flex-1">
          {{ field.name || t('editor.ai_chat.requests.auto_number.field') }} · {{ t('editor.ai_chat.requests.auto_number.next_value') }}
          <bdi dir="ltr" class="font-semibold tabular-nums text-ink-900">{{ field.value }}</bdi>
        </span>
      </li>
      <li v-if="numberingRows.length === 0 && nextValue" class="flex items-start gap-1.5">
        <UIcon name="i-heroicons-hashtag" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
        <span>{{ t('editor.ai_chat.requests.auto_number.next_number') }} <bdi dir="ltr" class="font-semibold tabular-nums text-ink-900">{{ nextValue }}</bdi></span>
      </li>
    </ul>

    <ul
      v-else
      class="mt-1.5 space-y-0.5 text-xs leading-5 text-ink-800"
      data-testid="ai-chat-request-changes"
    >
      <li
        v-for="row in lifecycleRows"
        :key="row.key"
        class="flex items-start gap-1.5"
        :data-testid="`ai-chat-request-change-${row.key}`"
      >
        <UIcon :name="row.icon" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
        <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {{ row.text }}
          <code v-if="row.value" dir="ltr" class="rounded bg-ink-50 px-1 font-mono text-[0.75rem]">{{ row.value }}</code>
        </span>
      </li>
    </ul>

    <p v-if="open && note" class="mt-2 text-xs leading-5 text-ink-600">{{ note }}</p>

    <p
      v-if="open && conflictValue && !request.error"
      class="mt-2 text-xs leading-5 text-amber-800"
      data-testid="ai-chat-request-conflict"
    >
      <i18n-t keypath="editor.ai_chat.requests.auto_number.taken" tag="span">
        <template #value>
          <bdi dir="ltr" class="font-semibold tabular-nums">{{ conflictValue }}</bdi>
        </template>
      </i18n-t>
    </p>

    <div v-if="open" class="mt-3 flex flex-wrap items-center gap-2">
      <UButton
        color="primary"
        size="xs"
        :loading="request.status === 'saving'"
        :disabled="disabled || request.status === 'saving' || nextFree !== null"
        :label="confirmLabel"
        class="min-h-11 sm:min-h-0"
        data-testid="ai-chat-request-confirm"
        @click="emit('confirm')"
      />
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        :disabled="disabled || request.status === 'saving'"
        :label="t('editor.ai_chat.confirm.decline')"
        class="min-h-11 sm:min-h-0"
        data-testid="ai-chat-request-decline"
        @click="emit('decline')"
      />
    </div>

    <p
      v-if="request.error"
      class="mt-2 text-xs leading-5 text-amber-800"
      role="alert"
      data-testid="ai-chat-request-error"
    >{{ request.error }}</p>

    <button
      v-if="open && nextFree !== null"
      type="button"
      class="mt-2 inline-flex min-h-11 items-center text-xs font-medium leading-5 text-brand-700 underline-offset-2 hover:underline sm:min-h-0"
      data-testid="ai-chat-request-next-free"
      :disabled="disabled || request.status === 'saving'"
      @click="emit('confirm-next-free', nextFree)"
    >
      <i18n-t keypath="editor.ai_chat.requests.auto_number.continue_from" tag="span">
        <template #next>
          <bdi dir="ltr" class="tabular-nums">{{ nextFreeLabel }}</bdi>
        </template>
      </i18n-t>
    </button>

    <p
      v-if="!open"
      class="mt-2 flex items-start gap-1.5 text-xs font-medium leading-5 text-ink-600"
      role="status"
      data-testid="ai-chat-request-status"
    >
      <UIcon :name="statusIcon" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{{ statusText }}</span>
    </p>
  </div>
</template>

<script setup>
import { CONNECT_ACTION, NUMBERING_ACTION, serviceName } from '~/lib/forms/ai-chat-requests'

const props = defineProps({
  request: { type: Object, required: true },
  // Another turn is running; deciding now would race it.
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['confirm', 'decline', 'confirm-next-free'])

const { t } = useI18n()

const open = computed(() => ['pending', 'saving'].includes(props.request.status))
const isConnection = computed(() => props.request.action === CONNECT_ACTION)
const isNumbering = computed(() => props.request.action === NUMBERING_ACTION)
const changes = computed(() => props.request.changes || {})
const publishes = computed(() => changes.value.visibility === 'public')

const title = computed(() => (isConnection.value
  ? t('editor.ai_chat.requests.connection_title', { service: serviceName(props.request.service, t) })
  : isNumbering.value ? t('editor.ai_chat.requests.auto_number.title')
  : t('editor.ai_chat.requests.lifecycle_title')))
const titleIcon = computed(() => {
  if (isConnection.value) return 'i-heroicons-link'
  if (isNumbering.value) return 'i-heroicons-hashtag'
  return 'i-heroicons-globe-alt'
})

const numberingRows = computed(() => {
  const values = Object.fromEntries((props.request.preview?.fields || []).map(field => [field.id, field.value]))
  return (props.request.fields || []).map(field => ({
    id: field.id,
    name: field.name,
    value: values[field.id] || field.next_value,
  })).filter(field => field.value)
})
// A number a response already holds: the check ran when the request was
// made, or the server refused it on confirm.
const conflictValue = computed(() => (isNumbering.value && !props.request.nextFree
  ? props.request.preview?.conflict?.value ?? null
  : null))
const nextFree = computed(() => {
  if (!isNumbering.value) return null
  if (Number.isInteger(props.request.nextFree)) return props.request.nextFree
  return conflictValue.value && Number.isInteger(props.request.preview?.next_free) ? props.request.preview.next_free : null
})
const nextFreeLabel = computed(() => props.request.preview?.next_free_values?.[0]?.value ?? String(nextFree.value ?? ''))
const nextValue = computed(() => {
  const value = props.request.preview?.fields?.[0]?.value || props.request.fields?.[0]?.next_value
  return value || (props.request.next ? String(props.request.next) : '')
})

const lifecycleRows = computed(() => {
  const rows = []
  const value = changes.value
  if (value.visibility) {
    rows.push({ key: 'visibility', icon: 'i-heroicons-globe-alt', text: t(`editor.ai_chat.requests.visibility.${value.visibility}`) })
  }
  if (Object.hasOwn(value, 'closes_at')) {
    rows.push(value.closes_at === null
      ? { key: 'closes_at', icon: 'i-heroicons-calendar-days', text: t('editor.ai_chat.requests.closes_at_removed') }
      : { key: 'closes_at', icon: 'i-heroicons-calendar-days', text: t('editor.ai_chat.requests.closes_at', { date: props.request.closesAtLocal || value.closes_at }) })
  }
  if (Object.hasOwn(value, 'closed_text')) {
    rows.push({ key: 'closed_text', icon: 'i-heroicons-chat-bubble-bottom-center-text', text: t('editor.ai_chat.requests.closed_text') })
  }
  if (Object.hasOwn(value, 'password')) {
    rows.push(value.password === null
      ? { key: 'password', icon: 'i-heroicons-lock-open', text: t('editor.ai_chat.requests.password_removed') }
      : {
          key: 'password',
          icon: 'i-heroicons-lock-closed',
          text: t('editor.ai_chat.requests.password_set'),
          // A restored card keeps only that a password was set, never which.
          value: typeof value.password === 'string' ? value.password : null,
        })
  }
  return rows
})

const note = computed(() => {
  if (isConnection.value) return t('editor.ai_chat.requests.connection_note')
  if (isNumbering.value) return props.request.saved
    ? t('editor.ai_chat.requests.auto_number.note_saved')
    : t('editor.ai_chat.requests.auto_number.note_unsaved')
  return publishes.value ? t('editor.ai_chat.requests.publish_note') : t('editor.ai_chat.requests.lifecycle_note')
})

const confirmLabel = computed(() => {
  if (isConnection.value) return t('editor.ai_chat.requests.confirm_connection')
  if (isNumbering.value) return t('editor.ai_chat.requests.auto_number.confirm')
  return publishes.value ? t('editor.ai_chat.requests.confirm_publish') : t('editor.ai_chat.requests.confirm_lifecycle')
})

const statusIcon = computed(() => ({
  applied: 'i-heroicons-check-circle',
  declined: 'i-heroicons-x-circle',
  failed: 'i-heroicons-exclamation-triangle',
}[props.request.status] || 'i-heroicons-clock'))

const statusText = computed(() => {
  switch (props.request.status) {
    case 'applied':
      if (isConnection.value) return t('editor.ai_chat.requests.applied_connection')
      if (isNumbering.value) return props.request.saved
        ? t('editor.ai_chat.requests.auto_number.applied_saved')
        : t('editor.ai_chat.requests.auto_number.applied_unsaved')
      return t(publishes.value ? 'editor.ai_chat.requests.applied_publish' : 'editor.ai_chat.requests.applied_lifecycle')
    case 'declined': return t('editor.ai_chat.confirm.declined')
    case 'failed': return t('editor.ai_chat.requests.failed')
    default: return t(props.request.restored ? 'editor.ai_chat.confirm.expired_restored' : 'editor.ai_chat.requests.expired')
  }
})
</script>
