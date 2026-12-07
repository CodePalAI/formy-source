<template>
  <div
    :dir="isRtl ? 'rtl' : 'ltr'"
    class="flex min-h-screen flex-col bg-ink-50/40"
  >
    <div class="flex-1 px-4 pb-10 pt-6 sm:px-8 lg:px-10">
      <!--
        One column, not two.

        The wizard used to run beside a sticky cost rail that spent the whole
        of steps one and two saying "not chosen — —". Narrowing the page to a
        single readable column and moving the running numbers into the action
        bar removed a permanent 20rem of chrome and a whole level of nesting
        with it: the steps now sit on the page rather than inside a panel that
        contains cards that contain cards.
      -->
      <div class="mx-auto w-full max-w-4xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <header class="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0">
            <h1 class="flex flex-wrap items-center gap-2 text-2xl font-semibold leading-tight tracking-tight text-ink-900">
              {{ $t('bulk_send.title') }}
              <ProTag feature="bulk_send" :allowed="bulkSendAllowed" />
            </h1>
            <p class="mt-1 max-w-prose text-sm text-ink-500">
              {{ $t('bulk_send.subtitle') }}
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <!--
              Quiet, but present at every width. The automatic tour is
              suppressed below 640px on purpose — an unrequested overlay on a
              phone is an interruption — which means this button is the *only*
              way a phone-only owner ever sees the tour. Hiding it too left
              them with no route to it at all, on the smallest screen, where
              the wizard is hardest to read. The tour itself fits: every step
              was measured inside a 390px viewport.

              Both buttons are ghosts because the header is not where this
              screen's decisions are made. The one that carries a label is
              still plainly the louder of the two, which is the ordering these
              two want anyway.
            -->
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-heroicons-question-mark-circle"
              :aria-label="$t('bulk_send.tour.replay')"
              :title="$t('bulk_send.tour.replay')"
              data-tour-replay="bulk-send"
              @click="replayTour"
            />

            <UButton
              color="neutral"
              variant="ghost"
              icon="i-heroicons-book-open"
              :label="$t('bulk_send.open_contacts')"
              :to="{ name: 'contacts' }"
            />
          </div>
        </header>

        <!--
          Said once, at the top, before any work is done.

          Bulk send is a paid feature, and the wall used to be a toast at the
          end of the wizard reading "we could not work out the cost" — after a
          form had been chosen and a whole recipient list pasted in. This names
          the plan up front and leaves the wizard usable, so the list can still
          be prepared while the decision is made.
        -->
        <div
          v-if="!bulkSendAllowed"
          data-testid="bulk-send-plan-notice"
          class="mb-6 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="flex min-w-0 items-start gap-2.5">
            <UIcon
              name="i-heroicons-sparkles"
              class="mt-0.5 size-5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <p class="min-w-0 text-sm leading-relaxed text-amber-900">
              {{ bulkSendGateNotice }}
            </p>
          </div>

          <UButton
            color="primary"
            size="sm"
            class="shrink-0 self-start sm:self-auto"
            :label="$t('bulk_send.plan_gate.action')"
            @click="requestBulkSendUpgrade"
          />
        </div>

        <!--
          The wizard and its action bar share a container so the bar stops
          sticking at the end of the send, rather than hovering over the
          history of past batches underneath it.
        -->
        <div>
          <BulkSendStepper
            :steps="steps"
            :current="step"
            :max-reached="maxReached"
            :aria-label="$t('bulk_send.stepper_aria')"
            class="mb-6 border-b border-ink-100 pb-5"
            @select="step = $event"
          />

          <div
            v-show="step === 0"
            class="space-y-6"
          >
            <section>
              <h2 class="text-lg font-semibold text-ink-900">
                {{ $t('bulk_send.mode.title') }}
              </h2>

              <!--
                On the first step alone. It decides which forms are eligible,
                so it belongs directly above the picker it filters — and
                switching it clears the form and sends the wizard back to the
                start, which is a trap while the control is still on screen
                two steps later.
              -->
              <BulkSendModeSwitch
                v-model="mode"
                class="mt-3"
              />
            </section>

            <hr class="border-ink-100">

            <BulkSendFormStep
              :model-value="formId"
              :forms="forms"
              :loading="formsLoading"
              :mode="mode"
              :adding-step="addingStep"
              :last-sent-form-id="lastSentFormId"
              :plan-locked="!bulkSendAllowed"
              @update:model-value="onFormSelected"
              @preview="openPreview"
              @add-recipient-step="addRecipientStep"
            />
          </div>

          <BulkSendRecipientsStep
            v-show="step === 1"
            :group-ids="groupIds"
            :contacts="selectedContacts"
            :import-text="importText"
            :import-count="importedRecipients.length"
            :form-fields="selectedForm?.fields ?? []"
            :import-mapping="importedTable"
            :import-rows="importRead.rows"
            :import-sheet="importRead.sheet"
            :import-grouping="importGrouping"
            :groups="groups"
            :groups-loading="groupsLoading"
            :book-contacts="bookContacts"
            :contacts-loading="contactsLoading"
            :contacts-total="contactsTotal"
            :contacts-per-page="contactsPerPage"
            :contacts-page="contactsPage"
            :contacts-last-page="contactsLastPage"
            :contacts-search="contactsSearch"
            @update:group-ids="groupIds = $event"
            @update:contacts="selectedContacts = $event"
            @update:import-text="importText = $event"
            @update:group-column="groupColumn = $event"
            @update:contacts-page="contactsPage = $event"
            @update:contacts-search="onContactsSearch"
            @save-group="saveGroupOpen = true"
            @clear="clearSelection"
          />

          <div
            v-show="step === 2"
            class="space-y-6"
          >
            <!--
              The ceiling and the blockers, at the top of the last screen
              before the irreversible part. Whatever stands in the way is read
              before the list rather than after it.
            -->
            <BulkSendSummary
              :form="selectedForm"
              :estimate="estimate"
              :mode="mode"
              :estimating="estimating"
              :blocked-reason="blockedReason"
              :adding-step="addingStep"
              @preview="openPreview"
              @add-recipient-step="addRecipientStep"
            />

            <BulkSendReviewStep
              ref="reviewStep"
              :name="name"
              :estimate="estimate"
              :mode="mode"
              :value-columns="importedTable?.mapped ?? []"
              :loading="estimating && !estimate"
              :source-text="importText"
              :form-slug="selectedForm?.slug ?? null"
              @update:name="name = $event"
            />
          </div>

          <BulkSendActionBar
            class="mt-6"
            :step="step"
            :is-last-step="step === steps.length - 1"
            :mode="mode"
            :form-title="selectedFormTitle"
            :estimate="estimate"
            :estimating="estimating"
            :can-advance="canAdvance"
            :can-send="canSend"
            :sending="sending"
            :plan-locked="!bulkSendAllowed"
            :upgrade-plan="quotaUpgradePlan"
            :hint="blockedReason"
            :hint-action="noneSendable ? $t('bulk_send.row_check.first_problem') : ''"
            @back="step -= 1"
            @next="goNext"
            @send="confirmSend"
            @upgrade="requestSendUpgrade"
            @hint-action="reviewStep?.focusFirstError()"
          />
        </div>

        <!--
          Only while the composer is still at rest. The most common reason to
          open this page is to find out what happened to the last batch, so it
          stays on the landing step — and disappears once a send is actually
          being built, where it is somebody else's batch competing with the
          one in hand.
        -->
        <div
          v-show="step === 0"
          class="mt-10"
        >
          <BulkSendHistory
            :batches="bulkSends"
            :loading="bulkSendsLoading"
            :retrying-id="retryingId"
            :busy="sending"
            :plan-locked="!bulkSendAllowed"
            :reminding="reminding"
            @open="openBatch"
            @retry="retry"
            @remind="remindBatch"
          />
        </div>
      </div>
    </div>

    <BulkSendFormPreviewModal
      v-model="previewOpen"
      :form="previewForm"
      @choose="onPreviewChoose"
    />

    <BulkSendSaveGroupModal
      v-model="saveGroupOpen"
      :contacts="selectedContacts"
      :saving="savingGroup"
      @save="saveGroup"
    />

    <BulkSendBatchModal
      v-model="batchOpen"
      :bulk-send="openedBatch"
      :recipients="openedRecipients"
      :loading="batchLoading"
      :retrying="retryingId === openedBatchId"
      :plan-locked="!bulkSendAllowed"
      @retry="retry"
    />

    <UModal
      v-model:open="confirmOpen"
      :title="mode === 'fill' ? $t('bulk_send.confirm_fill_title') : $t('bulk_send.confirm_title')"
    >
      <template #body>
        <div class="space-y-3">
          <p class="text-sm text-ink-600">
            {{ confirmedIntent?.grouped
              ? $t(
                'bulk_send.confirm_body_grouped',
                { count: confirmedIntent.count, signers: confirmedIntent.signers, cost: confirmedIntent.cost },
                confirmedIntent.count,
              )
              : $t(
                confirmedIntent?.payload.mode === 'fill' ? 'bulk_send.confirm_fill_body' : 'bulk_send.confirm_body',
                { count: confirmedIntent?.count ?? 0, cost: confirmedIntent?.cost ?? 0 },
                confirmedIntent?.count ?? 0,
              ) }}
          </p>

          <!--
            Said here as well as in the row check: this is the yes that sends
            the rest, and the documents left behind should not come as news
            in the history.
          -->
          <p
            v-if="confirmedIntent?.rejected"
            class="flex items-start gap-2 text-sm text-amber-800"
            data-testid="bulk-confirm-rejected"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{{ $t('bulk_send.confirm_rejected', { count: confirmedIntent.rejected }, confirmedIntent.rejected) }}</span>
          </p>

          <!--
            The last screen before the irreversible part names what is going
            out and to how many, rather than asking for a yes against a
            sentence about arithmetic alone.
          -->
          <dl class="divide-y divide-ink-100 rounded-xl border border-ink-200 bg-ink-50/50 text-sm">
            <div class="flex items-center justify-between gap-3 px-3 py-2">
              <dt class="text-ink-500">
                {{ $t('bulk_send.summary.form') }}
              </dt>
              <dd class="min-w-0 truncate font-medium text-ink-900">
                {{ confirmedIntent?.title || $t('bulk_send.step_form.untitled') }}
              </dd>
            </div>
            <div class="flex items-center justify-between gap-3 px-3 py-2">
              <dt class="text-ink-500">
                {{ confirmedIntent?.grouped ? $t('bulk_send.documents_stat') : $t('bulk_send.recipients') }}
              </dt>
              <dd class="font-medium tabular-nums text-ink-900">
                {{ confirmedIntent?.count ?? 0 }}
              </dd>
            </div>
            <!--
              Omitted for a fill batch: it reserves no quota at all, so a
              number here would name a commitment that is not being made.
            -->
            <div
              v-if="confirmedIntent?.payload.mode !== 'fill'"
              class="flex items-center justify-between gap-3 px-3 py-2"
            >
              <dt class="text-ink-500">
                {{ $t('bulk_send.cost') }}
              </dt>
              <dd class="font-medium tabular-nums text-ink-900">
                {{ confirmedIntent?.cost ?? 0 }}
              </dd>
            </div>
          </dl>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            :label="$t('bulk_send.cancel')"
            @click="confirmOpen = false"
          />
          <UButton
            color="primary"
            :loading="sending"
            :label="$t('bulk_send.confirm_send')"
            data-testid="bulk-confirm"
            @click="doSend"
          />
        </div>
      </template>
    </UModal>

    <TourOffer
      beside-sidebar
      :show="tourOffered"
      i18n-prefix="bulk_send.tour.offer"
      test-id="bulk-send-tour-offer"
      @start="acceptTourOffer"
      @dismiss="dismissTourOffer"
    />
  </div>
