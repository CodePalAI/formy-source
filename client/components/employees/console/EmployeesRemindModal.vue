<template>
  <UModal
    v-model:open="isOpen"
    :title="t('employees.console.remind_title')"
    :description="description"
    :content="{ dir: direction }"
    :ui="{ content: 'sm:max-w-xl' }"
  >
    <template #body>
      <div class="space-y-5" data-testid="employees-remind-modal">
        <template v-if="phase === 'choose'">
          <div v-if="loadingTargets" class="space-y-2" aria-busy="true">
            <USkeleton class="h-5 w-48 rounded-md" />
            <USkeleton class="h-20 w-full rounded-xl" />
          </div>

          <p v-else-if="!targets.length" class="rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-600">
            {{ t('employees.console.remind_none') }}
          </p>

          <template v-else>
            <details class="group rounded-xl border border-ink-200/80 bg-white">
              <summary class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 rounded-xl">
                <UIcon name="i-heroicons-users" class="h-4 w-4 text-ink-500" aria-hidden="true" />
                <span class="tabular-nums">{{ t('employees.console.remind_count', { count: targets.length }, targets.length) }}</span>
                <UIcon name="i-heroicons-chevron-down" class="ms-auto h-4 w-4 text-ink-400 t-fast group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ul class="max-h-48 overflow-y-auto border-t border-ink-100 px-4 py-2 text-sm text-ink-700">
                <li v-for="row in targets" :key="row.id" class="py-1">{{ row.full_name }}</li>
              </ul>
            </details>

            <EmployeesChannelPicker
              v-model="channel"
              :channels="['sms', 'whatsapp', 'email']"
              :messaging="settings.data.value?.messaging ?? {}"
              :legend="t('employees.console.remind_channel')"
              compact
            />
            <p class="text-xs leading-5 text-ink-500">{{ t('employees.console.remind_note') }}</p>
          </template>
        </template>

        <div v-else-if="phase === 'sending'" class="space-y-2" aria-busy="true">
          <USkeleton class="h-5 w-40 rounded-md" />
          <USkeleton class="h-16 w-full rounded-xl" />
        </div>

        <div v-else class="space-y-4" aria-live="polite">
          <p class="flex items-center gap-2 text-sm font-medium text-ink-900">
            <UIcon name="i-heroicons-check-circle" class="h-5 w-5 text-[var(--color-state-done)]" aria-hidden="true" />
            <span class="tabular-nums">{{ t('employees.console.remind_sent', { count: result.sent }, result.sent) }}</span>
          </p>

          <div v-if="whatsappLinks.length" class="space-y-2">
            <p class="text-sm text-ink-700">{{ t('employees.console.remind_whatsapp_intro') }}</p>
            <ul class="divide-y divide-ink-100 rounded-xl border border-ink-200/80">
              <li v-for="link in whatsappLinks" :key="link.id" class="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span class="min-w-0 flex-1 truncate text-ink-800">{{ link.name }}</span>
                <UButton
                  :href="link.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  size="xs"
                  :color="opened.includes(link.id) ? 'neutral' : 'primary'"
                  :variant="opened.includes(link.id) ? 'soft' : 'solid'"
                  :icon="opened.includes(link.id) ? 'i-heroicons-check' : 'i-heroicons-arrow-top-right-on-square'"
                  :label="t('employees.console.open_whatsapp')"
                  @click="opened.push(link.id)"
                />
              </li>
            </ul>
          </div>

          <div v-if="result.skipped?.length" class="space-y-1.5">
            <p class="text-sm font-medium text-ink-800 tabular-nums">{{ t('employees.console.remind_skipped', { count: result.skipped.length }, result.skipped.length) }}</p>
            <ul class="space-y-1 text-sm text-ink-600">
              <li v-for="entry in result.skipped" :key="entry.id">
                {{ nameOf(entry.id) }} · {{ skipReason(entry.reason) }}
              </li>
            </ul>
          </div>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          :label="phase === 'done' ? t('common.close') : t('common.cancel')"
          @click="isOpen = false"
        />
        <UButton
          v-if="phase !== 'done'"
          color="primary"
          icon="i-heroicons-paper-airplane"
          :disabled="!targets.length || !channel"
          :loading="phase === 'sending'"
          :label="t('employees.console.remind_submit', { count: targets.length }, targets.length)"
          data-testid="employees-remind-submit"
          @click="send"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Reminders to many hires at once: the chosen rows of the register, or (from
 * the header) everyone the register flags as needing a nudge. HR picks the
 * channel; the result says how many went out, which were skipped and why
 * (a reminder sent in the last 12 hours, no phone…), and lists the WhatsApp
 * messages to open one by one.
 */
