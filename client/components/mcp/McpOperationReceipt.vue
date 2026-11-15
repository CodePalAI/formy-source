<template>
  <section class="auth-card space-y-5 p-5 sm:p-7" aria-labelledby="mcp-receipt-title">
    <header>
      <h2 id="mcp-receipt-title" ref="heading" tabindex="-1" class="text-lg font-semibold text-ink-950 focus:outline-none">
        {{ t(isCancellation ? 'mcp.approval.cancellation.command_receipt_title' : 'mcp.approval.receipt_title') }}
      </h2>
      <p role="status" class="mt-2 text-base font-semibold text-ink-900">{{ t(`mcp.approval.states.${receipt.state}`) }}</p>
      <p class="mt-2 text-sm leading-relaxed text-ink-700">{{ t(isCancellation ? 'mcp.approval.cancellation.command_state_help' : `mcp.approval.state_help.${receipt.state}`) }}</p>
    </header>
    <dl class="grid grid-cols-2 gap-4 border-y border-ink-100 py-4 sm:grid-cols-5">
      <div v-for="counter in counters" :key="counter">
        <dt class="text-xs text-ink-600">{{ t(`mcp.approval.counts.${counter}`) }}</dt>
        <dd class="mt-1 text-xl font-semibold tabular-nums text-ink-950">{{ receipt[counter] }}</dd>
      </div>
    </dl>
    <p class="text-xs leading-relaxed text-ink-500">{{ t(isCancellation ? 'mcp.approval.cancellation.command_receipt_help' : 'mcp.approval.receipt_counts_help') }}</p>
    <p v-if="receipt.cancel_requested" class="text-sm leading-relaxed text-amber-950">{{ t(isCancellation ? 'mcp.approval.cancellation.command_cancel_requested' : 'mcp.approval.cancellation_requested') }}</p>
    <details v-if="receipt.outcomes.length" class="rounded-lg border border-ink-200 p-3">
      <summary class="min-h-11 cursor-pointer text-sm font-medium text-ink-800">{{ t('mcp.approval.outcomes_title') }}</summary>
      <p class="mb-3 text-xs leading-relaxed text-ink-600">{{ t('mcp.approval.outcomes_help') }}</p>
      <ol class="max-h-80 space-y-3 overflow-auto">
        <li v-for="outcome in receipt.outcomes" :key="outcome.item_id" class="text-sm text-ink-700">
          <bdi class="font-mono text-xs">#{{ outcome.item_id }}</bdi>
          {{ t(`mcp.approval.states.${outcome.state}`) }}
          <span v-if="outcome.code"> — {{ t(`mcp.approval.outcome_codes.${outcome.code}`) }}</span>
        </li>
      </ol>
      <p v-if="receipt.outcomes_truncated" class="mt-3 text-xs text-ink-600">{{ t('mcp.approval.outcomes_truncated') }}</p>
    </details>
    <p v-if="receipt.artifact_ids.length" class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.artifacts_unavailable') }}</p>
    <p class="rounded-lg border border-ink-200 bg-ink-50 p-3 text-sm leading-relaxed text-ink-700">{{ t('mcp.approval.receipt_no_polling') }}</p>
    <dl class="space-y-2 text-xs text-ink-500">
      <div><dt>{{ t(isCancellation ? 'mcp.approval.cancellation.command_id' : 'mcp.approval.operation_id') }}</dt><dd><bdi dir="ltr" class="break-all font-mono">{{ receipt.operation_id }}</bdi></dd></div>
      <div><dt>{{ t('mcp.approval.operation_type') }}</dt><dd><bdi dir="ltr" class="break-all font-mono">{{ receipt.operation_type }}</bdi> · {{ t('mcp.approval.version', { version: receipt.operation_version }) }}</dd></div>
    </dl>
  </section>
</template>

<script setup>
const props = defineProps({ receipt: { type: Object, required: true } })
const { t } = useI18n()
const isCancellation = computed(() => props.receipt.operation_type === 'operations.cancel' && props.receipt.operation_version === 1)
const heading = ref(null)
const counters = ['total', 'completed', 'accepted', 'failed', 'uncertain']
onMounted(() => heading.value?.focus())
</script>
