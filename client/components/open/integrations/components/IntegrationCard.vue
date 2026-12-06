<template>
  <div
    class="relative flex flex-col gap-3 px-4 py-4 t-fast hover:bg-surface-sunken/60 sm:flex-row sm:items-center sm:gap-4 sm:px-5"
  >
    <!-- ── Identity ─────────────────────────────────────────────────── -->
    <div
      class="flex min-w-0 flex-1 items-start gap-3"
      :class="integration.integration_id !== 'google_sheets' ? 'pe-20 sm:pe-0' : ''"
    >
      <span
        class="mt-0.5 flex size-10 flex-shrink-0 items-center justify-center rounded-xl ring-1 t-fast"
        :class="iconTileClass"
        aria-hidden="true"
      >
        <Icon
          :name="integrationTypeInfo?.icon || 'i-heroicons-question-mark-circle'"
          class="size-5"
        />
      </span>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <!--
            The name is the way into settings. It replaces a separate gear
            button: four end controls per row (actions, switch, gear, menu)
            read as a toolbar bolted to every line, and the one people reach
            for is already the thing they are looking at.
          -->
          <component
            :is="canEditInPlace ? 'button' : 'h3'"
            :type="canEditInPlace ? 'button' : undefined"
            :data-testid="canEditInPlace ? 'integration-settings-trigger' : undefined"
            :title="canEditInPlace ? $t('integrations.card.edit') : undefined"
            class="truncate text-start font-semibold text-ink-900"
            :class="canEditInPlace
              ? 'rounded-sm underline-offset-4 t-fast hover:text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500'
              : ''"
            @click="canEditInPlace ? openSettings() : undefined"
          >
            {{ integrationTypeInfo?.name || integration.integration_id }}
          </component>
          <ProTag
            v-if="requiredFeature && !unavailableWithoutUpgrade"
            :feature="requiredFeature"
            :scenario="upgradeScenario"
            :allowed="hasRequiredFeature"
            :workspace="planWorkspace"
          />
          <UBadge
            v-if="isFieldLinkedEmail"
            variant="subtle"
            size="sm"
            color="primary"
            icon="i-heroicons-at-symbol-16-solid"
          >
            {{ $t('integrations.card.linked_to_field') }}
          </UBadge>
          <UTooltip
            v-if="sharedRecipients.length"
            :text="$t('integrations.card.duplicate_recipients_help', { recipients: sharedRecipients.join(', ') })"
          >
            <UBadge
              variant="subtle"
              size="sm"
              color="warning"
              icon="i-heroicons-exclamation-triangle"
            >
              {{ $t('integrations.card.duplicate_recipients') }}
            </UBadge>
          </UTooltip>
        </div>

        <p
          v-if="destinationLabel && integration.integration_id !== 'google_sheets'"
          class="mt-0.5 truncate text-sm text-ink-500"
          :title="destinationLabel"
        >
          {{ destinationLabel }}
        </p>
        <dl v-if="integration.integration_id === 'google_sheets'" class="mt-1 space-y-1 text-sm text-ink-500">
          <div v-if="integration.data?.spreadsheet_name" class="flex gap-x-1.5">
            <dt class="shrink-0">{{ $t('integrations.google_sheets.destination_file') }}</dt>
            <dd class="min-w-0 break-words" dir="auto">{{ integration.data.spreadsheet_name }}</dd>
          </div>
          <div v-if="integration.data?.sheet_name" class="flex gap-x-1.5">
            <dt class="shrink-0">{{ $t('integrations.google_sheets.destination_tab') }}</dt>
            <dd class="min-w-0 break-words" dir="auto">{{ integration.data.sheet_name }}</dd>
          </div>
        </dl>

        <!--
          The reason a run did nothing is written as a full sentence, because
          the events history needs it to be. Inlined into the one-line status
          it used to truncate mid-word on a phone — "…ic_not_matched" — so it
          wraps here instead, and only on the rows that have something wrong.
        -->
        <p
          v-if="attentionDetail"
          class="mt-1 line-clamp-3 text-xs leading-relaxed"
          :class="tone.detail"
        >
          {{ attentionDetail }}
        </p>
        <GoogleSheetsDeliveryProgress
          v-if="showDriveProgress"
          :integration="integration"
          :form="form"
        />
      </div>
    </div>

    <!-- ── Status ───────────────────────────────────────────────────── -->
    <!-- Its own column so a list of five reads down the status rather than
         hunting for a coloured sentence at the end of each name. -->
    <div class="flex shrink-0 flex-wrap items-center gap-2 ps-13 sm:w-52 sm:ps-0">
      <UTooltip :text="$t('integrations.card.events')">
        <button
          type="button"
          data-testid="integration-health-pill"
          class="inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset t-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :class="tone.pill"
          @click="showIntegrationEventsModal = true"
        >
          <UIcon
            :name="health.icon"
            class="size-3.5 flex-shrink-0"
          />
          <span class="truncate">{{ stateLabel }}</span>
        </button>
      </UTooltip>
      <span
        v-if="lastRunLabel"
        class="truncate text-xs text-ink-500"
      >{{ lastRunLabel }}</span>
    </div>

    <!-- ── Controls ─────────────────────────────────────────────────── -->
    <div
      class="flex flex-shrink-0 items-center gap-1 sm:static sm:gap-2"
      :class="integration.integration_id === 'google_sheets'
        ? 'flex-wrap ps-13 sm:ps-0'
        : 'absolute end-4 top-4'"
    >
      <Suspense v-if="integrationTypeInfo?.actions_file_name">
        <component
          :is="actionsComponent"
          v-if="actionsComponent"
          :integration="integration"
          :form="form"
        />
        <template #fallback>
          <USkeleton class="h-6 w-20" />
        </template>
      </Suspense>

      <!-- Every integration can be switched off here. Until now only the email
           and Morning settings forms rendered a status control at all, so a
           Slack or Webhook notification could be stopped only by deleting it.

           The switch carries its own `<span>` inside the tooltip because
           Reka's tooltip trigger merges `data-state="closed"` onto whatever
           child it is given. Applied straight to `USwitch` that overwrote the
           `checked` / `unchecked` state the track is painted from, so every
           toggle in this list rendered transparent and "on" looked exactly
           like "off". -->
      <UTooltip :text="isIntegrationActive ? $t('integrations.card.pause') : $t('integrations.card.resume')">
        <span class="inline-flex">
          <USwitch
            :model-value="isIntegrationActive"
            :loading="statusPending"
            :disabled="statusPending"
            :aria-label="isIntegrationActive ? $t('integrations.card.pause') : $t('integrations.card.resume')"
            color="primary"
            :ui="{
              base: 'relative before:absolute before:start-0 before:top-1/2 before:h-6 before:w-full before:-translate-y-1/2 before:content-[\'\']'
            }"
            @update:model-value="onToggleStatus"
          />
        </span>
      </UTooltip>

      <Loader
        v-if="loadingDelete"
        class="size-5"
      />
      <UDropdownMenu
        v-else
        arrow
        :items="dropdownItems"
        :content="{ side: 'bottom', align: 'end' }"
      >
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-heroicons-ellipsis-horizontal"
          :aria-label="$t('integrations.card.more_actions')"
        />
      </UDropdownMenu>
    </div>

    <IntegrationModal
      v-if="form && integration && integrationTypeInfo"
      :form="form"
      :integration="integrationTypeInfo"
      :integration-key="integration.integration_id"
      :form-integration-id="integration.id"
      :show="showIntegrationModal"
      @close="showIntegrationModal = false"
    />

    <IntegrationRecordModal
      v-if="form && integration && hasRecords"
      :form="form"
      :integration-id="integration.integration_id"
      :form-integration-id="integration.id"
      :unavailable="!integrationTypeInfo"
      :show="showIntegrationRecordModal"
      @close="showIntegrationRecordModal = false"
    />

    <IntegrationEventsModal
      v-if="form && integration"
      :form="form"
      :form-integration-id="integration.id"
      :show="showIntegrationEventsModal"
      @close="showIntegrationEventsModal = false"
    />
  </div>
