<template>
  <div
    class="space-y-4"
    data-testid="enterprise-console"
  >
    <BackofficeTabs
      :tabs="customerTabs"
      :label="t('admin.backoffice.nav.enterprise')"
      class="border-b border-neutral-200 dark:border-neutral-800"
      data-testid="enterprise-customer-tabs"
    />

    <NuxtPage />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeEnterpriseCustomers } from '~/composables/query/useBackofficeEnterprise.js'

/**
 * Admin → לקוחות ארגוניים. A tab for the list, one per customer, and one to
 * add a customer. Customers are few and each is a relationship with its own
 * contract, so each earns a tab of its own rather than a row to drill into.
 */
definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t } = useI18n()
useOpnSeoMeta({ title: t('admin.backoffice.enterprise.title') })

const { data } = useBackofficeEnterpriseCustomers()

const customerTabs = computed(() => [
  {
    to: '/admin/enterprise',
    label: t('admin.backoffice.enterprise.tabs.all'),
    icon: 'i-heroicons-building-office-2',
    exact: true,
    testId: 'enterprise-tab-all',
  },
  ...(data.value?.data || []).map((customer) => ({
    to: `/admin/enterprise/${encodeURIComponent(customer.slug)}`,
    label: customer.name,
    labelClass: 'max-w-64 truncate',
    title: customer.name,
    icon: 'i-heroicons-building-library',
    badge: customer.alert_level && customer.alert_level !== 'ok' ? '!' : null,
    badgeColor: customer.alert_level === 'warn' ? 'warning' : 'error',
    badgeLabel: customer.alert_level && customer.alert_level !== 'ok'
      ? t('admin.backoffice.enterprise.tabs.attention', { name: customer.name })
      : null,
    testId: `enterprise-tab-${customer.slug}`,
  })),
  {
    to: '/admin/enterprise/new',
    label: t('admin.backoffice.enterprise.tabs.new'),
    icon: 'i-heroicons-plus',
    exact: true,
    testId: 'enterprise-tab-new',
  },
])
</script>
