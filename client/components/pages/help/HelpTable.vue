<template>
  <div
    class="overflow-x-auto rounded-lg border border-ink-200 bg-white"
    tabindex="0"
    role="region"
    :aria-label="table.caption"
  >
    <table class="w-full min-w-[32rem] border-collapse text-sm">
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
            <HelpRichText
              v-if="cellIndex === 0"
              :text="cell"
              tag="th"
              scope="row"
              class="p-3 text-start font-semibold text-ink-900"
            />
            <HelpRichText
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
// A table of an article's limits or values: header cells, row headers, and the
// same markup as the article text in every cell. It scrolls sideways on a
// narrow phone rather than squeezing the columns.
import HelpRichText from '~/components/pages/help/HelpRichText.vue'

defineProps({
  // { caption, headers: string[], rows: string[][] }
  table: { type: Object, required: true },
})
</script>
