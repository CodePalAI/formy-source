<template>
  <div
    role="alert"
    class="flex flex-col items-center gap-3 rounded-xl border border-red-200 bg-red-50/50 px-6 py-10 text-center"
  >
    <UIcon name="i-heroicons-exclamation-triangle" class="h-9 w-9 text-red-500" aria-hidden="true" />
    <div>
      <h2 class="text-base font-semibold text-ink-900">{{ title }}</h2>
      <p class="mt-1 text-sm text-ink-600">{{ description || $t('common.load_error_description') }}</p>
    </div>
    <UButton
      color="neutral"
      variant="outline"
      icon="i-heroicons-arrow-path"
      :label="$t('common.retry')"
      :loading="loading"
      @click="$emit('retry')"
    />
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  loading: { type: Boolean, default: false },
})

defineEmits(['retry'])
</script>
