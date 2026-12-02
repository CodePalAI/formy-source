<template>
  <UCard data-testid="enterprise-readiness">
    <template #header>
      <h3 class="text-sm font-semibold">
        {{ t('admin.backoffice.enterprise.readiness.title') }}
      </h3>
    </template>
    <p class="text-sm text-neutral-600 dark:text-neutral-400">
      {{ t('admin.backoffice.enterprise.readiness.description') }}
    </p>
    <UAlert
      class="mt-4"
      :color="contract.readiness_status?.ready && !financialReviewDeferred ? 'success' : 'warning'"
      variant="subtle"
      :title="t(`admin.backoffice.enterprise.readiness.${readinessTitle}`)"
      :description="missing || (financialReviewDeferred ? t('admin.backoffice.enterprise.readiness.deferral_help') : '')"
      data-testid="enterprise-readiness-status"
    />
    <ul class="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      <li
        v-for="key in checks"
        :key="key"
        class="flex items-start justify-between gap-3"
      >
        <span>{{ label(key) }}</span>
        <span class="shrink-0 text-neutral-600 dark:text-neutral-400">
          {{ t(`admin.backoffice.enterprise.readiness.status.${checkStatus(key)}`) }}
        </span>
      </li>
    </ul>
    <form
      v-if="contract.status !== 'cancelled'"
      class="mt-4 space-y-4 border-t border-neutral-100 pt-4 dark:border-neutral-800"
      data-testid="enterprise-readiness-form"
      @submit.prevent="save"
    >
      <UFormField
        :label="t('admin.backoffice.enterprise.readiness.data_use')"
        :description="t('admin.backoffice.enterprise.readiness.data_help')"
      >
        <USelect
          v-model="dataUse"
          :items="dataUseItems"
          class="w-full"
          data-testid="enterprise-readiness-data-use"
        />
      </UFormField>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField :label="t('admin.backoffice.enterprise.readiness.requirement')">
          <USelect
            v-model="selected"
            :items="checkItems"
            class="w-full"
            data-testid="enterprise-readiness-requirement"
          />
        </UFormField>
        <UFormField
          :label="t('admin.backoffice.enterprise.readiness.decision')"
          :description="selected === 'commercial' ? t('admin.backoffice.enterprise.readiness.deferral_help') : undefined"
        >
          <USelect
            v-model="form.status"
            :items="statusItems"
            class="w-full"
            data-testid="enterprise-readiness-decision"
          />
        </UFormField>
        <UFormField
          class="sm:col-span-2"
          :label="t('admin.backoffice.enterprise.readiness.evidence')"
          :description="t('admin.backoffice.enterprise.readiness.evidence_help')"
        >
          <USelect
            v-model="form.evidence"
            :items="evidenceItems"
            class="w-full"
            data-testid="enterprise-readiness-evidence"
          />
        </UFormField>
        <UFormField
          class="sm:col-span-2"
          :label="t('admin.backoffice.enterprise.readiness.reason')"
          :required="form.status !== 'pending'"
        >
          <UTextarea
            v-model="form.reason"
            :dir="fieldDir(form.reason)"
            :rows="3"
            maxlength="2000"
            class="w-full"
            data-testid="enterprise-readiness-reason"
          />
        </UFormField>
      </div>
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        :title="error"
        data-testid="enterprise-readiness-error"
      />
      <div class="flex justify-end">
        <UButton
          type="submit"
          :loading="saving"
          :disabled="form.status !== 'pending' && (!form.reason.trim() || form.evidence === 'none')"
          data-testid="enterprise-readiness-save"
        >
          {{ t('admin.backoffice.enterprise.readiness.save') }}
        </UButton>
      </div>
    </form>
  </UCard>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useBackofficeEnterpriseMutations, useBackofficeEnterpriseNotes } from '~/composables/query/useBackofficeEnterprise.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, required: true },
  stepUpRequired: { type: Boolean, default: true },
})

