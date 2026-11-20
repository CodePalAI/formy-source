<template>
  <div class="min-w-0 py-5">
    <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <UBadge
        variant="subtle"
        :color="statusColor(event.status)"
        :label="statusLabel(event.status)"
      />
      <span class="text-xs tabular-nums text-neutral-600 dark:text-neutral-400">
        <time v-if="timestamp" :datetime="timestamp" :title="timestamp" dir="ltr">{{ formatHeDateTimeSlash(timestamp) }}</time>
        <span v-else>{{ t('integrations.events.time_unavailable') }}</span>
      </span>
    </div>
    <p class="max-w-prose break-words text-sm font-medium leading-relaxed text-neutral-900 dark:text-neutral-100">
      {{ message.summary }}
    </p>
    <p v-if="message.action" class="mt-1 max-w-prose text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
      {{ message.action }}
    </p>

    <ul v-if="Array.isArray(event.data?.recipients)" class="mt-3 space-y-2 text-sm">
      <li
        v-for="recipient in event.data.recipients"
        :key="recipient.recipient_hash"
        class="flex flex-wrap items-center gap-2 text-neutral-600 dark:text-neutral-400"
      >
        <bdi class="break-all">{{ recipient.recipient }}</bdi>
        <UBadge variant="subtle" :color="statusColor(recipient.status)" :label="statusLabel(recipient.status)" />
        <span>{{ integrationEventMessage({ status: recipient.status, data: recipient }, t).summary }}</span>
      </li>
    </ul>

    <UCollapsible v-if="hasDetails" v-model:open="detailsOpen" class="mt-2">
      <UButton
        color="neutral"
        variant="link"
        class="min-h-11 px-0"
        :label="t(detailsOpen ? 'integrations.events.hide_details' : 'integrations.events.show_details')"
        :trailing-icon="detailsOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
      />
      <template #content>
        <div class="min-w-0 rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-900">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('integrations.events.details_help') }}</p>
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              class="min-h-11"
              :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
              :label="t(copied ? 'integrations.events.copied' : 'integrations.events.copy_details')"
              :loading="copying"
              @click="copyDetails"
            />
          </div>
          <p v-if="copyFailed" role="alert" class="mb-2 text-sm text-red-700 dark:text-red-300">
            {{ t('integrations.events.copy_failed') }}
          </p>
          <pre
            dir="ltr"
            tabindex="0"
            :aria-label="t('integrations.events.show_details')"
            class="max-h-64 overflow-auto whitespace-pre-wrap break-all text-start font-mono text-xs leading-relaxed text-neutral-700 focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-neutral-300"
          >{{ diagnostic }}</pre>
        </div>
      </template>
    </UCollapsible>
  </div>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'
import { integrationEventMessage, integrationEventStatus, integrationEventTimestamp } from '~/lib/integrations/event-presentation.js'
import { formatHeDateTimeSlash } from '~/lib/formatDate.js'

const props = defineProps({
  event: { type: Object, required: true },
})

const { t } = useI18n()
const { copy, copied, isSupported } = useClipboard()
const detailsOpen = ref(false)
const copying = ref(false)
const copyFailed = ref(false)
const timestamp = computed(() => integrationEventTimestamp(props.event))
const message = computed(() => integrationEventMessage(props.event, t))
const hasDetails = computed(() => props.event.data != null && Object.keys(Object(props.event.data)).length > 0)
const diagnostic = computed(() => JSON.stringify({
  id: props.event.id,
  date: props.event.date,
  created_at: props.event.created_at,
  status: props.event.status,
  data: props.event.data,
}, null, 2))

function statusLabel(status) {
  return t(`integrations.events.status_${integrationEventStatus(status)}`)
}

function statusColor(status) {
  return { success: 'success', error: 'error', skipped: 'warning', accepted: 'neutral', unknown: 'warning' }[integrationEventStatus(status)]
}

function copyDetails() {
  copyFailed.value = false
  if (!isSupported.value) {
    copyFailed.value = true
    return
  }
  copying.value = true
  copy(diagnostic.value)
    .catch(() => { copyFailed.value = true })
    .finally(() => { copying.value = false })
}
</script>
