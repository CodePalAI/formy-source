<template>
  <div
    v-if="view === 'grid'"
    class="flex min-h-72 flex-col gap-4 rounded-xl border border-ink-200 bg-white p-4 sm:p-5"
    aria-hidden="true"
  >
    <div class="flex items-start justify-between">
      <USkeleton class="h-11 w-11 rounded-xl" />
      <USkeleton class="h-7 w-7 rounded-lg" />
    </div>
    <USkeleton class="h-10 w-3/4" />
    <USkeleton class="h-3.5 w-2/5" />
    <USkeleton class="mt-auto h-16 w-full rounded-lg" />
    <div class="flex gap-2">
      <USkeleton class="h-8 flex-1 rounded-lg" />
      <USkeleton class="h-8 flex-1 rounded-lg" />
    </div>
  </div>

  <div
    v-else
    class="flex flex-col gap-3 rounded-xl border border-ink-200 bg-white p-4 xl:flex-row xl:items-center"
    aria-hidden="true"
  >
    <!-- Title row -->
    <div class="flex min-w-0 flex-1 items-center gap-2.5">
      <USkeleton class="h-5 w-5 shrink-0 rounded-md" />
      <USkeleton class="h-11 w-11 shrink-0 rounded-xl" />
      <div class="flex-1">
        <USkeleton class="h-5 w-3/4" />
        <USkeleton class="mt-2 h-4 w-1/2" />
      </div>
    </div>

    <!-- Stats cluster -->
    <div class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-3 xl:border-0 xl:pt-0">
      <div class="flex items-center gap-2.5 rounded-lg bg-ink-50/70 px-2.5 py-1 ring-1 ring-ink-100/70">
        <div class="flex items-center gap-1">
          <USkeleton class="h-4 w-4" />
          <USkeleton class="h-3.5 w-5" />
        </div>
        <span class="h-3.5 w-px bg-ink-200/70" aria-hidden="true" />
        <div class="flex items-center gap-1">
          <USkeleton class="h-4 w-4" />
          <USkeleton class="h-3.5 w-5" />
        </div>
      </div>
      <USkeleton class="ms-auto h-9 w-32 rounded-md" />
    </div>
  </div>
</template>

<script setup>
defineProps({
  view: {
    type: String,
    default: 'list',
  },
})
</script>
