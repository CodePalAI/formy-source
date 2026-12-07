<template>
  <div
    class="my-5 overflow-x-auto rounded-lg border border-ink-200 bg-white"
    tabindex="0"
    role="region"
    :aria-label="table.caption"
  >
    <table
      class="w-full border-collapse text-sm"
      :class="table.headers.length > 2 ? 'min-w-[38rem]' : ''"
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
            <DevRichText
              v-if="cellIndex === 0"
              :text="cell"
              tag="th"
              scope="row"
              class="p-3 text-start font-medium text-ink-900"
            />
            <DevRichText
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
// A table in the developer docs: header cells, row headers, the docs' markup in
// every cell, and a sideways scroll on a narrow screen rather than squeezed
// columns. The region is focusable so a keyboard can scroll it.
import DevRichText from '~/components/pages/developers/DevRichText.vue'

defineProps({
  // { caption, headers: string[], rows: string[][] }
  table: { type: Object, required: true },
})
</script>
