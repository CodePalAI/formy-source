<template>
  <SettingsModal
    v-if="workspace"
    ref="shell"
    v-model="isOpen"
    v-model:active-tab="localActiveTab"
    :guard="leaveGuard"
    @close="closeModal"
  >
    <!-- Settings Pages - Auto-register themselves -->
    <SettingsModalPage
      id="information"
      label="מידע"
      icon="i-heroicons-information-circle"
    >
      <LazyWorkspacesSettingsInformation />
    </SettingsModalPage>

    <SettingsModalPage
      id="members"
      label="חברים"
      icon="i-heroicons-user-group"
    >
      <LazyWorkspacesSettingsMembers />
    </SettingsModalPage>

    <!-- Every member sees the brand their forms wear; admins edit it. -->
    <SettingsModalPage
      id="brand"
      :label="t('brand.workspace.tab')"
      icon="i-heroicons-swatch"
    >
      <LazyWorkspacesSettingsBrand :key="workspace.id" />
    </SettingsModalPage>

    <!-- Every member of a workspace an organisation's contract covers: the
         pool they all draw on. The breakdown inside is for admins. -->
    <SettingsModalPage
      v-if="workspace && workspace.enterprise"
      id="enterprise-usage"
      :label="t('enterprise.usage.tab_label')"
      icon="i-heroicons-chart-pie"
    >
      <LazyWorkspacesSettingsEnterpriseUsage :key="workspace.id" />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin"
      id="domains"
      label="דומיינים"
      icon="i-heroicons-globe-alt"
    >
      <LazyWorkspacesSettingsDomains :key="workspace.id" />
    </SettingsModalPage>
    
    <SettingsModalPage
      v-if="workspace && workspace.is_admin"
      id="emails"
      label="מיילים"
      icon="i-heroicons-envelope"
    >
      <LazyWorkspacesSettingsEmails />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin"
      id="external-file-links"
      :label="t('workspaces.settings.external_file_links.tab_label')"
      icon="i-heroicons-shield-check"
    >
      <LazyWorkspacesSettingsExternalFileLinks />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin && oidcSettingsEnabled"
      id="sso"
      label="SSO"
      icon="i-heroicons-shield-check"
    >
      <LazyWorkspacesSettingsSso />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin && showMorningTab"
      id="morning"
      label="מורנינג"
      icon="i-heroicons-receipt-percent"
    >
      <LazyWorkspacesSettingsMorning />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin && showCashCowTab"
      id="cashcow"
      label="קאשקאו"
      icon="i-heroicons-building-storefront"
    >
      <LazyWorkspacesSettingsCashCow />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin && showPaymentsTab"
      id="payments"
      label="תשלומים"
      icon="i-heroicons-credit-card"
    >
      <LazyWorkspacesSettingsPayments />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin && showActivityLog"
      id="activity-log"
      :label="t('workspaces.settings.activity_log.tab_label')"
      icon="i-heroicons-clipboard-document-list"
    >
      <LazyWorkspacesSettingsActivityLog />
    </SettingsModalPage>

    <SettingsModalPage
      v-if="workspace && workspace.is_admin"
      id="custom-code"
      label="קוד מותאם אישית"
      icon="i-heroicons-code-bracket"
    >
      <LazyWorkspacesSettingsCustomCode />
    </SettingsModalPage>
  </SettingsModal>
</template>

<script setup>
import { computed } from 'vue'
import { useEventListener } from '@vueuse/core'
import { useI18n } from 'vue-i18n'
import SettingsModal from '~/components/pages/settings/SettingsModal.vue'
import SettingsModalPage from '~/components/pages/settings/SettingsModalPage.vue'
import LazyWorkspacesSettingsSso from './sso/index.vue'
import LazyWorkspacesSettingsCustomCode from './CustomCode.vue'
import LazyWorkspacesSettingsMorning from './Morning.vue'
import LazyWorkspacesSettingsCashCow from './CashCow.vue'
import LazyWorkspacesSettingsPayments from './Payments.vue'
import LazyWorkspacesSettingsActivityLog from './ActivityLog.vue'
import LazyWorkspacesSettingsEnterpriseUsage from './EnterpriseUsage.vue'

const { t } = useI18n()
const emit = defineEmits(['update:activeTab'])

const props = defineProps({
  activeTab: {
    type: String,
    default: null
  }
})

