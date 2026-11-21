<template>
  <header class="space-y-4" data-testid="employees-file-header">
    <div class="flex flex-wrap items-start gap-x-6 gap-y-4">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 class="emp-file-title text-2xl font-semibold text-ink-900 sm:text-3xl">{{ caseRow.full_name }}</h1>
          <EmployeesStatusBadge :status="caseRow.status" />
          <span
            v-if="caseRow.is_sample"
            class="rounded-md bg-ink-50 px-1.5 py-px text-xs font-medium text-ink-600 ring-1 ring-inset ring-ink-200"
          >{{ t('employees.sample_badge') }}</span>
        </div>
        <dl class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-600">
          <div v-if="caseRow.id_number" class="flex items-center gap-1.5">
            <dt class="text-ink-500">{{ t('employees.file.id_label') }}</dt>
            <dd><bdi dir="ltr" class="tabular-nums text-ink-800">{{ caseRow.id_number }}</bdi></dd>
          </div>
          <div v-if="caseRow.contract_type?.name" class="flex items-center gap-1.5">
            <dt class="sr-only">{{ t('employees.new.contract_legend') }}</dt>
            <dd class="text-ink-800">{{ caseRow.contract_type.name }}</dd>
          </div>
          <div v-if="caseRow.role && caseRow.role.trim() !== (caseRow.contract_type?.name ?? '').trim()" class="flex items-center gap-1.5">
            <dt class="sr-only">{{ t('employees.new.role') }}</dt>
            <dd>{{ caseRow.role }}</dd>
          </div>
          <div v-if="caseRow.hourly_rate != null" class="flex items-center gap-1.5">
            <dt class="sr-only">{{ t('employees.new.hourly_rate') }}</dt>
            <dd class="tabular-nums">{{ t('employees.new.per_hour', { amount: formatMoney(caseRow.hourly_rate, locale) }) }}</dd>
          </div>
          <div v-if="caseRow.start_date" class="flex items-center gap-1.5">
            <dt class="text-ink-500">{{ t('employees.file.start_label') }}</dt>
            <dd class="tabular-nums">{{ formatDate(caseRow.start_date, locale) }}</dd>
          </div>
          <div v-if="caseRow.site" class="flex items-center gap-1.5">
            <dt class="sr-only">{{ t('employees.new.site') }}</dt>
            <dd class="flex items-center gap-1"><UIcon name="i-heroicons-map-pin" class="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />{{ caseRow.site }}</dd>
          </div>
          <div v-if="caseRow.owner?.name" class="flex items-center gap-1.5">
            <dt class="text-ink-500">{{ t('employees.file.owner_label') }}</dt>
            <dd>{{ caseRow.owner.name }}</dd>
          </div>
        </dl>
        <p class="mt-1.5 text-xs text-ink-500">
          <template v-if="portalLine">{{ portalLine }}</template>
          <template v-if="portalLine && caseRow.last_hire_activity_at"> · </template>
          <template v-if="caseRow.last_hire_activity_at">{{ t('employees.file.last_activity', { when: relativeTime(caseRow.last_hire_activity_at, locale) }) }}</template>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2" role="group" :aria-label="t('employees.file.header_actions')">
        <UDropdownMenu v-if="can('send') && caseRow.status !== 'completed'" :items="sendMenu" :content="{ align: 'end' }">
          <UButton
            :icon="caseRow.sent_at ? 'i-heroicons-bell' : 'i-heroicons-paper-airplane'"
            :label="caseRow.sent_at ? t('employees.file.send_again') : t('employees.file.send_first')"
            trailing-icon="i-heroicons-chevron-down-20-solid"
            :loading="sending"
            data-testid="employees-file-send"
          />
        </UDropdownMenu>
        <UButton
          v-if="can('send') && caseRow.status !== 'completed'"
          color="neutral"
          variant="outline"
          icon="i-heroicons-link"
          :label="t('employees.file.copy_link')"
          :disabled="sending"
          @click="deliver('send', 'copy')"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-heroicons-document-text"
          :label="t('employees.summary.title_short')"
          :to="{ name: 'employees-id-summary', params: { id: caseRow.id } }"
        />
        <UButton
          v-if="can('files')"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-archive-box-arrow-down"
          :label="t('employees.file.download_zip')"
          data-testid="employees-file-zip"
          @click="downloadZip"
        />
        <UButton
          v-if="can('create')"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-pencil-square"
          :label="t('employees.file.edit')"
          @click="$emit('edit')"
        />
        <UDropdownMenu v-if="moreMenu.length" :items="moreMenu" :content="{ align: 'end' }">
          <UButton color="neutral" variant="ghost" icon="i-heroicons-ellipsis-horizontal" :aria-label="t('employees.console.more_actions')" />
        </UDropdownMenu>
      </div>
    </div>

    <!-- What happened to the link. -->
    <UModal
      v-model:open="resultOpen"
      :title="resultTitle"
      :content="{ dir: direction }"
    >
      <template #body>
        <div v-if="throttled" class="space-y-3 text-sm text-ink-700">
          <p>{{ throttled.message }}</p>
        </div>
        <EmployeesSendResult v-else-if="result" :result="result" :name="caseRow.full_name" />
        <p v-if="result && result.revokedNote" class="mt-3 text-xs text-ink-500">{{ t('employees.file.new_link_note') }}</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <template v-if="throttled">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="resultOpen = false" />
            <UButton :label="t('employees.file.remind_anyway')" :loading="sending" @click="deliver('remind', throttled.channel, true)" />
          </template>
          <UButton v-else color="neutral" variant="outline" :label="t('common.close')" @click="resultOpen = false" />
        </div>
      </template>
    </UModal>

    <!-- Archive and revoke ask first. -->
    <UModal
      v-model:open="confirmOpen"
      :title="confirmAction === 'archive' ? t('employees.file.archive_title') : t('employees.file.revoke_title')"
      :description="confirmAction === 'archive' ? t('employees.file.archive_body', { name: caseRow.full_name }) : t('employees.file.revoke_body')"
      :content="{ dir: direction }"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" :disabled="confirming" @click="confirmOpen = false" />
          <UButton
            color="error"
            :label="confirmAction === 'archive' ? t('employees.file.archive_confirm') : t('employees.file.revoke_confirm')"
            :loading="confirming"
            @click="runConfirm"
          />
        </div>
      </template>
    </UModal>
  </header>
