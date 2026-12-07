<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
    :status-help="integrationData.status === 'inactive' ? t('integrations.google_sheets.paused_help') : null"
  >
    <div class="mb-4">
      <p class="text-neutral-500 mb-4">
        {{ t('integrations.google_sheets.description') }}
      </p>

      <!--
        An existing destination is fixed; only display preferences remain
        editable without creating a different connection.
      -->
      <div
        v-if="isLocked"
        class="rounded-lg border border-neutral-200 bg-neutral-50 p-4"
      >
        <h3 class="font-semibold text-sm mb-3">
          {{ t('integrations.google_sheets.locked_title') }}
        </h3>
        <dl class="text-sm space-y-2">
          <div class="flex gap-x-2">
            <dt class="text-neutral-500 shrink-0">
              {{ t('integrations.google_sheets.locked_account') }}
            </dt>
            <dd class="min-w-0 break-words font-medium" dir="auto">
              {{ lockedAccount || '—' }}
            </dd>
          </div>
          <div
            v-if="storedSpreadsheetName"
            class="flex gap-x-2"
          >
            <dt class="text-neutral-500 shrink-0">
              {{ t('integrations.google_sheets.locked_spreadsheet') }}
            </dt>
            <dd class="min-w-0 break-words font-medium" dir="auto">
              {{ storedSpreadsheetName }}
            </dd>
          </div>
          <div
            v-if="storedSheetName"
            class="flex gap-x-2"
          >
            <dt class="text-neutral-500 shrink-0">
              {{ t('integrations.google_sheets.locked_tab') }}
            </dt>
            <dd class="min-w-0 break-words font-medium" dir="auto">
              {{ storedSheetName }}
            </dd>
          </div>
          <!--
            Shown only where it is a decision. A connection writing one row per
            response to a form with no list is the only thing it could be, and
            naming it would invite the reader to think otherwise.
          -->
          <div
            v-if="storedRowMode === 'items' || repeaterOptions.length"
            class="flex gap-x-2"
          >
            <dt class="text-neutral-500 shrink-0">
              {{ t('integrations.google_sheets.locked_row_mode') }}
            </dt>
            <dd class="font-medium">
              {{ lockedRowModeLabel }}
            </dd>
          </div>
        </dl>

        <p class="mt-3 text-sm text-neutral-600 dark:text-neutral-300">
          {{ t('integrations.google_sheets.locked_help') }}
        </p>
        <UButton
          v-if="storedUrl"
          class="mt-3 min-h-11"
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-heroicons-arrow-top-right-on-square"
          :to="storedUrl"
          target="_blank"
          rel="noopener noreferrer"
          :label="t('integrations.google_sheets.locked_open')"
          data-testid="sheets-open-destination"
        />

        <UAlert
          v-if="providersFailed"
          class="mt-3"
          color="warning"
          variant="subtle"
          :title="t('integrations.google_account.load_failed')"
        >
          <template #actions>
            <UButton
              color="warning"
              size="xs"
              class="min-h-11"
              :loading="providersFetching"
              :label="t('integrations.google_account.retry')"
              data-testid="sheets-accounts-retry"
              @click.prevent="refetchProviders()"
            />
          </template>
        </UAlert>

        <UButton
          v-if="selectedProvider"
          class="mt-3 min-h-11"
          color="neutral"
          variant="outline"
          size="xs"
          :loading="reconnecting"
          :label="t('integrations.google_sheets.reconnect_account')"
          data-testid="sheets-reconnect-account"
          @click.prevent="reconnectAccount"
        />
        <p v-if="showReconnectHelp" class="mt-2 text-xs text-neutral-600" role="status">
          {{ t(selectedProvider
            ? 'integrations.google_sheets.reconnect_help'
            : 'integrations.google_sheets.reconnect_owner_help') }}
        </p>

        <section v-if="newConnectionUrl" class="mt-4 space-y-2 border-t border-neutral-200 pt-4 dark:border-neutral-700">
          <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {{ t('integrations.google_sheets.new_connection_title') }}
          </h4>
          <p class="text-sm text-neutral-600 dark:text-neutral-300">
            {{ t('integrations.google_sheets.new_connection_help') }}
          </p>
          <UButton
            :to="newConnectionUrl"
            target="_blank"
            rel="noopener noreferrer"
            color="primary"
            variant="outline"
            icon="i-heroicons-arrow-top-right-on-square"
            class="min-h-11 max-w-full whitespace-normal text-start"
            :ui="{ label: 'whitespace-normal' }"
            :label="t('integrations.google_sheets.new_connection_action')"
            data-testid="sheets-new-connection"
          />
          <p v-if="formIntegration?.status === 'active'" class="text-sm text-neutral-600 dark:text-neutral-300">
            {{ t('integrations.google_sheets.new_connection_pause_help') }}
          </p>
        </section>

        <GoogleSheetsLayoutOptions
          v-if="storedRowMode === 'items'"
          :integration-data="integrationData"
          :form-id="form.id"
          :saved-integration="formIntegration"
        />
        <GoogleSheetsFileLinks
          :integration-data="integrationData"
          :form="form"
          :saved-integration="formIntegration"
        />
        <GoogleSheetsRowPreview
          v-if="integrationData.data.technical_columns_removed && previewColumns.length"
          v-model:expanded="showAllPreviewColumns"
          :columns="previewColumns"
          :rows="previewRows"
          :column-count="allPreviewColumns.length"
          :column-limit="previewColumnLimit"
          data-testid="sheets-removed-preview"
        />

        <UAlert
          v-if="setupFailed"
          class="mt-3"
          icon="i-heroicons-exclamation-triangle"
          color="error"
          variant="subtle"
          :title="t('integrations.google_sheets.setup_failed_title')"
          :description="setupMessage.summary"
        />
        <details
          v-if="setupFailed && setupError"
          :key="setupError"
          class="mt-2"
          data-testid="sheets-setup-error-details"
        >
          <summary class="flex min-h-11 cursor-pointer items-center text-sm text-neutral-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-neutral-300">
            {{ t('integrations.events.show_details') }}
          </summary>
          <pre
            dir="ltr"
            tabindex="0"
            :aria-label="t('integrations.events.show_details')"
            class="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-start font-mono text-xs leading-relaxed text-neutral-700 focus-visible:outline-2 focus-visible:outline-primary-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
          >{{ setupError }}</pre>
        </details>

        <UAlert
          v-if="setupPending"
          class="mt-3"
          icon="i-heroicons-clock"
          color="neutral"
          variant="subtle"
          :title="t('integrations.google_sheets.pending_title')"
          :description="t('integrations.google_sheets.pending_description')"
        >
          <template #actions>
            <div class="space-y-2">
              <UButton
                color="neutral"
                variant="outline"
                size="xs"
                class="min-h-11"
                :loading="setupRefreshing"
                :label="t('integrations.google_sheets.setup_refresh')"
                data-testid="sheets-setup-refresh"
                @click.prevent="refreshSetup()"
              />
              <p v-if="setupRefreshFailed" role="alert" class="text-xs text-error">
                {{ t('integrations.google_sheets.setup_refresh_error') }}
              </p>
            </div>
          </template>
        </UAlert>

        <!--
          The one thing that can quietly break a working integration is editing
          row 1 in Google, because columns are matched by their title. It is
          said here, next to the button that takes them to the spreadsheet,
          rather than in a help centre they would have to already suspect.
        -->
        <UAlert
          v-if="storedUrl"
          class="mt-3"
          icon="i-heroicons-paint-brush"
          color="neutral"
          variant="subtle"
          :title="t('integrations.google_sheets.formatting_title')"
          :description="t(destinationData.delivery_protocol === 2
            ? 'integrations.google_sheets.removed_formatting_help'
            : 'integrations.google_sheets.formatting_description')"
        />

        <!--
          The neighbouring note covers editing the *sheet*. This one covers
          editing the *form*, which is the question people actually arrive
          with: renaming a field looks from the outside like it could strand a
          column, or start a second spreadsheet, and nothing said otherwise.
        -->
        <UAlert
          v-if="storedUrl"
          class="mt-3"
          icon="i-heroicons-pencil-square"
          color="neutral"
          variant="subtle"
          :title="t('integrations.google_sheets.form_changes_title')"
          :description="t(destinationData.delivery_protocol === 2
            ? 'integrations.google_sheets.removed_form_changes_help'
            : 'integrations.google_sheets.form_changes_description')"
        />

        <!--
          The trap this closes: an owner connects Sheets, then adds a list to
          the form, and has no way to learn that the two can be joined - the
          choice only ever appeared on a screen they have already left. It
          shows up exactly when it becomes true, and says plainly what it costs.
        -->
        <UAlert
          v-if="storedRowMode !== 'items' && repeaterOptions.length"
          class="mt-3"
          icon="i-heroicons-queue-list"
          color="info"
          variant="subtle"
          :title="t('integrations.google_sheets.locked_row_hint_title')"
          :description="t('integrations.google_sheets.locked_row_hint_description')"
        />

      </div>

      <template v-else>
        <UAlert
          v-if="configuringCopy"
          color="neutral"
          variant="subtle"
          class="mb-4"
          :title="t('integrations.google_sheets.copy_setup_title')"
          :description="t('integrations.google_sheets.copy_setup_help')"
          data-testid="sheets-copy-setup"
        />
        <GoogleAccountPicker
          :integration-data="integrationData"
          :label="t('integrations.google_sheets.account_label')"
        />

        <div
          v-if="integrationData.oauth_id"
          class="mt-6"
        >
          <!--
            What a response becomes is asked before where it goes, because it
            decides the answer to "where": a tab receiving one row per item
            cannot be shared with a form writing one row per response.
          -->
          <details
            v-if="repeaterOptions.length || writesItemRows"
            class="mb-6"
            :open="writesItemRows"
          >
            <summary class="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-primary-500">
              {{ t('integrations.google_sheets.row_options_summary') }}
            </summary>
            <FlatSelectInput
              name="data.row_mode"
              :form="integrationData"
              :options="rowModeOptions"
              option-key="value"
              emit-key="value"
              :label="t('integrations.google_sheets.row_mode_label')"
            >
              <template #option="{ option }">
                <div class="flex-grow">
                  <p class="font-medium">
                    {{ option.name }}
                  </p>
                  <p class="text-xs text-neutral-500">
                    {{ option.help }}
                  </p>
                </div>
              </template>
            </FlatSelectInput>

            <template v-if="writesItemRows">
              <!--
                Asked even when there is only one list. It names which one the
                sheet is built around, and that is the thing the owner has to
                be sure of before a layout they cannot change is fixed.
              -->
              <div class="mt-4">
                <SelectInput
                  name="data.repeater_field_id"
                  :form="integrationData"
                  :options="repeaterOptions"
                  :required="true"
                  :label="t('integrations.google_sheets.row_group_label')"
                  :placeholder="t('integrations.google_sheets.row_group_placeholder')"
                  :help="t('integrations.google_sheets.row_group_help')"
                />
              </div>

              <GoogleSheetsLayoutOptions :integration-data="integrationData" />

              <!--
                The layout is permanent, so the owner sees it before committing
                rather than in the spreadsheet afterwards. Built from their own
                field names with obviously fake values, so it reads as an
                example and not as data.
              -->
              <GoogleSheetsRowPreview
                v-if="previewColumns.length"
                v-model:expanded="showAllPreviewColumns"
                :columns="previewColumns"
                :rows="previewRows"
                :column-count="allPreviewColumns.length"
                :column-limit="previewColumnLimit"
              />

              <!--
                Four things an owner cannot discover from the preview, each of
                which produces a support ticket on its own: an inflated SUM, a
                second copy of the invoice, an edit that never reaches the
                sheet, and no idea how to correct one.
              -->
              <div class="mt-4 rounded-lg border border-info-200 bg-info-50 p-3">
                <p class="text-sm font-semibold text-info-900">
                  {{ t('integrations.google_sheets.row_items_notice_title') }}
                </p>
                <ul class="mt-2 space-y-1 text-xs text-info-900 list-disc list-inside">
                  <li>{{ t('integrations.google_sheets.row_items_notice_repeat') }}</li>
                  <li>{{ t('integrations.google_sheets.row_items_notice_once') }}</li>
                  <li>{{ t('integrations.google_sheets.row_items_notice_first') }}</li>
                  <li>{{ t('integrations.google_sheets.row_items_notice_fix') }}</li>
                  <li>{{ t('integrations.google_sheets.row_items_notice_locked') }}</li>
                </ul>
              </div>
            </template>
          </details>

          <div>
            <FlatSelectInput
              name="data.mode"
              :form="integrationData"
              :options="modeOptions"
              option-key="value"
              emit-key="value"
              :label="t('integrations.google_sheets.destination_label')"
            >
              <template #option="{ option }">
                <div class="flex-grow">
                  <p class="font-medium">
                    {{ option.name }}
                  </p>
                  <p class="text-xs text-neutral-500">
                    {{ option.help }}
                  </p>
                </div>
              </template>
            </FlatSelectInput>

            <div
              v-if="mode === 'existing'"
              class="mt-5 space-y-4"
            >
              <UAlert
                v-if="spreadsheetsFailed"
                color="warning"
                variant="subtle"
                :description="t('integrations.google_sheets.destinations_error')"
              >
                <template #actions>
                  <UButton
                    type="button"
                    color="warning"
                    class="min-h-11"
                    :loading="spreadsheetsFetching"
                    :label="t('integrations.google_sheets.destinations_retry')"
                    data-testid="sheets-destinations-retry"
                    @click.prevent="refetchSpreadsheets()"
                  />
                </template>
              </UAlert>
              <div v-else-if="!spreadsheetsReady" role="status">
                <span class="sr-only">{{ t('integrations.google_sheets.loading_files') }}</span>
                <USkeleton class="h-16 w-full" />
              </div>
              <div v-if="pickerConfig?.available" class="space-y-2">
                <UButton
                  type="button"
                  color="primary"
                  variant="outline"
                  icon="i-heroicons-folder-open"
                  class="min-h-11 max-w-full whitespace-normal text-start"
                  :ui="{ label: 'whitespace-normal' }"
                  :loading="!!pickerPhase"
                  :label="t(pickerPhase === 'checking' ? 'integrations.google_sheets.picker_checking' : 'integrations.google_sheets.picker_action')"
                  data-testid="sheets-browse-google"
                  @click="browseSpreadsheets"
                />
                <p class="text-sm text-neutral-600 dark:text-neutral-300">
                  {{ t('integrations.google_sheets.picker_help') }}
                </p>
              </div>
              <p v-else-if="spreadsheetsReady" class="text-sm text-neutral-600 dark:text-neutral-300">
                {{ pickerUnavailableHelp }}
              </p>
              <p v-if="pickerError" role="alert" class="text-sm text-error">
                {{ pickerError }}
              </p>
              <SelectInput
                v-if="spreadsheetOptions.length"
                name="data.spreadsheet_id"
                :form="integrationData"
                :options="spreadsheetOptions"
                :searchable="true"
                :required="true"
                :label="t('integrations.google_sheets.spreadsheet_label')"
                :placeholder="t('integrations.google_sheets.spreadsheet_placeholder')"
              >
                <!--
                  The destination cannot be changed afterwards, so the owner
                  gets a way to open the file and check it is the right one
                  before committing to it.
                -->
                <template #help>
                  <InputHelp>
                    <span>
                      {{ t('integrations.google_sheets.spreadsheet_help') }}
                    </span>
                  </InputHelp>
                </template>
              </SelectInput>
              <p v-else-if="spreadsheetsReady" class="text-sm text-neutral-600 dark:text-neutral-300" data-testid="sheets-no-files">
                {{ t(pickerConfig?.available
                  ? 'integrations.google_sheets.no_files_browse'
                  : 'integrations.google_sheets.no_files_create') }}
              </p>
              <div v-if="selectedSpreadsheetUrl" class="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-neutral-50 p-3 dark:bg-neutral-900">
                <p class="min-w-0 break-words text-sm font-medium" role="status">
                  {{ t('integrations.google_sheets.selected_file', { name: selectedSpreadsheetName }) }}
                </p>
                <UButton
                  type="button"
                  color="neutral"
                  variant="link"
                  class="min-h-11 max-w-full text-start"
                  :ui="{ label: 'whitespace-normal' }"
                  :to="selectedSpreadsheetUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  icon="i-heroicons-arrow-top-right-on-square"
                  :label="t('integrations.google_sheets.spreadsheet_preview')"
                />
              </div>
              <GoogleSheetsSpreadsheetLink
                v-if="spreadsheetsReady"
                :key="`${formId}:${oauthId}`"
                :spreadsheets="spreadsheetsData"
                :selected-id="spreadsheetId"
                @select="integrationData.data.spreadsheet_id = $event"
              />

              <div
                v-if="spreadsheetId"
                class="mt-4"
              >
                <UAlert
                  v-if="tabsFailed && !writesItemRows"
                  class="mb-4"
                  icon="i-heroicons-exclamation-triangle"
                  color="warning"
                  variant="subtle"
                  :description="t('integrations.google_sheets.tabs_error')"
                >
                  <template #actions>
                    <UButton
                      color="warning"
                      size="xs"
                      :loading="tabsFetching"
                      :label="t('integrations.google_sheets.tabs_retry')"
                      data-testid="sheets-tabs-retry"
                      @click.prevent="refetchTabs()"
                    />
                  </template>
                </UAlert>

                <USkeleton
                  v-else-if="!tabsReady && !writesItemRows"
                  class="h-16 w-full"
                />

                <UAlert
                  v-if="writesItemRows"
                  icon="i-heroicons-document-plus"
                  color="neutral"
                  variant="subtle"
                  :title="t('integrations.google_sheets.row_items_tab_title')"
                  :description="t('integrations.google_sheets.row_items_tab_description')"
                />

                <template v-else-if="tabsReady">
                  <UAlert
                    v-if="selectedTabMissing"
                    class="mb-3"
                    icon="i-heroicons-exclamation-triangle"
                    color="warning"
                    variant="subtle"
                    :description="t('integrations.google_sheets.selected_tab_missing')"
                  />
                  <SelectInput
                    :form="tabForm"
                    name="data.sheet_id"
                    :options="tabOptions"
                    :searchable="tabOptions.length > 6"
                    :label="t('integrations.google_sheets.tab_label')"
                    :placeholder="t('integrations.google_sheets.tab_placeholder')"
                    :help="tabChoice === NEW_TAB ? t('integrations.google_sheets.tab_help') : null"
                  />

                  <!--
                    Sharing a tab is supported and safe, but it is not obvious
                    what happens to the columns — so it is spelled out at the
                    moment the choice is made, rather than discovered later in
                    the spreadsheet.
                  -->
                  <UAlert
                    v-if="tabChoice !== NEW_TAB"
                    class="mt-3"
                    icon="i-heroicons-information-circle"
                    color="info"
                    variant="subtle"
                    :title="t('integrations.google_sheets.shared_tab_title')"
                    :description="t('integrations.google_sheets.shared_tab_description')"
                  />
                </template>
              </div>
            </div>
            <div v-if="mode === 'new' || spreadsheetId" class="mt-5 border-t border-neutral-200 pt-4 text-sm dark:border-neutral-700" data-testid="sheets-save-summary">
              <p class="font-medium text-neutral-900 dark:text-neutral-100">
                {{ mode === 'new'
                  ? t('integrations.google_sheets.new_file_summary', { name: form.title || t('integrations.google_sheets.spreadsheet_option_unknown') })
                  : t('integrations.google_sheets.existing_file_summary', { name: selectedSpreadsheetName }) }}
              </p>
              <p class="mt-1 text-neutral-600 dark:text-neutral-300">
                {{ t('integrations.google_sheets.save_summary_help') }}
              </p>
            </div>
          </div>
          <details v-if="!repeaterOptions.length && repeatableGroupsEnabled" class="mt-4">
            <summary class="flex min-h-11 cursor-pointer items-center text-sm text-neutral-600 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary-500">
              {{ t('integrations.google_sheets.row_no_group_title') }}
            </summary>
            <p class="text-sm text-neutral-600 dark:text-neutral-300">
              {{ t('integrations.google_sheets.row_no_group_description') }}
            </p>
          </details>
        </div>
        <p v-if="setupValidation" ref="validationNotice" tabindex="-1" role="alert" class="mt-4 text-sm text-error">
          {{ setupValidation }}
        </p>
      </template>
    </div>
    <GoogleSheetsFileLinks
      v-if="!isLocked"
      :integration-data="integrationData"
      :form="form"
      :saved-integration="formIntegration"
    />
  </IntegrationWrapper>
