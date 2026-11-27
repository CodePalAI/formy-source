<template>
  <div class="space-y-4">
    <div class="flex flex-col flex-wrap items-start justify-between gap-4 sm:flex-row sm:items-center">
      <div class="flex-1">
        <h3 class="text-lg font-medium text-neutral-900">
          {{ t('workspaces.custom_code.title') }} <ProTag
            v-if="!customCodeDeploymentDisabled"
            feature="custom_code"
            scenario="custom_code"
            :allowed="canUseCustomCodePlan"
            class="mb-2 block"
            :upgrade-modal-title="t('workspaces.custom_code.upgrade_modal_title')"
            :upgrade-modal-description="t('workspaces.custom_code.upgrade_modal_description')"
          />
        </h3>
        <p class="mt-1 text-sm text-neutral-500">
          {{ t('workspaces.custom_code.description', { tag: '<head>' }) }}
        </p>
      </div>
      <UButton
        v-if="crisp.isEnabled"
        :label="t('common.help')"
        icon="i-heroicons-question-mark-circle"
        variant="outline"
        color="neutral"
        @click="crisp.openHelpdeskArticle('how-do-i-add-custom-code-to-my-form-1amadj3')"
      />
    </div>

    <UAlert
      v-if="!canUseCustomCodePlan && !customCodeDeploymentDisabled"
      icon="i-heroicons-user-group-20-solid"
      class="mb-4"
      color="warning"
      variant="subtle"
      :title="t('workspaces.custom_code.pro_required_title')"
      :description="t('workspaces.custom_code.pro_required_description')"
      :actions="[{
        label: t('workspaces.custom_code.pro_required_cta'),
        color: 'warning',
        variant: 'solid',
        onClick: requestCustomCodeUpgrade
      }]"
    />
    <UAlert
      v-if="protectedSigningOffered(workspace)"
      class="mb-4"
      color="neutral"
      variant="subtle"
      icon="i-heroicons-shield-exclamation"
      :title="t('evidence.custom_code_notice.title')"
      :description="t('evidence.custom_code_notice.body')"
    />

    <VForm size="sm">
      <form
        @submit.prevent="saveChanges"
      >
        <div class="space-y-4">
          <PlanFeatureGate
            feature="custom_code"
            :allowed="canUseCustomCodePlan || customCodeDeploymentDisabled"
            :label="t('workspaces.custom_code.title')"
            :upgrade-modal-title="t('workspaces.custom_code.upgrade_modal_title')"
            :upgrade-modal-description="t('workspaces.custom_code.upgrade_modal_description')"
          >
            <CodeInput
              :key="canUseCustomCode"
              :allow-fullscreen="true"
              name="custom_code"
              class="mt-4"
              :form="customCodeForm"
              :disabled="!customCodeEnvironmentAllowed"
              :help="customCodeHelp"
              :label="t('workspaces.custom_code.title')"
              placeholder="<script>console.log('שלום עולם!')</script>"
            />
          </PlanFeatureGate>

          <div class="pt-6">
            <div class="flex flex-col flex-wrap items-start justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h3 class="text-lg font-medium text-neutral-900">
                  {{ t('workspaces.custom_code.css_title') }} <ProTag
                    feature="custom_css"
                    scenario="custom_css"
                    :allowed="canEditCustomCss"
                    class="mb-2 block"
                    :upgrade-modal-title="t('workspaces.custom_code.css_upgrade_title')"
                    :upgrade-modal-description="t('workspaces.custom_code.css_upgrade_description')"
                  />
                </h3>
                <p class="mt-1 text-sm text-neutral-500">
                  {{ t('workspaces.custom_code.css_description', { tag: '<head>' }) }}
                </p>
              </div>
              <UButton
                v-if="crisp.isEnabled"
                :label="t('common.help')"
                icon="i-heroicons-question-mark-circle"
                variant="outline"
                color="neutral"
                @click="crisp.openHelpdeskArticle('can-i-style-my-form-with-some-custom-css-code-1v3dlr9')"
              />
            </div>
            <PlanFeatureGate
              feature="custom_css"
              :allowed="canEditCustomCss"
              :label="t('workspaces.custom_code.css_title')"
              :upgrade-modal-title="t('workspaces.custom_code.css_upgrade_title')"
              :upgrade-modal-description="t('workspaces.custom_code.css_upgrade_description')"
            >
              <CodeInput
                :key="canEditCustomCss"
                :allow-fullscreen="true"
                language-mode="css"
                name="custom_css"
                class="mt-4"
                :form="customCodeForm"
                :help="t('workspaces.custom_code.css_help')"
                :label="t('workspaces.custom_code.css_title')"
                placeholder="body { background: #f8fafc }"
              />
            </PlanFeatureGate>
          </div>
        </div>

        <PlanFeatureGate
          feature="custom_code"
          :allowed="canUseCustomCodePlan"
          :label="t('workspaces.custom_code.save')"
          class="mt-4 w-fit"
          :upgrade-modal-title="t('workspaces.custom_code.upgrade_modal_title')"
          :upgrade-modal-description="t('workspaces.custom_code.upgrade_modal_description')"
        >
          <UButton
            type="submit"
            :loading="customCodeForm.busy"
            :disabled="customCodeForm.busy"
            color="primary"
          >
            {{ t('workspaces.custom_code.save') }}
          </UButton>
        </PlanFeatureGate>
      </form>
    </VForm>
  </div>
</template>

