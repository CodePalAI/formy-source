<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
  >
    <text-input
      :form="integrationData"
      name="data.slack_webhook_url"
      dir="ltr"
      :label="t('integrations.slack.webhook_label')"
      required
    >
      <template #help>
        <InputHelp>
          <span>
            {{ t('integrations.slack.help_prefix') }}
            <a
              href="https://api.slack.com/messaging/webhooks"
              target="_blank"
            >
              {{ t('integrations.slack.help_link') }}
            </a>
            {{ t('integrations.slack.help_suffix') }}
          </span>
        </InputHelp>
      </template>
    </text-input>
    <h4 class="font-bold mt-4">
      {{ t('integrations.slack.actions_title') }}
    </h4>
    <notifications-message-actions
      v-model="integrationData.data"
      :form="form"
    />
  </IntegrationWrapper>
</template>

<script setup>
import IntegrationWrapper from "./components/IntegrationWrapper.vue"
import NotificationsMessageActions from "./components/NotificationsMessageActions.vue"

const { t } = useI18n()

const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegrationId: { type: Number, required: false, default: null },
})
</script>
