<template>
  <div class="space-y-5">
    <header>
      <h3 class="text-base font-semibold text-ink-950">{{ t('mcp.approval.operations.operations_cancel') }}</h3>
      <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.not_executed') }}</p>
    </header>
    <dl class="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
      <div class="min-w-0 sm:col-span-2">
        <dt class="text-ink-600">{{ t('mcp.approval.cancellation.target_id') }}</dt>
        <dd class="mt-1 break-all font-mono text-xs text-ink-900"><bdi dir="ltr">{{ preview.target_operation_id }}</bdi></dd>
      </div>
      <div class="min-w-0">
        <dt class="text-ink-600">{{ t('mcp.approval.cancellation.target_type') }}</dt>
        <dd class="mt-1 text-ink-900">
          {{ t(`mcp.approval.operations.${preview.target_operation_type.replaceAll('.', '_')}`) }}
          <bdi dir="ltr" class="mt-1 block break-all font-mono text-xs">{{ preview.target_operation_type }}</bdi>
          <span class="mt-1 block text-xs">{{ t('mcp.approval.version', { version: preview.target_operation_version }) }}</span>
        </dd>
      </div>
      <div>
        <dt class="text-ink-600">{{ t('mcp.approval.cancellation.observed_state') }}</dt>
        <dd class="mt-1 text-ink-900">{{ t(`mcp.approval.states.${preview.observed_state}`) }}</dd>
      </div>
      <div>
        <dt class="text-ink-600">{{ t('mcp.approval.cancellation.source_mode') }}</dt>
        <dd class="mt-1 text-ink-900">{{ t(`mcp.approval.cancellation.source_modes.${preview.source_proof_mode}`) }}</dd>
      </div>
      <div>
        <dt class="text-ink-600">{{ t('mcp.approval.cancellation.pending_approval_included') }}</dt>
        <dd class="mt-1 text-ink-900">{{ t(`mcp.approval.values.${preview.pending_approval_included}`) }}</dd>
      </div>
    </dl>
    <section class="space-y-3 border-y border-ink-100 py-4">
      <dl class="grid grid-cols-2 gap-4">
        <div v-for="counter in ['planned_items', 'max_unstarted_items']" :key="counter">
          <dt class="text-xs leading-relaxed text-ink-600">{{ t(`mcp.approval.cancellation.${counter}`) }}</dt>
          <dd class="mt-1 text-lg font-semibold tabular-nums text-ink-950"><bdi dir="ltr">{{ preview[counter] }}</bdi></dd>
        </div>
      </dl>
      <p class="text-sm leading-relaxed text-ink-600">{{ t(`mcp.approval.cancellation.${preview.source_proof_mode}_help`) }}</p>
      <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.cancellation.bounds_help') }}</p>
    </section>
    <section class="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
      <h4 class="font-semibold">{{ t('mcp.approval.cancellation.warnings_title') }}</h4>
      <ul class="mt-3 list-disc space-y-2 ps-5">
        <li v-for="warning in preview.warnings" :key="warning">{{ t(`mcp.approval.cancellation.warnings.${warning}`) }}</li>
      </ul>
    </section>
    <div class="space-y-2 text-sm">
      <p class="text-ink-600">{{ t('mcp.approval.cancellation.horizon') }}</p>
      <time :datetime="preview.expires_no_later_than" class="block text-ink-900">
        <bdi dir="ltr" class="break-all font-mono text-xs">{{ preview.expires_no_later_than }}</bdi>
      </time>
      <p class="leading-relaxed text-ink-600">{{ t('mcp.approval.cancellation.horizon_help') }}</p>
    </div>
  </div>
</template>

<script setup>
defineProps({ preview: { type: Object, required: true } })
const { t } = useI18n()
</script>