</template>

<script setup>
/**
 * The top of the employee file: who this is, under which contract, how the
 * link stands, and what HR can do with the whole file — send or remind, copy
 * a fresh link, open the summary, take the ZIP, edit the details. Archive and
 * link revocation wait in the overflow menu behind a confirmation.
 */
import { computed, ref } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { formatDate, formatMoney, relativeTime } from '~/lib/employees/format'
import EmployeesStatusBadge from '~/components/employees/console/EmployeesStatusBadge.vue'
import EmployeesSendResult from '~/components/employees/console/EmployeesSendResult.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { useEmployeesFiles } from '~/composables/employees/useEmployeesFiles'
import { errorStatus } from '~/composables/employees/serverErrors'

const props = defineProps({
  caseRow: { type: Object, required: true },
  messaging: { type: Object, default: () => ({}) },
})

defineEmits(['edit'])

const { t, locale } = useI18n()
const alert = useAlert()
const router = useRouter()
const { direction } = useAppDirection()
const { workspaceId, can } = useEmployeesGate()
const cache = useEmployeesCache()
const files = useEmployeesFiles()

const sending = ref(false)
const result = ref(null)
const throttled = ref(null)
const resultOpen = ref(false)
const confirmOpen = ref(false)
const confirmAction = ref(null)
const confirming = ref(false)

const resultTitle = computed(() => {
  if (throttled.value) return t('employees.file.remind_throttled_title')
  return result.value?.mode === 'remind' ? t('employees.file.remind_result_title') : t('employees.file.send_result_title')
})

