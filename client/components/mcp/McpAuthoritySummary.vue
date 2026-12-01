<template>
  <div class="space-y-5 text-sm">
    <section>
      <h3 class="font-semibold text-ink-950">{{ t('mcp.account_access') }}</h3>
      <p v-if="!authority.account_grants.length" class="mt-2 text-ink-600">{{ t('mcp.no_account_access') }}</p>
      <ul v-else class="mt-2 space-y-2">
        <li v-for="grant in authority.account_grants" :key="grant">
          {{ label(grant) }} <bdi dir="ltr" class="ms-1 break-all font-mono text-xs text-ink-500">{{ grant }}</bdi>
        </li>
      </ul>
    </section>
    <section>
      <h3 class="font-semibold text-ink-950">{{ t('mcp.workspace_access') }}</h3>
      <p v-if="!authority.workspaces.length" class="mt-2 text-ink-600">{{ t('mcp.no_workspace_access') }}</p>
      <ul v-else class="mt-2 space-y-4">
        <li v-for="workspace in authority.workspaces" :key="workspace.workspace_id" class="rounded-lg border border-ink-200 p-4">
          <p class="font-medium text-ink-900">{{ t('mcp.workspace_number', { id: workspace.workspace_id }) }}</p>
          <ul v-if="workspace.grants.length" class="mt-2 space-y-2">
            <li v-for="grant in workspace.grants" :key="grant">
              {{ label(grant) }} <bdi dir="ltr" class="ms-1 break-all font-mono text-xs text-ink-500">{{ grant }}</bdi>
            </li>
          </ul>
          <p v-else class="mt-2 text-ink-600">{{ t('mcp.no_grants') }}</p>
          <p v-if="workspace.forms === null" class="mt-3 font-medium text-amber-900">{{ t('mcp.all_forms_summary') }}</p>
          <p v-else-if="!workspace.forms.length" class="mt-3 text-ink-600">{{ t('mcp.no_forms_summary') }}</p>
          <ul v-else class="mt-3 space-y-2 border-t border-ink-100 pt-3">
            <li v-for="form in workspace.forms" :key="form.form_id">
              <p class="font-medium">{{ t('mcp.form_number', { id: form.form_id }) }}</p>
              <p v-if="form.field_ids === null" class="mt-1 text-amber-900">{{ t('mcp.all_fields_summary') }}</p>
              <p v-else-if="!form.field_ids.length" class="mt-1 text-ink-600">{{ t('mcp.no_fields_summary') }}</p>
              <div v-else class="mt-1">
                <p class="text-ink-600">{{ t('mcp.exact_fields') }}</p>
                <ul class="mt-1 flex flex-wrap gap-2">
                  <li v-for="field in form.field_ids" :key="field" class="max-w-full rounded bg-ink-50 px-2 py-1 font-mono text-xs">
                    <bdi dir="ltr" class="break-all">{{ field }}</bdi>
                  </li>
                </ul>
              </div>
            </li>
          </ul>
        </li>
      </ul>
    </section>
    <p class="text-ink-600">{{ t('mcp.field_boundary') }}</p>
  </div>
</template>

<script setup>
import { mcpGrantLabelKey } from '~/lib/mcp/authority.js'

defineProps({ authority: { type: Object, required: true } })
const { t, te } = useI18n()
function label(grant) {
  return te(mcpGrantLabelKey(grant)) ? t(mcpGrantLabelKey(grant)) : t('mcp.unknown_grant')
}
</script>