</template>

<script setup>
import { computed, watch } from 'vue'
import IntegrationWrapper from './components/IntegrationWrapper.vue'
import GoogleAccountPicker from './components/GoogleAccountPicker.vue'
import GoogleSheetsLayoutOptions from './components/GoogleSheetsLayoutOptions.vue'
import GoogleSheetsRowPreview from './components/GoogleSheetsRowPreview.vue'
import GoogleSheetsFileLinks from './components/GoogleSheetsFileLinks.vue'
import GoogleSheetsSpreadsheetLink from './components/GoogleSheetsSpreadsheetLink.vue'
import { useGoogleSheetsDestinations } from '~/composables/query/forms/useGoogleSheetsDestinations.js'
import { REPEATER_FEATURE, isRepeater } from '~/lib/forms/repeater.js'
import { buildSheetsRowPreview, SHEETS_PREVIEW_COLUMN_LIMIT, SHEETS_PREVIEW_ROWS } from '~/lib/integrations/sheetsRowPreview.js'
import { googleSheetsUrl, isGoogleSheetsSetupPending } from '~/lib/integrations/googleSheets.js'
import { integrationEventMessage } from '~/lib/integrations/event-presentation.js'

const NEW_TAB = 'new'
const ROW_MODE_SUBMISSION = 'submission'
const ROW_MODE_ITEMS = 'items'


