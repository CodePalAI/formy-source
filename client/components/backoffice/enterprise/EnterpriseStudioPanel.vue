<template>
  <div
    class="space-y-4"
    data-testid="enterprise-studio-panel"
  >
    <UAlert
      v-if="contract && !studioFeature"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="t('admin.backoffice.enterprise.studio.feature_off')"
    >
      <template #actions>
        <UButton
          size="xs"
          color="warning"
          variant="outline"
          :to="sectionPath(customer.slug, 'entitlements')"
        >
          {{ t('admin.backoffice.enterprise.sections.entitlements') }}
        </UButton>
      </template>
    </UAlert>

    <UCard>
      <template #header>
        <div>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.studio.title') }}
          </h3>
          <p class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.studio.description') }}
          </p>
        </div>
      </template>
      <div
        v-if="isLoading"
        class="space-y-2"
      >
        <USkeleton
          v-for="index in 3"
          :key="index"
          class="h-10 w-full"
        />
      </div>
      <UAlert
        v-else-if="isError && !workspaces"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.errors.load')"
      />
      <p
        v-else-if="!live.length"
        class="text-sm text-neutral-500"
      >
        {{ t('admin.backoffice.enterprise.workspaces.empty') }}
      </p>
      <ul
        v-else
        class="divide-y divide-neutral-100 dark:divide-neutral-800"
      >
        <li
          v-for="row in live"
          :key="row.id"
          class="flex flex-wrap items-center justify-between gap-3 py-2.5"
          :data-testid="`enterprise-studio-workspace-${row.workspace_id}`"
        >
          <div class="min-w-0">
            <p class="font-medium [overflow-wrap:anywhere]">
              <bdi>{{ row.name }}</bdi>
            </p>
            <p class="text-xs text-neutral-500">
              {{ t('admin.backoffice.enterprise.workspaces.members_count', { count: row.members_count }, row.members_count) }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :color="row.studio && row.studio.enabled ? 'success' : 'neutral'"
              variant="subtle"
            >
              {{ row.studio && row.studio.enabled ? t('admin.backoffice.enterprise.studio.enabled') : t('admin.backoffice.enterprise.studio.disabled') }}
            </UBadge>
            <UBadge
              :color="row.studio && row.studio.profile_applied ? 'success' : 'warning'"
              variant="outline"
            >
              {{ row.studio && row.studio.profile_applied ? t('admin.backoffice.enterprise.studio.profile_applied') : t('admin.backoffice.enterprise.studio.profile_missing') }}
            </UBadge>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-pencil-square"
              :aria-label="t('admin.backoffice.enterprise.studio.profile.edit_for', { name: row.name })"
              :data-testid="`enterprise-studio-edit-${row.workspace_id}`"
              @click="editing = row"
            >
              {{ t('admin.backoffice.enterprise.studio.profile.edit') }}
            </UButton>
          </div>
        </li>
      </ul>
    </UCard>

    <UCard v-if="live.length > 1">
      <template #header>
        <div>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.studio.apply.title') }}
          </h3>
          <p class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.studio.apply.description') }}
          </p>
        </div>
      </template>
      <div class="flex flex-wrap items-end gap-3">
        <UFormField
          :label="t('admin.backoffice.enterprise.studio.source')"
          class="w-full sm:w-72"
        >
          <USelect
            v-model="profileSource"
            :items="workspaceItems"
            value-key="value"
            :placeholder="t('admin.backoffice.enterprise.studio.choose_source')"
            class="w-full"
            data-testid="enterprise-studio-apply-source"
          />
        </UFormField>
        <UButton
          icon="i-heroicons-document-duplicate"
          :loading="applying"
          :disabled="!profileSource || applying"
          data-testid="enterprise-studio-apply"
          @click="applyProfile"
        >
          {{ t('admin.backoffice.enterprise.studio.apply.action') }}
        </UButton>
      </div>
    </UCard>

    <UCard v-if="live.length > 1">
      <template #header>
        <div>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.studio.template.title') }}
          </h3>
          <p class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.studio.template.description') }}
          </p>
        </div>
      </template>
      <div class="space-y-4">
        <div class="flex flex-wrap items-end gap-3">
          <UFormField
            :label="t('admin.backoffice.enterprise.studio.source')"
            class="w-full sm:w-72"
          >
            <USelect
              v-model="templateSource"
              :items="workspaceItems"
              value-key="value"
              :placeholder="t('admin.backoffice.enterprise.studio.choose_source')"
              class="w-full"
              data-testid="enterprise-studio-template-source"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.studio.template.template')"
            class="w-full sm:w-72"
          >
            <USelect
              v-model="templateId"
              :items="templateItems"
              value-key="value"
              :loading="templatesQuery.isFetching.value"
              :disabled="!templateSource || !templateItems.length"
              :placeholder="templatePlaceholder"
              class="w-full"
              data-testid="enterprise-studio-template-id"
            />
          </UFormField>
        </div>
        <UCheckbox
          v-model="makeDefault"
          :label="t('admin.backoffice.enterprise.studio.template.make_default')"
          :description="t('admin.backoffice.enterprise.studio.template.make_default_help')"
          data-testid="enterprise-studio-template-default"
        />
        <UButton
          icon="i-heroicons-document-duplicate"
          :loading="copying"
          :disabled="!templateId || copying"
          data-testid="enterprise-studio-template-copy"
          @click="copyTemplate"
        >
          {{ t('admin.backoffice.enterprise.studio.template.action') }}
        </UButton>

        <ul
          v-if="copyResults.length"
          class="divide-y divide-neutral-100 rounded-md border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
          data-testid="enterprise-studio-template-results"
        >
          <li
            v-for="result in copyResults"
            :key="result.workspace_id"
            class="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            :data-testid="`enterprise-studio-template-result-${result.workspace_id}`"
          >
            <bdi class="min-w-0 truncate">{{ workspaceName(result.workspace_id) }}</bdi>
            <UBadge
              :color="OUTCOME_COLORS[result.outcome] || 'neutral'"
              variant="subtle"
            >
              {{ outcomeLabel(result.outcome) }}
            </UBadge>
          </li>
        </ul>
      </div>
    </UCard>

    <EnterpriseStudioProfileModal
      :open="editing !== null"
      :customer-slug="customer.slug"
      :workspace="editing"
      @update:open="(value) => { if (!value) editing = null }"
    />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import {
  useBackofficeEnterpriseMutations,
  useBackofficeEnterpriseStudioTemplates,
  useBackofficeEnterpriseWorkspaces,
} from '~/composables/query/useBackofficeEnterprise.js'
import { sectionPath } from '~/lib/backoffice/enterprise.js'
import EnterpriseStudioProfileModal from '~/components/backoffice/enterprise/EnterpriseStudioProfileModal.vue'

/**
 * The customer's studio, workspace by workspace: whether it is open there,
 * its organisation profile (staff edit it here, the emblem included), one
 * profile applied to every linked workspace, and a house template copied to
 * all of them. A same-named copy is updated in place, so copying again after
 * a change of the template is how the change reaches every workspace.
 */
const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const OUTCOME_COLORS = { created: 'success', updated: 'info', source: 'neutral', full: 'warning' }

const { t } = useI18n()
const alert = useAlert()
const slug = computed(() => props.customer.slug)
const { data: workspaces, isLoading, isError } = useBackofficeEnterpriseWorkspaces(slug)
const live = computed(() => (workspaces.value || []).filter((row) => row.live))
const studioFeature = computed(() => Boolean(props.contract?.features?.document_studio))
const { applyStudioProfile, copyStudioTemplate } = useBackofficeEnterpriseMutations()

const editing = ref(null)
const workspaceItems = computed(() => live.value.map((row) => ({ value: row.workspace_id, label: row.name })))

function workspaceName(workspaceId) {
  return live.value.find((row) => row.workspace_id === workspaceId)?.name ?? `#${workspaceId}`
}

const profileSource = ref(undefined)
const applying = ref(false)

function applyProfile() {
  const source = profileSource.value
  if (!source || applying.value) return
  const others = live.value.length - 1
  alert.confirm(
    t('admin.backoffice.enterprise.studio.apply.confirm', { name: workspaceName(source), count: others }, others),
    () => {
      applying.value = true
      return applyStudioProfile.mutateAsync({ slug: slug.value, data: { source_workspace_id: source } })
        .then((response) => {
          const changed = response?.data?.changed_workspace_ids?.length ?? 0
          alert.success(changed
            ? t('admin.backoffice.enterprise.studio.apply.done', { count: changed }, changed)
            : t('admin.backoffice.enterprise.studio.apply.unchanged'))
        })
        .catch((error) => alert.error(error?.data?.message || t('admin.backoffice.enterprise.studio.apply.failed')))
        .finally(() => { applying.value = false })
    },
  )
}

const templateSource = ref(undefined)
const templateId = ref(undefined)
const makeDefault = ref(true)
const copying = ref(false)
const copyResults = ref([])

const templatesQuery = useBackofficeEnterpriseStudioTemplates(slug, templateSource)
/** A failed template list must not read as "this workspace has no templates". */
const templatePlaceholder = computed(() => {
  if (!templateSource.value || templatesQuery.isFetching.value || templateItems.value.length) {
    return t('admin.backoffice.enterprise.studio.template.choose')
  }
  return templatesQuery.isError.value
    ? t('admin.backoffice.enterprise.errors.load')
    : t('admin.backoffice.enterprise.studio.template.none')
})
const templateItems = computed(() => (templatesQuery.data.value || [])
  .filter((template) => template.status !== 'failed')
  .map((template) => ({
    value: template.id,
    label: template.is_default
      ? t('admin.backoffice.enterprise.studio.template.default_name', { name: template.name })
      : template.name,
  })))

watch(templateSource, () => {
  templateId.value = undefined
  copyResults.value = []
})

watch(templateItems, (items) => {
  if (templateId.value === undefined && items.length) templateId.value = items[0].value
})

function outcomeLabel(outcome) {
  return t(`admin.backoffice.enterprise.studio.template.outcomes.${outcome}`)
}

function copyTemplate() {
  const source = templateSource.value
  const id = templateId.value
  if (!source || !id || copying.value) return
  const name = templatesQuery.data.value?.find((template) => template.id === id)?.name ?? ''
  const others = live.value.length - 1
  alert.confirm(
    t('admin.backoffice.enterprise.studio.template.confirm', { name, count: others }, others),
    () => {
      copying.value = true
      return copyStudioTemplate.mutateAsync({
        slug: slug.value,
        data: { source_workspace_id: source, template_id: id, make_default: makeDefault.value },
      })
        .then((response) => {
          copyResults.value = response?.data || []
          const full = copyResults.value.filter((result) => result.outcome === 'full').length
          if (full) alert.warning(t('admin.backoffice.enterprise.studio.template.full_warning', { count: full }, full))
          else alert.success(t('admin.backoffice.enterprise.studio.template.done'))
        })
        .catch((error) => alert.error(error?.data?.message || t('admin.backoffice.enterprise.studio.template.failed')))
        .finally(() => { copying.value = false })
    },
  )
}
</script>
