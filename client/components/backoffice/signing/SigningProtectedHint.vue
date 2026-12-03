<template>
  <span class="inline-flex items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400">
    <UIcon
      name="i-heroicons-finger-print"
      class="size-3.5"
      aria-hidden="true"
    />
    {{ t('admin.signing_service.protected_hint') }}
  </span>
</template>

<script setup>
const { t } = useI18n()
</script>
