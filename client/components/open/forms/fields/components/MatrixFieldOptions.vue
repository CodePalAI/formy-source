<template>
  <FieldSettingsGroup
    v-if="field && field.type === 'matrix'"
    id="type-matrix"
    icon="i-heroicons-table-cells-20-solid"
    :title="$t('editor.field_options.matrix_title')"
  >
    <div class="grid grid-cols-2 gap-4">
      <div>
        <p class="mb-1.5 text-xs font-medium text-ink-600">
          {{ $t('editor.field_options.matrix_rows') }}
        </p>
        <div
          v-for="(row, i) in rows"
          :key="`row-${i}`"
          class="flex items-center gap-1"
        >
          <text-input
            v-model="rows[i]"
            :name="`matrix_row_${i}`"
            wrapper-class="mb-1"
            @update:model-value="syncSelectionData"
          />
          <button
            type="button"
            class="mb-2 shrink-0 rounded p-1 text-ink-500 hover:bg-ink-100 hover:text-red-600"
            :aria-label="$t('editor.field_options.matrix_remove_row')"
            :title="$t('editor.field_options.matrix_remove_row')"
            @click="removeMatrixRow(i)"
          >
            <Icon
              name="heroicons:trash"
              class="h-4 w-4"
            />
          </button>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-heroicons-plus"
          @click="addMatrixRow"
        >
          {{ $t('editor.field_options.matrix_add_row') }}
        </UButton>
      </div>
      <div>
        <p class="mb-1.5 text-xs font-medium text-ink-600">
          {{ $t('editor.field_options.matrix_columns') }}
        </p>
        <div
          v-for="(column, i) in columns"
          :key="`column-${i}`"
          class="flex items-center gap-1"
        >
          <!--
            `name` is a required prop on every form input. Left off, this one
            logged a Vue warning for every column on the field and rendered an
            input with no `id` for its label to point at.
          -->
          <text-input
            v-model="columns[i]"
            :name="`matrix_column_${i}`"
            wrapper-class="mb-1"
          />
          <button
            type="button"
            class="mb-2 shrink-0 rounded p-1 text-ink-500 hover:bg-ink-100 hover:text-red-600"
            :aria-label="$t('editor.field_options.matrix_remove_column')"
            :title="$t('editor.field_options.matrix_remove_column')"
            @click="removeMatrixColumn(i)"
          >
            <Icon
              name="heroicons:trash"
              class="h-4 w-4"
            />
          </button>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-heroicons-plus"
          @click="addMatrixColumn"
        >
          {{ $t('editor.field_options.matrix_add_column') }}
        </UButton>
      </div>
    </div>

    <!--
      A matrix missing either axis renders as an empty box on the form, with no
      hint that anything is wrong until a respondent reaches it.
    -->
    <p
      v-if="incompleteMessage"
      class="flex items-start gap-1.5 text-xs text-amber-700"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-20-solid"
        class="mt-0.5 size-3.5 shrink-0"
      />
      <span>{{ incompleteMessage }}</span>
    </p>
  </FieldSettingsGroup>
</template>

<script setup>
import { computed } from 'vue'
import FieldSettingsGroup from './FieldSettingsGroup.vue'

/**
 * Rows and columns for the `matrix` field.
 *
 * Edits are written straight onto the field, the way every other options panel
 * in this folder works. The previous version kept a shallow copy and emitted a
 * replacement the parent could not apply — `field = $event` is a write to a
 * prop, which Vue refuses. Row and column edits survived only because a shallow
 * copy shares its arrays with the original; `selection_data` was assigned to
 * the copy itself and so never reached the saved field at all.
 */
const props = defineProps({
  field: {
    type: Object,
    required: true
  },
})

const { t } = useI18n()

/**
 * Both axes have to be real arrays before anything writes into them, but the
 * seeding happens here rather than inside the computeds below: a getter that
 * assigns to one of its own dependencies invalidates itself, and during SSR it
 * mutates props on a render pass that is supposed to be side-effect free.
 *
 * Guarded on the type because the `v-if` above sits on this component's own
 * root element — `<script setup>` still runs for every field the author opens,
 * so an unguarded seed put empty `rows`/`columns` onto every text, date and
 * select field in the form and the editor autosaved them.
 */
function ensureAxes() {
  if (props.field?.type !== 'matrix') return
  if (!Array.isArray(props.field.rows)) props.field.rows = []
  if (!Array.isArray(props.field.columns)) props.field.columns = []
}

watch(() => props.field, ensureAxes, { immediate: true })

const rows = computed(() => (Array.isArray(props.field.rows) ? props.field.rows : []))
const columns = computed(() => (Array.isArray(props.field.columns) ? props.field.columns : []))

const incompleteMessage = computed(() => {
  if (!rows.value.length) return t('editor.field_options.matrix_no_rows')
  if (!columns.value.length) return t('editor.field_options.matrix_no_columns')
  return null
})

/**
 * `selection_data` is keyed by row label, so it has to be rebuilt whenever a
 * row is added, removed or renamed — otherwise the answer map keeps a key for
 * a row that no longer exists and loses the one that replaced it.
 */
function syncSelectionData() {
  const previous = props.field.selection_data || {}
  props.field.selection_data = Object.fromEntries(
    rows.value.map(row => [row, previous[row] ?? ''])
  )
}

function addMatrixRow() {
  ensureAxes()
  props.field.rows.push(generateUniqueLabel(props.field.rows, 'שורה'))
  syncSelectionData()
}

function removeMatrixRow(index) {
  ensureAxes()
  props.field.rows.splice(index, 1)
  syncSelectionData()
}

function addMatrixColumn() {
  ensureAxes()
  props.field.columns.push(generateUniqueLabel(props.field.columns, null))
}

function removeMatrixColumn(index) {
  ensureAxes()
  props.field.columns.splice(index, 1)
}

function generateUniqueLabel(array, prefix = null) {
  let uniqueNumber = 1 // Start checking from 1
  let label = prefix ? `${prefix} ${uniqueNumber}` : uniqueNumber
  while (array.includes(label)) {
    uniqueNumber++ // Increment if the number is found in the array
    label = prefix ? `${prefix} ${uniqueNumber}` : uniqueNumber
  }
  return label // Return the first unique number found
}
</script>
