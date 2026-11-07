<template>
  <UButton
    v-if="spreadsheetUrl"
    :to="spreadsheetUrl"
    target="_blank"
    rel="noopener noreferrer"
    color="neutral"
    size="sm"
    variant="ghost"
    icon="i-heroicons-arrow-top-right-on-square"
    :aria-label="t('integrations.card.open_spreadsheet')"
    :label="t('integrations.card.open_spreadsheet')"
    class="min-h-11 whitespace-normal text-start"
    data-testid="sheets-open-destination"
  />
</template>

<script setup>
import { googleSheetsUrl, isGoogleSheetsSetupPending } from '~/lib/integrations/googleSheets.js'

const props = defineProps({
  integration: {
    type: Object,
    required: true,
  },
  form: {
    type: Object,
    required: true,
  }
})

const { t } = useI18n()
const { invalidateIntegrations } = useFormIntegrations()

// The connected account already shows on the card's destination line, so this
// only carries the action the card cannot describe: opening the sheet.
const spreadsheetUrl = computed(() => googleSheetsUrl(props.integration.data))

let interval = null
let timeout = null

// The spreadsheet is created asynchronously after the integration is saved, so
// poll briefly until its URL lands rather than leaving a dead-looking row.
watch(() => isGoogleSheetsSetupPending(props.integration.data), (pending) => {
  stopPolling()
  if (pending) {
    interval = setInterval(() => invalidateIntegrations(props.form.id), 3000)
    timeout = setTimeout(stopPolling, 30000)
  }
}, { immediate: true })

onBeforeUnmount(stopPolling)

function stopPolling() {
  clearInterval(interval)
  clearTimeout(timeout)
  interval = null
  timeout = null
}
</script>
