<template>
  <fieldset
    v-if="visible"
    class="mt-5 min-w-0 space-y-4 border-t border-neutral-200 pt-4 dark:border-neutral-700"
    data-testid="sheets-file-links"
  >
    <legend class="px-1 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      {{ t('integrations.google_sheets.file_links_title') }}
    </legend>
    <UAlert
      v-if="isError"
      color="warning"
      variant="subtle"
      :title="t('integrations.google_sheets.file_links_load_error')"
      :description="t('integrations.google_sheets.file_links_load_error_help')"
      data-testid="sheets-source-load-warning"
    />
    <SelectInput
      class="[&_[aria-haspopup=listbox]]:min-h-11"
      name="data.attachment_link_mode"
      :form="modeForm"
      :options="modeOptions"
      :label="t('integrations.google_sheets.file_links_label')"
      :disabled="migrationPending || isError || isFetching"
      size="md"
      :ui="selectUi"
      data-testid="sheets-file-link-mode"
    />

    <template v-if="usesDrive">
      <p v-if="!available && !isFetching && !isError" class="text-sm leading-relaxed text-neutral-700 dark:text-neutral-200" role="status">
        {{ t('integrations.google_sheets.file_links_disabled') }}
      </p>
      <SelectInput
        class="[&_[aria-haspopup=listbox]]:min-h-11"
        name="data.drive_integration_id"
        :form="integrationData"
        :options="sourceOptions"
        :label="t('integrations.google_sheets.drive_source_label')"
        :placeholder="t('integrations.google_sheets.drive_source_placeholder')"
        :help="eligibleSources.length > 1 ? t('integrations.google_sheets.drive_source_multiple') : null"
        :required="true"
        :searchable="eligibleSources.length > 6"
        :disabled="!available || isError || isFetching || migrationPending || !eligibleSources.length"
        size="md"
        :ui="selectUi"
        data-testid="sheets-drive-source"
      />
      <dl v-if="selectedSource" class="space-y-2 text-sm">
        <div class="flex flex-wrap gap-x-2">
          <dt class="text-neutral-600 dark:text-neutral-300">{{ t('integrations.google_sheets.drive_source_account') }}</dt>
          <dd class="min-w-0 break-words font-medium" dir="auto">{{ selectedSource.account_label || t('integrations.google_sheets.drive_source_account_missing') }}</dd>
        </div>
        <div class="flex flex-wrap gap-x-2">
          <dt class="text-neutral-600 dark:text-neutral-300">{{ t('integrations.google_sheets.drive_source_folder') }}</dt>
          <dd class="min-w-0 break-words font-medium" dir="auto">{{ selectedSource.folder_label }}</dd>
        </div>
        <div v-if="selectedSource.folder_path" class="flex flex-wrap gap-x-2">
          <dt class="text-neutral-600 dark:text-neutral-300">{{ t('integrations.google_sheets.drive_source_routing') }}</dt>
          <dd class="min-w-0 break-words" dir="auto">{{ selectedSource.folder_path }}</dd>
        </div>
      </dl>
      <UAlert
        v-if="!isFetching && !isError && !selectedSource?.eligible"
        color="warning"
        variant="subtle"
        :title="t('integrations.google_sheets.drive_source_required')"
        :description="t(integrationData.data.drive_integration_id
          ? 'integrations.google_sheets.drive_source_unavailable'
          : 'integrations.google_sheets.drive_source_add_help')"
        data-testid="sheets-drive-prerequisite"
      />
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          v-if="manageUrl"
          :to="manageUrl"
          target="_blank"
          rel="noopener noreferrer"
          variant="outline"
          color="neutral"
          icon="i-heroicons-arrow-top-right-on-square"
          class="min-h-11 whitespace-normal text-start"
          :label="t('integrations.google_sheets.drive_source_manage')"
          data-testid="sheets-manage-drive"
        />
        <UButton
          variant="ghost"
          color="neutral"
          class="min-h-11 whitespace-normal text-start"
          :loading="isFetching"
          :label="t('integrations.google_sheets.drive_source_refresh')"
          data-testid="sheets-drive-refresh"
          @click.prevent="refetch()"
        />
      </div>
      <div class="space-y-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
        <p>{{ t('integrations.google_sheets.file_links_future_help') }}</p>
        <p>{{ t('integrations.google_sheets.file_links_permissions_help') }}</p>
        <p v-if="mode === 'drive_folder'">{{ t('integrations.google_sheets.file_links_folder_help') }}</p>
        <p>{{ t('integrations.google_sheets.file_links_conditions_help') }}</p>
      </div>
    </template>
    <p v-else class="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
      {{ t('integrations.google_sheets.file_links_formy_help') }}
    </p>
    <UButton
      v-if="isError && !usesDrive"
      variant="outline"
      color="neutral"
      class="min-h-11"
      :loading="isFetching"
      :label="t('integrations.google_sheets.drive_source_refresh')"
      @click.prevent="refetch()"
    />
    <UAlert
      v-if="deliveryStatus"
      :color="['unavailable', 'uncertain'].includes(deliveryStatus) ? 'warning' : 'neutral'"
      variant="subtle"
      :title="t(`integrations.google_sheets.file_links_${deliveryStatus}_title`)"
      :description="t(`integrations.google_sheets.file_links_${deliveryStatus}_help`)"
      data-testid="sheets-file-links-delivery"
    />
    <GoogleSheetsDeliveryProgress
      v-if="currentIntegration?.status === 'active' && ['waiting', 'unavailable', 'disabled'].includes(deliveryStatus) && !migrationPending"
      :integration="currentIntegration"
      :form="form"
      :show-message="false"
    />
    <UButton
      v-if="standaloneRecheck"
      variant="outline"
      color="neutral"
      class="min-h-11 whitespace-normal text-start"
      :loading="recheck.isPending.value"
      :label="t('integrations.google_sheets.deliveries_recheck')"
      data-testid="sheets-file-links-recheck"
      @click.prevent="recheckDelivery"
    />
    <p v-if="recheckFailed" class="text-sm text-error" role="alert">
      {{ t('integrations.google_sheets.file_links_recheck_error') }}
    </p>
    <p v-if="rechecked" class="text-sm text-neutral-600 dark:text-neutral-300" role="status">
      {{ t('integrations.google_sheets.recheck_complete') }}
    </p>
  </fieldset>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import GoogleSheetsDeliveryProgress from './GoogleSheetsDeliveryProgress.vue'
