<template>
  <UDrawer
    :open="open"
    :title="title"
    :description="description"
    :content="{ dir: isRtl ? 'rtl' : 'ltr', 'data-testid': 'batch-fill-row-sheet' }"
    :ui="{ title: 'text-base font-semibold text-ink-900 truncate', body: 'px-4 pb-4', footer: 'px-4 pb-4 pt-2' }"
    @update:open="$emit('update:open', $event)"
  >
    <template #body>
      <div
        v-if="row"
        class="flex flex-col gap-4"
      >
        <BatchFillStatusCell
          v-if="item || mode !== 'edit'"
          :row="row"
          :item="item"
          :error-count="0"
          :form-slug="formSlug"
          :pdf-pending="pdfPending"
          :read-only="true"
          @pdf="$emit('pdf', $event)"
        />

        <ul
          v-if="errorList.length"
          class="flex flex-col gap-1 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
          role="list"
        >
          <li
            v-for="entry in errorList"
            :key="entry.id"
          >
            <span class="font-medium">{{ entry.name }}:</span> {{ entry.message }}
          </li>
        </ul>

        <fieldset
          v-for="group in groups"
          :key="group.key"
          class="flex flex-col gap-3"
        >
          <legend class="mb-2 text-xs font-medium text-ink-500">
            {{ group.legend }}
          </legend>
          <div
            v-for="field in group.fields"
            :key="field.id"
            class="min-w-0"
          >
            <label
              :for="inputId(field)"
              class="mb-1 flex items-center gap-1 text-[0.8125rem] font-medium text-ink-700"
            >
              <span class="truncate">{{ field.name }}</span>
              <span
                v-if="field.required"
                class="text-red-700"
                aria-hidden="true"
              >*</span>
            </label>
            <BatchFillCellEditor
              :id="inputId(field)"
              :field="field"
              :model-value="valueOf(field)"
              :label="field.name"
              :invalid="!!fieldErrors[field.id]?.length"
              @update:model-value="$emit('set-value', field.id, $event)"
            />
            <div
              v-if="mode !== 'edit' && isOverridden(row.key, field.id)"
              class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
            >
              <span class="font-medium text-brand-700">{{ $t('batch_fill.grid.this_round_only') }}</span>
              <button
                type="button"
                class="batch-fill-press min-h-8 text-ink-600 underline underline-offset-4"
                @click="$emit('clear-override', field.id)"
              >
                {{ $t('batch_fill.sheet.undo_change') }}
              </button>
              <button
                v-if="group.key === 'list'"
                type="button"
                class="batch-fill-press min-h-8 text-brand-700 underline underline-offset-4"
                @click="$emit('apply-to-list', field.id)"
              >
                {{ $t('batch_fill.sheet.save_to_list') }}
              </button>
            </div>
          </div>
        </fieldset>
      </div>
    </template>

    <template #footer>
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          v-if="mode !== 'edit'"
          color="neutral"
          variant="outline"
          size="lg"
          class="batch-fill-press"
          icon="i-heroicons-document-magnifying-glass"
          :label="$t('batch_fill.sheet.preview')"
          @click="$emit('preview')"
        />
        <UButton
          v-else
          color="error"
          variant="ghost"
          size="lg"
          class="batch-fill-press"
          icon="i-heroicons-trash"
          :label="$t('batch_fill.sheet.remove')"
          @click="$emit('remove')"
        />
        <UButton
          color="primary"
          size="lg"
          class="batch-fill-press ms-auto"
          :label="$t('batch_fill.sheet.done')"
          @click="$emit('update:open', false)"
        />
      </div>
    </template>
  </UDrawer>
</template>

<script setup>
import { computed, useId } from 'vue'
import BatchFillCellEditor from './BatchFillCellEditor.vue'
import BatchFillStatusCell from './BatchFillStatusCell.vue'

/**
 * One row on a phone, as a sheet from the bottom: its list values and the
 * values it shares with every row, each changeable for this round only (or,
 * while editing the list, changed in the list itself), with the reasons the
 * form refused it, if it did.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  row: { type: Object, default: null },
  mode: { type: String, default: 'round' },
  columns: { type: Array, default: () => [] },
  sharedFields: { type: Array, default: () => [] },
  effectiveValue: { type: Function, default: (row, id) => row?.values?.[id] },
  isOverridden: { type: Function, default: () => false },
  errors: { type: Object, default: null },
  item: { type: Object, default: null },
  formSlug: { type: String, default: '' },
  pdfPending: { type: Boolean, default: false },
})

defineEmits(['update:open', 'set-value', 'clear-override', 'apply-to-list', 'preview', 'remove', 'pdf'])

const { t } = useI18n()
const { isRtl } = useAppDirection()
const uid = useId()

const title = computed(() => {
  const first = props.columns[0]
  const name = first && props.row ? String(props.effectiveValue(props.row, first.id) ?? '') : ''
  return name || t('batch_fill.cards.unnamed')
})

const description = computed(() => (props.mode === 'edit'
  ? t('batch_fill.sheet.description_edit')
  : t('batch_fill.sheet.description_round')))

const groups = computed(() => {
  const list = [{ key: 'list', legend: t('batch_fill.sheet.list_values'), fields: props.columns }]
  if (props.mode !== 'edit' && props.sharedFields.length) {
    list.push({ key: 'shared', legend: t('batch_fill.sheet.shared_values'), fields: props.sharedFields })
  }
  return list
})

// The check's errors and, for a row that failed in a run, the run's.
const fieldErrors = computed(() => ({ ...(props.errors ?? {}), ...(props.item?.errors ?? {}) }))

const errorList = computed(() => {
  const all = fieldErrors.value
  const names = new Map([...props.columns, ...props.sharedFields].map(field => [field.id, field.name]))
  return Object.entries(all).map(([id, messages]) => ({
    id,
    name: id === '_row' ? t('batch_fill.sheet.row') : (names.get(id) ?? id),
    message: Array.isArray(messages) ? messages[0] : String(messages),
  }))
})

function valueOf(field) {
  if (!props.row) return null
  return props.mode === 'edit' ? props.row.values?.[field.id] ?? null : props.effectiveValue(props.row, field.id) ?? null
}

const inputId = field => `batch-fill-sheet-${uid}-${field.id}`
</script>
