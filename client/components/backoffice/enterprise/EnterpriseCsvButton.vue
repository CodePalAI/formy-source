<template>
  <UButton
    :size="size"
    color="neutral"
    variant="outline"
    icon="i-heroicons-arrow-down-tray"
    :disabled="!rows.length"
    :data-testid="testId"
    @click="download"
  >
    {{ t('admin.backoffice.enterprise.csv.export') }}
  </UButton>
</template>

<script setup>
import { downloadCsv } from '~/composables/useBackofficeExport'
import { enterpriseCsv } from '~/lib/backoffice/enterprise-csv.js'

/** Downloads the rows a console table already shows as a CSV file, in the columns given. */
const props = defineProps({
  // [{ label, value(row) }], as `enterpriseCsv` takes them.
  columns: { type: Array, required: true },
  rows: { type: Array, default: () => [] },
  filename: { type: String, required: true },
  testId: { type: String, default: undefined },
  size: { type: String, default: 'xs' },
})

const { t } = useI18n()

function download() {
  downloadCsv(enterpriseCsv(props.columns, props.rows), props.filename)
}
</script>
