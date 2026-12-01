<template>
  <VForm size="sm">
    <div class="space-y-5">
      <SettingsTabHeader
        :description="t('editor.form_settings.custom_code.tab_description')"
      />
      <UAlert
        v-if="evidenceControlsVisible"
        color="neutral"
        variant="subtle"
        icon="i-heroicons-shield-exclamation"
        :title="t('evidence.custom_code_notice.title')"
        :description="t('evidence.custom_code_notice.body')"
      />

      <SettingsSection
        v-if="customCodeVisible"
        icon="i-heroicons-code-bracket"
        :title="t('editor.form_settings.custom_code.custom_code_label')"
        help-article="how-do-i-add-custom-code-to-my-form-1amadj3"
      >
        <template #badge>
          <ProTag
            feature="custom_code"
            :allowed="canUseCustomCodePlan"
            :workspace="planWorkspace"
            :upgrade-modal-title="t('editor.form_settings.custom_code.custom_code_upgrade')"
            :upgrade-modal-description="t(customCodeUpgradeDescKey, { plan: customCodePlanLabel })"
          />
        </template>
        <template #description>
          <i18n-t
            keypath="editor.form_settings.custom_code.head_injection_description"
            tag="p"
            class="mt-0.5 max-w-prose text-[13px] leading-relaxed text-ink-500"
          >
            <template #tag>
              <b>head</b>
            </template>
          </i18n-t>
        </template>

        <PlanFeatureGate
          feature="custom_code"
          :allowed="canUseCustomCodePlan"
          :workspace="planWorkspace"
          :label="t('editor.form_settings.custom_code.custom_code_label')"
          :upgrade-modal-title="t('editor.form_settings.custom_code.custom_code_upgrade')"
          :upgrade-modal-description="t(customCodeUpgradeDescKey, { plan: customCodePlanLabel })"
        >
          <!-- Permission loss must close the teleported editor as well as lock the inline input. -->
          <CodeInput
            :key="`${canUseCustomCodePlan && workingFormStore.isCustomCodeAllowed}-${codeEditorRevision}`"
            :allow-fullscreen="true"
            name="custom_code"
            :form="codeSettings"
            :disabled="!workingFormStore.isCustomCodeAllowed"
            :help="customCodeHelp"
            :label="t('editor.form_settings.custom_code.custom_code_label')"
            placeholder="<script>console.log('שלום עולם!')</script>"
            wrapper-class="mb-0"
          />
        </PlanFeatureGate>
      </SettingsSection>

      <SettingsSection
        icon="i-heroicons-paint-brush"
        :title="t('editor.form_settings.custom_code.css_title')"
        help-article="can-i-style-my-form-with-some-custom-css-code-1v3dlr9"
      >
        <template #badge>
          <ProTag
            feature="custom_css"
            :allowed="canUseCustomCss"
            :workspace="planWorkspace"
            :upgrade-modal-title="t('editor.form_settings.custom_code.css_upgrade')"
            :upgrade-modal-description="t('editor.form_settings.custom_code.css_upgrade_desc', { plan: customCssPlanLabel })"
          />
        </template>
        <template #description>
          <i18n-t
            keypath="editor.form_settings.custom_code.css_description"
            tag="p"
            class="mt-0.5 max-w-prose text-[13px] leading-relaxed text-ink-500"
          >
            <template #tag>
              <b>head</b>
            </template>
          </i18n-t>
        </template>

        <PlanFeatureGate
          feature="custom_css"
          :allowed="canUseCustomCss"
          :workspace="planWorkspace"
          :label="t('editor.form_settings.custom_code.css_label')"
          :upgrade-modal-title="t('editor.form_settings.custom_code.css_upgrade')"
          :upgrade-modal-description="t('editor.form_settings.custom_code.css_upgrade_desc', { plan: customCssPlanLabel })"
        >
          <CodeInput
            :key="`${canUseCustomCss}-${codeEditorRevision}`"
            :allow-fullscreen="true"
            language-mode="css"
            name="custom_css"
            :form="codeSettings"
            :help="t('editor.form_settings.custom_code.css_help')"
            :label="t('editor.form_settings.custom_code.css_label')"
            placeholder="body { background: #f8fafc }"
            wrapper-class="mb-0"
          />
        </PlanFeatureGate>
      </SettingsSection>
    </div>
  </VForm>
</template>

<script setup>
import ProTag from "~/components/app/ProTag.vue"
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { customCodeRunsOnForm, showsEvidenceControls } from '~/lib/signing/evidence.js'
import SettingsTabHeader from './settings/SettingsTabHeader.vue'
import SettingsSection from './settings/SettingsSection.vue'

const ConfirmationModal = defineAsyncComponent(() => import('~/components/global/ConfirmationModal.vue'))

const { t } = useI18n()
const overlay = useOverlay()

// The upgrade prompt names only the ways scripts can run on this instance:
// the owner's own domain while custom domains are on, or everywhere where a
// self-hosted instance allows custom code. With neither, it says scripts
// will not run here.
const customCodeUpgradeDescKey = (() => {
  if (useFeatureFlag('self_hosted', false) && useFeatureFlag('custom_code.enable_self_hosted', false)) {
    return 'editor.form_settings.custom_code.custom_code_upgrade_desc_selfhost'
  }
  return useFeatureFlag('custom_domains', false)
    ? 'editor.form_settings.custom_code.custom_code_upgrade_desc'
    : 'editor.form_settings.custom_code.custom_code_upgrade_desc_scripts_off'
})()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(form.value, workspace.value))

