<template>
  <VForm size="sm">
    <div class="space-y-5">
      <SettingsTabHeader
        :description="$t('editor.form_settings.information.description')"
      >
        <template
          v-if="copyFormOptions.length > 0"
          #actions
        >
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-document-duplicate"
            :label="$t('editor.form_settings.information.copy_settings_cta')"
            @click.prevent="showCopyFormSettingsModal = true"
          />
        </template>
      </SettingsTabHeader>

      <UAlert
        v-if="formsError && !showCopyFormSettingsModal"
        role="alert"
        color="error"
        variant="soft"
        :description="$t('editor.form_settings.information.forms_load_error')"
        :actions="formsRetryActions"
      />

      <SettingsSection
        icon="i-heroicons-identification"
        :title="$t('editor.form_settings.information.basics_section')"
        :description="$t('editor.form_settings.information.basics_section_desc')"
      >
        <TextInput
          :form="form"
          name="title"
          class="max-w-xs"
          :label="$t('editor.form_settings.information.form_name')"
          :placeholder="$t('editor.form_settings.information.form_name_placeholder')"
        />
        <SelectInput
          name="tags"
          :label="$t('editor.form_settings.information.tags')"
          clearable
          :form="form"
          :help="$t('editor.form_settings.information.tags_help')"
          :placeholder="$t('editor.form_settings.information.tags_placeholder')"
          class="max-w-xs"
          :multiple="true"
          :allow-creation="true"
          :options="allTagsOptions"
          wrapper-class="mb-0"
        />
      </SettingsSection>

      <SettingsSection
        icon="i-heroicons-eye"
        :title="$t('editor.form_settings.information.visibility_section')"
        :description="$t('editor.form_settings.information.visibility_section_desc')"
      >
        <template #actions>
          <SettingsStatusBadge
            :label="visibilityStatus.label"
            :icon="visibilityStatus.icon"
            :tone="visibilityStatus.tone"
          />
        </template>

        <FlatSelectInput
          name="visibility"
          :label="$t('editor.form_settings.information.visibility')"
          class="max-w-xs"
          :form="form"
          :placeholder="$t('editor.form_settings.information.visibility_placeholder')"
          :options="visibilityOptions"
        />

        <SettingsReveal :show="isFormClosingOrClosed">
          <RichTextAreaInput
            name="closed_text"
            :allow-fullscreen="true"
            :form="form"
            :label="$t('editor.form_settings.security.closed_form_text')"
            :help="$t('editor.form_settings.security.closed_form_help')"
            :required="false"
            wrapper-class="mb-0"
          />
        </SettingsReveal>
      </SettingsSection>
    </div>
  </VForm>

  <UModal
    v-model:open="showCopyFormSettingsModal"
    :title="$t('editor.form_settings.information.copy_modal_title')"
    :ui="{ title: 'pe-8 text-lg font-semibold' }"
    @close="showCopyFormSettingsModal = false"
  >
    <template #body>
      <VForm size="sm">
        <UAlert
          v-if="formsError"
          role="alert"
          color="error"
          variant="soft"
          class="mb-4"
          :description="$t('editor.form_settings.information.forms_load_error')"
          :actions="formsRetryActions"
        />
        <SelectInput
          v-model="copyFormId"
          name="copy_form_id"
          :label="$t('editor.form_settings.information.copy_from')"
          :placeholder="$t('editor.form_settings.information.choose_form')"
          :searchable="copyFormOptions.length > 5"
          :options="copyFormOptions"
        />
        <UAlert
          v-if="copyLoadError"
          role="alert"
          color="error"
          variant="soft"
          :description="$t('editor.form_settings.information.copy_load_error')"
          :actions="copyRetryActions"
        />
        <div class="mt-4 flex items-center justify-between">
          <UButton
            :loading="copySourceFetching"
            :disabled="copyFormId !== null && !canCopySettings"
            @click="copySettings"
          >
            {{ $t('editor.form_settings.information.confirm_copy') }}
            <ProTag
              v-if="copyPlanRestriction"
              :feature="copyPlanRestriction.feature"
              :scenario="copyPlanRestriction.code"
              :plan="copyPlanRestriction.target_plan"
              :allowed="false"
              :interactive="false"
            />
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            @click="showCopyFormSettingsModal = false"
          >
            {{ $t('editor.form_settings.information.cancel') }}
          </UButton>
        </div>
      </VForm>
    </template>
  </UModal>
</template>

