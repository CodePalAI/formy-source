<template>
  <section class="mt-4 space-y-5 border-t border-ink-100 pt-4">
    <McpGrantPicker
      :model-value="modelValue.grants"
      :grants="allowedGrants"
      :legend="t('mcp.workspace_grants')"
      :description="t('mcp.workspace_grants_help')"
      :disabled="disabled"
      @update:model-value="grants => update({ grants })"
    />
    <fieldset class="min-w-0" :disabled="disabled">
      <legend class="mb-2 text-sm font-semibold text-ink-950">{{ t('mcp.form_boundary') }}</legend>
      <URadioGroup
        :model-value="modelValue.forms === null ? 'all' : 'selected'"
        :items="[
          { value: 'selected', label: t('mcp.select_forms') },
          { value: 'all', label: t('mcp.all_forms'), disabled: !!ceiling && ceiling.forms !== null },
        ]"
        :disabled="disabled"
        :aria-label="t('mcp.form_boundary')"
        @update:model-value="setMode"
      />
      <p v-if="modelValue.forms === null" class="mt-3 text-sm leading-relaxed text-amber-900">{{ t('mcp.all_forms_warning') }}</p>
      <template v-else>
        <p class="mt-3 text-sm text-ink-600">{{ t('mcp.form_bounds_help') }}</p>
        <p v-if="formsQuery.isPending.value" class="mt-3 text-sm text-ink-600" role="status">{{ t('mcp.loading') }}</p>
        <McpErrorNotice
          v-else-if="formsQuery.isError.value"
          class="mt-3"
          :error="formsQuery.error.value"
          retry
          :loading="formsQuery.isFetching.value"
          @retry="formsQuery.refetch()"
        />
        <div v-else class="mt-3">
          <p v-if="!choices.length" class="text-sm text-ink-600">{{ t('mcp.no_available_forms') }}</p>
          <CheckboxInput
            v-for="form in choices"
            :id="`${id}-${form.id}`"
            :key="form.id"
            :name="`${id}-${form.id}`"
            :model-value="modelValue.forms.some(item => item.form_id === form.id)"
            :label="form.title"
            :disabled="disabled"
            wrapper-class="my-1 min-h-11"
            @update:model-value="selected => selectForm(form.id, selected === true)"
          />
          <nav v-if="page > 1 || formsQuery.data.value?.has_more" class="mt-3 flex items-center gap-3" :aria-label="t('mcp.form_pages')">
            <UButton color="neutral" variant="outline" class="min-h-11" :disabled="disabled || page === 1" :label="t('mcp.previous')" @click="page--" />
            <span class="text-sm text-ink-600">{{ t('mcp.page_number', { page }) }}</span>
            <UButton color="neutral" variant="outline" class="min-h-11" :disabled="disabled || !formsQuery.data.value?.has_more" :label="t('mcp.next')" @click="page++" />
          </nav>
        </div>
        <p v-if="!modelValue.forms.length" class="mt-3 text-sm text-ink-500">{{ t('mcp.no_forms_summary') }}</p>
        <section v-for="form in modelValue.forms" :key="form.form_id" class="mt-4 rounded-lg border border-ink-200 p-4">
          <div class="flex items-center justify-between gap-3">
            <h4 class="min-w-0 break-words text-sm font-semibold text-ink-900">
              <bdi>{{ knownNames[form.form_id] || t('mcp.form_number', { id: form.form_id }) }}</bdi>
              <span class="ms-1 font-normal text-ink-500">(#{{ form.form_id }})</span>
            </h4>
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-heroicons-x-mark"
              class="size-11 shrink-0 justify-center"
              :aria-label="t('mcp.remove_form', { id: form.form_id })"
              :disabled="disabled"
              @click="selectForm(form.form_id, false)"
            />
          </div>
          <McpFieldScope
            :model-value="form"
            :workspace-id="modelValue.workspace_id"
            :session="session"
            :ceiling="ceiling?.forms?.find(item => item.form_id === form.form_id)?.field_ids"
            :disabled="disabled"
            @update:model-value="value => update({ forms: modelValue.forms.map(item => item.form_id === value.form_id ? value : item) })"
          />
        </section>
      </template>
    </fieldset>
  </section>
</template>

<script setup>
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { useMcpSelectors } from '~/composables/query/useMcpSelectors'

const props = defineProps({
  modelValue: { type: Object, required: true },
  grants: { type: Array, required: true },
  session: { type: Object, required: true },
  ceiling: { type: Object, default: null },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const id = useId()
const page = ref(1)
const knownNames = ref({})
const formsQuery = useMcpSelectors(props.session).forms(
  computed(() => props.modelValue.workspace_id), page,
  computed(() => props.modelValue.forms !== null),
)
const allowedGrants = computed(() => props.ceiling
  ? props.ceiling.grants.map(value => props.grants.find(grant => grant.value === value) || { value })
  : props.grants)
const choices = computed(() => (formsQuery.data.value?.forms || []).filter(form => !props.ceiling?.forms
  || props.ceiling.forms.some(item => item.form_id === form.id)))
watch(() => formsQuery.data.value, value => {
  for (const form of value?.forms || []) knownNames.value[form.id] = form.title
})

function update(change) {
  if (!props.disabled) emit('update:modelValue', { ...props.modelValue, ...change })
}

function setMode(value) {
  if (value === 'all' && props.ceiling && props.ceiling.forms !== null) return
  update({ forms: value === 'all' ? null : [] })
}

function selectForm(formId, selected) {
  if (props.modelValue.forms === null) return
  const forms = props.modelValue.forms.filter(form => form.form_id !== formId)
  if (selected) {
    if (!choices.value.some(form => form.id === formId)) return
    const existing = props.modelValue.forms.find(form => form.form_id === formId)
    forms.push(existing || { form_id: formId, field_ids: [] })
  }
  update({ forms })
}
</script>
