<template>
  <UModal
    v-model:open="isModalOpen"
    :ui="{ content: 'sm:max-w-2xl' }"
    :title="t('forms.first_submission.title')"
    :description="t('forms.first_submission.description')"
  >
    <template #body>
      <!-- Quick Actions -->
      <div class="space-y-3 mb-6">
        <div class="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <p class="text-sm text-neutral-500 sm:w-36 sm:flex-shrink-0">
            {{ t('forms.first_submission.share_label') }}
          </p>
          <ShareFormUrl
            class="flex-grow"
            :form="form"
          />
        </div>
        <div class="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <p class="text-sm text-neutral-500 sm:w-36 sm:flex-shrink-0">
            {{ t('forms.first_submission.responses_label') }}
          </p>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-table-cells"
            class="min-h-11 self-start sm:min-h-9"
            :label="t('forms.first_submission.responses_cta')"
            @click="trackOpenDbClick"
          />
        </div>
      </div>

      <!-- Integrations Section -->
      <div class="border-t border-neutral-200 pt-5">
        <div class="flex items-center justify-between mb-3">
          <p class="flex items-center gap-1.5 text-neutral-700 font-semibold text-sm">
            <UIcon name="i-heroicons-link" class="size-4 shrink-0 text-neutral-500" aria-hidden="true" />
            {{ t('forms.first_submission.connect_title') }}
          </p>
          <NuxtLink
            :to="integrationsPageUrl"
            target="_blank"
            class="text-xs text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1"
            @click="trackIntegrationsLinkClick"
          >
            {{ t('forms.first_submission.all_integrations') }}
            <Icon
              name="heroicons:arrow-top-right-on-square-16-solid"
              size="12px"
            />
          </NuxtLink>
        </div>
        <p class="text-xs text-neutral-500 mb-4">
          {{ t('forms.first_submission.connect_body') }}
        </p>

        <!-- Featured Integration: Email -->
        <button
          v-if="availableIntegrations.has('email')"
          type="button"
          class="w-full text-start bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4 hover:bg-blue-100 transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-brand-600"
          @click="openEmailIntegration"
        >
          <div class="flex items-start gap-3">
            <div class="flex-shrink-0 w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
              <Icon
                name="heroicons:envelope-20-solid"
                class="text-blue-600"
                size="20px"
              />
            </div>
            <div class="flex-grow">
              <div class="flex items-center gap-2">
                <p class="text-sm font-semibold text-neutral-800">
                  {{ t('forms.first_submission.email_title') }}
                </p>
                <UBadge
                  variant="subtle"
                  color="success"
                  size="xs"
                >
                  {{ t('forms.first_submission.recommended') }}
                </UBadge>
              </div>
              <p class="text-xs text-neutral-600 mt-1">
                {{ t('forms.first_submission.email_body') }}
              </p>
            </div>
            <Icon
              :name="chevronIcon"
              class="text-neutral-400 group-hover:text-blue-600 transition-colors flex-shrink-0"
              size="20px"
            />
          </div>
        </button>

        <!-- Other Popular Integrations -->
        <p class="text-xs text-neutral-500 mb-2">
          {{ t('forms.first_submission.more_integrations') }}
        </p>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <IntegrationListOption
            v-for="integration in popularIntegrations"
            :key="integration.id"
            :integration="integration"
            :workspace="planWorkspace"
            @select="openIntegrationPage"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import ShareFormUrl from '~/components/open/forms/components/ShareFormUrl.vue'
import IntegrationListOption from '~/components/open/integrations/components/IntegrationListOption.vue'
import { integrationHasPlanFeature, useIntegrationCatalog } from '~/components/open/integrations/components/useIntegrationCatalog'
import { integrationRequiredFeature, integrationRequiresUpgrade, integrationUpgradeScenario } from '~/lib/plan/integration-gates'

const props = defineProps({
  show: { type: Boolean, required: true },
  form: { type: Object, required: true }
})

const emit = defineEmits(['close'])
const { isRtl } = useAppDirection()
const chevronIcon = computed(() => isRtl.value ? 'heroicons:chevron-left' : 'heroicons:chevron-right')

// Modal state
const isModalOpen = computed({
  get() {
    return props.show
  },
  set(value) {
    if (!value) {
      emit("close")
    }
  }
})

const confetti = useConfetti()
const amplitude = useAmplitude()
const { t } = useI18n()
const { availableIntegrations, workspace: planWorkspace } = useIntegrationCatalog(() => props.form)
const selectedIntegration = ref(null)
const { isAllowed: fallbackAllowed, requestUpgrade } = usePlanFeatureGate(
  () => integrationRequiredFeature(selectedIntegration.value),
  {
    workspace: planWorkspace,
    scenario: () => integrationUpgradeScenario(selectedIntegration.value),
  },
)
const isAllowed = computed(() => integrationHasPlanFeature(
  integrationRequiredFeature(selectedIntegration.value), planWorkspace.value, fallbackAllowed.value,
))

// Immediate: the form mounts this modal only once it opens.
watch(() => props.show, () => {
  if (props.show) {
    confetti.play()
    useAmplitude().logEvent('form_first_submission_modal_viewed')
  }
}, { immediate: true })

// Integrations page URL
const integrationsPageUrl = computed(() => {
  return `/forms/${props.form.slug}/show/integrations`
})

// Popular integrations to display (subset from integrations.json)
const popularIntegrations = computed(() => ['slack', 'google_sheets', 'zapier', 'webhook']
  .map(id => availableIntegrations.value.get(id))
  .filter(Boolean))

const trackOpenDbClick = () => {
  const submissionsUrl = props.form.submissions_url
  window.open(submissionsUrl, '_blank')
  amplitude.logEvent('form_first_submission_modal_open_db_click')
}

const trackIntegrationsLinkClick = () => {
  amplitude.logEvent('form_first_submission_modal_integrations_link_click')
}

const openEmailIntegration = () => {
  amplitude.logEvent('form_first_submission_modal_email_integration_click')
  openIntegrationPage('email')
}

const openIntegrationPage = (id) => {
  const integration = availableIntegrations.value.get(id)
  if (!integration) return useAlert().warning(t('forms.integrations.not_found'))
  selectedIntegration.value = integration
  if (integrationRequiresUpgrade(integration, isAllowed.value)) {
    requestUpgrade()
    return
  }
  if (integration.is_configured === false && integration.id !== 'sms') {
    return useAlert().warning(t('integrations.list_option.tooltip_unconfigured', { name: integration.name }))
  }
  amplitude.logEvent('form_first_submission_modal_integration_click', { integration_id: integration.id })
  const url = `${integrationsPageUrl.value}?integration=${integration.id}`
  window.open(url, '_blank', 'noopener,noreferrer')
}
</script>