const portalLine = computed(() => {
  const portal = props.caseRow.portal
  if (!portal) return props.caseRow.sent_at ? '' : t('employees.file.not_sent')
  if (portal.active && portal.expires_at) return t('employees.file.link_active_until', { date: formatDate(portal.expires_at, locale.value) })
  if (props.caseRow.sent_at) return t('employees.file.link_inactive')
  return t('employees.file.not_sent')
})

function channelItem(mode, channel) {
  const needsPhone = channel === 'sms' || channel === 'whatsapp'
  const missing = needsPhone ? !props.caseRow.phone : !props.caseRow.email
  const unavailable = channel === 'sms' && props.messaging?.sms === false
  return {
    label: t(`employees.console.channel.${channel}`),
    icon: { sms: 'i-heroicons-chat-bubble-left', whatsapp: 'i-heroicons-chat-bubble-oval-left', email: 'i-heroicons-envelope' }[channel],
    disabled: missing || unavailable,
    onSelect: () => deliver(mode, channel),
  }
}

const sendMenu = computed(() => {
  const channels = ['sms', 'whatsapp', 'email']
  if (!props.caseRow.sent_at) {
    return [channels.map((channel) => channelItem('send', channel))]
  }
  return [
    [{ type: 'label', label: t('employees.file.menu_remind') }, ...channels.map((channel) => channelItem('remind', channel))],
    [{ type: 'label', label: t('employees.file.menu_new_link') }, ...channels.map((channel) => channelItem('send', channel))],
  ]
})

const moreMenu = computed(() => {
  const items = []
  if (can('send') && props.caseRow.portal?.active) {
    items.push({ label: t('employees.file.revoke'), icon: 'i-heroicons-no-symbol', onSelect: () => ask('revoke') })
  }
  if (can('delete')) {
    items.push({ label: t('employees.file.archive'), icon: 'i-heroicons-archive-box', color: 'error', onSelect: () => ask('archive') })
  }
  return items.length ? [items] : []
})

function deliver(mode, channel, force = false) {
  if (sending.value) return
  sending.value = true
  const request = mode === 'remind'
    ? employeesApi.cases.remind(workspaceId.value, props.caseRow.id, force ? { channel, force: true } : { channel })
    : employeesApi.cases.send(workspaceId.value, props.caseRow.id, { channel })
  request
    .then((response) => {
      throttled.value = null
      result.value = { ...response, channel: response?.channel ?? channel, mode, revokedNote: mode === 'send' && !!props.caseRow.sent_at }
      resultOpen.value = true
      cache.caseChanged(props.caseRow.id)
    })
    .catch((error) => {
      if (mode === 'remind' && errorStatus(error) === 429 && !force) {
        result.value = null
        throttled.value = { channel, message: readableServerMessage(error, { locale: locale.value }) ?? t('employees.file.remind_throttled') }
        resultOpen.value = true
        return
      }
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.console.send_failed'))
    })
    .finally(() => {
      sending.value = false
    })
}

function downloadZip() {
  files.download(() => employeesApi.cases.download(workspaceId.value, props.caseRow.id))
}

function ask(action) {
  confirmAction.value = action
  confirmOpen.value = true
}

function runConfirm() {
  confirming.value = true
  const archive = confirmAction.value === 'archive'
  const request = archive
    ? employeesApi.cases.archive(workspaceId.value, props.caseRow.id)
    : employeesApi.cases.revokeLinks(workspaceId.value, props.caseRow.id)
  request
    .then(() => {
      confirmOpen.value = false
      if (archive) {
        alert.success(t('employees.file.archived', { name: props.caseRow.full_name }))
        cache.casesChanged()
        router.push({ name: 'employees' })
        return
      }
      alert.success(t('employees.file.revoked'))
      cache.caseChanged(props.caseRow.id)
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.file.action_error'))
    })
    .finally(() => {
      confirming.value = false
    })
}
</script>

<style scoped>
.emp-file-title {
  line-height: 1.2;
}
</style>
