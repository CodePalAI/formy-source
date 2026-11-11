<template>
  <div
    class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-12 text-center"
    :data-testid="paused ? 'studio-paused' : 'studio-no-access'"
  >
    <span class="flex h-12 w-12 items-center justify-center rounded-xl bg-ink-50 text-ink-500 ring-1 ring-inset ring-ink-200" aria-hidden="true">
      <UIcon :name="copy.icon" class="h-6 w-6" />
    </span>
    <h1 class="mt-4 text-lg font-semibold text-ink-900">
      {{ copy.title }}
    </h1>
    <p class="mt-1.5 text-sm leading-6 text-ink-600">
      {{ copy.body }}
    </p>
    <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
      <UButton
        v-if="paused || failed"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :loading="retrying"
        :label="paused ? t('studio.access.paused_check') : t('common.retry')"
        @click="emit('retry')"
      />
      <UButton
        :to="{ name: 'home' }"
        color="neutral"
        :variant="paused || failed ? 'ghost' : 'outline'"
        :label="t('studio.access.back')"
      />
    </div>
  </div>
</template>

<script setup>
/**
 * The studio is not available here. A calm statement rather than an error:
 * nothing went wrong, this workspace simply does not have it. A check that
 * could not be made at all is the one case worth a retry — and a studio
 * closed for now by its power switch (`paused`), which says so in its own
 * words, keeps everything saved, and may open again while the page is read.
 */
import { computed } from 'vue'

const props = defineProps({
  failed: { type: Boolean, default: false },
  paused: { type: Boolean, default: false },
  retrying: { type: Boolean, default: false },
})

const emit = defineEmits(['retry'])

const { t } = useI18n()

const copy = computed(() => {
  if (props.paused) {
    return { icon: 'i-heroicons-pause-circle', title: t('studio.access.paused_title'), body: t('studio.access.paused_body') }
  }
  if (props.failed) {
    return { icon: 'i-heroicons-signal-slash', title: t('studio.access.failed_title'), body: t('studio.access.failed_body') }
  }
  return { icon: 'i-heroicons-lock-closed', title: t('studio.access.denied_title'), body: t('studio.access.denied_body') }
})
</script>
