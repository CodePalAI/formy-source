<template>
  <div class="space-y-5">
    <header>
      <h3 class="text-base font-semibold text-ink-950">{{ t(title) }}</h3>
      <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.not_executed') }}</p>
    </header>
    <dl class="grid grid-cols-3 gap-3 border-y border-ink-100 py-4">
      <div v-for="counter in ['targets', 'changes', 'unchanged']" :key="counter">
        <dt class="text-xs text-ink-600">{{ t(`${copyRoot}.preview_counts.${counter}`) }}</dt>
        <dd class="mt-1 text-xl font-semibold tabular-nums text-ink-950">{{ preview.counts[counter] }}</dd>
      </div>
    </dl>
    <section>
      <h4 class="mb-3 text-sm font-semibold text-ink-950">{{ t('mcp.approval.lifecycle.targets_title') }}</h4>
      <ol class="space-y-4">
        <li v-for="target in preview.targets" :key="target.form_id" class="min-w-0 border-s-2 border-ink-200 ps-3 sm:ps-4">
          <p class="whitespace-pre-wrap break-words text-base font-medium text-ink-900"><bdi>{{ target.title }}</bdi></p>
          <p class="mt-2 text-sm text-ink-700">{{ t(`${copyRoot}.transitions.${target.transition}`) }}</p>
          <dl class="mt-3 grid grid-cols-2 gap-3 text-xs text-ink-600 sm:grid-cols-4">
            <div><dt>{{ t('mcp.approval.form_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ target.form_id }}</bdi></dd></div>
            <div><dt>{{ t('mcp.approval.workspace_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ target.workspace_id }}</bdi></dd></div>
            <div><dt>{{ t('mcp.approval.expected_revision') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ target.expected_revision }}</bdi></dd></div>
            <div><dt>{{ t('mcp.approval.visibility') }}</dt><dd class="mt-1 text-ink-900">{{ t(`mcp.approval.visibilities.${target.visibility}`) }}</dd></div>
          </dl>
        </li>
      </ol>
    </section>
    <section class="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <h4 class="text-sm font-semibold text-amber-950">{{ t('mcp.approval.consequences_title') }}</h4>
      <ul class="mt-2 list-inside list-disc space-y-2 text-sm leading-relaxed text-amber-950">
        <li v-for="consequence in preview.consequences" :key="consequence">{{ t(`mcp.approval.consequences.${consequence}`) }}</li>
      </ul>
      <p v-if="preview.counts.changes === 0" class="mt-3 text-sm leading-relaxed text-amber-950">{{ t(`${copyRoot}.no_changes`) }}</p>
    </section>
    <p class="text-sm leading-relaxed text-ink-600">{{ t(`${copyRoot}.dependencies_help`) }}</p>
    <dl class="space-y-3 border-t border-ink-100 pt-4 text-sm">
      <div>
        <dt class="font-medium text-ink-800">{{ t('mcp.approval.monetary_cost') }}</dt>
        <dd class="mt-1 text-ink-600">{{ t('mcp.approval.cost_not_applicable') }}</dd>
      </div>
      <div>
        <dt class="font-medium text-ink-800">{{ t('mcp.approval.quota_impact') }}</dt>
        <dd class="mt-1 text-ink-600">{{ t(quota) }}</dd>
      </div>
    </dl>
  </div>
</template>

<script setup>
const props = defineProps({ preview: { type: Object, required: true } })
const { t } = useI18n()
const isVisibility = computed(() => props.preview.operation_type === 'forms.visibility')
const isPublish = computed(() => isVisibility.value && props.preview.variant === 'publish')
const copyRoot = computed(() => {
  if (!isVisibility.value) return 'mcp.approval.lifecycle'
  return isPublish.value ? 'mcp.approval.publish' : 'mcp.approval.unpublish'
})
const title = computed(() => isVisibility.value ? `${copyRoot.value}.title` : 'mcp.approval.operations.forms_trash')
// Publishing lists no quota delta, yet every form it makes public takes an active-form slot.
const quota = computed(() => isPublish.value && props.preview.counts.changes > 0
  ? 'mcp.approval.publish.quota_impact'
  : 'mcp.approval.no_quota_change')
</script>