const { current: workspace } = useCurrentWorkspace()
const oidcSettingsEnabled = useFeatureFlagRef('oidc.settings_enabled', false)
// Kill-switch driven for setting Morning *up*, but not for taking it down.
// Flipping the switch off, or the plan feature lapsing, must not hide the only
// screen that can disconnect a stored Morning connection — the server keeps listing
// and revoking ungated for exactly that reason, and this tab is the only route
// to it. `has_morning_connections` is admin-only and goes false again once
// every connection is revoked, so the tab disappears on its own.
const morningEnabled = useFeatureFlagRef('integrations.morning', false)
// `morning_available` is the server's own answer to all of the gates at once,
// including an account override. Without it a customer granted Morning while
// the kill switch is off would have no tab to connect from — the deployment
// flag alone says no, and `has_morning_connections` cannot become true until
// they have connected.
// A plan-only denial also confirms deployment/pilot eligibility for a locked
// preview, even when the cached global flag still says no.
const showMorningTab = computed(
  () => morningEnabled.value
    || workspace.value?.morning_available === true
    || workspace.value?.morning_plan_required === true
    || workspace.value?.has_morning_connections === true
)

// Shown while the CashCow integration is on, and — like Morning's — whenever a
// store is still linked, so a workspace can always disconnect it.
const cashcowEnabled = useFeatureFlagRef('integrations.cashcow', false)
const showCashCowTab = computed(
  () => cashcowEnabled.value || workspace.value?.has_cashcow_stores === true
)

// Payments in forms: `payments_state` is the server's answer to every gate at
// once (kill switch, launch or staff/pilot access, plan). On a plan without
// payments the tab still shows, to explain the upgrade. Like Morning's, it
// also stays while a connection is stored, so it can always be disconnected.
const showPaymentsTab = computed(
  () => ['available', 'plan_required'].includes(workspace.value?.payments_state)
    || workspace.value?.has_payment_connections === true
)

// Entitlement only — no deployment switch. `features` already folds in the
// per-account flag that is currently the sole grant, so this tab and the API
// gate behind it read the same answer and cannot disagree. Absent rather than
// disabled: a workspace with no entitlement never had an activity log, so
// advertising one it cannot open would be noise on every other customer's
// settings screen.
const { can } = useWorkspaceAbilities()
const showActivityLog = computed(() => can('activity_log'))

// Modal state is now derived from the presence of an active tab
const isOpen = computed({
  get: () => !!props.activeTab,
  set: (value) => {
    // When the modal is closed (e.g., via v-model), we signal this by nullifying the active tab.
    if (!value) {
      emit('update:activeTab', null)
    }
  }
})

// Two-way binding for the active tab with the parent
const localActiveTab = computed({
  get: () => props.activeTab,
  set: (value) => emit('update:activeTab', value)
})

// The @close event from SettingsModal triggers this
const closeModal = () => {
  emit('update:activeTab', null)
}

// A page holding work that is not saved yet (the brand's draft) can ask to be
// let go of first: it registers a guard while it has something to lose, and
// leaving that page, or closing the settings from it, asks the guard. With no
// guard registered the settings behave exactly as they always have.
const shell = ref(null)
const leaveGuards = shallowReactive(new Map())
provide('workspaceSettingsLeaveGuard', (pageId, guard) => {
  if (typeof guard === 'function') leaveGuards.set(pageId, guard)
  else leaveGuards.delete(pageId)
})
const leaveGuard = computed(() => {
  if (leaveGuards.size === 0) return null
  return (fromId, toId) => {
    const guard = leaveGuards.get(fromId)
    return guard ? guard(toId) : true
  }
})

// While a guard holds the settings, the dialog's own dismiss is off (see
// SettingsModal's `guard`), so Escape is routed through the same guard as the
// X button. Only while the settings are the dialog in front, and never out of
// a field that is being typed in.
const typingIn = element => ['INPUT', 'TEXTAREA', 'SELECT'].includes(element?.tagName)
  || ['true', 'plaintext-only'].includes(element?.contentEditable)
useEventListener(globalThis.window, 'keydown', (event) => {
  if (event.key !== 'Escape' || !isOpen.value || !leaveGuard.value) return
  if (typingIn(globalThis.document?.activeElement)) return
  if (shell.value?.isInFront && !shell.value.isInFront()) return
  event.preventDefault()
  shell.value?.requestClose?.()
})
</script> 