import { isGoogleSheetsMigrationPending } from '~/lib/integrations/googleSheets.js'
import {
  SHEETS_ATTACHMENT_MODES, sheetsAttachmentMode, sheetsAttachmentStatus, sheetsDriveSource, sheetsSourceLabel,
} from '~/lib/integrations/sheetsAttachmentLinks.js'

const props = defineProps({
  integrationData: { type: Object, required: true },
  form: { type: Object, required: true },
  savedIntegration: { type: Object, default: null },
})

const { t } = useI18n()
const selectUi = {
  slots: {
    option: 'min-h-8 min-w-0 py-1 pe-6 text-start whitespace-normal break-words',
  },
}
const integrationQueries = useFormIntegrations()
const { data: inventory, isError, isFetching, refetch } = integrationQueries.sheetsLinkOptions(computed(() => props.form.id))
const recheck = integrationQueries.sheetsColumnAction(() => props.form.id, () => props.savedIntegration?.id, 'recheck')
const recheckFailed = ref(false)
const rechecked = ref(false)
const canonical = ref(null)
const available = computed(() => !isError.value && inventory.value?.available === true)
const sources = computed(() => inventory.value?.sources || [])
const eligibleSources = computed(() => sources.value.filter(source => source.eligible))
const mode = computed(() => sheetsAttachmentMode(props.integrationData.data))
const modeForm = computed(() => ({
  data: {
    get attachment_link_mode() { return mode.value },
    set attachment_link_mode(value) { props.integrationData.data.attachment_link_mode = value },
  },
  ...(props.integrationData.errors ? { errors: props.integrationData.errors } : {}),
}))
const usesDrive = computed(() => mode.value !== 'formy')
const currentIntegration = computed(() => canonical.value ?? props.savedIntegration)
const deliveryStatus = computed(() => currentIntegration.value?.status === 'inactive'
  ? null : sheetsAttachmentStatus(currentIntegration.value))
const standaloneRecheck = computed(() => currentIntegration.value?.id && currentIntegration.value.data?.row_mode !== 'items'
  && (deliveryStatus.value === 'uncertain' || currentIntegration.value.data?.active_sender_receipt_id))
const visible = computed(() => available.value || usesDrive.value || isError.value || standaloneRecheck.value
  || ['waiting', 'disabled', 'unavailable'].includes(deliveryStatus.value))
const migrationPending = computed(() => isGoogleSheetsMigrationPending(props.savedIntegration?.data ?? props.integrationData.data))
const selectedSource = computed(() => sheetsDriveSource(sources.value, props.integrationData.data.drive_integration_id))
const modeOptions = computed(() => SHEETS_ATTACHMENT_MODES
  .filter(value => available.value || value === 'formy' || value === mode.value)
  .map(value => ({ value, name: t(`integrations.google_sheets.file_links_${value}`) })))
const sourceOptions = computed(() => eligibleSources.value.map(source => ({
  value: source.id,
  name: `${sheetsSourceLabel(source, t('integrations.google_sheets.drive_source_account_missing'))} (${source.id})`,
})))
const manageUrl = computed(() => props.form.slug ? `/forms/${encodeURIComponent(props.form.slug)}/show/integrations` : null)

watch(mode, (next, previous) => {
  if (previous === 'formy' && next !== 'formy' && available.value
    && !props.integrationData.data.drive_integration_id && eligibleSources.value.length === 1) {
    props.integrationData.data.drive_integration_id = eligibleSources.value[0].id
  }
})
watch(() => props.savedIntegration, () => { canonical.value = null })

function recheckDelivery() {
  if (recheck.isPending.value) return
  recheckFailed.value = false
  rechecked.value = false
  recheck.mutateAsync({}).then((response) => {
    canonical.value = response.form_integration
    rechecked.value = true
  }).catch(() => {
    recheckFailed.value = true
  })
}
</script>
