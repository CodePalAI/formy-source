<template>
  <p v-if="content.error" role="alert" class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
    {{ t('mcp.approval.errors.invalid_response') }}
  </p>
  <section v-else class="space-y-5" :aria-label="t(`${copyRoot}.result_title`)">
    <header>
      <h3 class="text-base font-semibold text-ink-950">{{ t(`${copyRoot}.result_title`) }}</h3>
      <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t(`${copyRoot}.result_help`) }}</p>
    </header>
    <dl class="grid grid-cols-3 gap-3 border-y border-ink-100 py-4">
      <div v-for="counter in ['targets', 'changes', 'unchanged']" :key="counter">
        <dt class="text-xs text-ink-600">{{ t(`${copyRoot}.result_counts.${counter}`) }}</dt>
        <dd class="mt-1 text-xl font-semibold tabular-nums text-ink-950">{{ content.result.counts[counter] }}</dd>
      </div>
    </dl>
    <ol class="space-y-4">
      <li v-for="(item, index) in content.result.items" :key="item.form_id" class="min-w-0 border-s-2 border-ink-200 ps-3 sm:ps-4">
        <p class="whitespace-pre-wrap break-words text-base font-medium text-ink-900"><bdi>{{ content.preview.targets[index].title }}</bdi></p>
        <p class="mt-2 text-sm text-ink-700">{{ t(`${copyRoot}.outcomes.${item.outcome}`) }}</p>
        <dl class="mt-3 grid grid-cols-2 gap-3 text-xs text-ink-600 sm:grid-cols-4">
          <div><dt>{{ t('mcp.approval.form_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ item.form_id }}</bdi></dd></div>
          <div><dt>{{ t('mcp.approval.workspace_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ item.workspace_id }}</bdi></dd></div>
          <div><dt>{{ t('mcp.approval.lifecycle.previous_revision') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ item.previous_revision }}</bdi></dd></div>
          <div><dt>{{ t('mcp.approval.lifecycle.recorded_revision') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ item.revision }}</bdi></dd></div>
          <div class="col-span-2 sm:col-span-4"><dt>{{ t('mcp.approval.lifecycle.etag') }}</dt><dd class="mt-1 break-all font-mono text-ink-900"><bdi dir="ltr">{{ item.etag }}</bdi></dd></div>
        </dl>
      </li>
    </ol>
  </section>
</template>

<script setup>
import { readMcpTrashPreview, readMcpTrashResult, readMcpVisibilityPreview, readMcpVisibilityResult } from '~/lib/mcp/approval-lifecycle.js'
import { sanitizeMcpError } from '~/lib/mcp/errors.js'

const props = defineProps({
  result: { type: Object, required: true }, preview: { type: Object, required: true },
  operationType: { type: String, required: true },
})
const { t } = useI18n()
const isVisibility = computed(() => props.operationType === 'forms.visibility')
const content = computed(() => {
  try {
    const readPreview = isVisibility.value ? readMcpVisibilityPreview : readMcpTrashPreview
    const readResult = isVisibility.value ? readMcpVisibilityResult : readMcpTrashResult
    const preview = readPreview(props.preview, props.operationType, 1)
    return { preview, result: readResult(props.result, preview), error: null }
  } catch (error) {
    return { preview: null, result: null, error: sanitizeMcpError(error) }
  }
})
const copyRoot = computed(() => {
  if (!isVisibility.value) return 'mcp.approval.lifecycle'
  return content.value.preview?.variant === 'publish' ? 'mcp.approval.publish' : 'mcp.approval.unpublish'
})
</script>