const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegration: { type: Object, default: null },
  formIntegrationId: { type: Number, required: false, default: null }
})
const emit = defineEmits(['external-picker-open'])

const { t } = useI18n()
const oAuth = useOAuth()
const { data: providersData, isError: providersFailed, isFetching: providersFetching, refetch: refetchProviders } = oAuth.providers()
const providers = computed(() => (providersData.value || []).filter(provider => provider.provider === 'google'))

const selectedProvider = computed(() => {
  const id = props.formIntegration ? props.formIntegration.oauth_id : props.integrationData.oauth_id
  return id == null ? null : providers.value.find(provider => String(provider.id) === String(id)) || null
})
const reconnecting = ref(false)
const reconnectStarted = ref(false)

function reconnectAccount() {
  if (reconnecting.value) return
  reconnectStarted.value = true
  reconnecting.value = true
  oAuth.connect('google', true, true, true).finally(() => {
    reconnecting.value = false
  })
}

const configuringCopy = computed(() => props.formIntegration?.sheets_capabilities?.configure_copy === true)
const isLocked = computed(() => Boolean(props.formIntegrationId || props.formIntegration?.id) && !configuringCopy.value)
// Provisioning can finish while the owner has unsaved edits in the draft.
const destinationData = computed(() => props.formIntegration
  && isLocked.value ? props.formIntegration.data ?? {}
  : props.integrationData.data ?? {}
)
const storedUrl = computed(() => googleSheetsUrl(destinationData.value))
const newConnectionUrl = computed(() => props.form.slug
  ? `/forms/${encodeURIComponent(props.form.slug)}/show/integrations?integration=google_sheets`
  : null)
