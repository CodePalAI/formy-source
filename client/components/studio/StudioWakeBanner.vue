<template>
  <!--
    One polite live region that stays on the page, so the words are read out
    when they appear rather than lost with a region inserted alongside them.
  -->
  <div role="status" aria-live="polite" aria-atomic="true" data-testid="studio-wake-status">
    <div
      v-if="state === 'waking'"
      class="mb-5 flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50/70 px-4 py-3"
      data-testid="studio-wake-banner"
    >
      <UIcon name="i-heroicons-arrow-path" class="mt-0.5 h-5 w-5 shrink-0 animate-spin text-brand-700 motion-reduce:animate-none" aria-hidden="true" />
      <div class="min-w-0 text-sm leading-6">
        <p class="font-semibold text-ink-900">
          {{ t('studio.power.waking_title') }}
        </p>
        <p class="text-ink-700">
          {{ t('studio.power.waking_body') }}
        </p>
      </div>
    </div>
    <p
      v-else-if="state === 'woke'"
      class="mb-5 flex items-center gap-2 text-sm font-medium text-emerald-800"
      data-testid="studio-wake-ready"
    >
      <UIcon name="i-heroicons-check-circle" class="h-5 w-5 shrink-0" aria-hidden="true" />
      {{ t('studio.power.ready') }}
    </p>
  </div>
</template>

<script setup>
/**
 * The studio's engine is starting (see `useStudioWake`): a quiet line above
 * the page, never in its way, since everything but a new render works while
 * it starts. Says "ready" for a moment once the wait is over.
 */
defineProps({
  state: { type: String, default: 'idle' },
})

const { t } = useI18n()
</script>
