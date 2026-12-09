<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.workspaces_title')"
    icon="i-heroicons-rectangle-stack"
    :count="workspaces.length"
    :is-empty="!workspaces.length"
    :empty-label="t('admin.backoffice.lookup.workspaces_empty')"
    :reloadable="false"
  >
    <ul class="divide-y divide-neutral-200 dark:divide-neutral-800">
      <li
        v-for="workspace in workspaces"
        :key="workspace.id"
        class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
      >
        <div class="min-w-0">
          <p class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
            {{ workspace.name }}
          </p>
          <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-500">
            <span
              class="font-mono"
              dir="ltr"
            >#{{ workspace.id }}</span>
            <span>{{ t('admin.backoffice.lookup.workspace_forms', { count: workspace.forms_count ?? 0 }) }}</span>
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <!--
            Which seat the customer holds here. Without it an agent can promise
            a change the person on the line has no permission to make.
          -->
          <UBadge
            color="neutral"
            variant="subtle"
            size="sm"
          >
            {{ roleLabel(workspace.role) }}
          </UBadge>
          <UBadge
            :color="planColor(workspace.plan)"
            variant="subtle"
            size="sm"
          >
            {{ planLabel(workspace.plan) }}
          </UBadge>
        </div>
      </li>
    </ul>
  </BackofficeLookupPanel>
</template>

<script setup>
import { computed } from 'vue'
import { translateEnum } from '~/lib/backoffice/labels.js'

/**
 * `fetch-user` returns `workspaces` as a sibling of `user`, not nested inside
 * it, so the list is passed in explicitly. Reading `user.workspaces` here
 * silently rendered "no workspaces" for everybody.
 */
const props = defineProps({
  items: { type: Array, default: () => [] },
})

const { t } = useI18n()

const workspaces = computed(() => props.items ?? [])

function planLabel(plan) {
  return translateEnum(t, 'admin.backoffice.workspaces.plan_', plan)
}

function roleLabel(role) {
  return translateEnum(t, 'admin.backoffice.lookup.role_', role, t('admin.backoffice.lookup.role_unknown'))
}

function planColor(plan) {
  switch (plan) {
    case 'enterprise':
      return 'primary'
    case 'pro':
      return 'success'
    case 'trialing':
      return 'warning'
    default:
      return 'neutral'
  }
}
</script>
