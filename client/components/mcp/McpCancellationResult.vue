<template>
  <p v-if="content.error" role="alert" class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
    {{ t('mcp.approval.errors.invalid_response') }}
  </p>
  <section v-else class="space-y-5" :aria-label="t('mcp.approval.cancellation.result_title')">
    <header>
      <h3 class="text-base font-semibold text-ink-950">{{ t('mcp.approval.cancellation.result_title') }}</h3>
      <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.cancellation.result_help') }}</p>
      <p class="mt-3 text-sm font-medium leading-relaxed text-ink-900">{{ t(`mcp.approval.cancellation.outcomes.${content.result.outcome}`) }}</p>
    </header>
    <dl class="grid grid-cols-2 gap-4 border-y border-ink-100 py-4 text-sm">
      <div>
        <dt class="text-ink-600">{{ t('mcp.approval.cancellation.pending_approval_cancelled') }}</dt>
        <dd class="mt-1 text-ink-900">{{ t(`mcp.approval.values.${content.result.pending_approval_cancelled}`) }}</dd>
      </div>
      <div>
        <dt class="text-ink-600">{{ t('mcp.approval.cancellation.newly_cancelled_items') }}</dt>
        <dd class="mt-1 font-semibold tabular-nums text-ink-950"><bdi dir="ltr">{{ content.result.newly_cancelled_items }}</bdi></dd>
      </div>
    </dl>
    <section class="space-y-4" :aria-label="t('mcp.approval.cancellation.snapshot_title')">
      <h4 class="text-sm font-semibold text-ink-950">{{ t('mcp.approval.cancellation.snapshot_title') }}</h4>
      <dl class="space-y-3 text-sm">
        <div>
          <dt class="text-ink-600">{{ t('mcp.approval.cancellation.target_id') }}</dt>
          <dd class="mt-1 break-all font-mono text-xs text-ink-900"><bdi dir="ltr">{{ target.operation_id }}</bdi></dd>
        </div>
        <div>
          <dt class="text-ink-600">{{ t('mcp.approval.cancellation.target_type') }}</dt>
          <dd class="mt-1 text-ink-900">
            {{ t(`mcp.approval.operations.${target.operation_type.replaceAll('.', '_')}`) }}
            <bdi dir="ltr" class="mt-1 block break-all font-mono text-xs">{{ target.operation_type }}</bdi>
            <span class="mt-1 block text-xs">{{ t('mcp.approval.version', { version: target.operation_version }) }}</span>
          </dd>
        </div>
        <div>
          <dt class="text-ink-600">{{ t('mcp.approval.cancellation.snapshot_state') }}</dt>
          <dd class="mt-1 text-ink-900">{{ t(`mcp.approval.states.${target.state}`) }}</dd>
        </div>
        <div>
          <dt class="text-ink-600">{{ t('mcp.approval.cancellation.target_cancel_requested') }}</dt>
          <dd class="mt-1 text-ink-900">{{ t(`mcp.approval.values.${target.cancel_requested}`) }}</dd>
        </div>
      </dl>
      <dl class="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
        <div v-for="counter in counters" :key="counter">
          <dt class="text-xs text-ink-600">{{ t(`mcp.approval.counts.${counter}`) }}</dt>
          <dd class="mt-1 font-semibold tabular-nums text-ink-950"><bdi dir="ltr">{{ target[counter] }}</bdi></dd>
        </div>
      </dl>
      <details v-if="target.outcomes.length" class="border-t border-ink-100 pt-3">
        <summary class="min-h-11 cursor-pointer text-sm font-medium text-ink-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
          {{ t('mcp.approval.cancellation.snapshot_outcomes_title') }}
        </summary>
        <p class="mb-3 text-xs leading-relaxed text-ink-600">{{ t('mcp.approval.outcomes_help') }}</p>
        <ol class="space-y-2">
          <li v-for="outcome in target.outcomes" :key="outcome.item_id" class="text-sm text-ink-700">
            <bdi dir="ltr" class="font-mono text-xs">#{{ outcome.item_id }}</bdi>
            {{ t(`mcp.approval.states.${outcome.state}`) }}
            <span v-if="outcome.code"> · {{ t(`mcp.approval.outcome_codes.${outcome.code}`) }}</span>
          </li>
        </ol>
        <p v-if="target.outcomes_truncated" class="mt-3 text-xs text-ink-600">{{ t('mcp.approval.outcomes_truncated') }}</p>
      </details>
      <div v-if="target.artifact_ids.length" class="space-y-2">
        <h5 class="text-sm font-medium text-ink-800">{{ t('mcp.approval.cancellation.snapshot_artifacts') }}</h5>
        <p class="text-xs leading-relaxed text-ink-600">{{ t('mcp.approval.cancellation.snapshot_artifacts_help') }}</p>
        <ul class="space-y-2">
          <li v-for="id in target.artifact_ids" :key="id" class="break-all font-mono text-xs text-ink-900"><bdi dir="ltr">{{ id }}</bdi></li>
        </ul>
      </div>
    </section>
    <p class="text-sm leading-relaxed text-amber-950">{{ t('mcp.approval.cancellation.warnings.no_rollback') }}</p>
  </section>
</template>

<script setup>
import { readMcpCancellationResult } from '~/lib/mcp/cancellation-result.js'
import { sanitizeMcpError } from '~/lib/mcp/errors.js'

const props = defineProps({ result: { type: Object, required: true }, preview: { type: Object, required: true } })
const { t } = useI18n()
const counters = ['total', 'completed', 'accepted', 'failed', 'uncertain']
const content = computed(() => {
  try {
    return { result: readMcpCancellationResult(props.result, props.preview), error: null }
  } catch (error) {
    return { result: null, error: sanitizeMcpError(error) }
  }
})
const target = computed(() => content.value.result?.target_receipt_at_commit)
</script>
