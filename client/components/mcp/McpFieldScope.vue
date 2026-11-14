<template>
  <fieldset class="mt-3 min-w-0 border-t border-ink-100 pt-3" :disabled="disabled">
    <legend class="sr-only">{{ t('mcp.fields_for_form', { id: modelValue.form_id }) }}</legend>
    <URadioGroup
      :model-value="modelValue.field_ids === null ? 'all' : 'selected'"
      :items="[
        { value: 'selected', label: t('mcp.select_fields') },
        { value: 'all', label: t('mcp.all_fields'), disabled: ceiling !== undefined && ceiling !== null },
      ]"
      :disabled="disabled"
      :aria-label="t('mcp.fields_for_form', { id: modelValue.form_id })"
      @update:model-value="setMode"
    />
    <p v-if="modelValue.field_ids === null" class="mt-2 text-sm text-amber-900">{{ t('mcp.all_fields_warning') }}</p>
    <template v-else>
      <p class="mt-2 text-sm text-ink-600">{{ t('mcp.field_boundary') }}</p>
      <p v-if="!modelValue.field_ids.length" class="mt-2 text-sm text-ink-500">{{ t('mcp.no_fields_summary') }}</p>
      <UButton
        v-if="!showFields"
        class="mt-2 min-h-11"
        color="neutral"
        variant="outline"
        :label="t('mcp.choose_fields')"
        :disabled="disabled"
        @click="showFields = true"
      />
      <div v-else class="mt-3">
        <p v-if="fieldsQuery.isPending.value" role="status" class="py-3 text-sm text-ink-600">{{ t('mcp.loading') }}</p>
        <McpErrorNotice
          v-else-if="fieldsQuery.isError.value"
          :error="fieldsQuery.error.value"
          retry
          :loading="fieldsQuery.isFetching.value"
          @retry="fieldsQuery.refetch()"
        />
        <template v-else>
          <p v-if="!choices.length" class="text-sm text-ink-600">{{ t('mcp.no_available_fields') }}</p>
          <div v-for="field in choices" :key="field.id" class="border-b border-ink-100 py-2 last:border-0">
            <CheckboxInput
              :id="`${id}-${field.id}`"
              :name="`${id}-${field.id}`"
              :model-value="modelValue.field_ids.includes(field.id)"
              :disabled="disabled || (!modelValue.field_ids.includes(field.id) && (!field.available || (field.parent_id && !modelValue.field_ids.includes(field.parent_id))))"
              :label="field.name || t('mcp.unavailable_field')"
              wrapper-class="my-0 min-h-11"
              @update:model-value="value => setField(field, value === true)"
            />
            <p class="ms-7 break-all font-mono text-xs text-ink-500"><bdi dir="ltr">{{ field.id }}</bdi></p>
            <p v-if="field.group" class="ms-7 mt-1 text-xs text-ink-600"><bdi>{{ field.group }}</bdi> · {{ t('mcp.parent_required') }}</p>
            <p v-if="field.is_group" class="ms-7 mt-1 text-xs text-ink-600">{{ t('mcp.group_metadata') }}</p>
            <p v-if="field.archived" class="ms-7 mt-1 text-xs text-ink-600">{{ t('mcp.archived_field') }}</p>
          </div>
        </template>
      </div>
    </template>
  </fieldset>
</template>

<script setup>
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { useMcpSelectors } from '~/composables/query/useMcpSelectors'
import { toggleMcpValue } from '~/lib/mcp/authority.js'

const props = defineProps({
  modelValue: { type: Object, required: true },
  workspaceId: { type: Number, required: true },
  session: { type: Object, required: true },
  ceiling: { type: Array, default: undefined },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const id = useId()
const showFields = ref(false)
const fieldsQuery = useMcpSelectors(props.session).fields(
  computed(() => props.workspaceId),
  computed(() => props.modelValue.form_id),
  computed(() => showFields.value && props.modelValue.field_ids !== null),
)
const choices = computed(() => {
  const fields = (fieldsQuery.data.value || []).filter(field => !Array.isArray(props.ceiling) || props.ceiling.includes(field.id))
    .map(field => ({ ...field, available: true }))
  for (const field of props.modelValue.field_ids || []) {
    if (!fields.some(item => item.id === field)) fields.push({ id: field, available: false })
  }
  return fields
})

function setMode(value) {
  if (props.disabled || (value === 'all' && props.ceiling !== undefined && props.ceiling !== null)) return
  emit('update:modelValue', { form_id: props.modelValue.form_id, field_ids: value === 'all' ? null : [] })
}

function setField(field, selected) {
  if (props.disabled || props.modelValue.field_ids === null) return
  if (selected && (!field.available || (field.parent_id && !props.modelValue.field_ids.includes(field.parent_id)))) return
  let values = toggleMcpValue(props.modelValue.field_ids, field.id, selected)
  if (!selected && field.is_group) values = values.filter(value => !choices.value.some(item => item.id === value && item.parent_id === field.id))
  emit('update:modelValue', { form_id: props.modelValue.form_id, field_ids: values })
}
</script>
