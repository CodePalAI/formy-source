<template>
  <div
    class="overflow-x-auto rounded-lg border border-ink-200 bg-white"
    tabindex="0"
    role="region"
    :aria-label="table.caption"
  >
    <table
      class="w-full border-collapse text-sm"
      :class="table.headers.length > 4 ? 'min-w-[46rem]' : table.headers.length > 2 ? 'min-w-[34rem]' : ''"
    >
      <caption class="sr-only">
        {{ table.caption }}
      </caption>
      <thead class="bg-surface-muted text-ink-700">
        <tr>
          <th
            v-for="header in table.headers"
            :key="header"
            scope="col"
            class="border-b border-ink-200 p-3 text-start font-semibold"
          >
            {{ header }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, rowIndex) in table.rows"
          :key="rowIndex"
          class="border-b border-ink-100 align-top last:border-b-0"
        >
          <template
            v-for="(cell, cellIndex) in row"
            :key="cellIndex"
          >
            <GuideRichText
              v-if="cellIndex === 0"
              :text="cell"
              tag="th"
              scope="row"
              class="p-3 text-start font-semibold text-ink-900"
            />
            <GuideRichText
              v-else
              :text="cell"
              tag="td"
              class="p-3 leading-6 text-ink-700"
            />
          </template>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
// A table in a workflow guide: what goes where, plans, the chain at a glance.
// Header cells, row headers, the guides' markup in every cell, and a sideways
// scroll on a narrow phone rather than squeezed columns.
import GuideRichText from '~/components/pages/guides/GuideRichText.vue'

defineProps({
  // { caption, headers: string[], rows: string[][] }
  table: { type: Object, required: true },
})
</script>
