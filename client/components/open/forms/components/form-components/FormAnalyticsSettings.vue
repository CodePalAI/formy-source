<template>
  <VForm size="sm">
    <div class="space-y-5">
      <SettingsTabHeader
        :description="t('forms.stats.settings.description')"
        help-path="/help/add-meta-pixel-or-ga4"
      >
        <template #badge>
          <ProTag
            feature="analytics"
            scenario="analytics"
            :allowed="canUseAnalytics"
            :workspace="planWorkspace"
            :upgrade-modal-title="t('plan_limits.scenarios.analytics.title')"
            :upgrade-modal-description="t('plan_limits.scenarios.analytics.description')"
          />
        </template>
      </SettingsTabHeader>

      <SettingsSection
        icon="i-heroicons-chart-bar"
        :title="t('forms.stats.settings.provider_label')"
        :description="t('editor.form_settings.analytics.provider_section_desc')"
      >
        <template #actions>
          <SettingsStatusBadge
            :label="providerStatus.label"
            :icon="providerStatus.icon"
            :tone="providerStatus.tone"
          />
        </template>

        <FlatSelectInput
          id="analytics-provider-options"
          :form="analyticsSettings"
          name="analytics.provider"
          :label="t('forms.stats.settings.provider_label')"
          :options="providerOptions"
          :placeholder="t('forms.stats.settings.provider_placeholder')"
          :clearable="true"
          class="max-w-xs"
        />

        <SettingsReveal :show="!!form.analytics.provider">
          <PlanFeatureGate
            feature="analytics"
            :allowed="canUseAnalytics"
            :workspace="planWorkspace"
            :label="trackingIdConfig.label"
            :upgrade-modal-title="t('plan_limits.scenarios.analytics.title')"
            :upgrade-modal-description="t('plan_limits.scenarios.analytics.description')"
          >
            <TextInput
              id="analytics-tracking-id"
              :form="analyticsSettings"
              name="analytics.tracking_id"
              class="max-w-xs"
              :label="trackingIdConfig.label"
              :placeholder="trackingIdConfig.placeholder"
              :help="trackingIdConfig.help"
              :required="true"
              :max-char-limit="50"
              :pattern="trackingIdConfig.pattern"
              dir="ltr"
              wrapper-class="mb-0"
              @blur="normalizeTrackingId"
            >
              <template #error>
                <p
                  v-if="trackingIdError"
                  id="analytics-tracking-id-error"
                  class="mt-1 text-xs leading-5 text-red-600"
                  role="alert"
                >
                  {{ trackingIdError }}
                </p>
              </template>
            </TextInput>
          </PlanFeatureGate>
        </SettingsReveal>
      </SettingsSection>
    </div>
  </VForm>
</template>

<script setup>
import ProTag from "~/components/app/ProTag.vue"
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import SettingsTabHeader from './settings/SettingsTabHeader.vue'
import SettingsSection from './settings/SettingsSection.vue'
import SettingsStatusBadge from './settings/SettingsStatusBadge.vue'
import SettingsReveal from './settings/SettingsReveal.vue'
import { getFormSavePreflightIssues } from '~/lib/forms/form-save-errors'
import { normalizeTrackingId as normalizeAnalyticsTrackingId } from '~/lib/forms/form-analytics.js'
import { selfHostedCustomCodeAllowed } from '~/lib/utils.js'

const { t } = useI18n()
const selfHostedCustomCode = selfHostedCustomCodeAllowed()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(form.value, workspace.value))
const {
  isAllowed: canUseAnalytics,
  requestUpgrade: requestAnalyticsUpgrade,
} = usePlanFeatureGate('analytics', {
  workspace: planWorkspace,
  modalTitle: () => t('plan_limits.scenarios.analytics.title'),
  modalDescription: () => t('plan_limits.scenarios.analytics.description'),
})

const analyticsSettings = computed(() => reactive({
  ...(form.value?.errors ? { errors: form.value.errors } : {}),
  analytics: {
    provider: computed({
      get: () => form.value?.analytics?.provider,
      set: handleProviderChange,
    }),
    tracking_id: computed({
      get: () => form.value?.analytics?.tracking_id,
      set: setTrackingId,
    }),
  },
}))

const providerOptions = computed(() => [
  { name: t('forms.stats.settings.providers.meta_pixel'), value: 'meta_pixel' },
  { name: t('forms.stats.settings.providers.google_analytics'), value: 'google_analytics' },
  { name: t('forms.stats.settings.providers.gtm'), value: 'gtm' },
])

