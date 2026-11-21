<template>
  <div
    v-if="items.length"
    class="flex flex-wrap items-center gap-1"
    :aria-label="ariaLabel"
  >
    <UTooltip
      v-for="item in items"
      :key="`${item.partner}:${item.status}`"
      :text="badgeText(item)"
    >
      <UBadge
        :color="partnerBadgeColor(item.status)"
        :variant="item.status === 'disconnected' ? 'outline' : 'subtle'"
        size="sm"
      >
        <span class="inline-flex items-center gap-1">
          <bdi dir="ltr">{{ partnerLabel(item.partner) }}</bdi>
          <span>{{ partnerStatusLabel(item.status) }}</span>
        </span>
      </UBadge>
    </UTooltip>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { partnerBadgeColor, partnerLabel, partnerStatusLabel } from '~/lib/backoffice/partner-connections.js'

const props = defineProps({
  connections: { type: Array, default: () => [] },
  label: { type: String, default: 'חיבורי שותפים' },
})

const items = computed(() => props.connections.filter((item) => item?.partner && item?.status))
const ariaLabel = computed(() => `${props.label}: ${items.value.map(badgeText).join(', ')}`)

function badgeText(item) {
  return `${partnerLabel(item.partner)} — ${partnerStatusLabel(item.status)}`
}
</script>
