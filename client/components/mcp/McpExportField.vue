<template>
  <div class="min-w-0 border-s-2 border-ink-200 ps-3">
    <p class="whitespace-pre-wrap text-sm font-medium text-ink-900 [overflow-wrap:anywhere]">
      <bdi>{{ field.name === '' ? t('mcp.approval.export.empty_name') : field.name }}</bdi>
    </p>
    <p class="mt-1 text-xs text-ink-600 [overflow-wrap:anywhere]"><bdi dir="ltr" class="font-mono">{{ field.field_id }}</bdi></p>
    <dl class="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
      <div>
        <dt class="text-ink-500">{{ t('mcp.approval.export.field_type') }}</dt>
        <dd class="mt-1 text-ink-800">{{ t(`mcp.approval.export.field_types.${field.field_type}`) }}</dd>
      </div>
      <div>
        <dt class="text-ink-500">{{ t('mcp.approval.export.provenance') }}</dt>
        <dd class="mt-1 text-ink-800">{{ t(`mcp.approval.export.provenances.${field.provenance}`) }}</dd>
      </div>
      <div>
        <dt class="text-ink-500">{{ t('mcp.approval.export.required') }}</dt>
        <dd class="mt-1 text-ink-800">{{ t(field.required ? 'mcp.approval.values.true' : 'mcp.approval.values.false') }}</dd>
      </div>
      <div>
        <dt class="text-ink-500">{{ t('mcp.approval.export.hidden') }}</dt>
        <dd class="mt-1 text-ink-800">{{ t(field.hidden ? 'mcp.approval.values.true' : 'mcp.approval.values.false') }}</dd>
      </div>
    </dl>
  </div>
</template>

<script setup>
defineProps({ field: { type: Object, required: true } })
const { t } = useI18n()
</script>