const storedSpreadsheetName = computed(() => destinationData.value.spreadsheet_name || null)
const storedSheetName = computed(() => destinationData.value.sheet_name || null)
const setupFailed = computed(() => destinationData.value.setup_status === 'failed')
const showReconnectHelp = computed(() => (
  selectedProvider.value || (Array.isArray(providersData.value) && !providersFailed.value)
) && (reconnectStarted.value || setupFailed.value || props.formIntegration?.last_event?.status === 'error'))
const setupError = computed(() => destinationData.value.setup_error || null)
const setupMessage = computed(() => integrationEventMessage({
  status: 'error', data: { stage: 'sheets_setup', reason: setupError.value },
}, t))
const setupPending = computed(() => isGoogleSheetsSetupPending(destinationData.value))
const {
  isFetching: setupRefreshing,
  isError: setupRefreshFailed,
  refetch: refreshSetup,
} = useFormIntegrations().list(computed(() => props.form.id), { enabled: false, retry: false })

// Absent means one row per response: that is what every connection made before
// this setting existed does, and reading it any other way would describe a
// live spreadsheet wrongly.
const storedRowMode = computed(() =>
  destinationData.value.row_mode === ROW_MODE_ITEMS ? ROW_MODE_ITEMS : ROW_MODE_SUBMISSION
)
const storedRepeaterId = computed(() => destinationData.value.repeater_field_id || null)