</template>

<script setup>
import { computed } from "vue"
import { useComponentRegistry } from "~/composables/components/useComponentRegistry"
import IntegrationModal from "~/components/open/integrations/components/IntegrationModal.vue"
import IntegrationEventsModal from "./IntegrationEventsModal.vue"
import IntegrationRecordModal from "./IntegrationRecordModal.vue"
import GoogleSheetsDeliveryProgress from './GoogleSheetsDeliveryProgress.vue'
import { integrationRecordComponent } from "~/lib/integrations/records"
import { getIntegrationDestination } from "~/lib/integrations/destination"
import { isGoogleSheetsMigrationPending } from '~/lib/integrations/googleSheets.js'
import { sheetsAttachmentStatus } from '~/lib/integrations/sheetsAttachmentLinks.js'
import { readableServerMessage } from '~/lib/server-message.js'
import { snapshotFormDefinition, reconcileRelatedDefinition } from '~/lib/forms/definition-revision'
import ProTag from '~/components/app/ProTag.vue'
import { integrationHasPlanFeature, useIntegrationCatalog } from './useIntegrationCatalog'
import { integrationRequiredFeature, integrationRequiresUpgrade, integrationUpgradeScenario } from '~/lib/plan/integration-gates'
import {
  INTEGRATION_HEALTH,
  integrationRelativeTime,
  resolveIntegrationHealth,
} from "~/lib/integrations/health"

