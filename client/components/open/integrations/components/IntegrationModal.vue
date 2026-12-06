<template>
  <Teleport v-if="integrationKey === 'google_sheets' && isOpen" to="body">
    <div class="fixed inset-0 z-40 bg-black/50" aria-hidden="true" />
  </Teleport>
  <UModal 
    v-model:open="isOpen" 
    :dismissible="false" 
    :close="false"
    :modal="integrationKey !== 'google_sheets'"
    :description="integration?.description"
    :content="{ onCloseAutoFocus: restoreFocus, ...(integrationKey === 'google_sheets' ? { as: GoogleSheetsDialogSurface, 'aria-modal': !externalPickerOpen } : {}) }"
    :ui="{ content: integrationKey === 'google_sheets' ? 'sm:max-w-2xl z-50' : 'sm:max-w-2xl', wrapper: 'min-w-0 flex-1', description: 'sr-only', body: 'overscroll-contain' }"
  >
    <template #title>
      <span class="flex min-w-0 items-center gap-4 px-2">
        <Icon
          :name="integration?.icon"
          class="shrink-0 text-brand-600"
          size="40px"
          aria-hidden="true"
        />
        <span class="min-w-0 break-words text-lg font-semibold">
          {{ integration?.name }}
          <pro-tag
            v-if="requiredFeature && !unavailableWithoutUpgrade"
            :feature="requiredFeature"
            :scenario="upgradeScenario"
            :allowed="hasRequiredFeature"
            :workspace="planWorkspace"
          />
        </span>
      </span>
    </template>
    <template #actions>
      <UButton
        v-if="crisp.isEnabled"
        color="neutral"
        variant="outline"
        icon="i-heroicons-question-mark-circle"
        size="sm"
        @click="openHelp"
      >
        {{ t('common.help') }}
      </UButton>
    </template>

    <template #body>
      <OverlayScrollbarsComponent defer class="overflow-y-auto px-2">
        <UAlert
          v-if="isPlanLocked"
          class="mb-4"
          icon="i-heroicons-lock-closed"
          color="warning"
          variant="subtle"
          :title="t(`plan_limits.scenarios.${upgradeScenario}.title`)"
          :description="t(`plan_limits.scenarios.${upgradeScenario}.description`)"
          :actions="integrationUpgradeActions"
        />
        <UAlert
          v-if="draftLoadFailed"
          class="mb-4"
          color="warning"
          variant="subtle"
          :title="t(savedIntegrationError ? 'integrations.modal.load_error' : 'integrations.modal.not_found')"
        >
          <template #actions>
            <UButton
              color="warning"
              size="xs"
              :loading="savedIntegrationFetching"
              :label="t('common.retry')"
              @click="refetchIntegration"
            />
          </template>
        </UAlert>
        <div
          v-else-if="!draftReady"
          role="status"
          class="p-8"
        >
          <span class="sr-only">{{ t('common.loading') }}</span>
          <USkeleton class="h-32 w-full" />
        </div>
        <PlanFeatureGate
          v-else
          :feature="requiredFeature"
          :scenario="upgradeScenario"
          :allowed="!isPlanLocked || integrationKey === 'morning'"
          :workspace="planWorkspace"
          :label="integration.name"
        >
        <!-- Morning gates its paid fields internally so setup support stays available. -->
        <VForm
          :id="settingsFormId"
          size="sm"
          submit-on-enter
          @submit.prevent="save"
        >
          <Suspense v-if="integration && draftReady">
            <component
              :is="component"
              v-if="component"
              ref="integrationEditor"
              :form="form"
              :integration="integration"
              :integration-data="integrationData"
              :form-integration-id="formIntegrationId"
              :form-integration="formIntegration"
              @external-picker-open="externalPickerOpen = $event"
            />
            <template #fallback>
              <div class="flex items-center justify-center p-8">
                <USkeleton class="h-32 w-full" />
              </div>
            </template>
          </Suspense>
        </VForm>
        </PlanFeatureGate>

        <!--
          Deliberately outside the configuration gate above. This is the
          record of what the integration already did, not a control that can
          make it do more. For Morning those are tax documents that cannot be
          edited or deleted once issued, and this is the only screen in the
          product that reads them, so a lapsed plan must not take it away —
          the API keeps the matching endpoint outside its own gate for exactly
          this reason. It appears only for a stored integration, so it never
          shows during first-time setup.
        -->
        <Suspense v-if="recordComponent && formIntegrationId">
          <component
            :is="recordComponent"
            :form-id="form.id"
            :form-integration-id="formIntegrationId"
            :workspace="planWorkspace"
          />
          <template #fallback>
            <USkeleton class="h-24 w-full" />
          </template>
        </Suspense>
      </OverlayScrollbarsComponent>
    </template>

    <template #footer>
      <div class="w-full space-y-3">
        <p v-if="saveError" role="alert" class="break-words text-sm text-error">
          {{ saveError }}
        </p>
        <div class="flex w-full flex-wrap justify-center gap-2">
          <UButton
            class="max-w-full px-8"
            :class="integrationKey === 'google_sheets' ? 'min-h-11' : ''"
            :type="isPlanLocked || unavailableWithoutUpgrade ? 'button' : 'submit'"
            :form="settingsFormId"
            :loading="loading"
            :disabled="!isPlanLocked && !draftReady"
            @click="handleGatedSaveClick"
          >
            {{ t(integrationKey === 'google_sheets' && (!formIntegrationId || formIntegration?.sheets_capabilities?.configure_copy)
              ? 'integrations.google_sheets.save_connection' : 'common.save') }}
            <ProTag
              v-if="requiredFeature && !unavailableWithoutUpgrade"
              :feature="requiredFeature"
              :scenario="upgradeScenario"
              :allowed="hasRequiredFeature"
              :workspace="planWorkspace"
              :interactive="false"
            />
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            class="max-w-full px-8"
            :class="integrationKey === 'google_sheets' ? 'min-h-11' : ''"
            :disabled="isSaving"
            @click.prevent="isOpen = false"
          >
            {{ t('common.close') }}
          </UButton>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, nextTick, ref, toValue, watch } from "vue"
