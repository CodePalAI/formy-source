<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="integration"
    :form="form"
  >
    <p class="mb-4 text-sm text-neutral-500">
      {{ t('integrations.sms.intro') }}
    </p>
    <UAlert
      v-if="integration.is_configured === false"
      class="mb-4"
      icon="i-heroicons-information-circle"
      color="warning"
      variant="subtle"
      :title="t('integrations.sms.unavailable_title')"
      :description="t('integrations.sms.unavailable_description')"
    />
    <p class="mb-4 text-sm text-neutral-600">
      {{ t('integrations.sms.sender_prefix') }}
      <bdi class="font-medium">0533531067</bdi>.
      {{ t('integrations.sms.independent') }}
    </p>

    <SelectInput
      :form="integrationData"
      name="data.recipient_mode"
      :label="t('integrations.sms.recipient_mode')"
      :options="recipientModes"
      required
    />

    <template v-if="integrationData.data.recipient_mode === 'fixed'">
      <TextAreaInput
        :form="integrationData"
        name="data.recipients"
        dir="ltr"
        :label="t('integrations.sms.recipients')"
        :placeholder="t('integrations.sms.recipients_placeholder')"
        :help="t('integrations.sms.recipients_help', { max: SMS_MAX_RECIPIENTS })"
        :ui="{ slots: { input: 'min-h-24' } }"
        required
      />
      <p
        v-if="recipientSummary.invalid.length"
        role="alert"
        class="mb-3 text-sm text-red-600"
      >
        {{ t('integrations.sms.invalid_recipients') }}
      </p>
      <p
        class="mb-4 text-sm text-neutral-600"
        aria-live="polite"
      >
        {{ t('integrations.sms.credit_count', { count: recipientSummary.count }) }}
      </p>
      <CheckboxInput
        :form="integrationData"
        name="data.fixed_consent_confirmed"
        :label="t('integrations.sms.fixed_consent')"
        :help="t('integrations.sms.fixed_consent_help')"
        required
      />
    </template>

    <template v-else>
      <SelectInput
        :form="integrationData"
        name="data.phone_field_id"
        :label="t('integrations.sms.phone_field')"
        :options="phoneFields"
        :placeholder="t('integrations.sms.select_field')"
        required
      />
      <SelectInput
        :form="integrationData"
        name="data.consent_field_id"
        :label="t('integrations.sms.consent_field')"
        :options="consentFields"
        :placeholder="t('integrations.sms.select_field')"
        :help="t('integrations.sms.consent_help')"
        required
      />
      <UAlert
        v-if="!phoneFields.length || !consentFields.length"
        class="mb-4"
        icon="i-heroicons-information-circle"
        color="warning"
        variant="subtle"
        :title="t('integrations.sms.fields_missing_title')"
        :description="t('integrations.sms.fields_missing_description')"
      />
      <p class="mb-4 text-sm text-neutral-600">
        {{ t('integrations.sms.consent_example_prefix') }}
        {{ t('integrations.sms.consent_example') }}
      </p>
    </template>

    <MentionInput
      :form="integrationData"
      name="data.message"
      :mentions="messageFields"
      :label="t('integrations.sms.message')"
      :mention-button-label="t('integrations.sms.add_field')"
      :help="t('integrations.sms.message_help', { max: SMS_MAX_MESSAGE_LENGTH })"
      :ui="{ slots: { input: 'min-h-24 pe-32' } }"
      required
    />
    <p class="mt-3 text-xs leading-relaxed text-neutral-500">
      {{ t('integrations.sms.credits_help') }}
    </p>
  </IntegrationWrapper>
</template>

<script setup>
import IntegrationWrapper from './components/IntegrationWrapper.vue'
import MentionInput from '~/components/forms/heavy/MentionInput.vue'
import {
  SMS_MAX_MESSAGE_LENGTH,
  SMS_MAX_RECIPIENTS,
  isSmsConsentField,
  smsMessageFields,
  smsRecipientSummary,
} from '~/lib/integrations/sms'

const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegrationId: { type: Number, default: null },
})
const { t } = useI18n()
const recipientModes = computed(() => [
  { name: t('integrations.sms.mode_fixed'), value: 'fixed' },
  { name: t('integrations.sms.mode_respondent'), value: 'respondent' },
])
const fieldOption = field => ({ name: field.name, value: field.id })
const phoneFields = computed(() => (props.form.properties || [])
  .filter(field => field.type === 'phone_number').map(fieldOption))
const consentFields = computed(() => (props.form.properties || [])
  .filter(isSmsConsentField).map(fieldOption))
const messageFields = computed(() => smsMessageFields(props.form.properties))
const recipientSummary = computed(() => smsRecipientSummary(props.integrationData.data.recipients))

onBeforeMount(() => {
  const data = props.integrationData.data
  for (const [key, value] of Object.entries({
    recipient_mode: 'fixed',
    recipients: '',
    phone_field_id: null,
    consent_field_id: null,
    message: t('integrations.sms.default_message'),
  })) {
    if (data[key] === undefined) data[key] = value
  }
  if (Array.isArray(data.recipients)) data.recipients = data.recipients.join('\n')
  // Opening or copying settings is not a fresh attestation.
  data.fixed_consent_confirmed = false
})

watch(() => [props.integrationData.data.recipients, props.integrationData.data.recipient_mode], () => {
  props.integrationData.data.fixed_consent_confirmed = false
})
</script>