const props = defineProps({
  integration: {
    type: Object,
    required: true,
  },
  form: {
    type: Object,
    required: true,
  },
  // Recipients another running email notification also sends to.
  sharedRecipients: {
    type: Array,
    default: () => [],
  },
})

const alert = useAlert()
const { t, locale } = useI18n()
const {
  deleteIntegration,
  setIntegrationStatus,
} = useFormIntegrations()
const { availableIntegrations, workspace: planWorkspace } = useIntegrationCatalog(() => props.form)
const { getActionComponent } = useComponentRegistry()
const integrations = availableIntegrations
const integrationTypeInfo = computed(() =>
  integrations.value.get(props.integration.integration_id),
)
const requiredFeature = computed(() => integrationRequiredFeature(integrationTypeInfo.value))
const upgradeScenario = computed(() => integrationUpgradeScenario(integrationTypeInfo.value))
const { isAllowed: fallbackAllowed, requestUpgrade } = usePlanFeatureGate(requiredFeature, {
  scenario: upgradeScenario,
  workspace: planWorkspace,
})
const hasRequiredFeature = computed(() => integrationHasPlanFeature(
  requiredFeature.value, planWorkspace.value, fallbackAllowed.value,
))
const unavailableWithoutUpgrade = computed(() => integrationTypeInfo.value?.unavailable_without_upgrade === true)
const isPlanLocked = computed(() => !unavailableWithoutUpgrade.value
  && integrationRequiresUpgrade(integrationTypeInfo.value, hasRequiredFeature.value))
const isIntegrationActive = computed(() => props.integration.status === 'active')
const isEmailIntegration = computed(() => props.integration.integration_id === 'email')
const isFieldLinkedEmail = computed(
  () => isEmailIntegration.value
    && props.integration.data?.purpose === 'email_field_submission_copy',
)

const health = computed(
  () => resolveIntegrationHealth(props.integration, !!integrationTypeInfo.value),
)

/**
 * The status column, keyed off the tone the health rules already resolve.
 *
 * Every pill clears AA on its own fill (emerald-700 6.0:1, red-700 6.4:1,
 * amber-800 7.5:1, ink-600 6.6:1) and pairs the colour with an icon and a
 * word, so the state is never carried by hue alone.
 */
const TONES = {
  success: {
    pill: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 hover:bg-emerald-100',
    detail: 'text-emerald-700',
    tile: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  },
  error: {
    pill: 'bg-red-50 text-red-700 ring-red-600/20 hover:bg-red-100',
    detail: 'text-red-700',
    tile: 'bg-red-50 text-red-700 ring-red-600/15',
  },
  warning: {
    pill: 'bg-amber-50 text-amber-800 ring-amber-600/25 hover:bg-amber-100',
    detail: 'text-amber-800',
    tile: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  },
  neutral: {
    pill: 'bg-ink-100 text-ink-600 ring-ink-900/8 hover:bg-ink-200',
    detail: 'text-ink-500',
    tile: 'bg-surface-sunken text-ink-700 ring-ink-200/70',
  },
}
const tone = computed(() => TONES[health.value.tone] || TONES.neutral)