const normalizeAnalytics = (currentForm) => {
  if (!currentForm) return

  const analytics = currentForm.analytics
  if (!analytics || typeof analytics !== 'object' || Array.isArray(analytics)) {
    currentForm.analytics = {
      provider: null,
      tracking_id: null,
    }
    return
  }

  if (!Object.hasOwn(analytics, 'provider')) analytics.provider = null
  if (!Object.hasOwn(analytics, 'tracking_id')) analytics.tracking_id = null
}

watch(form, normalizeAnalytics, { immediate: true })

const providerConfig = {
  meta_pixel: {
    pattern: '^[0-9]+$',
    labelKey: 'forms.stats.settings.pixel_id',
    placeholder: '1234567890123456',
    helpKey: 'forms.stats.settings.pixel_help'
  },
  google_analytics: {
    pattern: '^(?:[Gg]|[Gg][Tt]|[Aa][Ww])-[A-Za-z0-9]+$',
    labelKey: 'forms.stats.settings.measurement_id',
    placeholder: 'G-XXXXXXXXXX',
    helpKey: 'forms.stats.settings.measurement_help'
  },
  gtm: {
    pattern: '^[Gg][Tt][Mm]-[A-Za-z0-9]+$',
    labelKey: 'forms.stats.settings.container_id',
    placeholder: 'GTM-XXXXXXX',
    helpKey: 'forms.stats.settings.container_help'
  }
}

const trackingIdConfig = computed(() => {
  const provider = form.value?.analytics?.provider
  const config = providerConfig[provider]

  if (!config) {
    return {
      label: t('forms.stats.settings.tracking_id'),
      placeholder: '',
      help: '',
      pattern: undefined,
    }
  }

  return {
    label: t(config.labelKey),
    placeholder: config.placeholder,
    help: t(config.helpKey),
    pattern: config.pattern,
  }
})

function translateIssue(issue) {
  if (!issue) return null

  const params = { ...issue.messageParams }
  if (params.providerLabelKey) {
    params.provider = t(params.providerLabelKey)
    delete params.providerLabelKey
  }

  return t(issue.messageKey, params)
}

const analyticsIssue = computed(
  () => getFormSavePreflightIssues(form.value, { strict: true, selfHostedCustomCode })[0] || null,
)

const trackingIdError = computed(() => {
  if (analyticsIssue.value?.key === 'analytics.tracking_id') {
    return translateIssue(analyticsIssue.value)
  }

  return form.value?.errors?.get?.('analytics.tracking_id') || null
})

function syncAnalyticsErrors() {
  const errors = form.value?.errors
  if (!errors?.set || !errors?.clear) return

  const issue = analyticsIssue.value
  if (issue) {
    errors.clear(issue.key === 'analytics.provider' ? 'analytics.tracking_id' : 'analytics.provider')
    errors.set(issue.key, translateIssue(issue))
    return
  }

  errors.clear('analytics.provider')
  errors.clear('analytics.tracking_id')
}

function normalizeTrackingId() {
  const analytics = form.value?.analytics
  if (!analytics || typeof analytics.tracking_id !== 'string') return

  const normalized = normalizeAnalyticsTrackingId(analytics.provider, analytics.tracking_id)
  if (analytics.tracking_id !== normalized) setTrackingId(normalized)
}

function setTrackingId(value) {
  if (!canUseAnalytics.value) {
    requestAnalyticsUpgrade()
    return
  }
  form.value.analytics.tracking_id = value
}

function handleProviderChange(newVal) {
  if (newVal && !canUseAnalytics.value) {
    requestAnalyticsUpgrade()
    return
  }
  if (!form.value?.analytics) return

  form.value.analytics.provider = newVal
  form.value.analytics.tracking_id = null

  if (newVal) {
    nextTick(() => document.getElementById('analytics-tracking-id')?.focus())
  }
}

const providerStatus = computed(() => {
  const provider = form.value?.analytics?.provider
  if (!provider) {
    return {
      label: t('editor.form_settings.analytics.status_off'),
      icon: 'i-heroicons-minus-circle',
      tone: 'neutral',
    }
  }

  const connected = !!form.value?.analytics?.tracking_id && !analyticsIssue.value
  return {
    label: t(connected
      ? 'editor.form_settings.analytics.status_connected'
      : 'editor.form_settings.analytics.status_incomplete'),
    icon: connected ? 'i-heroicons-check-circle' : 'i-heroicons-exclamation-triangle',
    tone: connected ? 'active' : 'warning',
  }
})

watch(
  () => [form.value?.analytics?.provider, form.value?.analytics?.tracking_id],
  syncAnalyticsErrors,
  { immediate: true },
)
</script>
