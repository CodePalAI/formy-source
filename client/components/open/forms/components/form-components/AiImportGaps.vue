<template>
  <!--
    The pages of an attached document that generation could not read.

    A form copied from a long file used to stop early without a word, and the
    author found out only by comparing it against the paper. This names the
    file and the pages, and says how to add them, while the gap is still easy
    to fill.

    Body only, like AiAutoDecisions: the entry-notice modal owns the heading
    and the single way out.
  -->
  <ul
    v-if="lines.length > 0"
    class="space-y-1.5 text-sm leading-6 text-ink-700"
    data-testid="ai-import-gaps"
  >
    <li
      v-for="(line, index) in lines"
      :key="index"
      :data-testid="`ai-import-gap-${index}`"
    >
      {{ line }}
    </li>
  </ul>
</template>

<script setup>
const workingFormStore = useWorkingFormStore()

const lines = computed(() => workingFormStore.aiImportReport?.lines ?? [])
</script>
