<template>
  <div class="space-y-7">
    <fieldset class="min-w-0" :disabled="disabled">
      <legend class="text-base font-semibold text-ink-950">{{ t('mcp.simple.level_legend', { name: isolatedName }) }}</legend>
      <div class="mt-3 grid gap-3 sm:grid-cols-2">
        <label
          v-for="option in levels"
          :key="option"
          class="relative flex min-h-11 cursor-pointer gap-3 rounded-xl border border-ink-200 bg-white p-4 transition-[border-color,background-color,box-shadow] duration-150 hover:border-ink-300 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50/70 has-[:checked]:shadow-[inset_0_0_0_1px_var(--color-brand-600)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600"
        >
          <input
            v-model="level"
            type="radio"
            class="mt-1 size-4 shrink-0 accent-brand-600"
            :name="levelName"
            :value="option"
            :data-testid="`mcp-simple-level-${option}`"
          >
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-ink-950">{{ t(`mcp.simple.level_${option}`) }}</span>
            <span class="mt-1 block text-sm leading-relaxed text-ink-600">{{ t(`mcp.simple.level_${option}_help`) }}</span>
          </span>
        </label>
      </div>
    </fieldset>

    <fieldset class="min-w-0" :disabled="disabled">
      <legend class="text-base font-semibold text-ink-950">{{ t('mcp.simple.forms_legend') }}</legend>
      <p v-if="workspacesQuery.isPending.value" role="status" class="mt-3 text-sm text-ink-600">{{ t('mcp.loading') }}</p>
      <McpErrorNotice
        v-else-if="workspacesQuery.isError.value"
        class="mt-3"
        :error="workspacesQuery.error.value"
        retry
        :loading="workspacesQuery.isFetching.value"
        @retry="workspacesQuery.refetch()"
      />
      <p v-else-if="!workspaces.length" class="mt-3 text-sm text-ink-600">{{ t('mcp.no_workspaces') }}</p>
      <template v-else>
        <div class="mt-3">
          <label v-if="workspaces.length > 1" class="block text-sm font-medium text-ink-800" :for="workspaceSelectId">{{ t('mcp.simple.workspace_label') }}</label>
          <select
            v-if="workspaces.length > 1"
            :id="workspaceSelectId"
            v-model.number="workspaceId"
            class="mt-1 min-h-11 w-full max-w-md rounded-lg border border-ink-300 bg-white px-3 text-sm text-ink-900 focus-visible:outline-2 focus-visible:outline-brand-600"
            data-testid="mcp-simple-workspace"
          >
            <option v-for="workspace in workspaces" :key="workspace.id" :value="workspace.id">{{ workspace.name }}</option>
          </select>
          <p v-else class="text-sm text-ink-700">
            {{ t('mcp.simple.workspace_label') }}: <bdi class="font-medium text-ink-950">{{ workspaces[0].name }}</bdi>
          </p>
        </div>

        <div class="mt-4 space-y-1" role="radiogroup" :aria-label="t('mcp.simple.forms_legend')">
          <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-900">
            <input v-model="formMode" type="radio" class="size-4 shrink-0 accent-brand-600" :name="formModeName" value="selected" data-testid="mcp-simple-forms-selected">
            {{ t('mcp.simple.some_forms') }}
          </label>
          <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-900">
            <input v-model="formMode" type="radio" class="size-4 shrink-0 accent-brand-600" :name="formModeName" value="all" data-testid="mcp-simple-forms-all">
            {{ t('mcp.simple.all_forms') }}
          </label>
        </div>

        <div v-if="formMode === 'selected'" class="mt-3 rounded-xl border border-ink-200 bg-white px-4 py-2">
          <p v-if="formsQuery.isPending.value" role="status" class="py-3 text-sm text-ink-600">{{ t('mcp.loading') }}</p>
          <McpErrorNotice
            v-else-if="formsQuery.isError.value"
            class="my-3"
            :error="formsQuery.error.value"
            retry
            :loading="formsQuery.isFetching.value"
            @retry="formsQuery.refetch()"
          />
          <template v-else>
            <p v-if="!forms.length" class="py-3 text-sm text-ink-600">{{ t('mcp.no_available_forms') }}</p>
            <CheckboxInput
              v-for="form in forms"
              :id="`${id}-form-${form.id}`"
              :key="form.id"
              :name="`${id}-form-${form.id}`"
              :model-value="selectedForms.includes(form.id)"
              :label="form.title"
              :disabled="disabled"
              wrapper-class="my-1 min-h-11"
              @update:model-value="selected => toggleForm(form, selected === true)"
            />
            <nav v-if="page > 1 || formsQuery.data.value?.has_more" class="flex items-center gap-3 py-2" :aria-label="t('mcp.form_pages')">
              <UButton color="neutral" variant="outline" class="min-h-11" :disabled="disabled || page === 1" :label="t('mcp.previous')" @click="page--" />
              <span class="text-sm text-ink-600">{{ t('mcp.page_number', { page }) }}</span>
              <UButton color="neutral" variant="outline" class="min-h-11" :disabled="disabled || !formsQuery.data.value?.has_more" :label="t('mcp.next')" @click="page++" />
            </nav>
          </template>
        </div>
      </template>
    </fieldset>

    <div class="rounded-xl bg-ink-50 p-4 text-sm leading-relaxed" data-testid="mcp-simple-summary">
      <p role="status" aria-live="polite" class="font-medium text-ink-950">{{ summary }}</p>
      <p v-if="authority" class="mt-1 text-ink-700">{{ t('mcp.simple.summary_limits') }}</p>
    </div>
  </div>