</template>

<script setup>
/**
 * Sending one document to a whole list.
 *
 * Three questions, in the order they are actually answered: which document,
 * who gets it, and is that really the list. The last one exists because a
 * bulk send is the only irreversible action in the product — once four
 * hundred people have a signature request in their inbox, there is no recall.
 *
 * The cost is the other irreversible part, and it is never behind a button.
 * A batch that exhausts the quota half-way leaves some recipients legally
 * committed to a document the rest can never receive, so the estimate follows
 * the selection continuously and the send is refused when it does not fit.
 */
import { ref, computed, watch } from 'vue'
import { refDebounced } from '@vueuse/core'
import { useContacts, useContactGroups, useBulkSends, useBulkSend, useBulkSendForms } from '~/composables/query/useContacts'
import { readImport, resolveRecipients } from '~/lib/bulk-send/recipients'
import { handlePlanLimitError, openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { usePlanFeatureGate } from '~/composables/usePlanFeatureGate'
import BulkSendStepper from '~/components/bulk-send/BulkSendStepper.vue'
import BulkSendFormStep from '~/components/bulk-send/BulkSendFormStep.vue'
import BulkSendFormPreviewModal from '~/components/bulk-send/BulkSendFormPreviewModal.vue'
import BulkSendRecipientsStep from '~/components/bulk-send/BulkSendRecipientsStep.vue'
import BulkSendReviewStep from '~/components/bulk-send/BulkSendReviewStep.vue'
import BulkSendSummary from '~/components/bulk-send/BulkSendSummary.vue'
import BulkSendHistory from '~/components/bulk-send/BulkSendHistory.vue'
import BulkSendBatchModal from '~/components/bulk-send/BulkSendBatchModal.vue'
import BulkSendSaveGroupModal from '~/components/bulk-send/BulkSendSaveGroupModal.vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import ProTag from '~/components/app/ProTag.vue'
import TourOffer from '~/components/onboarding/TourOffer.vue'
import { useTourOffer } from '~/composables/useTourOffer.js'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const { isRtl } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const breadcrumbs = computed(() => [dashboardCrumb(), { label: t('bulk_send.title') }])
const alert = useAlert()

const { current } = useCurrentWorkspace()
const workspaceId = computed(() => current.value?.id ?? null)
const billingEnabled = useFeatureFlagRef('billing.enabled', false)
const { minimumTierForLimit } = usePlanMatrix()

const step = ref(0)
const maxReached = ref(0)

// Which of the two jobs this batch is. Defaults to fill: it is the more common
// one and it needs no setup, so the path that asks least of the owner is also
// the one they land on.
const mode = ref('fill')

const formId = ref(null)
const groupIds = ref([])
const selectedContacts = ref([])
const importText = ref('')
// The heading of the column that groups imported rows into documents with
// several signers each, or null for one document per row.
const groupColumn = ref(null)
const name = ref('')

const estimate = ref(null)

/**
 * Whether this workspace's plan includes bulk send.
 *
 * Read once here rather than discovered from a failed request: the estimate
 * runs automatically on a debounce, so a workspace without the feature used to
 * meet the limit as an unexplained error toast partway through the wizard.
 */
const {
  isAllowed: bulkSendAllowed,
  // A trial shows the workspace as Basic, so "available from Lite" would
  // read as a contradiction. Bulk send waits for a payment; say that.
  trialWithheld: onPlanTrial,
  minimumPlanLabel: bulkSendMinimumPlanLabel,
  requestUpgrade: requestBulkSendUpgrade,
} = usePlanFeatureGate('bulk_send')
const bulkSendGateNotice = computed(() => (onPlanTrial?.value
  ? t('bulk_send.plan_gate.trial_notice')
  : t('bulk_send.plan_gate.notice', { plan: bulkSendMinimumPlanLabel.value })))
const confirmOpen = ref(false)
const confirmedIntent = ref(null)
const saveGroupOpen = ref(false)
const batchOpen = ref(false)
const previewOpen = ref(false)
const previewForm = ref(null)
const openedBatchId = ref(null)
const retryingId = ref(null)

const contactsSearch = ref('')
const debouncedContactsSearch = refDebounced(contactsSearch, 300)
const contactsPage = ref(1)

// Label only. Each step opens with its own title and subtitle immediately
// under this rail, so a hint here was the same sentence a third time.
const steps = computed(() => [
  { key: 'form', label: t('bulk_send.steps.form') },
  { key: 'recipients', label: t('bulk_send.steps.recipients') },
  { key: 'review', label: t('bulk_send.steps.review') },
])

const { forms, query: formsQuery } = useBulkSendForms(workspaceId)
const { groups, query: groupsQuery, create: createGroup } = useContactGroups(workspaceId)

const {
  contacts: bookContacts,
  total: contactsTotal,
  lastPage: contactsLastPage,
  perPage: contactsPerPage,
  query: contactsQuery,
} = useContacts(workspaceId, { search: debouncedContactsSearch, page: contactsPage })

const {
  bulkSends,
  query: bulkSendsQuery,
  estimate: estimateFactory,
  create,
  send,
  ensureRecipientStep,
  remind,
} = useBulkSends(workspaceId)

const { bulkSend: openedBatchDetail, recipients: openedRecipients, query: batchQuery } =
  useBulkSend(workspaceId, openedBatchId)

/**
 * The form the last batch went out on.
 *
 * A workspace sends the same two or three documents over and over, and the
 * one sent last week is overwhelmingly the one being sent now. Without this
 * the picker treats a first-time choice and a weekly routine identically, and
 * the routine pays for it every time — most expensively where several forms
 * share a title and only the history knows which was meant.
 */
const lastSentFormId = computed(
  () => bulkSends.value.find((batch) => batch.form?.id)?.form?.id ?? null,
)

const formsLoading = computed(() => formsQuery.isLoading.value)
const groupsLoading = computed(() => groupsQuery.isLoading.value)
const contactsLoading = computed(() => contactsQuery.isFetching.value)
const bulkSendsLoading = computed(() => bulkSendsQuery.isLoading.value)
const batchLoading = computed(() => batchQuery.isLoading.value)

const selectedForm = computed(() => forms.value.find((form) => form.id === formId.value) ?? null)

// The action bar restates the choice made two steps back, so an untitled form
// still has to read as something rather than as an empty slot.
const selectedFormTitle = computed(() => {
  if (!selectedForm.value) return ''
  return selectedForm.value.title || t('bulk_send.step_form.untitled')
})

/**
 * A workspace switch starts the send over.
 *
 * Every id held here — the form, the groups, the contacts — belongs to the
 * workspace it was picked in. Carried across, they address a batch the new
 * workspace cannot see: the estimate fails, or worse, resolves to a shorter
 * list and sends it. Nothing survives the switch except the page itself.
 */
watch(workspaceId, () => {
  step.value = 0
  maxReached.value = 0
  formId.value = null
  name.value = ''
  estimate.value = null
  clearSelection()

  contactsSearch.value = ''
  contactsPage.value = 1

  confirmOpen.value = false
  confirmedIntent.value = null
  saveGroupOpen.value = false
  batchOpen.value = false
  previewOpen.value = false
  previewForm.value = null
  openedBatchId.value = null
})

/**
 * Switching the job clears the form choice.
 *
 * The two modes accept different forms — one needs a signing round, the other
 * needs a public page — so a form picked for one is frequently not eligible
 * for the other. Carrying the selection across would leave the wizard on a
 * form the next step refuses, with no visible reason why.
 */
watch(mode, () => {
  formId.value = null
  estimate.value = null
  step.value = 0
  maxReached.value = 0
})

// The imported block is re-read on every keystroke for the counts on screen;
// the authoritative resolution still happens on the server, which is the only
// place that can see this list next to the groups and the book.
//
// A signing batch can group rows into documents with several signers each, as
// long as its form has a step a signer from the list can fill. The slots come
// from the server, which numbers them the way the send fills them.
const signerSlots = computed(() => selectedForm.value?.signer_slots ?? [])

const importRead = computed(() => readImport(
  importText.value,
  selectedForm.value?.fields ?? [],
  { groupColumn: mode.value === 'sign' && signerSlots.value.length ? groupColumn.value : null },
))

const importGrouping = computed(() => {
  const slots = signerSlots.value.length
  const reason = mode.value !== 'sign' ? 'fill' : (slots === 0 ? 'no_slots' : null)

  return {
    available: reason === null,
    reason,
    column: reason === null ? importRead.value.groupColumn : null,
    slots,
    formSlug: selectedForm.value?.slug ?? null,
  }
})

// A grouping belongs to the sheet it was chosen for. Once its column is gone
// (the text cleared or replaced, another form or job chosen) it is forgotten,
// so a sheet pasted later is never grouped without the sender asking.
watch(() => importRead.value.groupColumn, (column) => {
  if (column === null) groupColumn.value = null
})

const grouped = computed(() => !!importGrouping.value.column)

// What the page made of the text as a table, when a column fills a field: the
// columns the review step names before the send.
const importedTable = computed(() => {
  const sheet = importRead.value.sheet

  if (!sheet || !sheet.mapped.length) return null

  return { recipients: sheet.rows, mapped: sheet.mapped, ignored: sheet.ignored, ragged: sheet.ragged }
})

const importedRecipients = computed(
  () => resolveRecipients(importRead.value.rows, { grouped: grouped.value }).recipients,
)

// Every imported row counts as something chosen, even one that cannot be
// sent: the row check on the next step is where it is explained, and a list
// that is all mistakes should land there rather than stall here.
const hasRecipientSource = computed(
  () => groupIds.value.length > 0 || selectedContacts.value.length > 0 || importRead.value.rows.length > 0,
)

const estimatePayload = computed(() => {
  if (!formId.value || !hasRecipientSource.value) return null

  return {
    form_id: formId.value,
    expected_form_revision: selectedForm.value?.definition_revision,
    mode: mode.value,
    contact_group_ids: groupIds.value,
    contact_ids: selectedContacts.value.map((contact) => contact.id),
    // Every row, the broken ones included, each with its number in the sheet:
    // the server's row check says what happens to each and points at the row.
    recipients: importRead.value.rows.map(({ row, email, name: recipientName, phone, prefill, group }) => ({
      email,
      name: recipientName,
      phone,
      row,
      ...(group !== undefined ? { group } : {}),
      // Each person's own copy of the form opens with their own values on it.
      // Omitted rather than sent empty so a list without a value column is the
      // same request it was before columns existed.
      ...(prefill ? { prefill } : {}),
    })),
    ...(grouped.value ? { grouping: { enabled: true, column_label: importGrouping.value.column } } : {}),
  }
})

const estimateMutation = estimateFactory()
const createMutation = create()
const sendMutation = send()
const createGroupMutation = createGroup()
const recipientStepMutation = ensureRecipientStep()
const remindMutation = remind()

const estimating = computed(() => estimateMutation.isPending.value)
const savingGroup = computed(() => createGroupMutation.isPending.value)
const addingStep = computed(() => recipientStepMutation.isPending.value)
const reminding = computed(() => remindMutation.isPending.value)
const sending = computed(() => createMutation.isPending.value || sendMutation.isPending.value)

// A zero-cost batch is sendable even at zero remaining quota, because an
// approval chain consumes none. A fill batch is sendable at zero remaining
// too: it reserves nothing, and its quota is spent one answer at a time by
// whoever actually replies.
const canSend = computed(
  () =>
    bulkSendAllowed.value
    && !!estimate.value
    && estimate.value.fits
    && estimate.value.recipients > 0
    // The server's own verdict. It knows the rules for both modes — a sign
    // batch needs somewhere to route, a fill batch needs a form the link
    // actually opens — and duplicating them here is how the two drift apart.
    && estimate.value.can_send !== false
    && !sending.value,
)

const quotaUpgradePlan = computed(() => {
  const cost = estimate.value
  const limit = current.value?.signed_submissions_limit
  if (!billingEnabled.value || !bulkSendAllowed.value || cost?.fits !== false
    || cost.can_send === false || !(cost.recipients > 0)
    || limit === null || !Number.isFinite(limit) || !Number.isFinite(cost.remaining)) return null

  return minimumTierForLimit('signed_submissions_limit', limit - cost.remaining + cost.total, {
    currentTier: current.value?.plan_tier,
    interval: current.value?.plan_billing_interval || 'monthly',
  })
})

const requestSendUpgrade = () => {
  confirmOpen.value = false
  if (!bulkSendAllowed.value) return requestBulkSendUpgrade()
  if (quotaUpgradePlan.value) {
    openPlanLimitUpgrade({
      type: 'plan_limit',
      code: 'signed_submissions',
      target_plan: quotaUpgradePlan.value,
    })
  }
}

/**
 * Is this form usable for the job currently selected?
 *
 * A sign batch delivers a finished document, so somebody has to be asked to
 * sign it. A fill batch delivers a link to the public form, so what matters
 * instead is that the link opens on something answerable.
 */
const formIsUsable = (form) => {
  if (!form) return false

  return mode.value === 'fill'
    ? form.visibility === 'public' && !form.is_closed
    : !!form.has_signing_flow
}

/**
 * Advancing needs a form that can actually be sent.
 *
 * The guard used to be `!!formId`, which let a whole recipient list be built
 * on a form that routes nowhere — the refusal only surfaced on the review
 * step, after the work. The picker no longer offers those forms, and this is
 * the second lock on the same door.
 */
const canAdvance = computed(() =>
  step.value === 0 ? formIsUsable(selectedForm.value) : hasRecipientSource.value,
)

const blockedReason = computed(() => {
  // Checked before the form and recipient guards: without the feature none of
  // the later advice applies, and a disabled button with no reason attached is
  // the worst of the three states.
  if (!bulkSendAllowed.value) {
    return onPlanTrial?.value
      ? t('bulk_send.plan_gate.trial_blocked')
      : t('bulk_send.plan_gate.blocked', { plan: bulkSendMinimumPlanLabel.value })
  }
  if (!formId.value) return t('bulk_send.blocked.no_form')
  if (!hasRecipientSource.value) return t('bulk_send.blocked.no_recipients')
  if (estimating.value || !estimate.value) return ''

  // Named by the server, so a rule added there shows up here without this
  // screen having to learn it.
  const blocker = (estimate.value.blockers ?? [])[0]

  if (blocker) return t(`bulk_send.blocker.${blocker}.title`)
  if (estimate.value.recipients === 0) {
    // Rows that the row check refused are explained there, row by row; "no
    // valid address" would be wrong for a sheet whose addresses are fine but
    // whose apartments have more owners than the form has signers.
    return (estimate.value.preflight?.summary?.error ?? 0) > 0
      ? t('bulk_send.blocked.none_sendable')
      : t('bulk_send.blocked.no_valid')
  }
  if (!estimate.value.fits) return t('bulk_send.blocked_hint')

  return ''
})

// The one refusal the review step can explain row by row: every document the
// check found has a problem. The bar then offers the way to the first one.
const reviewStep = ref(null)
const noneSendable = computed(() =>
  step.value === steps.value.length - 1
  && !!bulkSendAllowed.value
  && !estimating.value
  && !!estimate.value
  && !(estimate.value.blockers ?? []).length
  && estimate.value.recipients === 0
  && (estimate.value.preflight?.summary?.error ?? 0) > 0,
)

/**
 * The estimate follows the selection.
 *
 * Debounced rather than immediate because the list is built by typing and
 * clicking, and a request per keystroke would both hammer the endpoint and
 * flicker the one number on screen that has to be trusted. The estimate is
 * cleared the moment the selection changes, so a stale cost is never visible
 * even for the length of the debounce.
 */
const debouncedPayload = refDebounced(estimatePayload, 400)

/**
 * Ask the server what this selection costs and whether it can go out.
 *
 * Extracted from the watcher so the one-click "add a recipient step" fix can
 * re-ask immediately, rather than waiting for the selection to change.
 */
const runEstimate = () => {
  const payload = estimatePayload.value

  if (!payload) return

  // Nothing to learn from a request the plan gate will refuse, and its only
  // visible effect would be an error the notice at the top of the page has
  // already explained.
  if (!bulkSendAllowed.value) return

  estimateMutation.mutate(payload, {
    onSuccess: (data) => {
      // A response that arrived after the selection moved on describes a
      // list nobody is looking at any more.
      if (!bulkSendAllowed.value || JSON.stringify(estimatePayload.value) !== JSON.stringify(payload)) return

      estimate.value = data
    },
    // Bulk send is a paid feature, so the very first estimate on a free
    // workspace fails — and "we could not work out the cost" is a dead end
    // dressed as a glitch. The server says exactly which plan is needed, so
    // hand that to the upgrade prompt the rest of the app already uses and
    // keep the generic toast for failures that really are failures.
    onError: (error) => handlePlanLimitError(error, () => alert.error(t('bulk_send.estimate_failed'))),
  })
}

watch(estimatePayload, () => {
  estimate.value = null
})

watch([debouncedPayload, bulkSendAllowed], () => {
  if (!bulkSendAllowed.value) estimate.value = null
  runEstimate()
}, { immediate: true })

const onFormSelected = (value) => {
  formId.value = value

  const chosen = forms.value.find((form) => form.id === value)

  // Choosing is the answer to step one, so advancing is the obvious next
  // move — but only forward from the form step, never yanking a user who
  // navigated back to change their mind, and never past a form the selected
  // job cannot actually use.
  if (step.value === 0 && formIsUsable(chosen)) goNext()
}

const openPreview = (form) => {
  previewForm.value = form
  previewOpen.value = true
}

// Choosing from inside the preview is the same act as clicking the card, and
// lands in the same place: a form inspected and approved should not then have
// to be found again in the grid behind the modal.
const onPreviewChoose = (form) => {
  if (form?.id) onFormSelected(form.id)
}

const onContactsSearch = (value) => {
  contactsSearch.value = value
  // A search that keeps the previous page number lands on page 3 of a
  // two-page result and looks empty.
  contactsPage.value = 1
}

const goNext = () => {
  if (!canAdvance.value) return

  step.value = Math.min(step.value + 1, steps.value.length - 1)
  maxReached.value = Math.max(maxReached.value, step.value)
}

const clearSelection = () => {
  groupIds.value = []
  selectedContacts.value = []
  importText.value = ''
  groupColumn.value = null
}

const saveGroup = (groupName) => {
  createGroupMutation.mutate(
    { name: groupName, contact_ids: selectedContacts.value.map((contact) => contact.id) },
    {
      onSuccess: (data) => {
        saveGroupOpen.value = false

        // Swapped in for the individual picks rather than added alongside
        // them: the same people twice is the duplicate the server would then
        // have to strip, and the count would visibly wobble while it did.
        const created = data?.group ?? data
        if (created?.id) {
          groupIds.value = [...groupIds.value, created.id]
          selectedContacts.value = []
        }

        alert.success(t('bulk_send.save_group.saved'))
      },
      onError: (error) => {
        const data = error?.response?._data ?? error?.data ?? {}

        alert.error(data.message || t('bulk_send.save_group.failed'))
      },
    },
  )
}

const openBatch = (batch) => {
  openedBatchId.value = batch.id
  batchOpen.value = true
}

// The clicked row is what the modal opens on; the detail query replaces it as
// soon as it lands, and is invalidated on every send so it never lags behind
// the list it was opened from.
const openedBatch = computed(
  () => openedBatchDetail.value ?? bulkSends.value.find((batch) => batch.id === openedBatchId.value) ?? null,
)

watch(batchOpen, (open) => {
  if (!open) openedBatchId.value = null
})

const confirmSend = () => {
  if (!bulkSendAllowed.value || quotaUpgradePlan.value) {
    requestSendUpgrade()
    return
  }
  if (canSend.value && Number.isSafeInteger(selectedForm.value?.definition_revision)
    && selectedForm.value.definition_revision > 0) {
    confirmedIntent.value = {
      workspaceId: workspaceId.value,
      title: selectedForm.value.title,
      count: estimate.value?.recipients ?? 0,
      cost: estimate.value?.total ?? 0,
      grouped: !!estimate.value?.preflight?.grouping?.enabled,
      signers: estimate.value?.preflight?.summary?.signers ?? 0,
      rejected: estimate.value?.preflight?.summary?.error ?? 0,
      payload: JSON.parse(JSON.stringify({ ...estimatePayload.value, name: name.value || null, send_now: true })),
    }
    confirmOpen.value = true
  } else {
    alert.error(t('bulk_send.estimate_failed'))
  }
}

const doSend = () => {
  if (!bulkSendAllowed.value || quotaUpgradePlan.value) {
    requestSendUpgrade()
    return
  }
  const intent = confirmedIntent.value
  if (!canSend.value || !intent || intent.workspaceId !== workspaceId.value) {
    alert.error(blockedReason.value || t('bulk_send.estimate_failed'))
    return
  }
  createMutation.mutate(
    intent.payload,
    {
      onSuccess: (data) => {
        if (confirmedIntent.value !== intent || intent.workspaceId !== workspaceId.value) return
        confirmOpen.value = false
        confirmedIntent.value = null
        estimate.value = null
        clearSelection()
        name.value = ''
        step.value = 0
        maxReached.value = 0

        alert.success(t('bulk_send.sent'))
        // Straight into the batch that was just created: the send is
        // asynchronous from the owner's point of view, and "what happened to
        // it" is the very next question.
        const created = data?.bulk_send ?? data
        if (created?.id) openBatch(created)
      },
      onError: (error) => {
        if (confirmedIntent.value !== intent || intent.workspaceId !== workspaceId.value) return
        confirmOpen.value = false
        confirmedIntent.value = null

        const data = error?.response?._data ?? error?.data ?? {}

        // A plan-limit rejection is not a generic failure: it means nothing
        // was sent, which is the reassuring half of the message — and it has
        // a way forward, which a toast cannot offer.
        handlePlanLimitError(error, () => alert.error(data.message || t('bulk_send.send_failed')))
      },
    },
  )
}

// Retry chases only the failed recipients; the server resets those rows to
// pending and the dispatcher never touches anyone already delivered to.
const retry = (batch) => {
  if (!bulkSendAllowed.value) {
    requestBulkSendUpgrade()
    return
  }
  retryingId.value = batch.id

  sendMutation.mutate(
    { id: batch.id },
    {
      onSuccess: () => {
        retryingId.value = null
        alert.success(t('bulk_send.retried'))
      },
      onError: (error) => {
        retryingId.value = null

        const data = error?.response?._data ?? error?.data ?? {}

        handlePlanLimitError(error, () => alert.error(data.message || t('bulk_send.send_failed')))
      },
    },
  )
}

/**
 * The one-click answer to "why do I need a signing round to send this?".
 *
 * They do not need a *round*; they need the document addressed to somebody,
 * and a batch already knows who each copy is for. This adds exactly that one
 * step and never touches a chain the owner built themselves.
 */
const addRecipientStep = (form = selectedForm.value) => {
  if (!bulkSendAllowed.value) {
    requestBulkSendUpgrade()
    return
  }
  const targetFormId = form?.id || formId.value
  if (!targetFormId) return

  recipientStepMutation.mutate(
    { form_id: targetFormId, expected_revision: form?.definition_revision },
    {
      onSuccess: () => {
        alert.success(t('bulk_send.recipient_step_added'))

        // The picker's readiness flags came from the forms payload, which is
        // now stale for this form — it routes somewhere as of a moment ago.
        formsQuery.refetch()
        runEstimate()
      },
      onError: (error) => {
        const data = error?.response?._data ?? error?.data ?? {}

        handlePlanLimitError(error, () => alert.error(data.message || t('bulk_send.recipient_step_failed')))
      },
    },
  )
}

/**
 * Chase the people in a fill batch who have not answered.
 *
 * A count of zero is reported as a warning rather than a success: everyone
 * outstanding was already reminded inside the minimum interval, and telling
 * the owner "sent" would have them press it again.
 */
const remindBatch = (batch) => {
  if (!bulkSendAllowed.value) {
    requestBulkSendUpgrade()
    return
  }
  remindMutation.mutate(
    { id: batch.id },
    {
      onSuccess: (data) => {
        const sent = data?.sent ?? 0

        if (sent > 0) alert.success(t('bulk_send.reminded', { count: sent }, sent))
        else alert.warning(t('bulk_send.remind_none'))
      },
      onError: (error) => {
        const data = error?.response?._data ?? error?.data ?? {}

        handlePlanLimitError(error, () => alert.error(data.message || t('bulk_send.remind_failed')))
      },
    },
  )
}

useOpnSeoMeta({
  title: t('bulk_send.title'),
  robots: 'noindex, nofollow',
})

// --- Guided tour ---
//
// The wizard hides two of its three panels behind the first one, so a tour that
// only pointed at things would be a tour of the form picker. Each step declares
// the panel it lives on and the shared engine calls `goToPane` before it
// highlights anything, forwards and backwards alike.
//
// It moves the wizard and nothing else. In particular it does NOT advance
// `maxReached`: that gate is about whether the user has a form and a recipient
// list yet, not about which screens they have been shown, and unlocking
// "review" for an empty batch would hand them a confident summary of nothing —
// exactly what the stepper refuses to do. It is restored on the way out
// alongside the panel, so the tour leaves the wizard as it found it.
const goToPane = (pane) => {
  step.value = pane
}

const { data: currentUser } = useAuth().user()
const completeTourMutation = useAuth().completeTour('bulk-send')
const { startTour: startBulkSendTour } = useBulkSendTour(goToPane)
const tourAttempted = ref(false)
const { offered: tourOffered, offer: offerTour, accept: acceptTourOffer, dismiss: dismissTourOffer } = useTourOffer({
  start: () => startBulkSendTour({
    waitForAnchors: true,
    prepare: prepareTour,
    onFinish: () => {
      restorePane()
      completeTourMutation.mutate()
    },
  }),
  complete: () => completeTourMutation.mutate(),
})

// Where the user was standing when the tour took the wheel. A replay is
// reachable from any panel, and finishing one three panels away from the half-
// filled batch someone was in the middle of is a tour that cost them their work.
let paneBeforeTour = 0
let maxReachedBeforeTour = 0

const prepareTour = () => {
  paneBeforeTour = step.value
  maxReachedBeforeTour = maxReached.value
  // The anchor check only measures an element's box, so a control behind an
  // open modal still looks perfectly visible to it.
  confirmOpen.value = false
  saveGroupOpen.value = false
  batchOpen.value = false
  previewOpen.value = false
}

const restorePane = () => {
  step.value = paneBeforeTour
  maxReached.value = maxReachedBeforeTour
}

if (import.meta.client) {
  // Declared up front because the watcher is `immediate`: its first run is
  // synchronous, inside the `watch()` call itself, so a `const` assigned from
  // the return value would still be in its temporal dead zone. A returning user
  // with both the cached user and the form list already resolved hits exactly
  // that path.
  let stopTourWatcher = () => {}
  stopTourWatcher = watch(
    [() => currentUser.value, () => formsLoading.value],
    () => {
      if (tourAttempted.value) return
      if (!currentUser.value || currentUser.value.bulk_send_tour_completed_at) return
      // Wait for the real form picker so the tour never highlights a skeleton
      // that is about to be replaced.
      if (formsLoading.value) return

      tourAttempted.value = true
      stopTourWatcher()
      offerTour()
    },
    { immediate: true }
  )

  // If the immediate run already made the offer it could only stop the no-op
  // placeholder, so the real handle is released here instead.
  if (tourAttempted.value) stopTourWatcher()
}

// Replays are always honoured: the viewport and cooldown guards exist to stop
// an *unrequested* tour from ambushing someone, and this one was asked for.
const replayTour = () =>
  startBulkSendTour({ waitForAnchors: true, prepare: prepareTour, onFinish: restorePane })
</script>
