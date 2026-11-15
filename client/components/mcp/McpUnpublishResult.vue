<template>
  <McpLifecycleResult :result="result" :preview="preview" operation-type="forms.visibility" />
</template>

<script setup>
import McpLifecycleResult from '~/components/mcp/McpLifecycleResult.vue'

defineProps({ result: { type: Object, required: true }, preview: { type: Object, required: true } })
</script>
