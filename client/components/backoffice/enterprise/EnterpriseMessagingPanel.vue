<template>
  <div class="space-y-4">
    <EnterpriseUsagePanel
      :customer="customer"
      :contract="contract"
      :step-up-required="stepUpRequired"
      metric="messages"
    />
    <UCard
      v-if="contract && messaging"
      data-testid="enterprise-messaging-cost"
    >
      <template #header>
        <h3 class="text-sm font-semibold">
          {{ t('admin.backoffice.enterprise.messaging.cost_title') }}
        </h3>
      </template>
      <p
        v-if="!channels.length"
        class="text-sm text-neutral-500"
        data-testid="enterprise-messaging-cost-empty"
      >
        {{ t('admin.backoffice.enterprise.messaging.empty') }}
      </p>
      <ul
        v-else
        class="divide-y divide-neutral-100 text-sm dark:divide-neutral-800"
      >
        <li
          v-for="[channel, row] in channels"
          :key="channel"
          class="flex flex-wrap justify-between gap-x-2 gap-y-0.5 py-2"
        >
          <span>{{ t(`admin.backoffice.enterprise.messaging.channel.${channel}`) }}</span>
          <span class="tabular-nums">
            {{ t('admin.backoffice.enterprise.messaging.channel_line', { count: number(row.messages, locale), segments: number(row.segments, locale), cost: money(row.cost_agorot, locale) }) }}
          </span>
        </li>
      </ul>
      <p class="mt-2 text-xs text-neutral-500">
        {{ t('admin.backoffice.enterprise.messaging.cost_note') }}
      </p>
    </UCard>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeEnterpriseProfitability } from '~/composables/query/useBackofficeEnterprise.js'
import { money, number } from '~/lib/backoffice/enterprise.js'
import EnterpriseUsagePanel from './EnterpriseUsagePanel.vue'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const { data: profit } = useBackofficeEnterpriseProfitability(computed(() => props.contract?.id || null))
const messaging = computed(() => profit.value?.messaging || null)
const channels = computed(() => Object.entries(messaging.value?.by_channel || {}))
</script>
