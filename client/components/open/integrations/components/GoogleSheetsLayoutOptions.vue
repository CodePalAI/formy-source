<template>
  <fieldset class="mt-4 space-y-4 border-t border-neutral-200 pt-4 dark:border-neutral-700">
    <legend class="px-1 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      {{ t('integrations.google_sheets.layout_title') }}
    </legend>
    <SelectInput
      name="data.item_header_style"
      :form="integrationData"
      :options="headerOptions"
      :label="t('integrations.google_sheets.item_header_label')"
      :help="t('integrations.google_sheets.item_header_help')"
      :disabled="migrationPending"
    />
    <toggle-switch-input
      v-if="columnState !== 'removed'"
      name="data.show_technical_columns"
      :form="integrationData"
      :label="t('integrations.google_sheets.technical_columns_label')"
      :help="t('integrations.google_sheets.technical_columns_help')"
      :disabled="migrationPending"
    />
    <p v-if="columnState !== 'removed'" class="text-sm text-neutral-600 dark:text-neutral-300" role="status">
      {{ t(`integrations.google_sheets.columns_${columnState}`) }}
    </p>
    <p class="text-xs text-neutral-500">
      {{ t('integrations.google_sheets.layout_preserved_help') }}
    </p>
    <GoogleSheetsColumnRemoval
      v-if="formId && savedIntegration?.id && (savedIntegration.sheets_capabilities?.column_removal
        || columnState === 'removed' || migrationPending || Number(savedIntegration.sheets_delivery_summary?.uncertain) > 0
        || savedIntegration.data?.active_sender_receipt_id)"
      :form-id="formId"
      :integration="savedIntegration"
      @canonical="acceptCanonical"
    />
  </fieldset>
</template>

<script setup>
import { googleSheetsColumnState, isGoogleSheetsMigrationPending } from '~/lib/integrations/googleSheets.js'
import GoogleSheetsColumnRemoval from './GoogleSheetsColumnRemoval.vue'

const props = defineProps({
  integrationData: { type: Object, required: true },
  formId: { type: [Number, String], default: null },
  savedIntegration: { type: Object, default: null },
})

const { t } = useI18n()
const canonicalData = ref(null)
const storedData = computed(() => canonicalData.value ?? props.savedIntegration?.data ?? props.integrationData.data)
const columnState = computed(() => googleSheetsColumnState(storedData.value))
const migrationPending = computed(() => isGoogleSheetsMigrationPending(storedData.value))
const headerOptions = computed(() => [
  { value: 'qualified', name: t('integrations.google_sheets.item_header_qualified') },
  { value: 'field', name: t('integrations.google_sheets.item_header_field') }
])

if (!props.integrationData.data.item_header_style) {
  props.integrationData.data.item_header_style = 'qualified'
}
if (props.integrationData.data.show_technical_columns === undefined) {
  props.integrationData.data.show_technical_columns = true
}

function acceptCanonical(integration) {
  canonicalData.value = integration.data
  for (const key of ['delivery_protocol', 'layout_generation', 'technical_columns_removed', 'technical_columns_hidden',
    'column_ownership', 'column_migration_state', 'column_migration_error', 'active_sender_receipt_id', 'columns', 'setup_status', 'setup_error',
    'spreadsheet_name', 'sheet_name']) {
    if (Object.hasOwn(integration.data, key)) props.integrationData.data[key] = integration.data[key]
  }
}
</script>
