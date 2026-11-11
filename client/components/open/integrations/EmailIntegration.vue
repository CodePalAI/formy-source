<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
  >
    <template
      v-if="isManagedFieldRecipient"
      #status
    >
      <div class="w-full">
        <toggle-switch-input
          v-model="statusToggle"
          name="status"
          :label="t('integrations.status_toggle_label')"
        />
        <UAlert
          class="mt-4"
          icon="i-heroicons-envelope-20-solid"
          color="primary"
          variant="subtle"
          :title="t('integrations.email.managed_recipient.title')"
          :description="t('integrations.email.managed_recipient.description')"
        />
      </div>
    </template>
    <p class="text-neutral-500 text-sm mb-3">
      {{ t('integrations.email.smtp_hint_prefix') }}<button
        type="button"
        class="inline rounded-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        @click="openEmailsModal"
      >
        {{ t('integrations.email.smtp_hint_link') }}
      </button>{{ t('integrations.email.smtp_hint_suffix') }}
    </p>

    <PlanFeatureGate
      feature="email_advanced_recipients"
      scenario="email_recipients"
      :workspace="planWorkspace"
      :allowed="canUseAdvancedEmailRecipients"
      :label="t('integrations.email.fields.send_to_label')"
      :upgrade-modal-title="t('integrations.email.recipients_upgrade_title')"
      :upgrade-modal-description="t('plan_limits.scenarios.email_recipients.description')"
    >
    <MentionInput
      :key="canUseAdvancedEmailRecipients ? 'available' : 'locked'"
      :form="integrationData"
      :mentions="form.properties"
      upgrade-scenario="email_recipients"
      :upgrade-title="t('integrations.email.recipients_upgrade_title')"
      :upgrade-description="t('plan_limits.scenarios.email_recipients.description')"
      name="data.send_to"
      dir="ltr"
      required
      separate-mentions
      recipient-chips
      :label="t('integrations.email.fields.send_to_label')"
      :mention-button-label="t('integrations.email.add_email_field')"
      :ui="{ slots: { input: 'pe-44' } }"
    >
      <template #label>
        <span>{{ t('integrations.email.fields.send_to_label') }}</span>
        <ProTag
          feature="email_advanced_recipients"
          scenario="email_recipients"
          :allowed="canUseAdvancedEmailRecipients"
          :workspace="planWorkspace"
          :interactive="false"
          class="ms-1"
        />
      </template>
      <template #help>
        <InputHelp>
        <span v-if="!canUseAdvancedEmailRecipients">
          {{ t('integrations.email.send_to_help_free_prefix') }}
          <button
            type="button"
            class="inline rounded-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            @click="requestAdvancedRecipientsUpgrade"
          >{{ t('integrations.email.send_to_help_free_link') }}</button>{{ t('integrations.email.send_to_help_free_suffix') }}
        </span>
        <span v-else-if="isManagedFieldRecipient">
          {{ t('integrations.email.managed_recipient.send_to_help') }}
        </span>
        <span v-else>
          {{ t('integrations.email.send_to_help_pro') }}
        </span>
        </InputHelp>
      </template>
    </MentionInput>
    </PlanFeatureGate>
    <!-- Named in text, not just marked in red: a chip that only differs by
         colour tells a colour-blind owner nothing (WCAG 1.4.1). -->
    <p
      v-if="invalidRecipients.length"
      class="mt-2 flex items-start gap-1.5 text-sm text-red-600 dark:text-red-400"
      aria-live="polite"
    >
      <Icon
        name="heroicons:exclamation-triangle-16-solid"
        class="mt-0.5 shrink-0"
        size="16"
        aria-hidden="true"
      />
      <span class="min-w-0 break-words">
        {{ t('integrations.email.invalid_recipients', invalidRecipients.length, {
          count: invalidRecipients.length,
          addresses: invalidRecipients.join(', '),
        }) }}
      </span>
    </p>
    <div
      v-if="recipientCounts.total > 0"
      class="mt-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-800/50"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-medium text-neutral-800 dark:text-neutral-200">
          {{ t('integrations.email.recipient_summary.title') }}
        </span>
        <UBadge
          v-if="recipientCounts.fixed > 0"
          color="neutral"
          variant="subtle"
          icon="i-heroicons-envelope-16-solid"
        >
          {{ t('integrations.email.recipient_summary.fixed', recipientCounts.fixed, { count: recipientCounts.fixed }) }}
        </UBadge>
        <UBadge
          v-if="recipientCounts.fields > 0"
          color="primary"
          variant="subtle"
          icon="i-heroicons-at-symbol-16-solid"
        >
          {{ t('integrations.email.recipient_summary.fields', recipientCounts.fields, { count: recipientCounts.fields }) }}
        </UBadge>
      </div>
      <p class="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
        {{ t('integrations.email.recipient_summary.help') }}
      </p>
    </div>
    <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
      <MentionInput
        :form="integrationData"
        :mentions="form.properties"
        name="data.sender_name"
        :label="t('integrations.email.fields.sender_name_label')"
        class="flex-1"
      />
      <text-input
        v-if="selfHosted && !managedMailTransport"
        :form="integrationData"
        name="data.sender_email"
        dir="ltr"
        :label="t('integrations.email.fields.sender_email_label')"
        :help="t('integrations.email.fields.sender_email_help')"
        class="flex-1"
      />
    </div>
    <MentionInput
      :form="integrationData"
      :mentions="form.properties"
      required
      name="data.subject"
      :label="t('integrations.email.fields.subject_label')"
    />
    <rich-text-area-input
      :form="integrationData"
      :enable-mentions="true"
      :enable-image="true"
      :mentions="form.properties"
      name="data.email_content"
      :label="t('integrations.email.fields.content_label')"
      class="mt-4"
    />
    <PlanFeatureGate
      feature="email_appearance"
      :workspace="planWorkspace"
      :allowed="!emailAppearanceLocked"
      :label="t('integrations.email.appearance_title')"
      :upgrade-modal-title="t('integrations.email.appearance_upgrade_title')"
      class="mt-4"
    >
    <collapse
      :key="emailAppearanceLocked ? 'locked' : 'available'"
      v-model="showEmailAppearance"
      class="w-full border rounded-lg bg-neutral-50 dark:bg-neutral-900 pe-4"
    >
      <template #title>
        <div class="flex gap-x-3 items-start pe-12 p-4">
          <div
            class="transition-colors"
            :class="{
              'text-brand-600': showEmailAppearance,
              'text-gray-300 dark:text-neutral-500': !showEmailAppearance,
            }"
          >
            <Icon
              name="heroicons:paint-brush-16-solid"
              size="24"
              aria-hidden="true"
            />
          </div>
          <div class="grow">
            <h4 class="font-semibold flex items-center gap-2">
              {{ t('integrations.email.appearance_title') }}
              <ProTag
                feature="email_appearance"
                scenario="email_appearance"
                :allowed="!emailAppearanceLocked"
                :workspace="planWorkspace"
                :interactive="false"
                :upgrade-modal-title="t('integrations.email.appearance_upgrade_title')"
              />
            </h4>
            <p class="text-gray-400 dark:text-neutral-500 text-xs">
              {{ t('integrations.email.appearance_description') }}
            </p>
          </div>
        </div>
      </template>
      <div class="border-t dark:border-neutral-700 p-4 space-y-4">
        <div
          v-if="emailAppearanceLocked"
          class="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900 dark:border-brand-900/60 dark:bg-brand-950/40 dark:text-brand-100"
        >
          {{ t('integrations.email.appearance_locked_prefix') }}
          <button
            type="button"
            class="inline rounded-sm underline underline-offset-2 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            @click="requestEmailAppearanceUpgrade"
          >
            {{ t('integrations.email.appearance_locked_link') }}
          </button>
          {{ t('integrations.email.appearance_locked_suffix') }}
        </div>
        <image-input
          :form="integrationData"
          name="data.logo_url"
          :label="t('integrations.email.fields.logo_label')"
          :help="t('integrations.email.fields.logo_help')"
        />
        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <p
              id="email-font-family-label"
              class="text-neutral-700 dark:text-neutral-300 font-semibold text-xs mb-2"
            >
              {{ t('integrations.email.fields.font_family_label') }}
            </p>
            <UButton
              color="neutral"
              block
              size="lg"
              variant="outline"
              aria-labelledby="email-font-family-label email-font-family-value"
              @click="openFontPicker"
            >
              <span
                id="email-font-family-value"
                class="max-w-full truncate"
                :style="{ 'font-family': (integrationData.data.font_family ? integrationData.data.font_family + ', sans-serif' : null) }"
              >
                {{ integrationData.data.font_family || t('integrations.email.default_font') }}
              </span>
            </UButton>
            <GoogleFontPicker
              :show="showGoogleFontPicker"
              :font="integrationData.data.font_family || null"
              @close="showGoogleFontPicker = false"
              @apply="onApplyFont"
            />
          </div>
          <ColorInput
            :form="integrationData"
            name="data.font_color"
            :label="t('integrations.email.fields.font_color_label')"
            :help="t('integrations.email.fields.font_color_help')"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ColorInput
            :form="integrationData"
            name="data.outer_background_color"
            :label="t('integrations.email.fields.outer_background_color_label')"
            :help="t('integrations.email.fields.outer_background_color_help')"
          />
          <ColorInput
            :form="integrationData"
            name="data.inner_background_color"
            :label="t('integrations.email.fields.inner_background_color_label')"
            :help="t('integrations.email.fields.inner_background_color_help')"
          />
        </div>
      </div>
    </collapse>
    </PlanFeatureGate>

    <toggle-switch-input
      :form="integrationData"
      name="data.include_submission_data"
      class="mt-4"
      :label="t('integrations.email.fields.include_submission_data_label')"
      :help="t('integrations.email.fields.include_submission_data_help')"
    />
    <toggle-switch-input
      v-if="integrationData.data.include_submission_data"
      :form="integrationData"
      name="data.include_hidden_fields_submission_data"
      class="mt-4"
      :label="t('integrations.email.fields.include_hidden_fields_label')"
      :help="t('integrations.email.fields.include_hidden_fields_help')"
    />
    <!--
      Only offered when the email actually lists answers: the images are drawn
      beside the field they belong to, so with submission data switched off
      there is nowhere for them to go.
    -->
    <toggle-switch-input
      v-if="integrationData.data.include_submission_data"
      :form="integrationData"
      name="data.embed_uploaded_images"
      class="mt-4"
      :label="t('integrations.email.fields.embed_uploaded_images_label')"
      :help="t('integrations.email.fields.embed_uploaded_images_help')"
    />
    <PlanFeatureGate
      v-if="form.editable_submissions || !canShareEditLink"
      feature="editable_submissions"
      :workspace="planWorkspace"
      :allowed="canShareEditLink"
      :label="t('integrations.email.fields.link_edit_submission_label')"
      class="mt-4"
    >
    <toggle-switch-input
      :form="integrationData"
      name="data.link_edit_submission"
      :label="t('integrations.email.fields.link_edit_submission_label')"
    >
      <template #label>
        <span>{{ t('integrations.email.fields.link_edit_submission_label') }}</span>
        <ProTag
          feature="editable_submissions"
          :allowed="canShareEditLink"
          :workspace="planWorkspace"
          :interactive="false"
          class="ms-1"
        />
      </template>
    </toggle-switch-input>
    </PlanFeatureGate>
    <MentionInput
      :form="integrationData"
      :mentions="form.properties"
      class="mt-4"
      name="data.reply_to"
      dir="ltr"
      :label="t('integrations.email.fields.reply_to_label')"
      :help="t('integrations.email.fields.reply_to_help')"
    />
  </IntegrationWrapper>