/**
 * A provider mark is identity, not state, so it keeps the quiet sunken tile
 * on every healthy row and only borrows the tone when something is wrong.
 * Spending brand colour on all of them made a list of five read as five
 * primary actions.
 */
const iconTileClass = computed(() => {
  if (health.value.state === INTEGRATION_HEALTH.PAUSED) return 'bg-ink-50 text-ink-400 ring-ink-200/60'
  if (health.value.needsAttention) return tone.value.tile
  return 'bg-surface-sunken text-ink-700 ring-ink-200/70'
})

const lastRunAt = computed(() => integrationRelativeTime(
  health.value.lastEvent?.createdAt,
  { locale: locale.value, justNow: t('integrations.health.just_now') },
))

/**
 * The status column is a word plus a time, not a sentence.
 *
 * The sentence it replaces had to carry the state, the timestamp and the
 * reason on one 12px line, so it truncated: on a 390px viewport a skipped
 * Slack notification read "…ic_not_matched", which is worse than saying
 * nothing. The word goes in the pill, the time sits beside it, and the reason
 * — which is authored as a full explanatory sentence for the events history —
 * wraps under the destination on the rows that actually have a problem.
 */
const STATE_LABELS = {
  [INTEGRATION_HEALTH.ACCEPTED]: 'integrations.health.state.accepted',
  [INTEGRATION_HEALTH.UNKNOWN]: 'integrations.health.state.unknown',
  [INTEGRATION_HEALTH.FAILING]: 'integrations.health.state.failing',
  [INTEGRATION_HEALTH.SKIPPING]: 'integrations.health.state.skipping',
  [INTEGRATION_HEALTH.UNAVAILABLE]: 'integrations.health.state.unavailable',
  [INTEGRATION_HEALTH.WAITING]: 'integrations.health.state.waiting',
  [INTEGRATION_HEALTH.PREPARING]: 'integrations.health.state.preparing',
  [INTEGRATION_HEALTH.PAUSED]: 'integrations.health.state.paused',
}

const stateLabel = computed(() => {
  const { state, lastEvent } = health.value
  if (state === INTEGRATION_HEALTH.WAITING && driveStatus.value === 'waiting') {
    return t('integrations.google_sheets.file_links_waiting_title')
  }
  // "Delivering" claims a run that has not happened yet. An integration saved
  // a minute ago is on, and that is all it can honestly say.
  if (state === INTEGRATION_HEALTH.DELIVERING) {
    return t(lastEvent
      ? 'integrations.health.state.delivering'
      : 'integrations.health.state.active')
  }
  return t(STATE_LABELS[state] ?? 'integrations.health.state.active')
})

// Only meaningful next to a state that refers to a run that happened.
const lastRunLabel = computed(() => (health.value.lastEvent?.createdAt ? lastRunAt.value : ''))
const driveStatus = computed(() => props.integration.integration_id === 'google_sheets'
  ? sheetsAttachmentStatus(props.integration) : null)
const showDriveProgress = computed(() => props.integration.status === 'active'
  && !isGoogleSheetsMigrationPending(props.integration.data)
  && props.integration.data?.setup_status !== 'failed'
  && (driveStatus.value === 'waiting'
    ? health.value.state === INTEGRATION_HEALTH.WAITING
    : ['disabled', 'unavailable'].includes(driveStatus.value)))

