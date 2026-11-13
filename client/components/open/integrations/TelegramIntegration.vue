<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
  >
    <div class="mb-4">
      <p class="text-neutral-500 mb-4">
        קבלו הודעות Telegram על כל שליחת טופס.
      </p>
      <template v-if="providers.length">
        <FlatSelectInput
          v-model="integrationData.oauth_id"
          name="provider"
          :options="providers"
          display-key="name"
          option-key="id"
          emit-key="id"
          :required="true"
          label="בחירת חשבון Telegram"
        >
          <template #help>
            <InputHelp>
              <span>
              <button
                type="button"
                class="text-brand-600 cursor-pointer underline focus-visible:outline-2"
                @click="openConnectionsModal"
              >
                לחצו כאן
              </button>
                כדי לחבר חשבון נוסף.
              </span>
            </InputHelp>
          </template>
        </FlatSelectInput>

        <h4 class="font-bold mt-4">
          פעולות הודעת Telegram
        </h4>
        <notifications-message-actions
          v-model="integrationData.data"
          :form="form"
        />
      </template>

      <UButton
        v-else
        color="neutral"
        variant="outline"
        :loading="isLoading"
        @click.prevent="openConnectionsModal"
        label="חיבור חשבון Telegram"
      />
    </div>
  </IntegrationWrapper>
</template>

<script setup>
import IntegrationWrapper from './components/IntegrationWrapper.vue'
import NotificationsMessageActions from './components/NotificationsMessageActions.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'

const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegrationId: { type: Number, required: false, default: null }
})

const oAuth = useOAuth()
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const { isAllowed: canConfigure, guard } = usePlanFeatureGate('pro_integrations', {
  workspace: planWorkspace,
})
const { data: providersData, isLoading } = oAuth.providers({ enabled: canConfigure })
const providers = computed(() => (providersData.value || []).filter(provider => provider.provider == 'telegram'))

const { openUserSettings } = useAppModals()

function openConnectionsModal () {
  if (!guard()) return
  openUserSettings('connections')
}
</script> 