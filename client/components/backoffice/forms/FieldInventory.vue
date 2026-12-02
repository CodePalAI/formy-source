<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="query"
        :dir="fieldDir(query)"
        icon="i-heroicons-magnifying-glass"
        size="sm"
        class="w-full sm:w-64"
        :placeholder="t('admin.backoffice.form_view.fields_search')"
        :aria-label="t('admin.backoffice.form_view.fields_search')"
        data-testid="field-inventory-search"
      />
      <div
        class="flex flex-wrap items-center gap-1"
        role="group"
        :aria-label="t('admin.backoffice.form_view.fields_filter')"
      >
        <UButton
          v-for="option in filters"
          :key="option.id"
          size="xs"
          :color="filter === option.id ? 'primary' : 'neutral'"
          :variant="filter === option.id ? 'solid' : 'ghost'"
          :aria-pressed="filter === option.id"
          :data-testid="`field-filter-${option.id}`"
          @click="filter = option.id"
        >
          {{ option.label }}
          <UBadge
            color="neutral"
            variant="subtle"
            size="xs"
            class="font-mono"
          >{{ option.count }}</UBadge>
        </UButton>
      </div>
    </div>

    <div
      v-if="visible.length"
      class="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800"
    >
      <table class="w-full min-w-[40rem] text-sm">
        <thead class="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-900">
          <tr>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              #
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.form_view.fields_column_name') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.form_view.fields_column_type') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.form_view.fields_column_flags') }}
            </th>
            <th
              scope="col"
              class="px-3 py-2 text-start font-medium"
            >
              {{ t('admin.backoffice.form_view.fields_column_id') }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-neutral-200 dark:divide-neutral-800">
          <tr
            v-for="field in visible"
            :key="field.id || field.index"
            class="align-top"
            :class="field.hidden ? 'text-neutral-400 dark:text-neutral-400' : ''"
            :data-testid="`field-row-${field.index}`"
          >
            <td
              class="px-3 py-2 font-mono text-xs text-neutral-400"
              dir="ltr"
            >
              {{ field.index + 1 }}
            </td>
            <td class="max-w-xs px-3 py-2">
              <span class="block truncate font-medium text-neutral-900 dark:text-neutral-100">
                {{ field.name || t('admin.backoffice.form_view.fields_unnamed') }}
              </span>
            </td>
            <td class="px-3 py-2">
              <span
                class="font-mono text-xs text-neutral-600 dark:text-neutral-400"
                dir="ltr"
              >{{ field.type || '—' }}</span>
            </td>
            <td class="px-3 py-2">
              <div class="flex flex-wrap gap-1">
                <UBadge
                  v-for="flag in flagsOf(field)"
                  :key="flag.id"
                  :color="flag.color"
                  variant="subtle"
                  size="xs"
                >
                  {{ flag.label }}
                </UBadge>
                <span
                  v-if="!flagsOf(field).length"
                  class="text-xs text-neutral-400"
                >—</span>
              </div>
            </td>
            <td class="px-3 py-2">
              <button
                v-if="field.id"
                type="button"
                class="max-w-[12rem] truncate font-mono text-xs text-neutral-500 hover:text-primary-600 dark:hover:text-primary-400"
                dir="ltr"
                :title="t('admin.backoffice.form_view.copy_value')"
                @click="copyId(field.id)"
              >
                {{ field.id }}
              </button>
              <span
                v-else
                class="text-xs text-neutral-400"
              >—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p
      v-else
      class="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700"
      data-testid="field-inventory-empty"
    >
      {{ fields.length
        ? t('admin.backoffice.form_view.fields_no_match')
        : t('admin.backoffice.form_view.fields_empty') }}
    </p>

    <p
      v-if="visible.length && visible.length !== fields.length"
      class="text-xs text-neutral-500"
    >
      {{ t('admin.backoffice.form_view.fields_showing', {
        shown: formatRecordNumber(visible.length),
        total: formatRecordNumber(fields.length),
      }) }}
    </p>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useClipboard } from '@vueuse/core'
import { formatRecordNumber } from '~/lib/backoffice/forms.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  fields: {
    type: Array,
    default: () => [],
  },
})

const { t } = useI18n()
const { copy } = useClipboard({ legacy: true })
const alert = useAlert()

const query = ref('')
const filter = ref('all')

/**
 * The filters are the three questions an operator actually opens this table
 * with: what does this form collect, what is mandatory, and what is present but
 * invisible to the respondent — the last being the usual answer to "why is this
 * column empty in the export".
 */
const PREDICATES = {
  all: () => true,
  input: (field) => field.input,
  required: (field) => field.required,
  hidden: (field) => field.hidden || field.disabled,
  logic: (field) => field.has_logic,
}

const filters = computed(() => Object.keys(PREDICATES).map((id) => ({
  id,
  label: t(`admin.backoffice.form_view.fields_filter_${id}`),
  count: props.fields.filter(PREDICATES[id]).length,
})).filter((option) => option.id === 'all' || option.count > 0))

const visible = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const predicate = PREDICATES[filter.value] || PREDICATES.all

  return props.fields.filter((field) => {
    if (!predicate(field)) return false
    if (!needle) return true

    return [field.name, field.type, field.id]
      .some((value) => String(value || '').toLowerCase().includes(needle))
  })
})

function flagsOf(field) {
  return [
    field.required ? { id: 'required', label: t('admin.backoffice.form_view.fields_flag_required'), color: 'primary' } : null,
    field.hidden ? { id: 'hidden', label: t('admin.backoffice.form_view.fields_flag_hidden'), color: 'neutral' } : null,
    field.disabled ? { id: 'disabled', label: t('admin.backoffice.form_view.fields_flag_disabled'), color: 'neutral' } : null,
    field.has_logic ? { id: 'logic', label: t('admin.backoffice.form_view.fields_flag_logic'), color: 'warning' } : null,
    !field.input ? { id: 'layout', label: t('admin.backoffice.form_view.fields_flag_layout'), color: 'neutral' } : null,
  ].filter(Boolean)
}

function copyId(value) {
  copy(value)
    .then(() => alert.success(t('admin.backoffice.form_view.copied')))
    .catch(() => alert.error(t('admin.backoffice.form_view.copy_failed')))
}
</script>