<script setup>
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from "~/components/app/ProTag.vue"
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import { customCodeRunsOnForm, protectedSigningOffered } from '~/lib/signing/evidence.js'

const ConfirmationModal = defineAsyncComponent(() => import('~/components/global/ConfirmationModal.vue'))

const { t } = useI18n()
const alert = useAlert()
const overlay = useOverlay()
const crisp = useCrisp()
const { current: workspace } = useCurrentWorkspace()
const { invalidateAll } = useWorkspaces()

const {
  isAllowed: canUseCustomCodePlan,
  requestUpgrade: requestCustomCodeUpgrade,
} = usePlanFeatureGate('custom_code', {
  modalTitle: () => t('workspaces.custom_code.upgrade_modal_title'),
  modalDescription: () => t('workspaces.custom_code.upgrade_modal_description'),
})
const {
  isAllowed: canUseCustomCss,
  requestUpgrade: requestCustomCssUpgrade,
} = usePlanFeatureGate('custom_css', {
  modalTitle: () => t('workspaces.custom_code.css_upgrade_title'),
  modalDescription: () => t('workspaces.custom_code.css_upgrade_description'),
})

const customCodeForm = useForm({
  custom_code: '',
  custom_css: ''
})

const hasCustomDomain = computed(() => {
  return workspace.value?.custom_domains && workspace.value.custom_domains.length > 0
})

const selfHosted = computed(() => !!useFeatureFlag('self_hosted', false))
const allowSelfHosted = computed(() => !!useFeatureFlag('custom_code.enable_self_hosted', false))
const customCodeDeploymentDisabled = computed(() => (
  selfHosted.value && !allowSelfHosted.value && !hasCustomDomain.value
))
const customCodeEnvironmentAllowed = computed(() => (
  hasCustomDomain.value || (selfHosted.value && allowSelfHosted.value)
))
// Both settings share an endpoint that requires custom_code, including CSS-only saves.
const canEditCustomCss = computed(() => canUseCustomCss.value && canUseCustomCodePlan.value)

const canUseCustomCode = computed(() => {
  if (!canUseCustomCodePlan.value) return false
  return customCodeEnvironmentAllowed.value
})

const customCodeHelp = computed(() => {
  if (customCodeDeploymentDisabled.value) {
    return t('workspaces.custom_code.code_help_selfhost_disabled')
  }
  if (!canUseCustomCodePlan.value) {
    return t('workspaces.custom_code.pro_required_description')
  }
  if (canUseCustomCode.value) {
    return t('workspaces.custom_code.code_help_ready')
  }
  return t(useFeatureFlag('custom_domains', false)
    ? 'workspaces.custom_code.code_help_requires_domain'
    : 'workspaces.custom_code.code_help_domains_off')
})

// Workspace code runs on every form in it, including signing forms set to
// protected evidence, so the save that first makes code run asks first.
const workspaceCodeStartsRunning = () => {
  if (!protectedSigningOffered(workspace.value)) return false
  const options = { selfHostedRunsCustomJs: allowSelfHosted.value }
  const saved = workspace.value
  const next = {
    ...saved,
    settings: { ...(saved.settings || {}), custom_code: customCodeForm.custom_code, custom_css: customCodeForm.custom_css },
  }
  return !customCodeRunsOnForm({}, saved, options) && customCodeRunsOnForm({}, next, options)
}

const saveChanges = () => {
  if (!canUseCustomCodePlan.value) {
    requestCustomCodeUpgrade()
    return
  }
  if (!canUseCustomCss.value && customCodeForm.custom_css !== (workspace.value?.settings?.custom_css || '')) {
    requestCustomCssUpgrade()
    return
  }
  if (!customCodeEnvironmentAllowed.value && customCodeForm.custom_code !== (workspace.value?.settings?.custom_code || '')) {
    alert.warning(customCodeHelp.value)
    return
  }
  if (!workspaceCodeStartsRunning()) {
    submitCustomCode()
    return
  }
  Promise.resolve(overlay.create(ConfirmationModal, { destroyOnClose: true }).open({
    title: t('evidence.custom_code_notice.title'),
    message: t('evidence.custom_code_notice.confirm_workspace'),
    successLabel: t('common.yes'),
    failureLabel: t('common.no'),
    color: 'warning',
  })).then((confirmed) => {
    if (confirmed === true) submitCustomCode()
  }, () => {})
}

const submitCustomCode = () => {
  customCodeForm
    .put(`/open/workspaces/${workspace.value.id}/custom-code-settings`, {
      data: {
        custom_code: customCodeForm.custom_code || null,
        custom_css: customCodeForm.custom_css || null,
      },
    })
    .then((_data) => {
      alert.success(t('workspaces.custom_code.saved'))
      // Invalidate workspace cache to refresh data
      invalidateAll()
    })
    .catch((error) => {
      if (handlePlanLimitError(error)) return
      alert.error(t('workspaces.custom_code.save_failed', {
        message: error.response?.data?.message || t('common.error'),
      }))
    })
}

const initCustomCode = () => {
  if (!workspace.value) return
  const settings = workspace.value.settings || {}
  customCodeForm.custom_code = settings.custom_code || ''
  customCodeForm.custom_css = settings.custom_css || ''
}

onMounted(() => {
  initCustomCode()
})

watch(
  [
    () => workspace.value?.id,
    () => workspace.value?.settings?.custom_code,
    () => workspace.value?.settings?.custom_css,
  ],
  initCustomCode,
)
</script>
