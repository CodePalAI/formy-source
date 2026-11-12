<template>
  <div class="grid gap-5">
    <header class="grid gap-1">
      <h3 class="flex items-center gap-2 font-semibold">
        מורנינג (חשבונית ירוקה)
        <ProTag
          v-if="planLocked"
          feature="morning_integration"
          :allowed="canManage"
        />
      </h3>
      <p class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-600">
        מחברים את החשבון שלכם במורנינג, וטפסים יוכלו להפיק בו הצעות מחיר, חשבונות עסקה וחשבוניות מס.
      </p>
    </header>

    <div
      v-if="!loaded"
      class="grid gap-2"
      aria-hidden="true"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
    </div>

    <section
      v-else-if="connections.length"
      class="grid gap-3"
      aria-label="החיבורים למורנינג"
    >
      <div
        v-for="group in groups"
        :key="group.key"
        class="grid gap-2"
      >
        <MorningConnectionCard
          v-for="connection in group.primary"
          :key="connection.id"
          :connection="connection"
          :workspace-id="workspaceId"
          :can-manage="canManage"
          :can-disconnect="isAdmin"
          :busy="busyId === connection.id ? busyAction : null"
          @rename="rename"
          @recheck="recheck"
          @reconnect="startReconnect"
          @disconnect="disconnect(connection)"
          @remove="remove"
          @changed="load"
        />
        <div
          v-if="group.additional.length"
          class="grid gap-2 border-s border-ink-200 ps-4"
        >
          <p class="text-xs font-medium text-ink-600">
            עוד חיבורים מאותו אישור של <bdi dir="ltr">{{ group.email }}</bdi>
          </p>
          <MorningConnectionCard
            v-for="connection in group.additional"
            :key="connection.id"
            :connection="connection"
            :workspace-id="workspaceId"
            :can-manage="canManage"
            :can-disconnect="isAdmin"
            :busy="busyId === connection.id ? busyAction : null"
            @rename="rename"
            @recheck="recheck"
            @reconnect="startReconnect"
            @disconnect="disconnect(connection)"
            @remove="remove"
            @changed="load"
          />
        </div>
      </div>
    </section>

    <UAlert
      v-if="pendingMove"
      color="info"
      variant="subtle"
      icon="i-heroicons-arrows-right-left"
      title="להעביר את הטפסים לחיבור החדש?"
      :description="`${pendingMove.from.forms_count === 1 ? 'טופס אחד עדיין משתמש' : `${pendingMove.from.forms_count} טפסים עדיין משתמשים`} בחיבור הקודם, שכבר לא מפיק מסמכים.`"
      :actions="[
        { label: 'בדיקה והעברה', onClick: () => (moveDialogOpen = true) },
        { label: 'לא עכשיו', color: 'neutral', variant: 'ghost', onClick: () => (pendingMove = null) },
      ]"
    />

    <UAlert
      v-if="!canManage"
      color="neutral"
      variant="subtle"
      icon="i-heroicons-pause-circle"
      :description="unavailableMessage"
      :actions="planLocked ? [{
        label: t('plan_limits.scenarios.morning_integration.cta'),
        onClick: requestMorningUpgrade,
      }] : []"
    />

    <!-- With nothing connected yet the connect card is already open below;
         otherwise this opens it. Locked behind the plan it explains the
         upgrade, and unavailable for any other reason it stays visible but
         disabled, so the reason in the notice above has something to name. -->
    <PlanFeatureGate
      v-if="deploymentAllowsSetup && !creating && !showConnectFlow && loaded"
      feature="morning_integration"
      :allowed="!planLocked"
      :label="t('pricing.plans.features.morning_integration')"
      class="w-fit"
    >
      <UButton
        icon="i-heroicons-plus"
        color="neutral"
        variant="outline"
        class="max-sm:min-h-11"
        :disabled="managementUnavailable"
        @click.prevent="startCreate"
      >
        {{ connections.length ? 'חיבור חשבון מורנינג נוסף' : 'חיבור חשבון מורנינג' }}
      </UButton>
    </PlanFeatureGate>

    <section
      v-if="showConnectFlow"
      ref="flowRegion"
      class="grid gap-3"
      :class="connections.length ? 'border-t border-ink-100 pt-5' : ''"
      :aria-label="flowHeading || 'חיבור חשבון מורנינג'"
    >
      <div
        v-if="connections.length"
        class="flex items-center justify-between gap-3"
      >
        <h4
          v-if="flowHeading"
          class="text-[0.9375rem] font-semibold text-ink-800"
        >
          {{ flowHeading }}
        </h4>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          class="max-sm:min-h-11"
          @click="cancelCreate"
        >
          סגירה
        </UButton>
      </div>
      <MorningConnectFlow
        :key="flowKey"
        :workspace-id="workspaceId"
        :reconnect-connection="reconnectTarget"
        @connected="onConnected"
        @settled="onSettled"
      />
    </section>

    <p class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-500">
      מסמך שהופק במורנינג אי אפשר לערוך או למחוק. לפני שמפעילים טופס, הריצו תצוגה מקדימה ובדקו את ההגדרות עם רואה החשבון.
    </p>

    <MorningDisconnectDialog
      v-model:open="disconnectDialogOpen"
      :workspace-id="workspaceId"
      :connection="disconnectTarget"
      @disconnected="load"
    />

    <MorningMoveFormsDialog
      v-if="pendingMove"
      v-model:open="moveDialogOpen"
      :workspace-id="workspaceId"
      :from="pendingMove.from"
      :to="pendingMove.to"
      @moved="onMoved"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useDocumentVisibility } from '@vueuse/core'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import MorningConnectFlow from '~/components/morning/MorningConnectFlow.vue'