import { useComponentRegistry } from "~/composables/components/useComponentRegistry"
import ProTag from "~/components/app/ProTag.vue"
import GoogleSheetsDialogSurface from './GoogleSheetsDialogSurface.vue'
import PlanFeatureGate from "~/components/app/PlanFeatureGate.vue"
import { formPlanWorkspace, scenarioForPlanFeature } from "~/lib/plan/feature-gates"
import { emailCreationRequiresAdvancedRecipients, integrationHasPlanFeature, integrationUnavailableWithoutUpgrade } from './useIntegrationCatalog'
import { readableServerMessage } from "~/lib/server-message.js"
import { focusFirstInvalidField } from "~/lib/forms/focusFirstInvalidField.js"
import {
  integrationNeedsSalesContact,
  integrationRequiredFeature,
  integrationUpgradeScenario,
} from "~/lib/plan/integration-gates"

const { t, locale } = useI18n()
const settingsFormId = `integration-settings-${useId()}`
const previousFocus = ref(null)
const saveError = ref(null)
const externalPickerOpen = ref(false)
provide('googleSheetsPickerOpen', externalPickerOpen)

const props = defineProps({
  show: { type: Boolean, required: true },
  form: { type: Object, required: true },
  integrationKey: { type: String, required: true },
  integration: { type: Object, required: true },
  formIntegrationId: { type: Number, required: false, default: null }
})

const alert = useAlert()
const emit = defineEmits(["close"])
const { current: workspace, workspaces } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value, workspaces?.value))
const integrationEditor = ref(null)

const requiredFeature = computed(() => {
  const feature = integrationRequiredFeature(props.integration)
  if (!newEmailNeedsList.value || !hasIntegrationList.value) return feature
  if (emailCreationRequiresAdvancedRecipients(formIntegrationsData.value)) return 'email_advanced_recipients'
  return feature === 'email_advanced_recipients' ? null : feature
})
const upgradeScenario = computed(() => scenarioForPlanFeature(requiredFeature.value || integrationUpgradeScenario(props.integration)))
const {
  isAllowed: fallbackAllowed,
  requestUpgrade: requestProIntegrationUpgrade,
} = usePlanFeatureGate(requiredFeature, { scenario: upgradeScenario, workspace: planWorkspace })
const hasRequiredFeature = computed(() => integrationHasPlanFeature(
  requiredFeature.value, planWorkspace.value, fallbackAllowed.value,
))
const unavailableWithoutUpgrade = computed(() => integrationUnavailableWithoutUpgrade(props.integration, planWorkspace.value))
const isPlanLocked = computed(
  () => !unavailableWithoutUpgrade.value && !!requiredFeature.value && !hasRequiredFeature.value,
)
// Integrations can keep their own call to action instead of the generic
// upgrade label; Morning uses this for its Basic approval-email prompt.
const integrationUpgradeActions = computed(() => [{
  label: integrationNeedsSalesContact(props.integration)
    ? t('plan_limits.contact_sales_cta')
    : t(upgradeScenario.value === 'morning_integration'
      ? 'plan_limits.scenarios.morning_integration.cta'
      : 'plan_limits.upgrade_cta'),
  color: 'warning',
  onClick: requestProIntegrationUpgrade,
}])

const { createIntegration, updateIntegration } = useFormIntegrations()

// Create mutations with reactive IDs
const formId = computed(() => props.form.id)
const formIntegrationId = computed(() => props.formIntegrationId)

const createIntegrationMutation = createIntegration(formId)
const updateIntegrationMutation = updateIntegration(formId, formIntegrationId)

const isSaving = computed(() => createIntegrationMutation.isPending.value || updateIntegrationMutation.isPending.value)
const loading = computed(() => isSaving.value || (!isPlanLocked.value && !draftLoadFailed.value && (
  isIntegrationsLoading.value || (draftReady.value && component.value && !integrationEditor.value)
)))

// Computed property to handle show/hide logic for UModal
const isOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value && !isSaving.value) {
      emit('close')
    }
  }
})

