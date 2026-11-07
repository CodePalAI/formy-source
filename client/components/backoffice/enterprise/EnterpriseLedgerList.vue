<template>
  <div data-testid="enterprise-ledger">
    <p
      v-if="!entries.length"
      class="py-3 text-sm text-neutral-500 dark:text-neutral-400"
    >
      {{ t('admin.backoffice.enterprise.ledger.empty') }}
    </p>
    <div
      v-else
      class="overflow-x-auto"
    >
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-neutral-200 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            <th class="py-2 pe-3 text-start font-medium">
              {{ t('admin.backoffice.enterprise.ledger.when') }}
            </th>
            <th class="py-2 pe-3 text-start font-medium">
              {{ t('admin.backoffice.enterprise.ledger.operation') }}
            </th>
            <th class="py-2 pe-3 text-end font-medium">
              {{ t('admin.backoffice.enterprise.ledger.units') }}
            </th>
            <th class="hidden py-2 pe-3 text-start font-medium md:table-cell">
              {{ t('admin.backoffice.enterprise.ledger.user') }}
            </th>
            <th class="hidden py-2 pe-3 text-start font-medium lg:table-cell">
              {{ t('admin.backoffice.enterprise.ledger.workspace') }}
            </th>
            <th class="py-2 text-start font-medium">
              {{ t('admin.backoffice.enterprise.ledger.status') }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-neutral-100 dark:divide-neutral-800">
          <tr
            v-for="entry in entries"
            :key="entry.id"
            :class="entry.status === 'refunded' ? 'text-neutral-500' : ''"
          >
            <td class="whitespace-nowrap py-2 pe-3 text-xs">
              {{ dateTime(entry.created_at, locale) }}
            </td>
            <td class="py-2 pe-3">
              <span>{{ entry.operation_label || entry.operation }}</span>
              <span
                v-if="entry.meta?.pages"
                class="text-xs text-neutral-500"
              > · {{ t('admin.backoffice.enterprise.ledger.pages', { count: entry.meta.pages }, entry.meta.pages) }}</span>
            </td>
            <td
              class="py-2 pe-3 text-end tabular-nums"
              :class="entry.status === 'refunded' ? 'line-through' : 'font-medium'"
            >
              {{ number(entry.units, locale) }}
            </td>
            <td class="hidden py-2 pe-3 md:table-cell">
              <bdi>{{ entry.user ? (entry.user.name || entry.user.email) : '—' }}</bdi>
            </td>
            <td class="hidden py-2 pe-3 lg:table-cell">
              <bdi>{{ entry.workspace?.name || '—' }}</bdi>
            </td>
            <td class="py-2">
              <UBadge
                :color="entry.status === 'refunded' ? 'neutral' : 'primary'"
                variant="subtle"
                size="sm"
                :title="entry.refund_reason || undefined"
              >
                {{ t(`admin.backoffice.enterprise.ledger.status_${entry.status}`) }}
              </UBadge>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { dateTime, number } from '~/lib/backoffice/enterprise.js'

/** Charged and refunded units, newest first: who used what, where. */
defineProps({
  entries: { type: Array, default: () => [] },
})

const { t, locale } = useI18n()
</script>
