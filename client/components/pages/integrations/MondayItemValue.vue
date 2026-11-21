<template>
  <span
    v-if="cell.kind === 'status'"
    class="inline-flex rounded-full bg-brand-50 px-2.5 text-[0.8125rem] font-medium leading-6 text-brand-700 ring-1 ring-inset ring-brand-100"
  >{{ cell.value }}</span>
  <span
    v-else-if="cell.kind === 'pdf'"
    class="inline-flex items-center gap-1.5 font-medium text-brand-700"
  >
    <UIcon
      name="i-heroicons-paper-clip"
      class="h-4 w-4 shrink-0"
      aria-hidden="true"
    />
    <span class="underline underline-offset-4">{{ cell.value }}</span>
  </span>
  <span
    v-else-if="cell.kind === 'ltr'"
    dir="ltr"
  >{{ cell.value }}</span>
  <span
    v-else
    class="font-semibold text-ink-900"
  >{{ cell.value }}</span>
</template>

<script setup>
// One value of the sample monday.com item in the guide's illustration,
// drawn the same way in the phone list and the wider board row.
defineProps({
  cell: { type: Object, required: true },
})
</script>
