<template>
  <div
    class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-ink-200/70 bg-ink-50 px-4 py-3"
    data-testid="review-paused"
  >
    <UIcon name="i-heroicons-pause-circle" class="h-5 w-5 shrink-0 text-ink-500" aria-hidden="true" />
    <div class="min-w-[14rem] flex-1">
      <p class="text-sm font-semibold text-ink-900">{{ t('review.paused.title') }}</p>
      <p class="text-sm leading-6 text-ink-600">{{ t('review.paused.body') }}</p>
    </div>
    <UButton
      color="neutral"
      variant="outline"
      size="sm"
      icon="i-heroicons-arrow-path"
      class="min-h-11"
      :loading="checking"
      :label="t('review.paused.refresh')"
      data-testid="review-paused-refresh"
      @click="emit('refresh')"
    />
  </div>
</template>

<script setup>
/**
 * New checks wait while Studio's power switch is off. A calm line above the
 * page, not an error: the queue and every review stay open to read, edit and
 * decide on, and the switch may come back on while the page is read.
 */
defineProps({
  checking: { type: Boolean, default: false },
})

const emit = defineEmits(['refresh'])
const { t } = useI18n()
</script>
