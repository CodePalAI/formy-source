<template>
  <div class="space-y-7">
    <McpErrorNotice v-if="inputError" :error="inputError" />
    <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.no_default_access') }}</p>
    <McpGrantPicker
      :model-value="modelValue.account_grants"
      :grants="accountGrants"
      :legend="t('mcp.account_access')"
      :description="t('mcp.account_grants_help')"
      :disabled="disabled"
      @update:model-value="account_grants => update({ account_grants })"
    />
    <fieldset class="min-w-0" :disabled="disabled">
      <legend class="text-sm font-semibold text-ink-950">{{ t('mcp.workspace_access') }}</legend>
      <p class="mt-1 text-sm leading-relaxed text-ink-600">{{ t('mcp.workspace_help') }}</p>
      <p v-if="workspacesQuery.isPending.value" role="status" class="mt-3 text-sm text-ink-600">{{ t('mcp.loading') }}</p>
      <McpErrorNotice
        v-else-if="workspacesQuery.isError.value"
        class="mt-3"
        :error="workspacesQuery.error.value"
        retry
        :loading="workspacesQuery.isFetching.value"
        @retry="workspacesQuery.refetch()"
      />
      <template v-else>
        <p v-if="!choices.length" class="mt-3 text-sm text-ink-600">{{ t('mcp.no_workspaces') }}</p>
        <CheckboxInput
          v-for="workspace in choices"
          :id="`${id}-${workspace.id}`"
          :key="workspace.id"
          :name="`${id}-${workspace.id}`"
          :model-value="modelValue.workspaces.some(item => item.workspace_id === workspace.id)"
          :label="workspace.name"
          :disabled="disabled"
          wrapper-class="my-1 min-h-11"
          @update:model-value="selected => selectWorkspace(workspace.id, selected === true)"
        />
      </template>
      <section v-for="workspace in modelValue.workspaces" :key="workspace.workspace_id" class="mt-4 rounded-xl border border-ink-200 p-4 sm:p-5">
        <div class="flex items-center justify-between gap-3">
          <h3 class="min-w-0 break-words text-base font-semibold text-ink-900">
            <bdi>{{ choices.find(item => item.id === workspace.workspace_id)?.name || t('mcp.workspace_number', { id: workspace.workspace_id }) }}</bdi>
            <span class="ms-1 text-sm font-normal text-ink-500">(#{{ workspace.workspace_id }})</span>
          </h3>
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-heroicons-x-mark"
            class="size-11 shrink-0 justify-center"
            :aria-label="t('mcp.remove_workspace', { id: workspace.workspace_id })"
            :disabled="disabled"
            @click="selectWorkspace(workspace.workspace_id, false)"
          />
        </div>
        <McpWorkspaceScope
          :model-value="workspace"
          :grants="grants"
          :session="session"
          :ceiling="ceiling?.workspaces.find(item => item.workspace_id === workspace.workspace_id)"
          :disabled="disabled"
          @update:model-value="value => update({ workspaces: modelValue.workspaces.map(item => item.workspace_id === value.workspace_id ? value : item) })"
        />
      </section>
    </fieldset>
    <p class="rounded-lg bg-ink-50 p-4 text-sm leading-relaxed text-ink-600">{{ t('mcp.plan_limits') }}</p>
  </div>
</template>

<script setup>
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { useMcpSelectors } from '~/composables/query/useMcpSelectors'
import { copyMcpAuthority, isMcpAuthorityReduction } from '~/lib/mcp/authority.js'
import { mcpError, sanitizeMcpError } from '~/lib/mcp/errors.js'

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
const inputError = ref(null)
const workspacesQuery = useMcpSelectors(props.session).workspaces()
const choices = computed(() => (workspacesQuery.data.value || []).filter(workspace => !props.ceiling
  || props.ceiling.workspaces.some(item => item.workspace_id === workspace.id)))
const accountGrants = computed(() => props.ceiling
  ? props.ceiling.account_grants.map(value => props.grants.find(grant => grant.value === value) || { value })
  : props.grants)

function update(change) {
  if (props.disabled) return
  try {
    const next = copyMcpAuthority({ ...props.modelValue, ...change })
    if (props.ceiling && !isMcpAuthorityReduction(next, props.ceiling)) throw mcpError('invalid_authority')
    inputError.value = null
    emit('update:modelValue', next)
  } catch (cause) {
    inputError.value = sanitizeMcpError(cause)
  }
}

function selectWorkspace(workspaceId, selected) {
  const workspaces = props.modelValue.workspaces.filter(workspace => workspace.workspace_id !== workspaceId)
  if (selected) {
    if (!choices.value.some(workspace => workspace.id === workspaceId)) {
      inputError.value = mcpError('invalid_authority')
      return
    }
    const existing = props.modelValue.workspaces.find(workspace => workspace.workspace_id === workspaceId)
    workspaces.push(existing || { workspace_id: workspaceId, grants: [], forms: [] })
  }
  update({ workspaces })
}
</script>
