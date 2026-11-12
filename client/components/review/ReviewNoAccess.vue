<template>
  <div
    class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-12 text-center"
    data-testid="review-no-access"
  >
    <span class="flex h-12 w-12 items-center justify-center rounded-xl bg-ink-50 text-ink-500 ring-1 ring-inset ring-ink-200" aria-hidden="true">
      <UIcon :name="failed ? 'i-heroicons-signal-slash' : 'i-heroicons-lock-closed'" class="h-6 w-6" />
    </span>
    <h1 class="mt-4 text-lg font-semibold text-ink-900">
      {{ failed ? t('review.access.failed_title') : t('review.access.denied_title') }}
    </h1>
    <p class="mt-1.5 text-sm leading-6 text-ink-600">
      {{ failed ? t('review.access.failed_body') : t('review.access.denied_body') }}
    </p>
    <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
      <UButton
        v-if="failed"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :loading="retrying"
        :label="t('common.retry')"
        @click="emit('retry')"
      />
      <UButton :to="{ name: 'home' }" color="neutral" :variant="failed ? 'ghost' : 'outline'" :label="t('review.access.back')" />
    </div>
  </div>
</template>

<script setup>
/**
 * The checker is not open here. A calm statement rather than an error: this
 * workspace simply does not have it. A check that could not be made at all is
 * the one case worth a retry.
 */
defineProps({
  failed: { type: Boolean, default: false },
  retrying: { type: Boolean, default: false },
})

const emit = defineEmits(['retry'])

const { t } = useI18n()
</script>
