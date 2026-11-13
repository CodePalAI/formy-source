<template>
  <div
    class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-12 text-center"
    data-testid="employees-no-access"
  >
    <span class="flex h-12 w-12 items-center justify-center rounded-xl bg-ink-50 text-ink-500 ring-1 ring-inset ring-ink-200" aria-hidden="true">
      <UIcon :name="failed ? 'i-heroicons-signal-slash' : 'i-heroicons-lock-closed'" class="h-6 w-6" />
    </span>
    <h1 class="mt-4 text-lg font-semibold text-ink-900">
      {{ failed ? t('employees.console.access_failed_title') : t('employees.console.no_access_title') }}
    </h1>
    <p class="mt-1.5 text-sm leading-6 text-ink-600">
      {{ failed ? t('employees.console.access_failed_body') : t('employees.console.no_access_body') }}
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
      <UButton
        :to="{ name: 'home' }"
        color="neutral"
        :variant="failed ? 'ghost' : 'outline'"
        :label="t('employees.console.back_home')"
      />
    </div>
  </div>
</template>

<script setup>
/**
 * Onboarding is not switched on for this workspace (or this member). Said
 * calmly: nothing broke. A check that could not be made is the one case
 * worth a retry.
 */
defineProps({
  failed: { type: Boolean, default: false },
  retrying: { type: Boolean, default: false },
})

const emit = defineEmits(['retry'])

const { t } = useI18n()
</script>
