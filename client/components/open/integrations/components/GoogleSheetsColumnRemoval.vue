<template>
  <div class="space-y-3" data-testid="sheets-column-removal">
    <p v-if="removed" class="text-sm text-neutral-700 dark:text-neutral-200" role="status">
      {{ t('integrations.google_sheets.columns_removed') }}
    </p>
    <details v-else-if="available && !migrationPending && !removeAttempted" data-testid="sheets-removal-options">
      <summary class="min-h-11 cursor-pointer py-3 text-sm font-medium text-neutral-700 focus-visible:outline-2 focus-visible:outline-primary dark:text-neutral-200">
        {{ t('integrations.google_sheets.removal_options') }}
      </summary>
      <p class="mb-3 text-sm text-neutral-600 dark:text-neutral-300">
        {{ t('integrations.google_sheets.removal_help') }}
      </p>
      <UButton
        color="neutral"
        variant="outline"
        class="min-h-11 whitespace-normal text-start"
        :loading="preflightMutation.isPending.value"
        :disabled="busy"
        :label="t('integrations.google_sheets.removal_check')"
        data-testid="sheets-removal-preflight"
        @click.prevent="prepareRemoval"
      />
    </details>

    <UAlert
      v-if="errorCode === 'shared_tab'"
      color="warning"
      variant="subtle"
      :title="t('integrations.google_sheets.removal_shared_title')"
      data-testid="sheets-shared-tab-warning"
      role="alert"
    >
      <template #description>
        <div class="space-y-3">
          <p>{{ t('integrations.google_sheets.column_errors.shared_tab') }}</p>
          <ul v-if="sharingConnections.length" class="space-y-2">
            <li v-for="connection in sharingConnections" :key="connection.id">
              <UButton
                :to="connectionUrl(connection)"
                target="_blank"
                rel="noopener noreferrer"
                color="neutral"
                variant="outline"
                icon="i-heroicons-arrow-top-right-on-square"
                class="min-h-11 max-w-full whitespace-normal break-words text-start"
                :label="t('integrations.google_sheets.removal_shared_connection', {
                  form: connection.form_title,
                  status: t(connection.status === 'active' ? 'integrations.health.state.active' : 'integrations.health.state.paused'),
                })"
                data-testid="sheets-sharing-connection"
              />
            </li>
          </ul>
          <p v-else>{{ t('integrations.google_sheets.removal_shared_private') }}</p>
          <p>{{ t('integrations.google_sheets.removal_shared_help') }}</p>
        </div>
      </template>
    </UAlert>
    <UAlert
      v-if="migrationPending"
      color="warning"
      variant="subtle"
      :title="t('integrations.google_sheets.removal_pending')"
      :description="migrationError || t('integrations.google_sheets.removal_pending_help')"
    />
    <p v-if="error && errorCode !== 'shared_tab'" class="text-sm text-error" role="alert">{{ error }}</p>
    <p v-if="checked" class="text-sm text-neutral-600 dark:text-neutral-300" role="status">
      {{ t('integrations.google_sheets.recheck_complete') }}
    </p>
    <div v-if="migrationPending || removeAttempted" class="flex flex-wrap gap-2">
      <UButton
        v-if="available && data.column_migration_state === 'deferred'"
        color="neutral"
        variant="outline"
        class="min-h-11 whitespace-normal"
        :loading="preflightMutation.isPending.value"
        :disabled="busy"
        :label="t('integrations.google_sheets.removal_prepare_again')"
        @click.prevent="prepareRemoval"
      />
      <UButton
        color="neutral"
        variant="outline"
        class="min-h-11"
        :loading="recoverMutation.isPending.value"
        :disabled="busy"
        :label="t('integrations.google_sheets.removal_recheck')"
        data-testid="sheets-removal-recover"
        @click.prevent="runRecovery"
      />
      <UButton
        v-if="canCancel"
        color="neutral"
        variant="ghost"
        class="min-h-11 whitespace-normal"
        :loading="cancelMutation.isPending.value"
        :disabled="busy"
        :label="t('integrations.google_sheets.removal_cancel')"
        @click.prevent="runAction(cancelMutation)"
      />
    </div>
    <div v-if="needsDeliveryReview" class="space-y-2">
      <p class="text-sm text-neutral-600 dark:text-neutral-300">
        {{ t('integrations.google_sheets.deliveries_need_review') }}
      </p>
      <UButton
        color="neutral"
        variant="outline"
        class="min-h-11"
        :loading="recheckMutation.isPending.value"
        :disabled="busy"
        :label="t('integrations.google_sheets.deliveries_recheck')"
        @click.prevent="runAction(recheckMutation)"
      />
    </div>

    <UModal
      v-model:open="confirmOpen"
      :title="t('integrations.google_sheets.remove_columns')"
      :description="t('integrations.google_sheets.removal_confirm_help')"
      :dismissible="!removeMutation.isPending.value"
    >
      <template #body>
        <div class="space-y-4">
          <dl v-if="preflight" class="space-y-2 text-sm">
            <div>
              <dt class="font-medium">{{ t('integrations.google_sheets.destination_file') }}</dt>
              <dd class="break-words" dir="auto">{{ preflight.spreadsheet_name }}</dd>
            </div>
            <div>
              <dt class="font-medium">{{ t('integrations.google_sheets.destination_tab') }}</dt>
              <dd class="break-words" dir="auto">{{ preflight.sheet_name }}</dd>
            </div>
            <div>
              <dt class="font-medium">{{ t('integrations.google_sheets.removal_columns_label') }}</dt>
              <dd>
                <ul class="list-inside list-disc">
                  <li v-for="column in preflight.technical" :key="column.id">
                    {{ column.name }} (<bdi>{{ column.letter }}</bdi>)
                  </li>
                </ul>
              </dd>
            </div>
          </dl>
          <UAlert
            color="warning"
            variant="subtle"
            :title="t('integrations.google_sheets.removal_formula_title')"
            :description="t('integrations.google_sheets.removal_formula_help')"
            data-testid="sheets-removal-warning"
          />
          <UCheckbox
            v-model="acknowledged"
            :ui="acknowledgmentUi"
            :label="t('integrations.google_sheets.removal_acknowledge')"
            :disabled="removeMutation.isPending.value"
          />
          <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            class="min-h-11"
            :disabled="removeMutation.isPending.value"
            :label="t('integrations.google_sheets.removal_back')"
            @click.prevent="confirmOpen = false"
          />
          <UButton
            color="error"
            class="min-h-11 whitespace-normal"
            :loading="removeMutation.isPending.value"
            :disabled="!acknowledged || busy"
            :label="t('integrations.google_sheets.remove_columns')"
            data-testid="sheets-removal-confirm"
            @click.prevent="confirmRemoval"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { isGoogleSheetsMigrationPending } from '~/lib/integrations/googleSheets.js'

