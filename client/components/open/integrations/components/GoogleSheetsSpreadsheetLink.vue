<template>
  <details class="mt-4">
    <summary class="flex min-h-11 cursor-pointer items-center text-sm text-brand-600 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary-500">
      {{ t('integrations.google_sheets.spreadsheet_link_disclosure') }}
    </summary>
    <div class="pt-2">
    <TextInput
      name="url"
      :form="linkForm"
      :label="t('integrations.google_sheets.spreadsheet_link_label')"
      :help="t('integrations.google_sheets.spreadsheet_link_help')"
      placeholder="https://docs.google.com/spreadsheets/d/..."
      dir="ltr"
      inputmode="url"
      autocomplete="off"
      autocapitalize="none"
      :spellcheck="false"
      :prevent-enter="true"
      @input-filled="selectFile"
    />
    <UButton
      type="button"
      color="neutral"
      variant="outline"
      class="min-h-11 max-w-full text-start"
      :ui="{ label: 'whitespace-normal' }"
      :label="t('integrations.google_sheets.spreadsheet_link_action')"
      data-testid="sheets-select-by-link"
      @click="selectFile"
    />
    <p
      v-if="matchedId && matchedId === selectedId"
      role="status"
      class="mt-2 text-sm text-neutral-600 dark:text-neutral-300"
    >
      {{ t('integrations.google_sheets.spreadsheet_link_selected') }}
    </p>
    </div>
  </details>
</template>

<script setup>
import { googleSpreadsheetIdFromUrl } from '~/lib/integrations/googleSheets.js'

const props = defineProps({
  spreadsheets: { type: Array, required: true },
  selectedId: { type: String, default: null },
})
const emit = defineEmits(['select'])
const { t } = useI18n()
const linkForm = useForm({ url: '' })
const matchedId = ref(null)

watch(() => linkForm.url, () => {
  matchedId.value = null
  linkForm.errors.clear('url')
})
watch(() => props.selectedId, (id) => {
  if (id !== matchedId.value) matchedId.value = null
})

function selectFile() {
  matchedId.value = null
  const id = googleSpreadsheetIdFromUrl(linkForm.url)
  if (!id) {
    linkForm.errors.set('url', t('integrations.google_sheets.spreadsheet_link_invalid'))
    return
  }
  if (!props.spreadsheets.some(file => file.spreadsheet_id === id)) {
    linkForm.errors.set('url', t('integrations.google_sheets.spreadsheet_link_unavailable'))
    return
  }
  linkForm.errors.clear('url')
  matchedId.value = id
  emit('select', id)
}
</script>
