<template>
  <section class="border-t border-neutral-200 pt-4 mt-4 first:border-t-0 first:pt-0 first:mt-0">
    <h3 class="font-semibold text-sm text-neutral-900">
      {{ title }}
    </h3>
    <p
      v-if="subtitle"
      class="text-xs text-neutral-500 mb-3"
    >
      {{ subtitle }}
    </p>
    <div :class="subtitle ? '' : 'mt-3'">
      <slot />
    </div>
  </section>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
})
</script>