const {
  isAllowed: canUseCustomCodePlan,
  minimumPlanLabel: customCodePlanLabel,
  requestUpgrade: requestCustomCodeUpgrade,
} = usePlanFeatureGate('custom_code', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.custom_code.custom_code_upgrade'),
  modalDescription: () => t(customCodeUpgradeDescKey, { plan: customCodePlanLabel.value }),
})
const {
  isAllowed: canUseCustomCss,
  minimumPlanLabel: customCssPlanLabel,
  requestUpgrade: requestCustomCssUpgrade,
} = usePlanFeatureGate('custom_css', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.custom_code.css_upgrade'),
  modalDescription: () => t('editor.form_settings.custom_code.css_upgrade_desc', { plan: customCssPlanLabel.value }),
})

const customCodeVisible = computed(() => (
  !useFeatureFlag('self_hosted', false)
  || useFeatureFlag('custom_code.enable_self_hosted', false)
  || !!form.value?.custom_domain
))

const hasSignatureField = computed(() => (form.value?.properties || []).some(field => field?.type === 'signature'))
const evidenceControlsVisible = computed(() => showsEvidenceControls(planWorkspace.value, form.value))
const isBlank = value => typeof value !== 'string' || value.trim() === ''

// Only an edit that makes code run on a signing form opted in to protected
// evidence changes what signers get, so that is the one edit that asks. Editors
// write on every keystroke: a blocking modal keeps it to one question, and
// acknowledging it covers the rest of this editing session.
const customCodeAcknowledged = ref(false)
const customCodeConfirmPending = ref(false)
const codeEditorRevision = ref(0)
watch(() => form.value?.id, () => { customCodeAcknowledged.value = false })

function customCodeNeedsConfirmation(field, value) {
  if (!hasSignatureField.value || form.value?.signing_evidence_profile !== 'protected') return false
  if (customCodeAcknowledged.value || isBlank(value)) return false
  const options = { selfHostedRunsCustomJs: !!useFeatureFlag('custom_code.enable_self_hosted', false) }
  return !customCodeRunsOnForm(form.value, planWorkspace.value, options)
    && customCodeRunsOnForm({ ...form.value, [field]: value }, planWorkspace.value, options)
}

// Edits made while the question is open wait for the answer, latest per field.
const writesAwaitingAnswer = new Map()

function confirmSignatureCustomCode(field, value, write) {
  if (customCodeConfirmPending.value) {
    writesAwaitingAnswer.set(field, write)
    return
  }
  if (!customCodeNeedsConfirmation(field, value)) {
    write()
    return
  }
  customCodeConfirmPending.value = true
  writesAwaitingAnswer.set(field, write)
  const decided = (confirmed) => {
    const writes = [...writesAwaitingAnswer.values()]
    writesAwaitingAnswer.clear()
    customCodeConfirmPending.value = false
    if (confirmed === true) {
      customCodeAcknowledged.value = true
      writes.forEach(pendingWrite => pendingWrite())
      return
    }
    // The editor already shows the rejected text; remount it from the form.
    codeEditorRevision.value += 1
  }
  if (!import.meta.client) {
    decided(false)
    return
  }
  Promise.resolve(overlay.create(ConfirmationModal, { destroyOnClose: true }).open({
    title: t('evidence.custom_code_notice.title'),
    message: t('evidence.custom_code_notice.confirm'),
    successLabel: t('common.yes'),
    failureLabel: t('common.no'),
    color: 'warning',
  })).then(decided, () => decided(false))
}

// Form inputs write through `form` before emitting; computed setters keep the
// entitlement check ahead of that write, including an already-open code editor.
const codeSettings = computed(() => reactive({
  ...(form.value?.errors ? { errors: form.value.errors } : {}),
  custom_code: computed({
    get: () => form.value?.custom_code,
    set: (value) => {
      if (!canUseCustomCodePlan.value) {
        requestCustomCodeUpgrade()
        return
      }
      if (!workingFormStore.isCustomCodeAllowed) {
        workingFormStore.showCustomCodeDisabledAlert()
        return
      }
      confirmSignatureCustomCode('custom_code', value, () => {
        form.value.custom_code = value
      })
    },
  }),
  custom_css: computed({
    get: () => form.value?.custom_css,
    set: (value) => {
      if (!canUseCustomCss.value) {
        requestCustomCssUpgrade()
        return
      }
      confirmSignatureCustomCode('custom_css', value, () => {
        form.value.custom_css = value
      })
    },
  }),
}))

const customCodeHelp = computed(() => {
  if (!canUseCustomCodePlan.value) {
    return t(customCodeUpgradeDescKey, { plan: customCodePlanLabel.value })
  }
  const hasCustomDomain = !!form.value?.custom_domain
  const selfHosted = !!useFeatureFlag('self_hosted', false)
  const allowSelfHosted = !!useFeatureFlag('custom_code.enable_self_hosted', false)
  if (workingFormStore.isCustomCodeAllowed) {
    return t('editor.form_settings.custom_code.code_help_save')
  }
  // In self-hosted mode with flag disabled (and no custom domain), show safety notice with docs link
  if (selfHosted && !allowSelfHosted && !hasCustomDomain) {
    return t('editor.form_settings.custom_code.code_help_selfhost_disabled')
  }
  return t(useFeatureFlag('custom_domains', false)
    ? 'editor.form_settings.custom_code.code_help_requires_domain'
    : 'editor.form_settings.custom_code.code_help_domains_off')
})
</script>
