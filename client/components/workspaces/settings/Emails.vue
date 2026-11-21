<template>
  <div class="space-y-4">
    <div class="flex flex-col flex-wrap items-start justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h3 class="flex items-center gap-2 text-lg font-medium text-neutral-900">
          {{ t('workspaces.settings.emails.title') }}
          <ProTag
            feature="custom_smtp"
            :allowed="canUseCustomSmtp"
            :upgrade-modal-title="t('workspaces.settings.emails.upgrade_modal_title')"
          />
        </h3>
        <p class="mt-1 text-sm text-neutral-500">
          {{ t('workspaces.settings.emails.description') }}
        </p>
      </div>

      <UButton
        v-if="crisp.isEnabled"
        :label="t('common.help')"
        icon="i-heroicons-question-mark-circle"
        variant="outline"
        color="neutral"
        @click="crisp.openHelpdeskArticle('how-to-send-emails-using-your-own-domain-name-and-email-address-13kkcif')"
      />
    </div>

    <UAlert
      v-if="!canUseCustomSmtp"
      icon="i-heroicons-user-group-20-solid"
      class="mb-4"
      color="warning"
      variant="subtle"
      :title="t('workspaces.settings.emails.pro_required_title')"
      :description="t('workspaces.settings.emails.pro_required_description')"
      :actions="upgradeActions"
    />

    <PlanFeatureGate
      feature="custom_smtp"
      :allowed="canUseCustomSmtp"
      :label="t('workspaces.settings.emails.title')"
      :upgrade-modal-title="t('workspaces.settings.emails.upgrade_modal_title')"
    >
      <VForm size="sm">
        <form @submit.prevent="saveChanges">
          <div class="max-w-sm">
            <TextInput
              :form="emailSettingsForm"
              name="host"
              dir="ltr"
              :required="true"
              :label="t('workspaces.settings.emails.host_label')"
              class="mt-2"
              :placeholder="t('workspaces.settings.emails.host_placeholder')"
            />
            <TextInput
              :form="emailSettingsForm"
              name="port"
              dir="ltr"
              :required="true"
              :label="t('workspaces.settings.emails.port_label')"
              :placeholder="t('workspaces.settings.emails.port_placeholder')"
            />
            <OptionSelectorInput
              :form="emailSettingsForm"
              name="encryption"
              :label="t('workspaces.settings.emails.encryption_label')"
              :options="encryptionOptions"
              :columns="3"
              seamless
            />
            <TextInput
              :form="emailSettingsForm"
              name="username"
              dir="ltr"
              :required="true"
              :label="t('workspaces.settings.emails.username_label')"
              :placeholder="t('workspaces.settings.emails.username_placeholder')"
            />
            <TextInput
              :form="emailSettingsForm"
              name="password"
              native-type="password"
              :required="true"
              :label="t('workspaces.settings.emails.password_label')"
              :placeholder="t('workspaces.settings.emails.password_placeholder')"
            />
            <TextInput
              :form="emailSettingsForm"
              name="sender_address"
              dir="ltr"
              :label="t('workspaces.settings.emails.sender_address_label')"
              :placeholder="t('workspaces.settings.emails.sender_address_placeholder')"
            />
          </div>

          <div class="mt-4 flex items-center justify-between w-full max-w-sm flex-wrap gap-2">
            <UButton
              type="submit"
              :loading="emailSettingsForm.busy"
              :disabled="emailSettingsForm.busy"
            >
              {{ t('workspaces.settings.emails.save') }}
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              :loading="emailSettingsForm.busy"
              :disabled="emailSettingsForm.busy"
              @click="clearEmailSettings"
            >
              {{ t('workspaces.settings.emails.clear') }}
            </UButton>
          </div>
        </form>
      </VForm>
    </PlanFeatureGate>
  </div>
</template>

<script setup>
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'

const { t } = useI18n()

const alert = useAlert()

const { current: workspace } = useCurrentWorkspace()

const crisp = useCrisp()

const {
  isAllowed: canUseCustomSmtp,
  requestUpgrade: requestCustomSmtpUpgrade,
} = usePlanFeatureGate('custom_smtp', {
  scenario: 'custom_smtp',
  modalTitle: () => t('workspaces.settings.emails.upgrade_modal_title'),
})

const upgradeActions = [
  {
    label: t('workspaces.settings.emails.upgrade_cta'),
    color: 'warning',
    variant: 'solid',
    onClick: requestCustomSmtpUpgrade,
  },
]

const encryptionOptions = [
  { name: 'tls', label: 'TLS' },
  { name: 'ssl', label: 'SSL' },
  { name: 'none', label: t('workspaces.settings.emails.none_label') }
]

const emailSettingsForm = useForm({
  host: '',
  port: '',
  encryption: 'tls',
  username: '',
  password: '',
  sender_address: ''
})

onMounted(() => {
  initEmailSettings()
})

watch(
  () => workspace.value?.id,
  () => {
    emailSettingsForm.reset()
    initEmailSettings()
  },
)

const clearEmailSettings = () => {
  if (!canUseCustomSmtp.value) {
    requestCustomSmtpUpgrade()
    return
  }
  emailSettingsForm.reset()
  saveChanges()
}

const saveChanges = () => {
  if (!canUseCustomSmtp.value) {
    requestCustomSmtpUpgrade()
    return
  }
  // Update the workspace Email Settings
  emailSettingsForm
    .put("/open/workspaces/" + workspace.value.id + "/email-settings", {
      data: {
        host: emailSettingsForm?.host,
        port: emailSettingsForm?.port,
        encryption: emailSettingsForm?.encryption === 'none' ? null : emailSettingsForm?.encryption,
        username: emailSettingsForm?.username,
        password: emailSettingsForm?.password,
        sender_address: emailSettingsForm?.sender_address,
      },
    })
    .then((_data) => {
      // Cache is updated automatically by TanStack Query mutations
      alert.success(t('workspaces.settings.emails.saved'))
    })
    .catch((error) => {
      if (handlePlanLimitError(error)) return
      alert.error(t('workspaces.settings.emails.save_failed', {
        message: error.response?.data?.message || error.data?.message || t('workspaces.settings.emails.error_fallback')
      }))
    })
}

const initEmailSettings = () => {
  if (!workspace.value?.settings?.email_settings) return
  const emailSettings = workspace.value?.settings?.email_settings
  emailSettingsForm.host = emailSettings?.host
  emailSettingsForm.port = emailSettings?.port
  emailSettingsForm.encryption = emailSettings?.encryption === null ? 'none' : (emailSettings?.encryption || 'tls')
  emailSettingsForm.username = emailSettings?.username
  emailSettingsForm.password = emailSettings?.password
  emailSettingsForm.sender_address = emailSettings?.sender_address
}
</script> 