<script setup>
import clonedeep from '~/lib/cloneDeep'
import isEqual from 'lodash/isEqual'
import ProTag from '~/components/app/ProTag.vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import {
  formPlanWorkspace,
  minimumFamilyForScenario,
  scenarioForPlanFeature,
  workspaceCanUsePlanLimit,
  workspaceHasPlanFeature,
} from '~/lib/plan/feature-gates'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { FORM_IDENTITY_KEYS } from '~/lib/forms/createFlow'
import SettingsTabHeader from './settings/SettingsTabHeader.vue'
import SettingsSection from './settings/SettingsSection.vue'
import SettingsStatusBadge from './settings/SettingsStatusBadge.vue'
import SettingsReveal from './settings/SettingsReveal.vue'

const { t } = useI18n()
const alert = useAlert()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)

// Get forms list for current workspace
const { currentId: workspaceId, current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(form.value, workspace.value))
const { forms, isError: formsError, isFetching: formsFetching, refetch: refetchForms } = useFormsList(workspaceId, {
  enabled: computed(() => !!workspaceId.value),
  fetchAll: true,
})

// Reactive state
const showCopyFormSettingsModal = ref(false)
const copyFormId = ref(null)

const selectedCopyForm = computed(() => forms.value.find(item => String(item.id) === String(copyFormId.value)))
const copySourceSlug = computed(() => selectedCopyForm.value?.slug ?? null)
const { detail } = useForms()
const {
  data: copySourceForm,
  isError: copySourceError,
  isFetching: copySourceFetching,
  refetch: refetchCopySource,
} = detail(copySourceSlug, {
  usePrivate: true,
  enabled: computed(() => showCopyFormSettingsModal.value && !!copySourceSlug.value),
})
const sourceMatchesSelection = computed(() => Boolean(
  selectedCopyForm.value && copySourceForm.value
  && String(copySourceForm.value.id) === String(selectedCopyForm.value.id)
  && String(copySourceForm.value.workspace_id) === String(workspaceId.value)
))
const copyLoadError = computed(() => copySourceError.value || Boolean(copySourceForm.value && !sourceMatchesSelection.value))
const canCopySettings = computed(() => sourceMatchesSelection.value && !copySourceFetching.value && !copyLoadError.value)

const COPY_PLAN_SETTINGS = [
  ['no_branding', 'remove_branding'],
  ['seo_meta', 'seo_meta'],
  ['redirect_url', 'redirect_url'],
  ['enable_partial_submissions', 'partial_submissions'],
  ['enable_ip_tracking', 'ip_tracking'],
  ['editable_submissions', 'editable_submissions'],
  ['editable_submissions_button_text', 'editable_submissions'],
  ['clear_empty_fields_on_update', 'database_fields_update'],
  ['analytics', 'analytics'],
  ['custom_code', 'custom_code'],
  ['custom_css', 'custom_css'],
]

function hasConfiguredValue(value) {
  if (value && typeof value === 'object') return Object.values(value).some(hasConfiguredValue)
  if (typeof value === 'string') return value.trim().length > 0
  return Boolean(value)
}

const copyPlanRestriction = computed(() => {
  if (!sourceMatchesSelection.value || !useFeatureFlag('billing.enabled')) return null
  const source = copySourceForm.value
  const copiedEditableSubmissions = Object.hasOwn(source, 'editable_submissions')
    ? source.editable_submissions
    : form.value.editable_submissions
  const restrictions = COPY_PLAN_SETTINGS
    .filter(([key]) => {
      if (key === 'editable_submissions_button_text') return copiedEditableSubmissions
      // Record-match fields belong to the destination and are never copied.
      if (key === 'clear_empty_fields_on_update') return hasConfiguredValue(form.value.database_fields_update)
      return true
    })
    .filter(([key, feature]) => (
      hasConfiguredValue(source[key])
      && !isEqual(source[key], form.value[key])
      && !workspaceHasPlanFeature(planWorkspace.value, feature)
    ))
    .map(([, feature]) => ({
      type: 'plan_limit',
      code: scenarioForPlanFeature(feature),
      feature,
      target_plan: minimumFamilyForScenario(feature),
    }))

  if (source.custom_domain && source.custom_domain !== form.value.custom_domain
    && !workspaceCanUsePlanLimit(planWorkspace.value, 'custom_domains')) {
    restrictions.push({
      type: 'plan_limit',
      code: 'custom_domain',
      target_plan: minimumFamilyForScenario('custom_domain'),
    })
  }

  // One purchase must cover the entire copy, not just the first paid setting.
  const order = FALLBACK_PLAN_MATRIX.tier_order
  return restrictions.sort((a, b) => order.indexOf(b.target_plan) - order.indexOf(a.target_plan))[0] || null
})
const formsRetryActions = computed(() => [{
  label: t('common.retry'), color: 'neutral', variant: 'outline',
  loading: formsFetching.value, onClick: () => refetchForms(),
}])
const copyRetryActions = computed(() => [{
  label: t('common.retry'), color: 'neutral', variant: 'outline',
  loading: copySourceFetching.value, onClick: () => refetchCopySource(),
}])

