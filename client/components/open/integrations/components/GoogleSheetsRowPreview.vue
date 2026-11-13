<template>
  <figure class="mt-4 rounded-lg border border-neutral-200 bg-white p-3">
    <figcaption class="mb-2 text-sm font-semibold">
      {{ t('integrations.google_sheets.row_preview_title') }}
    </figcaption>
    <div
      class="overflow-x-auto rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      role="region"
      :aria-label="t('integrations.google_sheets.row_preview_title')"
      :tabindex="expanded ? 0 : undefined"
    >
      <table class="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th
              v-for="column in columns"
              :key="column.key"
              scope="col"
              class="whitespace-nowrap border border-neutral-200 bg-neutral-100 px-2 py-1 text-start font-medium"
            >
              {{ column.header }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.number">
            <td
              v-for="column in columns"
              :key="column.key"
              class="whitespace-nowrap border border-neutral-200 px-2 py-1"
              :class="column.shared ? 'bg-neutral-50 text-neutral-500' : 'text-neutral-800'"
            >
              {{ column.cell(row.number) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="mt-2 text-xs text-neutral-500">
      {{ t('integrations.google_sheets.row_preview_caption') }}
    </p>
    <UButton
      v-if="columnCount > columnLimit"
      class="mt-2 min-h-11"
      color="neutral"
      variant="link"
      size="xs"
      :aria-expanded="expanded"
      :label="expanded
        ? t('integrations.google_sheets.row_preview_show_less')
        : t('integrations.google_sheets.row_preview_show_all', { count: columnCount })"
      @click="emit('update:expanded', !expanded)"
    />
  </figure>
</template>

<script setup>
defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  columnCount: { type: Number, required: true },
  columnLimit: { type: Number, required: true },
  expanded: { type: Boolean, default: false },
})
const emit = defineEmits(['update:expanded'])
const { t } = useI18n()
</script>
