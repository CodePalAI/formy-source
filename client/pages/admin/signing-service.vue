<template>
  <div
    class="space-y-4"
    data-testid="admin-signing-service"
  >
    <UAlert
      v-if="accessDenied"
      color="warning"
      variant="subtle"
      icon="i-heroicons-lock-closed"
      :title="impersonationDenied ? t('admin.signing_service.access.impersonation_title') : t('admin.signing_service.access.denied_title')"
      :description="impersonationDenied ? t('admin.signing_service.access.impersonation_body') : t('admin.signing_service.access.denied_body')"
    />
    <template v-else>
      <SigningStatusHeader
        :status="status"
        :loading="isLoading"
        :refreshing="isRefreshing"
        :refreshed-at="refreshedAt"
        :now="nowTick"
        @refresh="refresh"
      >
        <template #error>
          <UAlert
            color="error"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="t('admin.signing_service.load_failed_title')"
            :description="t('admin.signing_service.load_failed_body')"
            data-testid="signing-load-failed"
          >
            <template #actions>
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                icon="i-heroicons-arrow-path"
                :loading="isRefreshing"
                @click="refresh"
              >
                {{ t('admin.signing_service.retry_load') }}
              </UButton>
            </template>
          </UAlert>
        </template>
      </SigningStatusHeader>

      <template v-if="status">
        <UAlert
          v-if="isEmergency"
          color="warning"
          variant="subtle"
          icon="i-heroicons-bell-alert"
          :title="t('admin.signing_service.emergency.title')"
          :description="t('admin.signing_service.emergency.body')"
          data-testid="signing-service-emergency-banner"
        />

        <SigningAttentionQueue
          :items="queueItems"
          @jump="scrollToSection"
        />

        <div class="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] xl:gap-6">
          <SigningSectionMap
            :sections="sections"
            :active="activeSection"
            @select="scrollToSection"
          />

          <div class="min-w-0 space-y-6">
            <SigningServiceControl
              :status="status"
              :incident="incident"
              :is-emergency="isEmergency"
              :pending="actionPending"
              :pause="pauseService"
              :now="nowTick"
              @jump="scrollToSection"
            />

            <SigningHealth
              :status="status"
              :is-emergency="isEmergency"
            />

            <template v-if="!isEmergency">
              <SigningRequests
                :requests="requests"
                :loading="requestsLoading"
                :pending="actionPending"
                :load="loadRequests"
                :load-detail="loadRequestDetail"
                :retry="retryRequest"
                :now="nowTick"
              />

              <SigningChanges
                :changes="changes"
                :pending="actionPending"
                :create="createChange"
                :approve="approveChange"
                :execute="executeChange"
                :cancel="cancelChange"
                :now="nowTick"
              />

              <SigningHolds
                :holds="holds"
                :environment="status.environment"
                :pending="actionPending"
                :place="placeHold"
                :now="nowTick"
              />
            </template>

            <SigningNotices
              :notices="notices"
              :current-notice="status.notice"
              :show-history="!isEmergency"
              :can-clear="!isEmergency"
              :pending="actionPending"
              :post="postNotice"
              :clear="clearNotice"
              :now="nowTick"
            />

            <SigningIncidentNotice
              :incident="incident"
              :pending="actionPending"
              :prepare="prepareIncident"
              :mark-sent="markIncidentSent"
              :now="nowTick"
            />

            <SigningAudit
              v-if="!isEmergency"
              :audit="audit"
              :now="nowTick"
            />

            <SigningSecurityKeys
              :keys="securityKeys"
              :can-delete="!isEmergency"
              :pending="actionPending"
              :register="registerKey"
              :remove="deleteKey"
              :now="nowTick"
            />
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { evidenceApi } from '~/api/evidence.js'
import { useAdminStepUp } from '~/composables/useAdminStepUp.js'
import { ALL_REQUEST_STATUSES, attentionItems, failingChecks, hasSecurityKey, isEmergencyViewer, requestFilterParams, serviceVerdict, stepUpPayloadFor, verdictTone } from '~/lib/signing/admin-signing-service.js'
import SigningAttentionQueue from '~/components/backoffice/signing/SigningAttentionQueue.vue'
import SigningAudit from '~/components/backoffice/signing/SigningAudit.vue'
import SigningChanges from '~/components/backoffice/signing/SigningChanges.vue'
import SigningHealth from '~/components/backoffice/signing/SigningHealth.vue'
import SigningHolds from '~/components/backoffice/signing/SigningHolds.vue'
import SigningIncidentNotice from '~/components/backoffice/signing/SigningIncidentNotice.vue'
import SigningNotices from '~/components/backoffice/signing/SigningNotices.vue'
import SigningRequests from '~/components/backoffice/signing/SigningRequests.vue'
import SigningSectionMap from '~/components/backoffice/signing/SigningSectionMap.vue'
import SigningSecurityKeys from '~/components/backoffice/signing/SigningSecurityKeys.vue'
import SigningServiceControl from '~/components/backoffice/signing/SigningServiceControl.vue'
import SigningStatusHeader from '~/components/backoffice/signing/SigningStatusHeader.vue'

