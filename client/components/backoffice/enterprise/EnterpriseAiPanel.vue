<template>
  <div class="space-y-4">
    <DocumentConversionNote
      v-if="contract"
      :limits="usage?.document_conversion"
      studio
    />
    <EnterpriseUsagePanel
      :customer="customer"
      :contract="contract"
      :step-up-required="stepUpRequired"
      metric="ai_units"
    />
  </div>
</template>

<script setup>
import EnterpriseUsagePanel from './EnterpriseUsagePanel.vue'
import DocumentConversionNote from '~/components/pages/forms/create/DocumentConversionNote.vue'
import { useBackofficeEnterpriseUsage } from '~/composables/query/useBackofficeEnterprise.js'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { data: usage } = useBackofficeEnterpriseUsage(computed(() => props.contract?.id || null))
</script>
