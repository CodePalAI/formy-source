<template>
  <div class="min-w-0 text-sm leading-relaxed text-ink-800 [overflow-wrap:anywhere]">
    <span v-if="value.kind === 'absent'" class="italic text-ink-500">{{ t('mcp.approval.values.absent') }}</span>
    <span v-else-if="value.kind === 'null'" class="italic text-ink-500">{{ t('mcp.approval.values.null') }}</span>
    <template v-else-if="value.kind === 'text'">
      <span v-if="value.text === ''" class="italic text-ink-500">{{ t('mcp.approval.values.empty_text') }}</span>
      <bdi v-else class="whitespace-pre-wrap">{{ value.text }}</bdi>
    </template>
    <span v-else-if="value.kind === 'boolean'">{{ t(value.value ? 'mcp.approval.values.true' : 'mcp.approval.values.false') }}</span>
    <bdi v-else-if="value.kind === 'integer' || value.kind === 'decimal'" dir="ltr" class="font-mono">{{ value.value }}</bdi>
    <template v-else-if="value.kind === 'references'">
      <p v-if="!value.values.length" class="italic text-ink-500">{{ t('mcp.approval.values.no_references') }}</p>
      <ul v-else class="space-y-1">
        <li v-for="reference in value.values" :key="reference"><bdi dir="ltr" class="font-mono text-xs">{{ reference }}</bdi></li>
      </ul>
    </template>
    <template v-else-if="value.kind === 'options'">
      <p v-if="!value.values.length" class="italic text-ink-500">{{ t('mcp.approval.values.no_options') }}</p>
      <ul v-else class="space-y-2">
        <li v-for="option in value.values" :key="option.id">
          <bdi>{{ option.name }}</bdi>
          <bdi dir="ltr" class="ms-2 font-mono text-xs text-ink-500">({{ option.id }})</bdi>
        </li>
      </ul>
    </template>
    <template v-else-if="value.kind === 'lines'">
      <p class="mb-2 text-xs font-medium text-ink-500">{{ t(`mcp.approval.value_formats.${value.format}`) }}</p>
      <ol class="list-inside list-decimal space-y-2">
        <li v-for="(line, index) in value.values" :key="index"><bdi class="whitespace-pre-wrap">{{ line }}</bdi></li>
      </ol>
    </template>
    <p v-else role="alert" class="text-red-900">{{ t('mcp.approval.errors.unsupported_preview') }}</p>
  </div>
</template>

<script setup>
defineProps({ value: { type: Object, required: true } })
const { t } = useI18n()
</script>