import MorningConnectionCard from '~/components/morning/MorningConnectionCard.vue'
import MorningDisconnectDialog from '~/components/morning/MorningDisconnectDialog.vue'
import MorningMoveFormsDialog from '~/components/morning/MorningMoveFormsDialog.vue'
import { morningApi } from '~/api/morning'
import { readableMessage } from '~/lib/server-message.js'
import { extractPlanLimitPayload, handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'

/**
 * Morning connections for a workspace.
 *
 * A connection is made only by approval — the owner types their Morning
 * email and approves the email Morning sends — so nothing secret is ever
 * typed here or shown back. What an admin needs to tell connections apart is
 * the name they give each one, the Morning email that approved it, and the
 * business facts Morning reported.
 */
const alert = useAlert()
const { t } = useI18n()
const { current: workspace } = useCurrentWorkspace()

const connections = ref([])
const loading = ref(true)
// Only the first load shows a skeleton. Later refreshes (after renaming,
// rechecking or connecting) keep the screen — and a connect in progress —
// exactly where it is.
const loaded = ref(false)
const creating = ref(false)
const busyId = ref(null)
const busyAction = ref(null)
const availabilityDenial = ref(null)
const reconnectTarget = ref(null)
const flowKey = ref(0)
const flowRegion = ref(null)
const disconnectTarget = ref(null)
const disconnectDialogOpen = ref(false)
const pendingMove = ref(null)
const moveDialogOpen = ref(false)
// Why the connect card is open: the first connection, another one, or a
// reconnect. It names the card once the list above is no longer empty.
const flowIntent = ref('first')
const visibility = useDocumentVisibility()

const workspaceId = computed(() => workspace.value?.id)
const isAdmin = computed(() => workspace.value?.is_admin === true)
const morningEnabled = useFeatureFlagRef('integrations.morning', false)
const morningPlanRequired = computed(() => workspace.value?.morning_plan_required)
const {
  isAllowed: hasMorningFeature,
  requestUpgrade: requestMorningUpgrade,
} = usePlanFeatureGate('morning_integration')
// `workspace.morning_available` is the server's own answer and covers all three
// conditions, including the pilot allowlist, which is per-workspace and has no
// install-wide flag to mirror. The feature-flag pair is the fallback for a
// cached workspace payload predating the field.
const canManage = computed(() => {
  const available = workspace.value?.morning_available
  const legacyAvailable = available == null && morningPlanRequired.value === undefined
    && morningEnabled.value && hasMorningFeature.value
  return isAdmin.value && morningPlanRequired.value !== true && (available === true || legacyAvailable)
})
// New resources distinguish plan denial from deployment/pilot exclusion.
// Only older payloads fall back to a structured denial from the read-only list.
const planLocked = computed(() => {
  if (!isAdmin.value) return false
  if (morningPlanRequired.value !== undefined) return morningPlanRequired.value === true
  return !canManage.value && morningEnabled.value
    && !hasMorningFeature.value && availabilityDenial.value === 'plan'
})
const deploymentAllowsSetup = computed(() => morningEnabled.value || canManage.value || planLocked.value)
const managementUnavailable = computed(() => !canManage.value && !planLocked.value)
const unavailableReason = computed(() => {
  if (planLocked.value) return 'plan'
  if (!morningEnabled.value) return 'deployment'
  if (availabilityDenial.value === 'unavailable' || hasMorningFeature.value) return 'pilot'
  return 'unknown'
})
const teardownStillWorks = 'אפשר לצפות בחיבורים הקיימים ולנתק אותם, והיסטוריית ההפקות נשמרת.'
const unavailableMessage = computed(() => ({
  deployment: `האינטגרציה מושבתת כרגע בשרת. אי אפשר לחבר חשבון חדש או לבדוק חיבור — אבל ${teardownStillWorks}`,
  plan: `המסלול הנוכחי לא כולל את האינטגרציה. אי אפשר לחבר חשבון חדש או לבדוק חיבור — אבל ${teardownStillWorks}`,
  pilot: `האינטגרציה פתוחה כרגע לסביבת פיילוט מוגבלת, וסביבת העבודה הזו לא נכללת בה. שדרוג מסלול לא ישנה את זה — פנו אלינו כדי להצטרף. בינתיים ${teardownStillWorks}`,
  unknown: teardownStillWorks,
}[unavailableReason.value]))

// The connect card opens by itself when there is nothing connected yet, and
// on request ("connect another" or "connect again") otherwise.
const showConnectFlow = computed(() => loaded.value && canManage.value
  && (connections.value.length === 0 || creating.value))

// Keys from the same approval sit together under the email that approved
// them, the first one leading.
const groups = computed(() => {
  const byEmail = new Map()
  for (const connection of connections.value) {
    const key = connection.morning_email || `connection-${connection.id}`
    if (!byEmail.has(key)) byEmail.set(key, { key, email: connection.morning_email, primary: [], additional: [] })
    byEmail.get(key)[connection.is_additional_key ? 'additional' : 'primary'].push(connection)
  }

  return [...byEmail.values()].map(group => (group.primary.length
    ? group
    : { ...group, primary: group.additional.slice(0, 1), additional: group.additional.slice(1) }))
})

function load () {
  if (!workspaceId.value || !isAdmin.value) return
  const requestedWorkspaceId = workspaceId.value
  loading.value = true
  return morningApi.connections.list(requestedWorkspaceId)
    .then((response) => {
      if (requestedWorkspaceId !== workspaceId.value || !isAdmin.value) return
      connections.value = response?.data ?? response ?? []
      availabilityDenial.value = null
    })
    .catch((error) => {
      if (requestedWorkspaceId !== workspaceId.value || !isAdmin.value) return
      if (isEmptyBecauseUnavailable(error)) {
        connections.value = []
        availabilityDenial.value = extractPlanLimitPayload(error)?.feature === 'morning_integration'
          ? 'plan'
          : 'unavailable'
        return
      }
      reportError(error, 'טעינת החיבורים נכשלה.')
    })
    .finally(() => {
      if (requestedWorkspaceId === workspaceId.value) {
        loading.value = false
        loaded.value = true
      }
    })
}

/**
 * A request still in progress — waiting for approval, being checked, or a
 * reconnect whose forms have not moved yet — reopens the connect card, so
 * leaving the tab and coming back never strands it.
 */
function resumeConnect () {
  if (!workspaceId.value || !canManage.value) return
  const requestedWorkspaceId = workspaceId.value

  return morningApi.connect.options(requestedWorkspaceId)
    .then((response) => {
      if (requestedWorkspaceId !== workspaceId.value || creating.value) return
      const attempt = response?.data?.attempt
      if (!attempt) return
      const verified = attempt.connection?.status === 'verified'
      if (attempt.status !== 'consumed' || !verified || attempt.reconnect_connection_id) {
        flowIntent.value = attempt.reconnect_connection_id ? 'reconnect' : 'another'
        creating.value = true
      }
    })
    .catch(() => {
      // Nothing to resume is the common case; the connect card still opens
      // on request.
    })
}

onMounted(() => {
  load()?.then(() => {
    if (connections.value.length) resumeConnect()
  })
})

watch([
  workspaceId,
  isAdmin,
  morningEnabled,
  hasMorningFeature,
  () => workspace.value?.morning_available,
  morningPlanRequired,
], (
  [id, admin], [previousId, previousAdmin],
) => {
  if (id !== previousId || admin !== previousAdmin) {
    connections.value = []
    loaded.value = false
    cancelCreate()
  }
  availabilityDenial.value = null
  load()
})

// Losing Morning mid-connect closes the card rather than leaving a request
// one click away from a server that will refuse it.
watch(canManage, (allowed) => {
  if (!allowed) cancelCreate()
})

function isEmptyBecauseUnavailable (error) {
  const status = error?.statusCode ?? error?.status ?? error?.response?.status
  const type = (error?.data ?? error?.response?._data ?? {})?.type

  return status === 404 || status === 402 ||
    type === 'integration_unavailable' || type === 'plan_limit'
}

function reportError (error, fallback) {
  if (handlePlanLimitError(error)) return
  const data = error?.data ?? error?.response?._data ?? {}
  alert.error(readableMessage(data?.message) || Object.values(data.errors ?? {}).flat()[0] || fallback)
}

function ensureCanManage () {
  if (!isAdmin.value) {
    alert.warning(t('workspaces.settings.members.permissions_changed'))
    return false
  }
  if (canManage.value) return true
  if (planLocked.value) requestMorningUpgrade()
  else alert.warning(unavailableMessage.value)
  return false
}

const flowHeading = computed(() => {
  if (flowIntent.value === 'reconnect') {
    // U+2068/U+2069 isolate a name that may be Latin (often the Morning email).
    return reconnectTarget.value ? `חיבור מחדש של ״\u2068${reconnectTarget.value.name}\u2069״` : 'חיבור מחדש'
  }

  return flowIntent.value === 'another' ? 'חיבור חשבון מורנינג נוסף' : null
})

function revealFlow () {
  flowIntent.value = reconnectTarget.value ? 'reconnect' : (connections.value.length ? 'another' : 'first')
  flowKey.value += 1
  creating.value = true
  nextTick(() => flowRegion.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }))
}

