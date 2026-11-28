<template>
  <p v-if="content.error" role="alert" class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
    {{ t(content.error.code === 'unsupported_preview' ? 'mcp.approval.errors.unsupported_preview' : 'mcp.approval.errors.invalid_response') }}
  </p>
  <McpFormAuthoringPreview v-else-if="content.preview.kind === 'form_authoring'" :preview="content.preview" />
  <McpLifecyclePreview v-else-if="content.preview.kind === 'form_lifecycle'" :preview="content.preview" />
  <McpSubmissionExportPreview v-else-if="content.preview.kind === 'submission_export_snapshot'" :preview="content.preview" />
  <McpCancellationPreview v-else-if="content.preview.kind === 'operation_cancellation'" :preview="content.preview" />
</template>

<script setup>
import McpFormAuthoringPreview from '~/components/mcp/McpFormAuthoringPreview.vue'
import McpLifecyclePreview from '~/components/mcp/McpLifecyclePreview.vue'
import McpSubmissionExportPreview from '~/components/mcp/McpSubmissionExportPreview.vue'
import McpCancellationPreview from '~/components/mcp/McpCancellationPreview.vue'
import { readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { sanitizeMcpError } from '~/lib/mcp/errors.js'

const props = defineProps({ preview: { type: Object, required: true } })
const { t } = useI18n()
const content = computed(() => {
  try {
    return { preview: readMcpApprovalPreview(props.preview, props.preview?.operation_type, props.preview?.operation_version), error: null }
  } catch (error) {
    return { preview: null, error: sanitizeMcpError(error) }
  }
})
</script>
