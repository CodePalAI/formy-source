<template>
  <div class="relative overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
    <table
      class="w-full border-collapse text-sm"
      :class="minWidth"
    >
      <caption
        v-if="caption"
        class="sr-only"
      >
        {{ caption }}
      </caption>
      <thead class="bg-neutral-50 dark:bg-neutral-900">
        <tr>
          <th
            v-for="column in columns"
            :key="column.key"
            scope="col"
            class="whitespace-nowrap border-b border-neutral-200 px-3 py-2 text-start text-xs font-medium text-neutral-500 dark:border-neutral-800 dark:text-neutral-400"
            :class="column.headerClass"
          >
            <span :class="{ 'sr-only': column.hideLabel }">{{ column.label }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <template v-if="rows.length">
          <template
            v-for="(row, index) in rows"
            :key="rowKey(row, index)"
          >
            <tr
              class="border-b border-neutral-100 last:border-b-0 dark:border-neutral-900"
              :class="rowClass?.(row)"
            >
              <td
                v-for="column in columns"
                :key="column.key"
                class="px-3 py-2.5 align-top text-neutral-800 dark:text-neutral-200"
                :class="column.class"
              >
                <slot
                  :name="column.key"
                  :row="row"
                >
                  {{ row[column.key] }}
                </slot>
              </td>
            </tr>
            <tr
              v-if="$slots['row-detail'] && isExpanded?.(row)"
              class="border-b border-neutral-100 bg-neutral-50/70 dark:border-neutral-900 dark:bg-neutral-900/40"
            >
              <td
                :colspan="columns.length"
                class="px-3 py-3"
              >
                <slot
                  name="row-detail"
                  :row="row"
                />
              </td>
            </tr>
          </template>
        </template>
        <tr v-else>
          <td
            :colspan="columns.length"
            class="px-3 py-6 text-center text-sm text-neutral-500"
          >
            <slot name="empty">
              {{ emptyText }}
            </slot>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, default: () => [] },
  emptyText: { type: String, default: '' },
  caption: { type: String, default: '' },
  minWidth: { type: String, default: 'min-w-[40rem]' },
  rowKey: { type: Function, default: (row, index) => row?.id ?? index },
  rowClass: { type: Function, default: null },
  isExpanded: { type: Function, default: null },
})
</script>