// Computed properties
const visibilityOptions = computed(() => [
  {
    name: t('editor.form_settings.information.published'),
    value: 'public',
  },
  {
    name: t('editor.form_settings.information.draft_label'),
    value: 'draft',
  },
  {
    name: t('editor.form_settings.information.closed_label'),
    value: 'closed',
  },
])

const VISIBILITY_STATUS = {
  public: { statusKey: 'status_published', icon: 'i-heroicons-globe-alt', tone: 'active' },
  draft: { statusKey: 'status_draft', icon: 'i-heroicons-pencil-square', tone: 'neutral' },
  closed: { statusKey: 'status_closed', icon: 'i-heroicons-lock-closed', tone: 'warning' },
}

const visibilityStatus = computed(() => {
  const status = VISIBILITY_STATUS[form.value?.visibility] || VISIBILITY_STATUS.draft

  return {
    // The dropdown labels spell out consequences ("Closed - no new responses"),
    // which is right there but far too long for a header badge, so the badge
    // takes a short status word instead.
    label: t(`editor.form_settings.information.${status.statusKey}`),
    icon: status.icon,
    tone: status.tone,
  }
})

const copyFormOptions = computed(() => {
  if (!forms.value) return []
  return forms.value
    .filter((formItem) => {
      return form.value.id !== formItem.id
    })
    .map((formItem) => {
      return {
        name: formItem.title,
        value: formItem.id,
      }
    })
})

const allTagsOptions = computed(() => {
  if (!forms.value) return []
  
  // Extract all unique tags from forms
  let tags = []
  forms.value.forEach((formItem) => {
    if (formItem.tags && formItem.tags.length) {
      if (typeof formItem.tags === "string" || formItem.tags instanceof String) {
        tags = tags.concat(formItem.tags.split(","))
      } else if (Array.isArray(formItem.tags)) {
        tags = tags.concat(formItem.tags)
      }
    }
  })
  
  return [...new Set(tags)].map((tagname) => {
    return {
      name: tagname,
      value: tagname,
    }
  })
})

// New computed property for v-if condition
const isFormClosingOrClosed = computed(() => {
  return form.value.closes_at || form.value.visibility === 'closed'
})

// Methods
const copySettings = () => {
  if (copyFormId.value == null) {
    alert.error(t('editor.form_settings.information.select_copy_form_error'))
    return
  }

  if (!canCopySettings.value) {
    alert.error(t('editor.form_settings.information.copy_load_error'))
    return
  }
  if (copyPlanRestriction.value) {
    openPlanLimitUpgrade(copyPlanRestriction.value)
    return
  }
  const copyForm = clonedeep(copySourceForm.value)

  // Copy configuration, not content, identity, organisation or state derived from another form.
  const preservedFormKeys = [
    ...FORM_IDENTITY_KEYS,
    "title",
    "description",
    "properties",
    "removed_properties",
    "translations",
    "cleanings",
    "views_count",
    "submissions_count",
    "folder_id",
    "pinned_at",
    "trend",
    "published_at",
    "is_single_step",
    "is_closed",
    "is_password_protected",
    "has_password",
    "max_number_of_submissions_reached",
    "is_pro",
    "is_trialing",
    "features",
    "plan_tier",
    "plan_stripped_features",
    "max_file_size",
    "captcha_site_keys",
    "signing_flow_enabled",
    "signing_flow_settings",
    "signing_flow_steps",
    "signing_flow_notify_respondent",
    "notion_database_url",
    "database_id",
    "database_fields_update",
    "creator",
    "creator_id",
    "deleted_at",
    "last_edited_human",
  ]
  preservedFormKeys.forEach((property) => {
    delete copyForm[property]
  })

  // Apply changes
  Object.keys(copyForm).forEach((property) => {
    form.value[property] = copyForm[property]
  })
  showCopyFormSettingsModal.value = false
  alert.success(t('editor.form_settings.information.copy_success'))
}
</script>