const attentionDetail = computed(() => {
  const { state, lastEvent } = health.value

  if (props.integration.integration_id === 'google_sheets') {
    if (state === INTEGRATION_HEALTH.PAUSED) return ''
    if (isGoogleSheetsMigrationPending(props.integration.data)) return t('integrations.google_sheets.removal_pending_help')
    if (Number(props.integration.sheets_delivery_summary?.uncertain) > 0) return t('integrations.google_sheets.deliveries_need_review')
    if (showDriveProgress.value) {
      const summary = props.integration.sheets_delivery_summary ?? {}
      const otherFailures = Number(summary.failed_safe ?? 0)
        + Math.max(0, Number(summary.blocked ?? 0) - Number(summary.drive_unavailable ?? 0))
      if (otherFailures === 0) return ''
    }
  }
  if (state === INTEGRATION_HEALTH.UNAVAILABLE) return t('integrations.health.unavailable')
  if (state === INTEGRATION_HEALTH.PREPARING) return t('integrations.google_sheets.pending_title')
  if (state === INTEGRATION_HEALTH.WAITING && lastEvent?.reason === 'sheets_setup_ready') {
    return t('integrations.events.reasons.sheets_setup_ready')
  }
  if (state === INTEGRATION_HEALTH.UNKNOWN) return t('integrations.events.reasons.sms_outcome_unknown')
  if (lastEvent?.reason === 'sms_partial') return t('integrations.health.sms_partial', { time: lastRunAt.value })
  if (state === INTEGRATION_HEALTH.FAILING) {
    if (props.integration.integration_id === 'google_sheets' && props.integration.data?.setup_status === 'failed') {
      return t('integrations.google_sheets.setup_failed_title')
    }
    return t('integrations.health.failing_detail')
  }
  if (state === INTEGRATION_HEALTH.SKIPPING) return reasonLabel(lastEvent?.reason)

  return ''
})

function reasonLabel(reason) {
  if (!reason) return t('integrations.health.no_reason')
  const key = `integrations.events.reasons.${reason}`
  const label = t(key)
  return label === key ? reason : label
}

const destination = computed(() => getIntegrationDestination(props.integration))
const destinationLabel = computed(() => {
  const { parts, countKey, count } = destination.value
  const labels = [...parts]
  if (countKey && count) labels.push(t(countKey, count, { count }))
  if (labels.length) return labels.join(', ')

  return isEmailIntegration.value ? t('integrations.card.recipients_none') : ''
})

const showIntegrationModal = ref(false)
const showIntegrationEventsModal = ref(false)
const showIntegrationRecordModal = ref(false)

// Resolved from the unfiltered registry, so it survives the feature flag that
// removes `integrationTypeInfo`.
const hasRecords = computed(
  () => integrationRecordComponent(props.integration.integration_id) !== null,
)
const loadingDelete = ref(false)

const actionsComponent = computed(() => {
  if(integrationTypeInfo.value?.actions_file_name || false) {
    return getActionComponent(integrationTypeInfo.value.actions_file_name)
  }

  return null
})

// An unresolved type has no settings component to open, and an external one is
// configured on the provider's own site.
const canEditInPlace = computed(
  () => !!integrationTypeInfo.value
    && integrationTypeInfo.value.is_external !== true
    && integrationTypeInfo.value.is_editable !== false,
)

/**
 * n8n, Make, Albato, Activepieces and Pabbly each shipped a near-identical
 * component whose only job was this link. The connected flow's own URL is the
 * useful destination; the registry URL is the generic marketing page and only
 * a fallback.
 */
const externalEditUrl = computed(() => {
  const providerUrl = props.integration.data?.provider_url

  return typeof providerUrl === 'string' && providerUrl.trim()
    ? `${providerUrl.trim()}?utm_source=formy-edit`
    : integrationTypeInfo.value?.url
})

const hasProviderUrl = computed(() => {
  const providerUrl = props.integration.data?.provider_url

  return typeof providerUrl === 'string' && !!providerUrl.trim()
})

const statusMutation = setIntegrationStatus()
const statusPending = computed(() => statusMutation.isPending.value)

