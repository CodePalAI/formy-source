<template>
  <div class="space-y-3" data-testid="employees-send-result">
    <p
      class="flex items-start gap-2 text-sm"
      :class="failed ? 'text-[var(--color-state-danger)]' : 'text-ink-800'"
      role="status"
    >
      <UIcon
        :name="failed ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-check-circle'"
        class="mt-0.5 h-4 w-4 shrink-0"
        :class="failed ? '' : 'text-[var(--color-state-done)]'"
        aria-hidden="true"
      />
      <span>{{ headline }}</span>
    </p>

    <div v-if="result?.url" class="space-y-1.5">
      <label :for="fieldId" class="block text-xs font-medium text-ink-600">{{ t('employees.console.send_link_label') }}</label>
      <div class="flex items-stretch gap-2">
        <input
          :id="fieldId"
          :value="result.url"
          readonly
          dir="ltr"
          class="min-w-0 flex-1 truncate rounded-lg border border-ink-200 bg-ink-50/60 px-3 py-2 font-mono text-xs text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
          @focus="$event.target.select()"
        >
        <UButton
          color="neutral"
          variant="outline"
          :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
          :label="copied ? t('employees.console.copied') : t('employees.console.copy')"
          @click="copyLink"
        />
      </div>
      <p v-if="result.expires_at" class="text-xs text-ink-500">
        {{ t('employees.console.link_expires', { date: formatDate(result.expires_at, locale) }) }}
      </p>
    </div>

    <UButton
      v-if="result?.delivery?.whatsapp_url"
      :href="result.delivery.whatsapp_url"
      target="_blank"
      rel="noopener noreferrer"
      color="primary"
      icon="i-heroicons-chat-bubble-oval-left-ellipsis"
      :label="t('employees.console.open_whatsapp')"
      data-testid="employees-open-whatsapp"
    />
    <span class="sr-only" aria-live="polite">{{ copied ? t('employees.console.copied') : '' }}</span>
  </div>
</template>

<script setup>
/**
 * What happened when a link went out: sent, ready to pass on (WhatsApp or a
 * copied link) or not delivered, with the link itself always in reach so HR
 * is never left without a way to reach the hire.
 */
import { computed, ref, useId } from 'vue'
import { useClipboard } from '@vueuse/core'
import { readableMessage } from '~/lib/server-message'
import { formatDate } from '~/lib/employees/format'

const props = defineProps({
  result: { type: Object, default: null },
  name: { type: String, default: '' },
})

const { t, locale } = useI18n()
const fieldId = `emp-send-link-${useId()}`
const { copy } = useClipboard({ legacy: true })
const copied = ref(false)

const failed = computed(() => props.result?.delivery?.status === 'failed')

const headline = computed(() => {
  const delivery = props.result?.delivery ?? {}
  const channel = props.result?.channel
  if (delivery.status === 'failed') {
    const reason = readableMessage(delivery.reason, { locale: locale.value })
    return reason
      ? t('employees.console.send_failed_reason', { reason })
      : t('employees.console.send_failed')
  }
  if (delivery.status === 'sent') return t(`employees.console.sent_via.${channel === 'email' ? 'email' : 'sms'}`, { name: props.name })
  if (channel === 'whatsapp') return t('employees.console.sent_via.whatsapp', { name: props.name })
  return t('employees.console.sent_via.copy', { name: props.name })
})

function copyLink() {
  if (!props.result?.url) return
  copy(props.result.url).then(() => {
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  })
}
</script>
