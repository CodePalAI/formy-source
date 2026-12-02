<template>
  <BackofficeTabs
    :tabs="items"
    :label="t('admin.backoffice.nav.emails')"
    class="border-b border-neutral-200 dark:border-neutral-800"
    data-testid="emails-section-nav"
  />
</template>

<script setup>
import { computed } from 'vue'

const { t } = useI18n()

const items = computed(() => [
  {
    key: 'log',
    to: '/admin/emails',
    icon: 'i-heroicons-inbox-stack',
    label: t('admin.backoffice.emails.nav_log'),
    exact: true,
  },
  {
    key: 'templates',
    to: '/admin/emails/templates',
    icon: 'i-heroicons-document-duplicate',
    label: t('admin.backoffice.email_templates.title'),
  },
  {
    key: 'automations',
    to: '/admin/emails/automations',
    icon: 'i-heroicons-rectangle-stack',
    label: t('admin.backoffice.email_automations.title'),
  },
  {
    key: 'broadcasts',
    to: '/admin/emails/broadcasts',
    icon: 'i-heroicons-megaphone',
    label: t('admin.backoffice.email_broadcasts.title'),
  },
  {
    key: 'segments',
    to: '/admin/emails/segments',
    icon: 'i-heroicons-users',
    label: t('admin.backoffice.email_segments.title'),
  },
  {
    key: 'suppressions',
    to: '/admin/emails/suppressions',
    icon: 'i-heroicons-shield-exclamation',
    label: t('admin.backoffice.email_suppressions.title'),
  },
].map(item => ({ ...item, testId: `emails-nav-${item.key}` })))
</script>