const onToggleStatus = (value) => {
  if (statusPending.value) return
  if (value && (!integrationTypeInfo.value || unavailableWithoutUpgrade.value)) {
    alert.warning(t('plan_limits.unavailable.description'))
    return
  }
  if (value && isPlanLocked.value) {
    requestUpgrade()
    return
  }
  const status = value ? 'active' : 'inactive'

  statusMutation.mutateAsync({
    formId: props.form.id,
    integrationId: props.integration.id,
    status,
  }).then((response) => {
    alert.success(response?.message || t('integrations.card.status_saved'))
  }).catch((error) => {
    alert.error(readableServerMessage(error) || t('integrations.card.status_error'))
  })
}

const openSettings = () => {
  if (isPlanLocked.value) {
    requestUpgrade()
    return
  }
  showIntegrationModal.value = true
}

const dropdownItems = computed(() => {
  const items = []
  const isExternal = integrationTypeInfo.value?.is_external === true

  // Settings is reachable from the row's own name; it is repeated here because
  // a menu that opens without the one action people came for reads as broken.
  if (canEditInPlace.value && !isPlanLocked.value) {
    items.push({
      label: t('integrations.card.edit'),
      icon: 'i-heroicons-cog-6-tooth',
      onClick: () => { showIntegrationModal.value = true },
    })
  }

  // Deleting stays available even for an unresolved type, and is the exit the
  // API allows in this state: `FormIntegrationsRequest` validates
  // `integration_id` against the registry, so updating a row whose type was
  // dropped is rejected, while `destroy()` does no registry lookup.
  // An external type is configured on the provider's site, so this link is the
  // only way in. A type configured here earns one too once its row records the
  // flow that created it: that flow, not the settings modal, is where the
  // owner needs to go to change what happens with the data after it leaves.
  if (externalEditUrl.value && (isExternal || hasProviderUrl.value)) {
    items.push({
      label: t('integrations.card.edit_in', { name: integrationTypeInfo.value.name }),
      icon: 'i-heroicons-arrow-top-right-on-square',
      to: externalEditUrl.value,
      target: '_blank',
    })
  }
  if (canEditInPlace.value && isPlanLocked.value) {
    items.push({
      label: t('forms.submissions.actions.view'),
      icon: 'i-heroicons-eye',
      onClick: () => { showIntegrationModal.value = true },
    })
  }
  if (hasRecords.value) {
    // Records remain reachable without opening paid settings, including when
    // the deployment switch has removed the integration from the catalog.
    items.push({
      label: t('integrations.card.records'),
      icon: 'i-heroicons-document-magnifying-glass',
      onClick: () => {
        showIntegrationRecordModal.value = true
      }
    })
  }

  items.push({
    label: t('integrations.card.events'),
    icon: 'i-heroicons-clock',
    onClick: () => {
      showIntegrationEventsModal.value = true
    }
  })

  items.push({
    label: t('integrations.card.delete'),
    icon: 'i-heroicons-trash',
    onClick: () => {
      deleteFormIntegration(props.integration.id)
    },
    color: 'error',
  })

  return items
})

const deleteIntegrationMutation = deleteIntegration()

const deleteFormIntegration = (integrationid) => {
  const isExternal = integrationTypeInfo.value?.is_external === true
  const isGoogle = ['google_sheets', 'google_drive'].includes(props.integration.integration_id)
  let msg = isGoogle
    ? t('integrations.card.delete_google_confirm', {
      destination: destinationLabel.value || integrationTypeInfo.value?.name || 'Google',
    })
    : t('integrations.card.delete_confirm')
  if (isExternal) {
    msg += ' ' + t('integrations.card.delete_confirm_affects', { name: integrationTypeInfo.value.name })
  }

  const submitted = snapshotFormDefinition(props.form, ['pdf_settings'])
  alert.confirm(msg, () => {
    loadingDelete.value = true
    deleteIntegrationMutation.mutateAsync({
      formId: submitted.id,
      integrationId: integrationid,
      expectedRevision: submitted.definition_revision,
    }).then((response) => {
      if (response.form) {
        reconcileRelatedDefinition(props.form, submitted, response.form)
      }
      alert.success(t('integrations.card.delete_success'))
      loadingDelete.value = false
    }).catch((error) => {
      alert.error(readableServerMessage(error) || t('integrations.card.delete_error'))
      loadingDelete.value = false
    })
  })
}
</script>
