<template>
  <section
    v-if="result"
    class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
    :aria-label="t('admin.backoffice.users.bulk_result_title')"
    data-testid="users-bulk-result"
  >
    <div class="flex items-start gap-2">
      <Icon
        :name="failed.length ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-check-circle'"
        :class="failed.length ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1 space-y-1">
        <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">{{ result.message }}</p>
        <p
          v-if="result.unchanged"
          class="text-xs text-neutral-600 dark:text-neutral-300"
        >{{ t('admin.backoffice.users.bulk_already_verified', { count: result.unchanged }, result.unchanged) }}</p>
      </div>
      <UButton
        icon="i-heroicons-x-mark"
        color="neutral"
        variant="ghost"
        size="xs"
        :disabled="busy"
        :aria-label="t('admin.backoffice.users.dismiss_result')"
        @click="$emit('dismiss')"
      />
    </div>

    <details
      v-if="failed.length"
      open
      class="mt-3 border-t border-neutral-200 pt-2 dark:border-neutral-800"
    >
      <summary class="cursor-pointer rounded text-xs font-medium text-neutral-700 focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-neutral-200">
        {{ t('admin.backoffice.users.bulk_failed_accounts', { count: failed.length }, failed.length) }}
      </summary>
      <ul class="mt-2 max-h-52 space-y-2 overflow-y-auto text-xs">
        <li
          v-for="entry in failed"
          :key="entry.user.id"
          class="flex flex-wrap justify-between gap-x-4 gap-y-1"
        >
          <bdi
            dir="ltr"
            class="break-all font-medium text-neutral-800 dark:text-neutral-100"
          >{{ entry.user.email || `#${entry.user.id}` }}</bdi>
          <span class="text-red-700 dark:text-red-300">{{ entry.error }}</span>
        </li>
      </ul>
      <UButton
        class="mt-3"
        size="xs"
        color="neutral"
        variant="outline"
        :disabled="busy"
        data-testid="users-bulk-retry"
        @click="$emit('retry', failed.map(entry => entry.user))"
      >{{ t('admin.backoffice.users.bulk_retry_failed') }}</UButton>
    </details>
  </section>
</template>

<script setup>
const props = defineProps({
  result: { type: Object, default: null },
  busy: { type: Boolean, default: false },
})
defineEmits(['dismiss', 'retry'])

const { t } = useI18n()
const failed = computed(() => props.result?.failed || [])
</script>
