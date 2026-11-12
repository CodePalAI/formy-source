<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.whatsapp.title') }}
        </h2>
        <p class="mt-0.5 max-w-prose text-sm text-neutral-600 dark:text-neutral-300">
          {{ t('admin.backoffice.whatsapp.description') }}
        </p>
      </div>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-arrow-path"
        :loading="overviewQuery.isFetching.value || rulesQuery.isFetching.value"
        data-testid="whatsapp-refresh"
        @click="refreshAll"
      >
        {{ t('admin.backoffice.whatsapp.refresh') }}
      </UButton>
    </div>

    <div
      v-if="overviewQuery.error.value"
      class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      role="alert"
    >
      <span>{{ t('admin.backoffice.whatsapp.load_failed') }}</span>
      <UButton
        size="xs"
        color="error"
        variant="outline"
        icon="i-heroicons-arrow-path"
        @click="overviewQuery.refetch()"
      >
        {{ t('admin.backoffice.whatsapp.retry') }}
      </UButton>
    </div>
    <USkeleton
      v-else-if="overviewQuery.isLoading.value"
      class="h-48 w-full"
    />
    <template v-else>
      <WelcomeHealthStrip
        :overview="overview"
        :switching="mutations.updateSettings.isPending.value && pendingMode !== null"
        @request-mode="requestMode"
      />
      <WelcomeSmsFallback
        :overview="overview"
        :switching="smsSwitching"
        @toggle="toggleSmsFallback"
      />
      <WelcomeSendSettings
        :settings="overview?.settings"
        :saving="mutations.updateSettings.isPending.value && pendingMode === null && !smsSwitching"
        :failed="settingsFailed"
        :server-errors="settingsErrors"
        @save="saveSettings"
      />
    </template>

    <WelcomeRulesList
      :rules="rules"
      :loading="rulesQuery.isLoading.value"
      :error="rulesQuery.error.value"
      :toggling-id="togglingId"
      @create="openRule(null)"
      @edit="openRule"
      @test="openTest"
      @toggle="toggleRule"
      @retry="rulesQuery.refetch()"
    />

    <WelcomeSendsLog
      :retrying-id="retryingId"
      @open-user="openUser"
      @retry="retrySend"
    />

    <WelcomeRuleDrawer
      v-model:open="ruleOpen"
      :rule="editedRule"
      :saving="mutations.saveRule.isPending.value"
      :removing="mutations.removeRule.isPending.value"
      :checking="mutations.checkVideo.isPending.value"
      :video-check="videoCheck"
      :errors="ruleErrors"
      :form-error="ruleFormError"
      @save="saveRule"
      @remove="removeRule"
      @check-video="checkVideo"
    />

    <WelcomeTestSendModal
      v-model:open="testOpen"
      :rule="testedRule"
      :admin-phone-display="overview?.admin_phone_display || ''"
      :sending="mutations.testRule.isPending.value"
      :result="testResult"
      :error="testError"
      @send="sendTest"
    />

    <UModal
      v-model:open="modeConfirmOpen"
      :title="pendingMode === 'live' ? t('admin.backoffice.whatsapp.mode.confirm_on_title') : t('admin.backoffice.whatsapp.mode.confirm_off_title')"
    >
      <template #body>
        <p class="text-sm text-neutral-700 dark:text-neutral-200">
          {{ pendingMode === 'live' ? t('admin.backoffice.whatsapp.mode.confirm_on_body') : t('admin.backoffice.whatsapp.mode.confirm_off_body') }}
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="cancelMode"
          >
            {{ t('admin.backoffice.whatsapp.cancel') }}
          </UButton>
          <UButton
            :color="pendingMode === 'live' ? 'primary' : 'error'"
            :loading="mutations.updateSettings.isPending.value"
            data-testid="whatsapp-mode-confirm"
            @click="confirmMode"
          >
            {{ pendingMode === 'live' ? t('admin.backoffice.whatsapp.mode.turn_on') : t('admin.backoffice.whatsapp.mode.turn_off') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <UserDetailModal
      v-model:open="userOpen"
      :user="inspectedUser"
      :is-loading="userQuery.isLoading.value"
      :is-refreshing="userQuery.isFetching.value"
      :error="userQuery.error.value"
      :updated-at="inspectedUser?.fetchedAt ?? null"
      :position="1"
      :count="1"
      @refresh="userQuery.refetch()"
      @copy-email="copyEmail"
      @verify="openInDirectory"
      @send-email="openInDirectory"
    />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import UserDetailModal from '~/components/backoffice/UserDetailModal.vue'
import WelcomeHealthStrip from '~/components/backoffice/whatsapp/WelcomeHealthStrip.vue'
import WelcomeRuleDrawer from '~/components/backoffice/whatsapp/WelcomeRuleDrawer.vue'
import WelcomeRulesList from '~/components/backoffice/whatsapp/WelcomeRulesList.vue'
import WelcomeSendSettings from '~/components/backoffice/whatsapp/WelcomeSendSettings.vue'
import WelcomeSendsLog from '~/components/backoffice/whatsapp/WelcomeSendsLog.vue'
import WelcomeSmsFallback from '~/components/backoffice/whatsapp/WelcomeSmsFallback.vue'
import WelcomeTestSendModal from '~/components/backoffice/whatsapp/WelcomeTestSendModal.vue'
import {
  useBackofficeUser,
  useBackofficeWhatsappWelcome,
  useBackofficeWhatsappWelcomeMutations,
  useBackofficeWhatsappWelcomeRules,
} from '~/composables/query/useBackoffice.js'
import { readableServerMessage } from '~/lib/server-message.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t } = useI18n()
const alert = useAlert()

useOpnSeoMeta({ title: t('admin.backoffice.whatsapp.title') })

const overviewQuery = useBackofficeWhatsappWelcome()
const rulesQuery = useBackofficeWhatsappWelcomeRules()
const mutations = useBackofficeWhatsappWelcomeMutations()

const overview = computed(() => overviewQuery.data.value || null)
const rules = computed(() => rulesQuery.data.value || [])

function refreshAll() {
  overviewQuery.refetch()
  rulesQuery.refetch()
}

function validationErrors(error) {
  return error?.data?.errors || error?.response?._data?.errors || {}
}

/* Mode: a consequential switch, so it is confirmed with its consequence. */
const pendingMode = ref(null)
const modeConfirmOpen = ref(false)

function requestMode(mode) {
  pendingMode.value = mode
  modeConfirmOpen.value = true
}

function cancelMode() {
  modeConfirmOpen.value = false
  pendingMode.value = null
}

function confirmMode() {
  const mode = pendingMode.value
  mutations.updateSettings.mutateAsync({ mode })
    .then(() => {
      alert.success(mode === 'live' ? t('admin.backoffice.whatsapp.mode.saved_on') : t('admin.backoffice.whatsapp.mode.saved_off'))
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || t('admin.backoffice.whatsapp.mode.save_failed'))
    })
    .finally(() => {
      modeConfirmOpen.value = false
      pendingMode.value = null
    })
}

/* SMS fallback: every SMS is paid for, so switching it on is confirmed. */
const smsSwitching = ref(false)

function saveSmsFallback(enabled) {
  smsSwitching.value = true
  mutations.updateSettings.mutateAsync({ sms_fallback: enabled })
    .then(() => {
      alert.success(enabled ? t('admin.backoffice.whatsapp.sms_fallback.saved_on') : t('admin.backoffice.whatsapp.sms_fallback.saved_off'))
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || t('admin.backoffice.whatsapp.sms_fallback.save_failed'))
    })
    .finally(() => {
      smsSwitching.value = false
    })
}

