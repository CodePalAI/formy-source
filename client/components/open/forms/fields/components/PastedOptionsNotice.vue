<template>
  <!--
    Said on the spot, in the panel where the paste landed: the list changing
    shape under the author's cursor (one row becoming forty, three columns
    becoming one) would otherwise read as a paste that went wrong.
  -->
  <div data-testid="pasted-options-notice">
    <div class="rounded-lg bg-ink-50 px-3 py-2.5 text-xs leading-5 text-ink-700">
      <div class="flex items-start gap-2">
        <UIcon
          :name="result.columns > 1 ? 'i-heroicons-table-cells-20-solid' : 'i-heroicons-clipboard-document-list-20-solid'"
          class="mt-0.5 size-4 shrink-0 text-ink-500"
        />
        <p class="min-w-0 flex-1 text-pretty">
          {{ summary }}
        </p>
        <UButton
          icon="i-heroicons-x-mark-20-solid"
          color="neutral"
          variant="ghost"
          size="xs"
          class="-my-1.5 -me-2 size-8 shrink-0 justify-center text-ink-500"
          :aria-label="t('editor.field_options.pasted_options.dismiss')"
          @click="emit('dismiss')"
        />
      </div>
      <!--
        Which column becomes the options. The first one is right for a list of
        names, but a sheet that starts with a running number or an ID would turn
        every option into a number, so the author can pick another one here.
      -->
      <div
        v-if="result.columns > 1 && canChooseColumn"
        class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 ps-6"
      >
        <span
          :id="labelId"
          class="text-ink-600"
        >{{ t('editor.field_options.pasted_options.column_label') }}</span>
        <USelect
          :model-value="result.column"
          :items="columnItems"
          :aria-labelledby="labelId"
          color="neutral"
          variant="outline"
          size="sm"
          class="min-h-9 min-w-0 max-w-full flex-1 bg-white"
          :ui="{ content: 'z-[60] max-h-60', value: 'truncate', item: 'min-h-9' }"
          data-testid="pasted-options-column"
          @update:model-value="emit('choose-column', $event)"
        />
      </div>
    </div>
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ summary }}
    </p>
  </div>
</template>

<script setup>
import { useId } from 'vue'

const props = defineProps({
  /** What `flattenPastedTable` / `pasteSelectOptions` reported. */
  result: { type: Object, required: true },
  /** How many options the paste produced. */
  count: { type: Number, required: true },
  /** `added`: rows joined the list; `listed`: the box now holds this list. */
  mode: { type: String, default: 'added' },
  /** False once the list was edited after the paste: choosing again would undo that edit. */
  canChooseColumn: { type: Boolean, default: true },
})

const emit = defineEmits(['choose-column', 'dismiss'])
const { t } = useI18n()
const labelId = `pasted-options-column-${useId()}`

const summary = computed(() => {
  const parts = [t(`editor.field_options.pasted_options.${props.mode}`, { count: props.count }, props.count)]
  if (props.result.columns > 1) parts.push(t('editor.field_options.pasted_options.table'))
  const duplicates = props.result.duplicatesRemoved || 0
  if (duplicates > 0) {
    parts.push(duplicates === 1
      ? t('editor.field_options.pasted_options.duplicates_one')
      : t('editor.field_options.pasted_options.duplicates_many', { count: duplicates }))
  }
  if ((props.result.removedPlaceholders || 0) > 0) parts.push(t('editor.field_options.pasted_options.placeholders'))
  return parts.join(' ')
})

const columnItems = computed(() => Array.from({ length: props.result.columns }, (_, index) => {
  const sample = String(props.result.samples?.[index] ?? '')
  const short = sample.length > 28 ? `${sample.slice(0, 27)}…` : sample
  return {
    value: index,
    label: short
      ? t('editor.field_options.pasted_options.column_option', { number: index + 1, sample: short })
      : t('editor.field_options.pasted_options.column_option_empty', { number: index + 1 }),
  }
}))
</script>
