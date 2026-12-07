<template>
  <div class="space-y-5">
    <header>
      <h3 class="text-base font-semibold text-ink-950">{{ t('mcp.approval.operations.submissions_export') }}</h3>
      <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.not_executed') }}</p>
      <dl class="mt-4 grid grid-cols-2 gap-3 text-xs text-ink-600 sm:grid-cols-4">
        <div><dt>{{ t('mcp.approval.form_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.form_id }}</bdi></dd></div>
        <div><dt>{{ t('mcp.approval.workspace_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.workspace_id }}</bdi></dd></div>
        <div><dt>{{ t('mcp.approval.expected_revision') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.revision }}</bdi></dd></div>
        <div><dt>{{ t('mcp.approval.export.status') }}</dt><dd class="mt-1 text-ink-900">{{ t('mcp.approval.export.completed_only') }}</dd></div>
      </dl>
    </header>
    <dl class="grid grid-cols-3 gap-3 border-y border-ink-100 py-4">
      <div v-for="counter in ['row_count', 'bytes', 'redacted_cells']" :key="counter">
        <dt class="text-xs text-ink-600">{{ t(`mcp.approval.export.counts.${counter}`) }}</dt>
        <dd class="mt-1 text-xl font-semibold tabular-nums text-ink-950"><bdi dir="ltr">{{ preview[counter] }}</bdi></dd>
      </div>
    </dl>
    <section class="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
      <h4 class="font-semibold">{{ t('mcp.approval.export.snapshot_title') }}</h4>
      <p class="mt-2">{{ t('mcp.approval.export.snapshot_help') }}</p>
      <p class="mt-2">{{ t('mcp.approval.export.one_file_help') }}</p>
      <p v-if="preview.row_count === 0" class="mt-2">{{ t('mcp.approval.export.empty_capture') }}</p>
    </section>
    <section>
      <h4 class="text-sm font-semibold text-ink-950">{{ t('mcp.approval.export.selection_title') }}</h4>
      <details v-if="preview.selection.kind === 'ids'" class="mt-3 rounded-lg border border-ink-200 p-3 text-sm">
        <summary class="min-h-11 cursor-pointer font-medium text-ink-800">
          {{ t('mcp.approval.export.selected_ids', { count: preview.selection.submission_ids.length }) }}
        </summary>
        <p class="mb-3 text-ink-600">{{ t('mcp.approval.export.ids_help') }}</p>
        <ul class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <li v-for="id in preview.selection.submission_ids" :key="id"><bdi dir="ltr" class="font-mono text-xs">{{ id }}</bdi></li>
        </ul>
      </details>
      <div v-else class="mt-3 space-y-3">
        <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.query_help') }}</p>
        <p v-if="!preview.selection.filters.length" class="text-sm text-ink-600">{{ t('mcp.approval.export.no_filters') }}</p>
        <ol v-else class="space-y-3">
          <li v-for="(filter, index) in preview.selection.filters" :key="index" class="min-w-0 border-s-2 border-ink-200 ps-3 text-sm">
            <p class="whitespace-pre-wrap font-medium text-ink-900 [overflow-wrap:anywhere]"><bdi>{{ fieldName(filter.field_id) }}</bdi></p>
            <p class="mt-1 text-xs text-ink-600 [overflow-wrap:anywhere]"><bdi dir="ltr" class="font-mono">{{ filter.field_id }}</bdi></p>
            <p class="mt-2 text-ink-700">{{ t(`mcp.approval.export.operators.${filter.operator}`) }}</p>
            <dl v-if="filter.value" class="mt-2">
              <dt class="mb-1 text-xs text-ink-500">{{ t(`mcp.approval.export.scalar_kinds.${filter.value.kind}`) }}</dt>
              <dd>
                <time v-if="['date', 'timestamp'].includes(filter.value.kind)" :datetime="filter.value.value">
                  <bdi dir="ltr" class="font-mono text-xs">{{ filter.value.value }}</bdi>
                </time>
                <McpApprovalValue v-else :value="displayScalar(filter.value)" />
              </dd>
            </dl>
          </li>
        </ol>
        <dl v-if="preview.selection.created_at" class="space-y-3 rounded-lg border border-ink-200 p-3 text-sm">
          <div v-for="(value, boundary) in preview.selection.created_at" :key="boundary">
            <dt class="text-ink-600">{{ t(`mcp.approval.export.window.${boundary}`) }}</dt>
            <dd class="mt-1 text-ink-900 [overflow-wrap:anywhere]"><time :datetime="value"><bdi dir="ltr" class="font-mono text-xs">{{ value }}</bdi></time></dd>
          </div>
        </dl>
        <p v-else class="text-sm text-ink-600">{{ t('mcp.approval.export.no_window') }}</p>
      </div>
      <h5 class="mb-2 mt-4 text-xs font-medium text-ink-600">{{ t('mcp.approval.export.order_title') }}</h5>
      <p v-if="!preview.selection.order.length" class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.no_order') }}</p>
      <ol v-else class="list-inside list-decimal space-y-2 text-sm text-ink-800">
        <li v-for="(item, index) in preview.selection.order" :key="index" class="[overflow-wrap:anywhere]">
          <bdi>{{ fieldName(item.field_id) }}</bdi>
          <bdi dir="ltr" class="mx-2 font-mono text-xs text-ink-600">{{ item.field_id }}</bdi>
          <span>{{ t(`mcp.approval.export.directions.${item.direction}`) }}</span>
        </li>
      </ol>
    </section>
    <section>
      <h4 class="text-sm font-semibold text-ink-950">{{ t('mcp.approval.export.fields_title') }}</h4>
      <p class="mb-3 mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.fields_help') }}</p>
      <ol class="space-y-4">
        <li v-for="id in preview.field_ids" :key="id"><McpExportField :field="definitions.get(id)" /></li>
      </ol>
    </section>
    <section>
      <h4 class="text-sm font-semibold text-ink-950">{{ t('mcp.approval.export.references_title') }}</h4>
      <p class="mb-3 mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.references_help') }}</p>
      <p v-if="!additionalReferences.length" class="text-sm text-ink-600">{{ t('mcp.approval.export.no_references') }}</p>
      <ul v-else class="space-y-4">
        <li v-for="id in additionalReferences" :key="id"><McpExportField :field="definitions.get(id)" /></li>
      </ul>
      <p class="mt-3 text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.provenance_help') }}</p>
    </section>
    <section class="space-y-3 border-t border-ink-100 pt-4">
      <h4 class="text-sm font-semibold text-ink-950">{{ t('mcp.approval.export.file_title') }}</h4>
      <dl class="grid grid-cols-2 gap-3 text-sm">
        <div><dt class="text-ink-600">{{ t('mcp.approval.export.format') }}</dt><dd class="mt-1 text-ink-900">{{ t(`mcp.approval.export.formats.${preview.format}`) }}</dd></div>
        <div><dt class="text-ink-600">{{ t('mcp.approval.export.renderer_version') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.renderer_version }}</bdi></dd></div>
      </dl>
      <p class="text-sm leading-relaxed text-ink-600">{{ t(`mcp.approval.export.profile_help.${preview.format}`) }}</p>
      <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.redaction_help') }}</p>
      <dl class="space-y-3 text-sm">
        <div>
          <dt class="text-ink-600">{{ t('mcp.approval.export.captured_at') }}</dt>
          <dd class="mt-1 text-ink-900"><time :datetime="preview.captured_at"><bdi dir="ltr" class="font-mono text-xs">{{ preview.captured_at }}</bdi></time></dd>
        </div>
        <div>
          <dt class="text-ink-600">{{ t('mcp.approval.export.retention_seconds') }}</dt>
          <dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.retention_seconds }}</bdi></dd>
        </div>
        <div>
          <dt class="text-ink-600">{{ t('mcp.approval.export.expiry') }}</dt>
          <dd class="mt-1 text-ink-900"><time :datetime="preview.expires_no_later_than"><bdi dir="ltr" class="font-mono text-xs">{{ preview.expires_no_later_than }}</bdi></time></dd>
        </div>
      </dl>
      <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.expiry_help') }}</p>
      <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.export.access_help') }}</p>
    </section>
  </div>
</template>

<script setup>
import McpApprovalValue from '~/components/mcp/McpApprovalValue.vue'
import McpExportField from '~/components/mcp/McpExportField.vue'

const props = defineProps({ preview: { type: Object, required: true } })
const { t } = useI18n()
const definitions = computed(() => new Map(props.preview.definitions
  .flatMap(field => [field, ...field.children]).map(field => [field.field_id, field])))
const additionalReferences = computed(() => props.preview.referenced_field_ids.filter(id => !props.preview.field_ids.includes(id)))
const fieldName = id => definitions.value.get(id).name === '' ? t('mcp.approval.export.empty_name') : definitions.value.get(id).name
function displayScalar(value) {
  return value.kind === 'text' ? { kind: 'text', text: value.value } : value
}
</script>