function startCreate () {
  if (!ensureCanManage()) return
  reconnectTarget.value = null
  revealFlow()
}

function startReconnect (connection) {
  if (!ensureCanManage()) return
  reconnectTarget.value = connection
  revealFlow()
}

function cancelCreate () {
  creating.value = false
  reconnectTarget.value = null
  flowIntent.value = 'first'
}

/**
 * The approval landed and the connection checks out. The card stays open on
 * its "connected" step until closed. For a reconnect — known from the request
 * itself, so this works after leaving the tab too — the forms of the old
 * connection are offered a confirmed move.
 */
function onConnected (connection, attempt) {
  creating.value = true
  const previousId = attempt?.reconnect_connection_id ?? reconnectTarget.value?.id ?? null

  return load()?.then(() => {
    const fresh = connections.value.find(item => item.id === connection.id) || connection
    const old = previousId ? connections.value.find(item => item.id === previousId) : null

    if (old && old.id !== fresh.id && formsOn(old) > 0 && fresh.environment === old.environment) {
      pendingMove.value = { from: old, to: fresh }
      moveDialogOpen.value = true
    }
  })
}

function onSettled () {
  load()
}

watch(visibility, (state) => {
  if (state === 'visible' && showConnectFlow.value) {
    load()
  }
})

/** Forms that issue through a connection, those in the trash included. */
function formsOn (connection) {
  return (connection?.forms_count || 0) + (connection?.trashed_forms_count || 0)
}