const repeatableGroupsEnabled = useFeatureFlagRef(REPEATER_FEATURE, true)

/** The form's repeatable groups, in author order, as select options. */
const repeaterOptions = computed(() => {
  if (!repeatableGroupsEnabled.value) return []

  return (props.form?.properties || [])
    .filter(property => isRepeater(property) && property?.id)
    .map(property => ({
      value: property.id,
      name: property.name || t('integrations.google_sheets.row_group_placeholder')
    }))
})

const selectedRepeater = computed(
  () => (props.form?.properties || []).find(
    property => isRepeater(property) && property?.id === storedRepeaterId.value
  ) || null
)

/**
 * What the locked card calls this connection's layout.
 *
 * A group deleted after setup is named as such rather than papered over: the
 * connection cannot expand anything, and an owner reading "one row per item"
 * over a sheet that stopped receiving rows would look everywhere except at the
 * form.
 */
const lockedRowModeLabel = computed(() => {
  if (storedRowMode.value !== ROW_MODE_ITEMS) {
    return t('integrations.google_sheets.locked_row_mode_submission')
  }

  return selectedRepeater.value?.name
    ? t('integrations.google_sheets.locked_row_mode_items', { group: selectedRepeater.value.name })
    : t('integrations.google_sheets.locked_row_mode_items_missing')
})