const props = defineProps({
  formId: { type: [Number, String], required: true },
  integration: { type: Object, required: true },
})
const emit = defineEmits(['canonical'])
const { t, te } = useI18n()
const acknowledgmentUi = {
  root: 'relative isolate min-h-11 items-center',
  base: 'relative z-10',
  wrapper: 'flex-1',
  label: "before:absolute before:inset-0 before:content-['']",
}
const { sheetsColumnAction } = useFormIntegrations()
const localCanonical = ref(null)
const current = computed(() => localCanonical.value ?? props.integration)
const data = computed(() => current.value.data ?? {})
const removed = computed(() => data.value.technical_columns_removed === true)
const available = computed(() => current.value.sheets_capabilities?.column_removal === true)
const migrationPending = computed(() => isGoogleSheetsMigrationPending(data.value))
const canCancel = computed(() => ['preflight', 'prepared', 'deferred'].includes(data.value.column_migration_state))
const needsDeliveryReview = computed(() => Number(current.value.sheets_delivery_summary?.uncertain) > 0
  || data.value.column_migration_error === 'legacy_delivery_unsettled'
  || Boolean(data.value.active_sender_receipt_id))
const mutation = action => sheetsColumnAction(() => props.formId, () => props.integration.id, action)
const preflightMutation = mutation('preflight')
const removeMutation = mutation('remove')
const recoverMutation = mutation('recover')
const cancelMutation = mutation('cancel')
const recheckMutation = mutation('recheck')
const busy = computed(() => [preflightMutation, removeMutation, recoverMutation, cancelMutation, recheckMutation]
  .some(action => action.isPending.value))
const confirmOpen = ref(false)
const acknowledged = ref(false)
const preflight = ref(null)
const error = ref('')
const errorCode = ref(null)
const sharingConnections = ref([])
const checked = ref(false)
const removeAttempted = ref(false)
const migrationError = computed(() => data.value.column_migration_error
  ? explainError(data.value.column_migration_error) : '')

watch(() => props.integration, () => { localCanonical.value = null })
watch(() => props.integration.id, () => {
  clearError()
  preflight.value = null
  confirmOpen.value = false
  acknowledged.value = false
  checked.value = false
  removeAttempted.value = false
})

function explainError(code) {
  const key = `integrations.google_sheets.column_errors.${code}`
  return code && te(key) ? t(key) : t('integrations.google_sheets.removal_unverified')
}
function actionFailed(failure) {
  const body = failure?.data ?? failure?.response?._data
  errorCode.value = body?.code ?? null
  error.value = explainError(errorCode.value)
  sharingConnections.value = Array.isArray(body?.sharing_connections) ? body.sharing_connections : []
}
function clearError() {
  error.value = ''
  errorCode.value = null
  sharingConnections.value = []
}
function connectionUrl(connection) {
  return `/forms/${encodeURIComponent(connection.form_slug)}/show/integrations?integration=google_sheets&edit=${encodeURIComponent(connection.id)}`
}
function acceptCanonical(response) {
  if (response.form_integration) {
    localCanonical.value = response.form_integration
    emit('canonical', response.form_integration)
  }
}
function prepareRemoval() {
  if (busy.value) return
  const integrationId = props.integration.id
  clearError()
  checked.value = false
  acknowledged.value = false
  preflightMutation.mutateAsync().then((response) => {
    if (props.integration.id !== integrationId) return
    preflight.value = response.preflight
    confirmOpen.value = true
  }).catch((failure) => {
    if (props.integration.id === integrationId) actionFailed(failure)
  })
}
function confirmRemoval() {
  if (!acknowledged.value || busy.value || !preflight.value) return
  clearError()
  removeAttempted.value = true
  removeMutation.mutateAsync({
    confirmation: preflight.value.confirmation,
    spreadsheet_id: preflight.value.spreadsheet_id,
    sheet_id: preflight.value.sheet_id,
    acknowledge_formulas: true,
  }).then((response) => {
    acceptCanonical(response)
    confirmOpen.value = false
    removeAttempted.value = false
  }).catch((failure) => {
    actionFailed(failure)
    // A lost HTTP response is not permission to repeat a destructive action.
    confirmOpen.value = false
  })
}
function runRecovery() {
  runAction(recoverMutation)
}
function runAction(action) {
  if (busy.value) return
  clearError()
  checked.value = false
  action.mutateAsync().then((response) => {
    acceptCanonical(response)
    removeAttempted.value = false
    checked.value = true
  }).catch(actionFailed)
}
</script>