watch(() => props.show, (show, wasShown) => {
  if (import.meta.client && show && !wasShown) previousFocus.value = document.activeElement
}, { immediate: true })

function restoreFocus(event) {
  event.preventDefault()
  const target = previousFocus.value
  if (target?.isConnected && typeof target.focus === 'function') target.focus({ preventScroll: true })
}

const crisp = useCrisp()
const openHelp = () => {
  if (props.integration && props.integration?.crisp_help_page_slug) {
    crisp.openHelpdeskArticle(props.integration?.crisp_help_page_slug)
    return
  }
  crisp.openHelpdesk()
}

// Use query composables to get form integrations
const { list } = useFormIntegrations()
const newEmailNeedsList = computed(() => !formIntegrationId.value && props.integrationKey === 'email')
const {
  data: formIntegrationsData,
  isLoading: isIntegrationsLoading,
  isError: savedIntegrationError,
  isSuccess: savedIntegrationLoaded,
  isFetching: savedIntegrationFetching,
  refetch: refetchIntegration,
} = list(formId, {
  enabled: computed(() => props.show && (!!formIntegrationId.value || newEmailNeedsList.value)),
})
const hasIntegrationList = computed(() => Array.isArray(formIntegrationsData.value))

// Get the specific form integration by ID
const formIntegration = computed(() => {
  if (!props.formIntegrationId || !formIntegrationsData.value) return null
  return formIntegrationsData.value.find(
    integration => Number(integration.id) === Number(props.formIntegrationId)
      && integration.integration_id === props.integrationKey,
  )
})

const { getIntegrationComponent, getIntegrationRecordComponent } = useComponentRegistry()

const component = computed(() => {
  if (!props.integration) return null
  return getIntegrationComponent(props.integration.id)
})

const recordComponent = computed(() => {
  if (!props.integration?.record_component) return null
  return getIntegrationRecordComponent(props.integration.record_component)
})

const integrationData = useForm({
  integration_id: props.integrationKey,
  status: 'active',
  data: {},
  logic: null,
  oauth_id: null,
})
const draftIdentity = computed(
  () => `${formId.value}:${props.integrationKey}:${formIntegrationId.value ?? 'new'}`,
)
const initializedDraft = ref(null)
const draftReady = computed(
  () => initializedDraft.value === draftIdentity.value
    && (!formIntegrationId.value || !!formIntegration.value)
    && (!newEmailNeedsList.value || hasIntegrationList.value),
)
const draftLoadFailed = computed(
  () => (!!formIntegrationId.value && !formIntegration.value
    && (savedIntegrationError.value || savedIntegrationLoaded.value))
    || (newEmailNeedsList.value && !hasIntegrationList.value && savedIntegrationError.value),
)

// A card keeps this modal mounted. Reopen from the saved record, but never
// replace an open draft when polling refreshes the integration's run status.
watch(
  [() => props.show, draftIdentity, formIntegration],
  ([show, identity, saved], [wasShown, previousIdentity] = []) => {
    if (!show) {
      initializedDraft.value = null
      return
    }
    if (!wasShown || previousIdentity !== identity) {
      initializedDraft.value = null
    }
    if (initializedDraft.value === identity || (formIntegrationId.value && !saved)) return

    saveError.value = null
    integrationData.resetAndFill({
      integration_id: saved?.integration_id ?? props.integrationKey,
      status: saved?.status ?? 'active',
      data: saved?.data ?? {},
      logic: saved?.logic && !Array.isArray(saved.logic) ? saved.logic : null,
      oauth_id: saved?.oauth_id ?? null,
    })
    initializedDraft.value = identity
  },
  { immediate: true },
)

const save = () => {
  if (loading.value) return
  if (unavailableWithoutUpgrade.value) {
    alert.warning(t('plan_limits.unavailable.description'))
    return
  }
  if (isPlanLocked.value) {
    requestProIntegrationUpgrade()
    return
  }
  if (!draftReady.value) {
    alert.error(t('integrations.modal.load_error'))
    return
  }
  if (integrationEditor.value?.guardSave?.() === false) return

  const isUpdating = !!toValue(formIntegrationId)
  const mutation = isUpdating ? updateIntegrationMutation : createIntegrationMutation
  saveError.value = null

  // Use Form's mutate which handles data extraction and error handling
  integrationData.mutate(mutation)
    .then((result) => {
      alert.success(result.message)
      emit('close')
    })
    .catch((error) => {
      // Plan-limit hard block (e.g. `pro_integration`, `custom_smtp`): the
      // mutation's composed onError already opened the targeted upgrade
      // modal. Don't double-surface as an inline error toast.
      if (isPlanLimitError(error)) {
        handlePlanLimitError(error)
        return
      }
      saveError.value = readableServerMessage(error, { locale: locale.value }) || t('integrations.modal.save_error')
      nextTick().then(focusFirstError)
    })
}

function handleGatedSaveClick(event) {
  if (isPlanLocked.value || unavailableWithoutUpgrade.value) {
    event.preventDefault()
    save()
  }
}

function focusFirstError() {
  const form = document.getElementById(settingsFormId)
  if (form) focusFirstInvalidField({ root: form, fieldScope: null })
}
</script>
