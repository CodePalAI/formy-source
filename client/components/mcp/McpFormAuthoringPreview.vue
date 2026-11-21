<template>
  <div class="space-y-5">
    <div class="min-w-0">
      <p class="text-base font-semibold text-ink-950">{{ t(`mcp.approval.operations.${preview.operation_type.replaceAll('.', '_')}`) }}</p>
      <p class="mt-2 break-words text-base text-ink-900"><bdi>{{ preview.target.title }}</bdi></p>
      <dl class="mt-3 grid grid-cols-2 gap-3 text-xs text-ink-600 sm:grid-cols-4">
        <div><dt>{{ t('mcp.approval.form_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.target.form_id }}</bdi></dd></div>
        <div><dt>{{ t('mcp.approval.workspace_id') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.target.workspace_id }}</bdi></dd></div>
        <div><dt>{{ t('mcp.approval.expected_revision') }}</dt><dd class="mt-1 font-mono text-ink-900"><bdi dir="ltr">{{ preview.target.expected_revision }}</bdi></dd></div>
        <div><dt>{{ t('mcp.approval.visibility') }}</dt><dd class="mt-1 text-ink-900">{{ t(`mcp.approval.visibilities.${preview.target.visibility}`) }}</dd></div>
      </dl>
    </div>
    <section v-if="preview.consequences.length" class="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <h3 class="text-sm font-semibold text-amber-950">{{ t('mcp.approval.consequences_title') }}</h3>
      <ul class="mt-2 list-inside list-disc space-y-2 text-sm leading-relaxed text-amber-950">
        <li v-for="consequence in preview.consequences" :key="consequence">{{ t(`mcp.approval.consequences.${consequence}`) }}</li>
      </ul>
    </section>
    <dl class="grid grid-cols-3 gap-3 border-y border-ink-100 py-4">
      <div v-for="counter in ['changes', 'affected_fields', 'settings']" :key="counter">
        <dt class="text-xs text-ink-600">{{ t(`mcp.approval.preview_counts.${counter}`) }}</dt>
        <dd class="mt-1 text-xl font-semibold tabular-nums text-ink-950">{{ preview.counts[counter] }}</dd>
      </div>
    </dl>
    <section>
      <h3 class="mb-3 text-sm font-semibold text-ink-950">{{ t('mcp.approval.changes_title') }}</h3>
      <p v-if="!preview.changes.length" class="text-sm text-ink-600">{{ t('mcp.approval.no_changes') }}</p>
      <div v-else class="space-y-3">
        <details v-for="(change, index) in preview.changes" :key="index" :open="preview.changes.length === 1" class="rounded-lg border border-ink-200 p-3 sm:p-4">
          <summary class="min-h-11 cursor-pointer break-words text-sm font-semibold text-ink-900">
            {{ change.setting
              ? t(`mcp.approval.settings.${change.setting.replaceAll('.', '_')}`)
              : t(`mcp.approval.change_kinds.${change.kind}`) }}
            <bdi dir="ltr" class="ms-2 break-all font-mono text-xs font-normal text-ink-600">{{ change.field_id ?? change.setting }}</bdi>
          </summary>
          <div class="mt-3 space-y-5">
            <section v-for="(fact, factIndex) in change.facts" :key="factIndex">
              <h4 class="mb-2 text-xs text-ink-600">
                {{ t('mcp.approval.property') }} <bdi class="break-words font-medium text-ink-800">{{ fact.name }}</bdi>
              </h4>
              <dl class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div class="min-w-0 border-s-2 border-ink-200 ps-3">
                  <dt class="mb-1 text-xs text-ink-500">{{ t('mcp.approval.before') }}</dt>
                  <dd><McpApprovalValue :value="fact.before" /></dd>
                </div>
                <div class="min-w-0 border-s-2 border-brand-300 ps-3">
                  <dt class="mb-1 text-xs text-ink-500">{{ t('mcp.approval.after') }}</dt>
                  <dd><McpApprovalValue :value="fact.after" /></dd>
                </div>
              </dl>
            </section>
          </div>
        </details>
      </div>
    </section>
    <details class="rounded-lg border border-ink-200 p-3 text-sm">
      <summary class="min-h-11 cursor-pointer font-medium text-ink-800">{{ t('mcp.approval.exact_fields') }}</summary>
      <div class="mt-2 grid gap-4 sm:grid-cols-2">
        <section>
          <h3 class="mb-2 text-xs font-medium text-ink-600">{{ t('mcp.approval.affected_fields') }}</h3>
          <McpApprovalValue :value="{ kind: 'references', values: preview.affected_field_ids }" />
        </section>
        <section>
          <h3 class="mb-2 text-xs font-medium text-ink-600">{{ t('mcp.approval.referenced_fields') }}</h3>
          <McpApprovalValue :value="{ kind: 'references', values: preview.referenced_field_ids }" />
        </section>
      </div>
    </details>
    <dl class="space-y-3 border-t border-ink-100 pt-4 text-sm">
      <div>
        <dt class="font-medium text-ink-800">{{ t('mcp.approval.monetary_cost') }}</dt>
        <dd class="mt-1 text-ink-600">{{ t('mcp.approval.cost_not_applicable') }}</dd>
      </div>
      <div>
        <dt class="font-medium text-ink-800">{{ t('mcp.approval.quota_impact') }}</dt>
        <dd class="mt-1 text-ink-600">
          <p v-if="!preview.quota.length">{{ t('mcp.approval.no_quota_change') }}</p>
          <p v-for="quota in preview.quota" :key="quota.resource">
            {{ t('mcp.approval.form_fields_delta') }}
            <bdi dir="ltr" class="ms-1 font-mono">{{ quota.delta > 0 ? '+' : '' }}{{ quota.delta }}</bdi>
          </p>
        </dd>
      </div>
    </dl>
  </div>
</template>

<script setup>
import McpApprovalValue from '~/components/mcp/McpApprovalValue.vue'

defineProps({ preview: { type: Object, required: true } })
const { t } = useI18n()
</script>
