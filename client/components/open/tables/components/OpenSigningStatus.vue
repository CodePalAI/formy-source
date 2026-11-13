<template>
  <div class="flex items-center gap-1.5">
    <SigningStatusBadge :status="status" />
    <span
      v-if="waitingOn"
      class="truncate text-xs text-neutral-500"
      :title="waitingOn"
    >
      {{ waitingOn }}
    </span>
  </div>
</template>

<script setup>
import SigningStatusBadge from '~/components/signing/SigningStatusBadge.vue'

/**
 * A routed document's stage, in the submissions table.
 *
 * The badge alone answers "is this done"; the name beside it answers "who is
 * holding it up", which is the question an owner actually opens the dashboard
 * to ask.
 */
const props = defineProps({
  value: { type: [Object, String, null], default: null },
  // Bound on every cell by the table and the card list; see OpenText.vue.
  property: { type: Object, required: false, default: null },
})

const { t } = useI18n()

const signing = computed(() => (typeof props.value === 'object' ? props.value : null))

const status = computed(() => signing.value?.status || null)

const waitingOn = computed(() => {
  if (status.value !== 'in_progress') return null

  const current = (signing.value?.participants || []).filter(
    (participant) => participant.routing_order === signing.value.current_routing_order,
  )

  if (!current.length) return null

  return current.length === 1
    ? current[0].label || current[0].name || current[0].email
    : t('signing.waiting_on_count', { count: current.length })
})
</script>