const { t } = useI18n()
const { updateContract } = useBackofficeEnterpriseMutations()
const { data: notes } = useBackofficeEnterpriseNotes(computed(() => props.customer.slug))
const { guarded, errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))
const checks = ['purchase_order', 'signed_quote', 'scope', 'storage', 'processing', 'training', 'account_data', 'commercial', 'legal', 'procurement', 'security', 'data_security_annex', 'client_data_approval']
const dataUse = ref('pending')
const selected = ref('purchase_order')
const form = reactive({ status: 'pending', evidence: 'none', reason: '' })
const error = ref('')
const saving = ref(false)
const label = (key) => t(`admin.backoffice.enterprise.readiness.items.${key}`)
const missing = computed(() => (props.contract.readiness_status?.missing || []).map(label).join(', '))
const financialReviewDeferred = computed(() => props.contract.readiness_status?.financial_review_deferred === true)
const readinessTitle = computed(() => {
  if (!props.contract.readiness_status?.ready) return props.contract.status === 'draft' ? 'pending' : 'review_pending'
  return financialReviewDeferred.value ? 'operationally_ready_deferred' : 'ready'
})
const checkItems = computed(() => checks.map((key) => ({ value: key, label: label(key) })))
const dataUseItems = computed(() => ['pending', 'non_personal', 'sensitive_submissions'].map((key) => ({ value: key, label: t(`admin.backoffice.enterprise.readiness.mode.${key}`) })))
const statusItems = computed(() => {
  const statuses = ['pending', 'approved']
  if (selected.value === 'commercial') statuses.push('deferred')
  if (['legal', 'procurement', 'security'].includes(selected.value)) statuses.push('not_applicable')
  return statuses.map((key) => ({ value: key, label: t(`admin.backoffice.enterprise.readiness.status.${key}`) }))
})
const evidenceItems = computed(() => {
  const kinds = { purchase_order: ['po'], signed_quote: ['quote'], scope: ['approval', 'other'], data_security_annex: ['approval', 'other'] }[selected.value]
  const documents = (props.customer.documents || [])
    .filter((item) => item.contract_id === props.contract.id && (!kinds || kinds.includes(item.kind)))
    .map((item) => ({ value: `document:${item.id}`, label: `#${item.id} · ${item.title}` }))
  const noteItems = kinds ? [] : (notes.value || []).map((item) => ({ value: `note:${item.id}`, label: `#${item.id} · ${item.body?.slice(0, 100) || ''}` }))
  return [{ value: 'none', label: t('admin.backoffice.enterprise.readiness.choose_evidence') }, ...documents, ...noteItems]
})

function checkStatus(key) {
  const state = props.contract.readiness_status?.checks?.[key]
  if (state?.required === false) return 'not_required'
  return state?.complete ? state.status : 'pending'
}

function resetCheck() {
  const record = props.contract.readiness?.checks?.[selected.value] || {}
  Object.assign(form, {
    status: record.status || 'pending',
    evidence: record.document_id ? `document:${record.document_id}` : (record.note_id ? `note:${record.note_id}` : 'none'),
    reason: record.reason || '',
  })
}

watch(selected, resetCheck)
watch(() => props.contract.id, () => {
  dataUse.value = props.contract.readiness?.data_use || 'pending'
  resetCheck()
}, { immediate: true })

function save() {
  saving.value = true
  error.value = ''
  const [kind, id] = form.evidence.split(':')
  const payload = { readiness: {
    data_use: dataUse.value,
    checks: { [selected.value]: {
      status: form.status,
      document_id: kind === 'document' ? Number(id) : null,
      note_id: kind === 'note' ? Number(id) : null,
      reason: form.reason.trim(),
    } },
  } }
  const send = (data) => updateContract.mutateAsync({ contractId: props.contract.id, data })
  const request = props.contract.status === 'draft'
    ? send(payload)
    : guarded('enterprise.money', `contract:${props.contract.id}`, payload, send)
  request
    .catch((cause) => { error.value = errorMessage(cause) })
    .finally(() => { saving.value = false })
}
</script>