definePageMeta({ middleware: 'auth', layout: 'dashboard' })
const { t, enumLabel, absolute } = useSigningServiceFormat()
const alert = useAlert()
const { withStepUp, registerSecurityKey } = useAdminStepUp()

const status = ref(null)
const requests = ref(null)
const changes = ref([])
const holds = ref([])
const notices = ref([])
// Preparing a draft writes a new record and an audit entry, so the page only
// holds a draft the operator asked for in this visit.
const incident = ref(null)
const audit = ref(null)
const securityKeys = ref([])
const isLoading = ref(true)
const isRefreshing = ref(false)
const refreshedAt = ref(null)
const requestsLoading = ref(false)
const actionPending = ref(false)
const accessDenied = ref(false)
const impersonationDenied = ref(false)
const nowTick = ref(Date.now())
const activeSection = ref('control')
let requestQuery = { filters: { status: ALL_REQUEST_STATUSES, workspace_id: '' }, page: 1 }
let countdownTimer = null
let sectionObserver = null

const isEmergency = computed(() => isEmergencyViewer(status.value))
const queueItems = computed(() => attentionItems({
  status: status.value,
  changes: changes.value,
  securityKeys: securityKeys.value,
  isEmergency: isEmergency.value,
  now: new Date(nowTick.value),
}))

const sections = computed(() => {
  const verdictFlag = { error: 'error', warning: 'warning' }[verdictTone(serviceVerdict(status.value))] || null
  const pendingChanges = changes.value.some(change => ['proposed', 'approved'].includes(change.status))
  const all = [
    { id: 'control', label: t('admin.signing_service.control.title'), icon: 'i-heroicons-power', flag: verdictFlag },
    { id: 'health', label: t('admin.signing_service.health.title'), icon: 'i-heroicons-clipboard-document-check', flag: failingChecks(status.value).length ? 'warning' : null },
    { id: 'requests', label: t('admin.signing_service.requests.title'), icon: 'i-heroicons-queue-list', flag: Number(status.value?.attention_required || 0) > 0 ? 'warning' : null, adminOnly: true },
    { id: 'changes', label: t('admin.signing_service.changes.title'), icon: 'i-heroicons-arrows-right-left', flag: pendingChanges ? 'warning' : null, adminOnly: true },
    { id: 'holds', label: t('admin.signing_service.holds.title'), icon: 'i-heroicons-lock-closed', adminOnly: true },
    { id: 'notices', label: t('admin.signing_service.notices.title'), icon: 'i-heroicons-megaphone', flag: status.value?.plane?.state === 'paused' && !status.value?.notice ? 'warning' : null },
    { id: 'incident', label: t('admin.signing_service.incident.title'), icon: 'i-heroicons-document-text' },
    { id: 'audit', label: t('admin.signing_service.audit.title'), icon: 'i-heroicons-book-open', adminOnly: true },
    { id: 'keys', label: t('admin.signing_service.security_keys.title'), icon: 'i-heroicons-key', flag: hasSecurityKey(status.value, securityKeys.value) ? null : 'error' },
  ]
  return isEmergency.value ? all.filter(section => !section.adminOnly) : all
})