import { computed, ref, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableMessage, readableServerMessage } from '~/lib/server-message'
import EmployeesChannelPicker from '~/components/employees/console/EmployeesChannelPicker.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache, useEmployeesSettings } from '~/composables/employees/useEmployeesQueries'

const NUDGE_REASONS = ['stalled', 'not_opened', 'pension_due', 'pension_overdue', 'rejected_unfixed', 'link_expired']

const props = defineProps({
  open: { type: Boolean, default: false },
  /** Rows to remind; null to find everyone who needs a nudge. */
  rows: { type: Array, default: null },
})

const emit = defineEmits(['update:open', 'done'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const alert = useAlert()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const settings = useEmployeesSettings({ enabled: computed(() => props.open) })

const isOpen = computed({
  get: () => props.open,
  set: (value) => emit('update:open', value),
})

const phase = ref('choose')
const channel = ref('sms')
const found = ref([])
const loadingTargets = ref(false)
const result = ref({ sent: 0, skipped: [], whatsapp_urls: [] })
const opened = ref([])

const targets = computed(() => props.rows ?? found.value)
const description = computed(() => (props.rows
  ? t('employees.console.remind_desc_selected')
  : t('employees.console.remind_desc_attention')))

function loadTargets() {
  loadingTargets.value = true
  found.value = []
  employeesApi.cases.list(workspaceId.value, { status: 'active', attention: 1, per_page: 100 })
    .then((response) => {
      found.value = (response?.data ?? []).filter((row) => (row.attention ?? []).some((entry) => NUDGE_REASONS.includes(entry.reason)))
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.console.remind_load_error'))
    })
    .finally(() => {
      loadingTargets.value = false
    })
}

watch(() => props.open, (open) => {
  if (!open) return
  phase.value = 'choose'
  opened.value = []
  result.value = { sent: 0, skipped: [], whatsapp_urls: [] }
  if (settings.data.value?.messaging?.sms === false && channel.value === 'sms') channel.value = 'whatsapp'
  if (!props.rows) loadTargets()
}, { immediate: true })

watch(() => settings.data.value?.messaging?.sms, (sms) => {
  if (sms === false && channel.value === 'sms') channel.value = 'whatsapp'
})

const nameOf = (id) => targets.value.find((row) => row.id === id)?.full_name ?? `#${id}`

function skipReason(reason) {
  const known = [
    'throttled', 'recently_reminded', 'no_contact', 'no_phone', 'no_email', 'completed', 'archived',
    'phone_not_mobile', 'sms_unavailable', 'sms_failed', 'email_failed', 'sample',
  ]
  if (known.includes(reason)) return t(`employees.console.skip_reason.${reason}`)
  return readableMessage(reason, { locale: locale.value }) ?? t('employees.console.skip_reason.other')
}

const whatsappLinks = computed(() => (result.value.whatsapp_urls ?? []).map((entry) => ({
  id: entry.id,
  url: entry.url,
  name: nameOf(entry.id),
})))

function send() {
  if (!targets.value.length || !channel.value) return
  phase.value = 'sending'
  employeesApi.cases.remindMany(workspaceId.value, {
    case_ids: targets.value.slice(0, 200).map((row) => row.id),
    channel: channel.value,
  })
    .then((response) => {
      result.value = {
        sent: Number(response?.sent ?? 0),
        skipped: response?.skipped ?? [],
        whatsapp_urls: response?.whatsapp_urls ?? [],
      }
      phase.value = 'done'
      emit('done', result.value)
      cache.casesChanged()
    })
    .catch((error) => {
      phase.value = 'choose'
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.console.remind_error'))
    })
}
</script>