function toggleSmsFallback(enabled) {
  if (!enabled) {
    saveSmsFallback(false)
    return
  }
  alert.confirm(t('admin.backoffice.whatsapp.sms_fallback.confirm_on_body'), () => saveSmsFallback(true), null, 10000, {
    title: t('admin.backoffice.whatsapp.sms_fallback.confirm_on_title'),
    successLabel: t('admin.backoffice.whatsapp.mode.turn_on'),
    failureLabel: t('admin.backoffice.whatsapp.cancel'),
  })
}

/* Send settings */
const settingsFailed = ref(false)
const settingsErrors = ref({})

function saveSettings(payload) {
  settingsFailed.value = false
  settingsErrors.value = {}
  mutations.updateSettings.mutateAsync(payload)
    .then(() => alert.success(t('admin.backoffice.whatsapp.settings.saved')))
    .catch((error) => {
      settingsFailed.value = true
      settingsErrors.value = validationErrors(error)
    })
}

/* Rules */
const ruleOpen = ref(false)
const editedRule = ref(null)
const ruleErrors = ref({})
const ruleFormError = ref('')
const videoCheck = ref(null)
const togglingId = ref(null)

function openRule(rule) {
  editedRule.value = rule
  ruleErrors.value = {}
  ruleFormError.value = ''
  videoCheck.value = rule?.video_check || null
  ruleOpen.value = true
}

