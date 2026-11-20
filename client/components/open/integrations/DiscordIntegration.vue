<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
  >
    <text-input
      :form="integrationData"
      name="data.discord_webhook_url"
      dir="ltr"
      :label="t('integrations.discord.webhook_label')"
      required
    >
      <template #help>
        <InputHelp>
          <span>
            {{ t('integrations.discord.help_prefix') }}
            <a
              href="https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks"
              target="_blank"
            >
              {{ t('integrations.discord.help_link') }}
            </a>
            {{ t('integrations.discord.help_suffix') }}
          </span>
        </InputHelp>
      </template>
    </text-input>
    <h4 class="font-bold mt-4">
      {{ t('integrations.discord.actions_title') }}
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
  integration: {type: Object, required: true},
  form: {type: Object, required: true},
  integrationData: {type: Object, required: true},
  formIntegrationId: {type: Number, required: false, default: null},
})
</script>
