<template>
  <div
    class="rounded-lg border border-dashed border-neutral-300 p-8 text-center dark:border-neutral-700"
    data-testid="enterprise-no-contract"
  >
    <UIcon
      name="i-heroicons-document-plus"
      class="mx-auto size-8 text-neutral-400"
      aria-hidden="true"
    />
    <p class="mt-2 text-sm font-medium text-neutral-800 dark:text-neutral-200">
      {{ t('admin.backoffice.enterprise.no_contract.title') }}
    </p>
    <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
      {{ t('admin.backoffice.enterprise.no_contract.description') }}
    </p>
    <UButton
      class="mt-4"
      size="sm"
      icon="i-heroicons-plus"
      :to="sectionPath(customer.slug, 'contract')"
    >
      {{ t('admin.backoffice.enterprise.no_contract.action') }}
    </UButton>
  </div>
</template>

<script setup>
import { sectionPath } from '~/lib/backoffice/enterprise.js'

defineProps({
  customer: { type: Object, required: true },
})

const { t } = useI18n()
</script>