function saveRule(payload) {
  ruleErrors.value = {}
  ruleFormError.value = ''
  mutations.saveRule.mutateAsync({ id: editedRule.value?.id, payload })
    .then(() => {
      ruleOpen.value = false
      alert.success(t('admin.backoffice.whatsapp.drawer.saved'))
    })
    .catch((error) => {
      ruleErrors.value = validationErrors(error)
      if (!Object.keys(ruleErrors.value).length) {
        ruleFormError.value = readableServerMessage(error) || t('admin.backoffice.whatsapp.drawer.save_failed')
      }
    })
}

function removeRule(rule) {
  alert.confirm(t('admin.backoffice.whatsapp.drawer.delete_confirm', { intent: t(`admin.backoffice.whatsapp.intent.${rule.intent}`) }), () => {
    mutations.removeRule.mutateAsync(rule.id)
      .then(() => {
        ruleOpen.value = false
        alert.success(t('admin.backoffice.whatsapp.drawer.deleted'))
      })
      .catch((error) => {
        ruleFormError.value = readableServerMessage(error) || t('admin.backoffice.whatsapp.drawer.save_failed')
      })
  })
}

function toggleRule(rule, enabled) {
  togglingId.value = rule.id
  mutations.saveRule.mutateAsync({ id: rule.id, payload: { enabled } })
    .catch((error) => alert.error(readableServerMessage(error) || t('admin.backoffice.whatsapp.drawer.save_failed')))
    .finally(() => { togglingId.value = null })
}

function checkVideo(url) {
  videoCheck.value = null
  mutations.checkVideo.mutateAsync(url)
    .then((result) => { videoCheck.value = result })
    .catch(() => { videoCheck.value = { ok: false, reason: 'unreachable' } })
}

/* Test send */
const testOpen = ref(false)
const testedRule = ref(null)
const testResult = ref(null)
const testError = ref('')

function openTest(rule) {
  testedRule.value = rule
  testResult.value = null
  testError.value = ''
  testOpen.value = true
}

function sendTest(phone) {
  testResult.value = null
  testError.value = ''
  mutations.testRule.mutateAsync({ id: testedRule.value.id, phone })
    .then((response) => { testResult.value = response?.data || null })
    .catch((error) => {
      const errors = validationErrors(error)
      testError.value = errors.phone?.[0] || readableServerMessage(error) || t('admin.backoffice.whatsapp.test.failed')
    })
}

/* Log */
const retryingId = ref(null)

function retrySend(row) {
  retryingId.value = row.id
  mutations.retrySend.mutateAsync(row.id)
    .then(() => alert.success(t('admin.backoffice.whatsapp.log.retried')))
    .catch((error) => alert.error(readableServerMessage(error) || t('admin.backoffice.whatsapp.log.retry_failed')))
    .finally(() => { retryingId.value = null })
}

/* The account behind a log row, in the same inspector the users console uses. */
const userOpen = ref(false)
const userId = ref(null)
const userQuery = useBackofficeUser(userId)
const inspectedUser = computed(() => userQuery.data.value || null)

function openUser(id) {
  userId.value = id
  userOpen.value = true
}

function copyEmail(user) {
  if (!user?.email || !import.meta.client) return
  navigator.clipboard.writeText(user.email)
    .then(() => alert.success(t('admin.backoffice.whatsapp.copied')))
    .catch(() => alert.error(t('admin.backoffice.whatsapp.copy_failed')))
}

function openInDirectory(user) {
  if (!user?.email) return
  navigateTo({ path: '/admin/users', query: { q: user.email } })
}
</script>
