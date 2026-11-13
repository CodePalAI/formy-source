<template>
  <div class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">
    <p class="font-semibold">{{ t('mcp.error_title') }}</p>
    <p class="mt-1 leading-relaxed">{{ t(mcpErrorKey(error)) }}</p>
    <UButton
      v-if="retry"
      class="mt-3 min-h-11"
      color="neutral"
      variant="outline"
      :loading="loading"
      :label="t('mcp.retry')"
      @click="$emit('retry')"
    />
  </div>
</template>

<script setup>
import { mcpErrorKey } from '~/lib/mcp/errors.js'

defineProps({
  error: { type: Object, required: true },
  retry: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
})
defineEmits(['retry'])
const { t } = useI18n()
</script>