</template>

<script setup>
import IntegrationWrapper from "./components/IntegrationWrapper.vue"
import GoogleFontPicker from "~/components/open/editors/GoogleFontPicker.vue"
import Collapse from "~/components/app/Collapse.vue"
import ProTag from "~/components/app/ProTag.vue"
import PlanFeatureGate from "~/components/app/PlanFeatureGate.vue"
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { getEmailRecipientCounts, getEmailRecipientSummary } from '~/lib/integrations/email-recipients'
import { invalidRecipientChips } from '~/lib/forms/recipient-chips.js'

const { t } = useI18n()

const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegrationId: { type: Number, required: false, default: null },
  formIntegration: { type: Object, default: null },
})

const selfHosted = useFeatureFlagRef('self_hosted')
const managedMailTransport = useFeatureFlagRef('managed_mail_transport')
const { openWorkspaceSettings } = useAppModals()
const { data: user } = useAuth().user()

const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const appearanceDefaults = {
  logo_url: null,
  font_family: null,
  font_color: null,
  outer_background_color: '#f0f0f0',
  inner_background_color: '#ffffff',
}
const isManagedFieldRecipient = computed(
  () => props.integrationData.data?.purpose === 'email_field_submission_copy',
)
const statusToggle = computed({
  get: () => props.integrationData.status === 'active',
  set: (value) => {
    props.integrationData.status = value ? 'active' : 'inactive'
  },
})
const recipientCounts = computed(
  () => getEmailRecipientCounts(props.integrationData.data?.send_to),
)
const invalidRecipients = computed(
  () => invalidRecipientChips(props.integrationData.data?.send_to ?? ''),
)
const {
  isAllowed: canCustomizeEmail,
  requestUpgrade: requestEmailAppearanceUpgrade,
  guard: guardEmailAppearance,
} = usePlanFeatureGate(
  'email_appearance',
  {
    scenario: 'email_appearance',
    workspace: planWorkspace,
    modalTitle: () => t('integrations.email.appearance_upgrade_title'),
  },
)
const {
  isAllowed: hasAdvancedEmailRecipients,
  requestUpgrade: requestAdvancedRecipientsUpgrade,
} = usePlanFeatureGate(
  'email_advanced_recipients',
  {
    scenario: 'email_recipients',
    workspace: planWorkspace,
    modalTitle: () => t('integrations.email.recipients_upgrade_title'),
  },
)
const canUseAdvancedEmailRecipients = computed(() => hasAdvancedEmailRecipients.value
  || (selfHosted.value && !managedMailTransport.value))