const writesItemRows = computed(() => !isLocked.value && storedRowMode.value === ROW_MODE_ITEMS)

const rowModeOptions = computed(() => [
  {
    value: ROW_MODE_SUBMISSION,
    name: t('integrations.google_sheets.row_mode_submission'),
    help: t('integrations.google_sheets.row_mode_submission_help')
  },
  {
    value: ROW_MODE_ITEMS,
    name: t('integrations.google_sheets.row_mode_items'),
    help: t('integrations.google_sheets.row_mode_items_help')
  }
])

/**
 * The sheet the owner is about to create, built from their own field names.
 *
 * Shared columns are marked so the preview can grey them, which is the whole
 * point: it is the one place the repetition is visible before it turns up as a
 * doubled SUM in somebody's budget report.
 */
const previewColumnLimit = SHEETS_PREVIEW_COLUMN_LIMIT
const showAllPreviewColumns = ref(false)
const previewOptions = computed(() => ({
  properties: props.form?.properties,
  groupId: storedRepeaterId.value,
  translate: t,
  itemHeaderStyle: props.integrationData.data?.item_header_style,
  showTechnicalColumns: props.integrationData.data?.show_technical_columns,
  technicalColumnsRemoved: props.integrationData.data?.technical_columns_removed === true
}))
const allPreviewColumns = computed(() => buildSheetsRowPreview({ ...previewOptions.value, columnLimit: Infinity }))
const previewColumns = computed(() => showAllPreviewColumns.value
  ? allPreviewColumns.value
  : buildSheetsRowPreview(previewOptions.value)
)

const previewRows = computed(() => SHEETS_PREVIEW_ROWS.map(number => ({ number })))

const { list } = useFormIntegrations()
const { data: formIntegrationsData } = list(computed(() => props.form.id))

/**
 * The connected account, read off the stored row rather than off the viewer's
 * own provider list: an integration set up by a colleague uses their Google
 * account, which this user cannot see in `/providers` and would otherwise be
 * shown as blank on a screen whose whole job is to say where rows land.
 */
const lockedAccount = computed(() => {
  if (props.formIntegration) {
    return props.formIntegration.provider?.email || selectedProvider.value?.email || null
  }

  const stored = (formIntegrationsData.value || []).find(
    integration => Number(integration.id) === Number(props.formIntegrationId)
  )

  return stored?.provider?.email || selectedProvider.value?.email || null
})

