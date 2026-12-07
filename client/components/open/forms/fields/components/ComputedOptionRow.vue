<template>
  <div class="flex w-full items-baseline justify-between gap-2">
    <span>{{ option.name }}</span>
    <!--
      The example is the string the formatter actually produces for the current
      configuration, not authored copy, so it can never describe a format the
      field no longer uses. Numeric read-outs (`03:30`, `3.5`) are pinned LTR
      exactly as they are in the form.
    -->
    <span
      v-if="option.example"
      class="shrink-0 text-xs text-ink-500"
      :dir="option.dir || undefined"
    >{{ option.example }}</span>
  </div>
</template>

<script setup>
defineProps({
  option: {
    type: Object,
    required: true,
  },
})
</script>