const { isAllowed: canShareEditLink, guard: guardEditLink } = usePlanFeatureGate('editable_submissions', {
  workspace: planWorkspace,
})

const emailAppearanceLocked = computed(() => !canCustomizeEmail.value)
const showEmailAppearance = ref(emailAppearanceLocked.value)
const showGoogleFontPicker = ref(false)
watch(emailAppearanceLocked, (locked) => {
  if (locked) {
    showEmailAppearance.value = true
    showGoogleFontPicker.value = false
  }
})

function openFontPicker() {
  guardEmailAppearance(() => { showGoogleFontPicker.value = true })
}

function onApplyFont(val) {
  if (!guardEmailAppearance()) return
  if (props.integrationData.data) {
    props.integrationData.data.font_family = val
  }
  showGoogleFontPicker.value = false
}

function openEmailsModal () {
  openWorkspaceSettings('emails')
}

function guardSave() {
  if (!canUseAdvancedEmailRecipients.value) {
    const recipients = getEmailRecipientSummary(props.integrationData.data?.send_to)
    if (recipientCounts.value.fields > 0 || recipientCounts.value.fixed > 1
      || recipients.addresses.some(address => address !== user.value.email)) {
      requestAdvancedRecipientsUpgrade()
      return false
    }
  }
  if (emailAppearanceLocked.value) {
    if (Object.entries(appearanceDefaults).some(([key, value]) => {
      const current = props.integrationData.data[key] || value
      const saved = props.formIntegration?.data?.[key] || value
      return current !== saved
    })) {
      requestEmailAppearanceUpgrade()
      return false
    }
  }
  if (props.integrationData.data.link_edit_submission && !guardEditLink()) return false
  return true
}

defineExpose({ guardSave })

onBeforeMount(() => {
  for (const [keyname, defaultValue] of Object.entries({
    send_to: user.value.email || '',
    sender_name: t('app.name'),
    subject: t('integrations.email.defaults.subject', { formName: props.form?.title ?? '' }),
    email_content: t('integrations.email.defaults.content', {
      formName: props.form?.title ?? '',
      lineBreak: '<br>',
    }),
    include_submission_data: true,
    include_hidden_fields_submission_data: false,
    embed_uploaded_images: false,
    ...appearanceDefaults,
  })) {
    if (props.integrationData.data[keyname] === undefined) {
      props.integrationData.data[keyname] = defaultValue
    }
  }
})
</script>