// Read-only views of the form's own state. The controls write through
// `:form` + `name`, which is what makes server-side errors land under the
// right field; everything derived from a choice happens in a watcher below.
const mode = computed(() => destinationData.value.mode || 'new')
const spreadsheetId = computed(() => destinationData.value.spreadsheet_id || null)

/**
 * The select needs a truthy value for every option, and `null` ("a new tab")
 * and gid `0` (the first tab of a fresh spreadsheet) are both falsy — so the
 * control speaks in strings and the form keeps the real value.
 */
const tabChoice = computed({
  get: () => {
    const sheetId = destinationData.value.sheet_id
    return sheetId === null || sheetId === undefined ? NEW_TAB : String(sheetId)
  },
  set: (value) => {
    if (isLocked.value) return
    props.integrationData.data.sheet_id = !value || value === NEW_TAB ? null : Number(value)
  }
})

// Keep the UI's "new" sentinel out of the payload without detaching this
// control from its server-side validation errors.
const tabForm = computed(() => ({
  data: {
    get sheet_id() { return tabChoice.value },
    set sheet_id(value) { tabChoice.value = value },
  },
  ...(props.integrationData.errors ? { errors: props.integrationData.errors } : {}),
}))

const modeOptions = computed(() => [
  {
    value: 'new',
    name: t('integrations.google_sheets.destination_new'),
    help: t('integrations.google_sheets.destination_new_help')
  },
  {
    value: 'existing',
    name: t('integrations.google_sheets.destination_existing'),
    help: t('integrations.google_sheets.destination_existing_help')
  }
])

const { spreadsheets, tabs } = useGoogleSheetsDestinations()

const oauthId = computed(() => (isLocked.value ? null : props.integrationData.oauth_id))
const formId = computed(() => props.form.id)

// Readiness is "we have an answer for this exact key", not "a request is in
// flight". A background refetch — the query refreshes on window focus, and
// someone checking their spreadsheet in another tab will trigger one — must not
// replace the controls with a skeleton and throw away where the owner was; and
// switching account or spreadsheet must show a skeleton immediately rather than
// flash the previous answer for a frame.
const {
  data: spreadsheetsData,
  isError: spreadsheetsFailed,
  isFetching: spreadsheetsFetching,
  refetch: refetchSpreadsheets,
  picker: pickerConfig,
} = spreadsheets(formId, oauthId)
const spreadsheetsReady = computed(() => Array.isArray(spreadsheetsData.value))
const pickerUnavailableHelp = computed(() => t({
  account_owner: 'integrations.google_sheets.picker_owner_help',
  missing_scope: 'integrations.google_sheets.picker_permission_help',
}[pickerConfig?.value?.reason] || 'integrations.google_sheets.picker_unconfigured_help'))
const {
  choose: chooseSpreadsheet, phase: pickerPhase, error: pickerError, dialogOpen: pickerOpen, cancel: cancelPicker,
} = useGoogleSheetsPicker(formId, oauthId)
watch(pickerOpen, value => emit('external-picker-open', value))
onBeforeUnmount(() => emit('external-picker-open', false))

function browseSpreadsheets() {
  const trigger = document.activeElement
  chooseSpreadsheet().then(id => {
    if (id) props.integrationData.data.spreadsheet_id = id
    nextTick(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    })
  })
}

const spreadsheetOptions = computed(() =>
  (spreadsheetsData.value || []).map(spreadsheet => {
    const context = spreadsheet.form_titles?.length
      ? t('integrations.google_sheets.spreadsheet_option', { forms: spreadsheet.form_titles.join(', ') })
      : null
    return {
      value: spreadsheet.spreadsheet_id,
      name: [spreadsheet.spreadsheet_name, context].filter(Boolean).join(' - ')
        || t('integrations.google_sheets.spreadsheet_option_unknown'),
    }
  })
)

const selectedSpreadsheetUrl = computed(() => {
  const chosen = (spreadsheetsData.value || []).find(
    spreadsheet => spreadsheet.spreadsheet_id === spreadsheetId.value
  )

  return chosen ? googleSheetsUrl({
    spreadsheet_id: chosen.spreadsheet_id,
    url: `https://docs.google.com/spreadsheets/d/${chosen.spreadsheet_id}/edit`,
  }) : null
})
const selectedSpreadsheetName = computed(() => spreadsheetOptions.value.find(
  option => option.value === spreadsheetId.value
)?.name || t('integrations.google_sheets.spreadsheet_option_unknown'))

const selectedSpreadsheetId = computed(() => (mode.value === 'existing' && !writesItemRows.value ? spreadsheetId.value : null))
const {
  data: tabsData,
  isError: tabsFailed,
  isFetching: tabsFetching,
  refetch: refetchTabs,
} = tabs(formId, selectedSpreadsheetId, oauthId)
const tabsReady = computed(() => Array.isArray(tabsData.value?.sheets))