function handleError(error) {
  const statusCode = error?.response?.status || error?.status
  const data = error?.response?.data || error?.data || {}
  const code = data.code || error?.code
  if (statusCode === 403 && code === 'impersonation_not_allowed') {
    accessDenied.value = true
    impersonationDenied.value = true
    return
  }
  const validationCode = data.errors?.change?.[0]
  const key = error?.i18nKey || (validationCode ? `admin.signing_service.step_up.errors.${validationCode}` : (code ? `admin.signing_service.step_up.errors.${code}` : null))
  const translated = key ? t(key, { not_before: absolute(error?.notBefore || data.not_before) }) : ''
  let message = translated && translated !== key ? translated : (data.message || error?.message || t('admin.signing_service.errors.generic'))
  const checks = error?.checks || data.checks
  if (checks?.length) {
    message = `${message} ${checks.map(check => enumLabel('readiness', check.key || check)).join(', ')}`
  }
  if (code === 'no_security_key' || error?.i18nKey === 'admin.signing_service.step_up.errors.no_key') {
    scrollToSection('keys')
  }
  alert.error(message)
}

function isForbidden(error) {
  return (error?.response?.status || error?.status) === 403
}

function confirmed(key, color = 'primary') {
  const message = t(`admin.signing_service.confirm.${key}`)
  if (!alert?.confirm) return Promise.resolve(!import.meta.client || window.confirm(message))
  return new Promise((resolve) => {
    alert.confirm(message, () => resolve(true), () => resolve(false), 10000, { color })
  })
}

/**
 * Runs one operator action. Resolves to whether it succeeded, so the form that
 * started it knows whether to clear what the operator typed.
 */
function guarded(action, successKey) {
  actionPending.value = true
  return action()
    .then(() => {
      if (successKey) alert.success(t(`admin.signing_service.success.${successKey}`))
      return loadAll()
    })
    .then(() => true)
    .catch((error) => {
      handleError(error)
      return false
    })
    .finally(() => { actionPending.value = false })
}

function perform({ confirm, color, run, success }) {
  return (confirm ? confirmed(confirm, color) : Promise.resolve(true))
    .then(ok => (ok ? guarded(run, success) : false))
}

function loadStatus() {
  return evidenceApi.admin.status()
    .then((data) => {
      status.value = data
      refreshedAt.value = Date.now()
    })
    .catch((error) => {
      if (isForbidden(error)) {
        accessDenied.value = true
        if ((error?.response?.data || error?.data || {}).code === 'impersonation_not_allowed') impersonationDenied.value = true
        return
      }
      handleError(error)
    })
}

function loadRequests(filters = requestQuery.filters, page = 1) {
  requestQuery = { filters, page }
  const params = requestFilterParams(filters)
  if (page > 1) params.page = page
  requestsLoading.value = true
  return evidenceApi.admin.requests(params)
    .then((data) => { requests.value = data })
    .catch(handleError)
    .finally(() => { requestsLoading.value = false })
}

function loadRequestDetail(id) {
  return evidenceApi.admin.request(id)
}

function loadAll() {
  return loadStatus().then(() => {
    if (accessDenied.value || !status.value) return null
    const loads = [evidenceApi.admin.securityKeys().then((data) => { securityKeys.value = data || [] })]
    if (!isEmergency.value) {
      loads.push(
        loadRequests(requestQuery.filters, requestQuery.page),
        evidenceApi.admin.changes().then((data) => { changes.value = data || [] }),
        evidenceApi.admin.holds().then((data) => { holds.value = data || [] }),
        evidenceApi.admin.notices().then((data) => { notices.value = data || [] }),
        evidenceApi.admin.audit().then((data) => { audit.value = data }),
      )
    }
    return Promise.allSettled(loads).then((results) => {
      const failure = results.find(result => result.status === 'rejected')
      if (failure) handleError(failure.reason)
    })
  })
}

function refresh() {
  isRefreshing.value = true
  return loadAll().finally(() => { isRefreshing.value = false })
}