function onMoved ({ from }) {
  pendingMove.value = null
  load()?.then(() => {
    const old = connections.value.find(item => item.id === from.id)
    if (old && old.status !== 'verified') {
      alert.confirm(
        `הטפסים עברו. לנתק עכשיו את החיבור הקודם, "\u2068${old.name}\u2069"?`,
        () => disconnect(old),
      )
    }
  })
}

function rename (connection, name) {
  if (!ensureCanManage()) return
  busyId.value = connection.id
  busyAction.value = 'rename'
  return morningApi.connections.update(workspaceId.value, connection.id, { name })
    .then(() => load())
    .catch(error => reportError(error, 'שינוי השם לא הצליח.'))
    .finally(() => {
      busyId.value = null
      busyAction.value = null
    })
}

function recheck (connection) {
  if (!ensureCanManage()) return
  // One check at a time: a second press while Morning is answering would
  // only race the first.
  if (busyId.value !== null) return
  busyId.value = connection.id
  busyAction.value = 'recheck'
  return morningApi.connections.test(workspaceId.value, connection.id)
    .then(() => {
      alert.success('החיבור תקין.')
    })
    .catch((error) => {
      // A refusal Morning gave about the key is recorded on the connection,
      // and its card explains it. Anything else — Morning not answering, too
      // many checks — leaves the card as it was, so say what happened.
      const body = error?.data ?? error?.response?._data ?? {}
      const explainedOnCard = body?.data?.status === 'invalid'
        && Boolean(body.error_code) && body.data.last_error_code === body.error_code
      if (!explainedOnCard) {
        reportError(error, 'לא הצלחנו לבדוק את החיבור מול מורנינג כרגע. נסו שוב בעוד רגע.')
      }
    })
    .finally(() => {
      busyId.value = null
      busyAction.value = null
      load()
    })
}

function disconnect (connection) {
  if (!isAdmin.value) {
    alert.warning(t('workspaces.settings.members.permissions_changed'))
    return
  }
  // Disconnecting stops future writes; documents already issued and their
  // audit trail stay exactly where they are.
  disconnectTarget.value = connection
  disconnectDialogOpen.value = true
}

/** One tap for an extra key from the same approval that no form uses. */
function remove (connection) {
  if (!isAdmin.value) return
  busyId.value = connection.id
  busyAction.value = 'remove'
  return morningApi.connections.delete(workspaceId.value, connection.id)
    .then(() => {
      alert.success('החיבור הוסר.')
      return load()
    })
    .catch(error => reportError(error, 'ההסרה לא הצליחה.'))
    .finally(() => {
      busyId.value = null
      busyAction.value = null
    })
}
</script>