const tabOptions = computed(() => [
  { value: NEW_TAB, name: t('integrations.google_sheets.tab_new') },
  ...(tabsData.value?.sheets || []).map(sheet => ({
    value: String(sheet.id),
    name: sheet.name
  }))
])

const selectedTabMissing = computed(() =>
  tabsReady.value && !tabsFailed.value && tabChoice.value !== NEW_TAB
  && !tabOptions.value.some(option => option.value === tabChoice.value)
)

// New setups start from a destination the server will accept.
if (!isLocked.value && !props.integrationData.data?.mode) {
  props.integrationData.data.mode = 'new'
}

// One row per response is the default because it is what every existing sheet
// does and what most forms want. Item rows are a deliberate choice.
if (!isLocked.value && !props.integrationData.data?.row_mode) {
  props.integrationData.data.row_mode = ROW_MODE_SUBMISSION
}

/**
 * Choosing item rows decides the tab as well.
 *
 * A tab holding one row per item cannot also serve a form writing one row per
 * response: the second form's answers would land under item columns, and every
 * row in the file would need reading twice to tell which shape it is. So the
 * connection gets its own tab, and the control is replaced by the sentence
 * saying so rather than left there offering a choice that is not one.
 *
 * A single list is preselected. The owner still sees which one and can change
 * it - the point is not to make them choose between one option, it is to make
 * sure they know what the sheet is built around.
 */
watch([writesItemRows, repeaterOptions], ([items, options]) => {
  if (isLocked.value) return

  if (!items) {
    props.integrationData.data.repeater_field_id = null
    return
  }

  props.integrationData.data.sheet_id = null

  // The author can delete a list in another tab while this is open, and a
  // replacement list must not silently become this connection's driver.
  if (
    storedRepeaterId.value
    && !options.some(option => option.value === storedRepeaterId.value)
  ) {
    props.integrationData.data.repeater_field_id = null
    return
  }

  if (options.length === 1 && !storedRepeaterId.value) {
    props.integrationData.data.repeater_field_id = options[0].value
  }
}, { immediate: true })

/**
 * Spreadsheets belong to one Google account. Switching accounts mid-setup
 * leaves the previous choice pointing at a file the new account cannot open,
 * so the destination resets with it, but the new-vs-existing intent survives.
 */
watch(oauthId, () => {
  if (isLocked.value) return
  clearDestination()
})

// Going back to "a new spreadsheet" must not leave a spreadsheet id behind:
// the server ignores it in that mode, but it would reappear the moment the
// owner switched back, as a selection they never re-made.
watch(mode, (value) => {
  if (isLocked.value || value !== 'new') return
  cancelPicker()
  clearDestination()
}, { immediate: true })

// A tab id only means something inside one spreadsheet. Carrying it across a
// change of spreadsheet would point the form at a gid belonging to a different
// file — which resolves to nothing, or worse, to something.
watch(spreadsheetId, () => {
  if (isLocked.value) return
  props.integrationData.data.sheet_id = null
})

/**
 * A spreadsheet can drop out of the list — the form that created it is deleted,
 * or the account changes. Leaving a stale id selected would show an empty
 * control over a value that still saves. Clear the selection, never the owner's
 * explicit intent to join a file; the visible picker lets them choose again.
 *
 * Both only apply to a list we actually received. An empty list is otherwise
 * indistinguishable from "not answered yet" or "the request failed", and
 * throwing away a valid choice because a refetch errored would be worse than
 * the state being corrected.
 */
watch([spreadsheetOptions, spreadsheetsReady], ([options, ready]) => {
  if (isLocked.value || !ready) return

  if (!spreadsheetId.value) return

  if (!options.some(option => option.value === spreadsheetId.value)) {
    props.integrationData.data.spreadsheet_id = null
  }
}, { immediate: true })

function clearDestination() {
  props.integrationData.data.spreadsheet_id = null
  props.integrationData.data.sheet_id = null
}

const setupValidation = ref(null)
const validationNotice = ref(null)
watch([oauthId, mode, spreadsheetId, tabChoice, storedRepeaterId], () => { setupValidation.value = null })
function guardSave() {
  if (isLocked.value) return true
  let key
  if (pickerPhase.value) key = 'wait_for_picker'
  else if (!oauthId.value) key = 'choose_account'
  else if (writesItemRows.value && !storedRepeaterId.value) key = 'choose_item_list'
  else if (mode.value === 'existing' && !spreadsheetId.value) key = 'choose_file'
  else if (mode.value === 'existing' && (!spreadsheetsReady.value || spreadsheetsFailed.value)) key = 'verify_file'
  else if (mode.value === 'existing' && !writesItemRows.value && (!tabsReady.value || tabsFailed.value || selectedTabMissing.value)) key = 'verify_tab'
  setupValidation.value = key ? t(`integrations.google_sheets.${key}`) : null
  if (key) nextTick(() => validationNotice.value?.focus())
  return !key
}
defineExpose({ guardSave })

</script>