</template>

<script setup>
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { useMcpSelectors } from '~/composables/query/useMcpSelectors'
import { isolateMcpText, simpleMcpAuthority, simpleMcpLevels } from '~/lib/mcp/simple-consent.js'

const props = defineProps({
  grants: { type: Array, required: true },
  session: { type: Object, required: true },
  clientName: { type: String, required: true },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const id = useId()
const levelName = useId()
const formModeName = useId()
const workspaceSelectId = useId()

const levels = computed(() => simpleMcpLevels(props.grants))
const level = ref(levels.value[0] || null)
const formMode = ref('selected')
const page = ref(1)
const selectedForms = ref([])

const selectors = useMcpSelectors(props.session)
const workspacesQuery = selectors.workspaces()
const workspaces = computed(() => workspacesQuery.data.value || [])
const workspaceId = ref(null)
watch(workspaces, list => {
  if (!list.some(workspace => workspace.id === workspaceId.value)) workspaceId.value = list[0]?.id ?? null
}, { immediate: true })
const formsQuery = selectors.forms(workspaceId, page, computed(() => workspaceId.value !== null && formMode.value === 'selected'))
const forms = computed(() => formsQuery.data.value?.forms || [])
watch(workspaceId, () => {
  page.value = 1
  selectedForms.value = []
})

function toggleForm(form, selected) {
  if (props.disabled) return
  selectedForms.value = selected
    ? (selectedForms.value.includes(form.id) ? selectedForms.value : [...selectedForms.value, form.id])
    : selectedForms.value.filter(value => value !== form.id)
}

const authority = computed(() => simpleMcpAuthority({
  level: level.value,
  workspaceId: workspaceId.value,
  forms: formMode.value === 'all' ? null : selectedForms.value,
  requestedGrants: props.grants,
}))
watch(authority, value => emit('update:modelValue', value), { immediate: true })

const isolatedName = computed(() => isolateMcpText(props.clientName))
const workspaceName = computed(() => workspaces.value.find(workspace => workspace.id === workspaceId.value)?.name || '')
const summary = computed(() => {
  if (!authority.value) return t('mcp.simple.summary_empty')
  const scope = formMode.value === 'all' ? 'all' : 'some'
  return t(`mcp.simple.summary_${level.value}_${scope}`, { name: isolatedName.value, workspace: isolateMcpText(workspaceName.value) })
})

</script>