function pauseService(form) {
  return perform({ confirm: 'pause', color: 'warning', success: 'paused', run: () => withStepUp('pause', { ...form }, body => evidenceApi.admin.pause(body)) })
}
function retryRequest(row) {
  return perform({ confirm: 'retry', success: 'retried', run: () => withStepUp('retry', stepUpPayloadFor('retry', row), body => evidenceApi.admin.retryRequest(row.id, body)) })
}
function placeHold(form) {
  return perform({ confirm: 'hold', success: 'hold_placed', run: () => withStepUp('hold.place', { ...form }, body => evidenceApi.admin.placeHold(body)) })
}
function createChange(payload) {
  return perform({ success: 'change_proposed', run: () => evidenceApi.admin.createChange(payload) })
}
function approveChange(row) {
  return perform({ confirm: 'change', success: 'change_approved', run: () => withStepUp('change.approve', stepUpPayloadFor('change.approve', row), body => evidenceApi.admin.approveChange(row.id, body)) })
}
function executeChange(row) {
  return perform({ confirm: 'change', color: 'warning', success: 'change_executed', run: () => withStepUp('change.execute', stepUpPayloadFor('change.execute', row), body => evidenceApi.admin.executeChange(row.id, body)) })
}
function cancelChange(row) {
  return perform({ confirm: 'change_cancel', success: 'change_cancelled', run: () => evidenceApi.admin.cancelChange(row.id) })
}
function postNotice(payload) {
  return perform({ confirm: 'notice', success: 'notice_posted', run: () => withStepUp('notice.post', payload, body => evidenceApi.admin.postNotice(body)) })
}
function clearNotice(row) {
  return perform({ confirm: 'notice', success: 'notice_cleared', run: () => withStepUp('notice.clear', stepUpPayloadFor('notice.clear', row), body => evidenceApi.admin.clearNotice(row.id, body)) })
}
function prepareIncident() {
  return confirmed('incident_prepare').then((ok) => {
    if (!ok) return false
    actionPending.value = true
    return evidenceApi.admin.incidentNotice()
      .then((data) => {
        incident.value = data
        alert.success(t('admin.signing_service.success.incident_prepared'))
        if (!isEmergency.value) evidenceApi.admin.audit().then((log) => { audit.value = log }).catch(() => {})
        return true
      })
      .catch((error) => {
        handleError(error)
        return false
      })
      .finally(() => { actionPending.value = false })
  })
}
function markIncidentSent(payload) {
  return perform({
    confirm: 'incident',
    success: 'incident_marked',
    run: () => withStepUp('incident.mark_sent', payload, body => evidenceApi.admin.markIncidentSent(body)).then((data) => {
      if (data) incident.value = data
      return data
    }),
  })
}
function registerKey(form) {
  return perform({ success: 'key_registered', run: () => registerSecurityKey({ ...form }) })
}
function deleteKey(row) {
  return perform({ confirm: 'security_key', color: 'error', success: 'key_removed', run: () => withStepUp('security_key.delete', stepUpPayloadFor('security_key.delete', row), body => evidenceApi.admin.deleteSecurityKey(row.id, body)) })
}

function scrollToSection(id) {
  if (!import.meta.client) return
  activeSection.value = id
  nextTick(() => {
    const section = document.getElementById(`signing-section-${id}`)
    section?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    document.getElementById(`signing-section-heading-${id}`)?.focus?.({ preventScroll: true })
  })
}

function observeSections() {
  if (!import.meta.client || typeof IntersectionObserver === 'undefined') return
  sectionObserver?.disconnect()
  sectionObserver = new IntersectionObserver((entries) => {
    const visible = entries
      .filter(entry => entry.isIntersecting)
      .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)
    if (visible[0]?.target?.id) activeSection.value = visible[0].target.id.replace('signing-section-', '')
  }, { rootMargin: '-12% 0px -72% 0px', threshold: 0 })
  document.querySelectorAll('[id^="signing-section-"]:not([id^="signing-section-heading-"])').forEach(section => sectionObserver.observe(section))
}

watch(() => sections.value.map(section => section.id).join(','), () => nextTick(observeSections))

useOpnSeoMeta({ title: t('admin.signing_service.title') })
onMounted(() => {
  loadAll().finally(() => {
    isLoading.value = false
    nextTick(observeSections)
  })
  // Relative times only need a slow tick; an approved change about to become
  // executable needs a per-second one so its button unlocks on time.
  countdownTimer = setInterval(() => {
    const now = Date.now()
    const countdownSoon = changes.value.some(change => change.status === 'approved' && change.not_before
      && Math.abs(new Date(change.not_before).getTime() - now) < 120000)
    if (countdownSoon || now - nowTick.value >= 30000) nowTick.value = now
  }, 1000)
})
onBeforeUnmount(() => {
  if (countdownTimer) clearInterval(countdownTimer)
  sectionObserver?.disconnect()
  sectionObserver = null
})
</script>
