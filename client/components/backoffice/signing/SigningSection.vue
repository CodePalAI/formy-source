<template>
  <section
    :id="`signing-section-${id}`"
    :aria-labelledby="`signing-section-heading-${id}`"
    class="signing-section scroll-mt-4 rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950"
  >
    <header class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pb-3 pt-4 sm:px-5 sm:pt-5">
      <div class="min-w-0 max-w-prose">
        <h2
          :id="`signing-section-heading-${id}`"
          tabindex="-1"
          class="text-lg font-semibold outline-none text-neutral-950 dark:text-neutral-50"
        >
          {{ title }}
        </h2>
        <p
          v-if="description"
          class="mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-400"
        >
          {{ description }}
        </p>
      </div>
      <div
        v-if="$slots.actions"
        class="flex shrink-0 flex-wrap items-center gap-2"
      >
        <slot name="actions" />
      </div>
    </header>
    <div class="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
      <slot />
    </div>
  </section>
</template>

<script setup>
defineProps({
  id: { type: String, required: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
})
</script>
