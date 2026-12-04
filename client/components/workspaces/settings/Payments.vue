<template>
  <div class="grid gap-5">
    <header class="grid gap-1">
      <h3
        ref="headingEl"
        tabindex="-1"
        class="flex items-center gap-2 font-semibold outline-none"
      >
        תשלומים בטפסים
        <ProTag
          v-if="planRequired"
          feature="redirect_url"
          scenario="form_payments"
          :allowed="false"
        />
      </h3>
      <p class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-600">
        מחברים את מסוף הסליקה של העסק בקארדקום, והלקוחות שלכם ממלאים, חותמים ומשלמים באותו טופס. התשלום מתבצע בדף המאובטח של קארדקום, ופרטי הכרטיס לא עוברים דרך Formy.
      </p>
    </header>

    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>

    <div
      v-if="!loaded"
      class="grid gap-2"
      aria-hidden="true"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-11 w-full max-w-md" />
    </div>

    <template v-else>
      <UAlert
        v-if="planRequired"
        color="neutral"
        variant="subtle"
        icon="i-heroicons-lock-closed"
        :title="connections.length ? 'המסלול הנוכחי לא כולל תשלומים בטפסים' : t('plan_limits.scenarios.form_payments.title')"
        :description="connections.length
          ? 'טפסים עם תשלום לא מקבלים תגובות חדשות עד שתשדרגו. החיבורים נשמרים, ואפשר לנתק אותם בכל עת.'
          : 'בלייט ומעלה מחברים מסוף קארדקום, ואפשר להוסיף לכל טופס שלב תשלום אחרי המילוי והחתימה.'"
        :actions="[{ label: t('plan_limits.scenarios.form_payments.cta'), onClick: requestUpgrade }]"
      />
      <UAlert
        v-else-if="!available"
        color="neutral"
        variant="subtle"
        icon="i-heroicons-pause-circle"
        :description="connections.length
          ? 'תשלומים בטפסים מושבתים כרגע, ולכן טפסים עם תשלום לא מקבלים תגובות חדשות. החיבורים נשמרים, ואפשר לנתק אותם בכל עת.'
          : 'תשלומים בטפסים לא זמינים כרגע בסביבת העבודה הזו.'"
      />

      <section
        v-if="connections.length"
        class="grid gap-2"
        aria-label="החיבורים לקארדקום"
      >
        <PaymentConnectionCard
          v-for="connection in connections"
          :key="connection.id"
          :ref="element => setCardRef(connection.id, element)"
          :connection="connection"
          :can-manage="canManage"
          :can-disconnect="isAdmin"
          :busy="busyId === connection.id ? busyAction : null"
          @rename="rename"
          @check="check"
          @update="startUpdate"
          @disconnect="startDisconnect"
        />
      </section>

      <UButton
        v-if="canManage && connections.length && formMode === 'closed'"
        icon="i-heroicons-plus"
        color="neutral"
        variant="outline"
        class="w-fit max-sm:min-h-11"
        @click="startCreate"
      >
        חיבור מסוף נוסף
      </UButton>

      <section
        v-if="showForm"
        ref="formRegion"
        class="grid gap-3"
        :class="connections.length ? 'border-t border-ink-100 pt-5' : ''"
        :aria-labelledby="formHeadingId"
      >
        <div class="flex items-center justify-between gap-3">
          <h4
            :id="formHeadingId"
            class="text-[0.9375rem] font-semibold text-ink-800"
          >
            {{ formHeading }}
          </h4>
          <UButton
            v-if="connections.length"
            color="neutral"
            variant="ghost"
            size="sm"
            class="max-sm:min-h-11"
            @click="closeForm"
          >
            סגירה
          </UButton>
        </div>
        <CardcomConnectForm
          :key="formKey"
          ref="connectForm"
          :workspace-id="workspaceId"
          :connection="formMode === 'update' ? updateTarget : null"
          :can-use-test-terminal="canUseTestTerminal"
          @connected="onConnected"
          @updated="onUpdated"
          @show-existing="showExisting"
        />
      </section>

      <CardcomPartnerCta
        v-if="showPartnerCta"
        class="max-w-md"
        surface="workspace_settings"
        :show-return-link="canManage"
        @connect="focusConnectForm"
      />
    </template>

    <PaymentDisconnectDialog
      v-model:open="disconnectOpen"
      :workspace-id="workspaceId"
      :connection="disconnectTarget"
      @disconnected="onDisconnected"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue'
import ProTag from '~/components/app/ProTag.vue'
import CardcomConnectForm from '~/components/payments/CardcomConnectForm.vue'
import CardcomPartnerCta from '~/components/payments/CardcomPartnerCta.vue'
import PaymentConnectionCard from '~/components/payments/PaymentConnectionCard.vue'
import PaymentDisconnectDialog from '~/components/payments/PaymentDisconnectDialog.vue'
import { paymentsApi } from '~/api/payments'
import { readableMessage } from '~/lib/server-message.js'
import { describeConnectFailure } from '~/lib/payments/cardcom-connect.js'
import { planFeatureFor } from '~/lib/plan/feature-gates'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'

/**
 * Cardcom terminals connected to the workspace, for payments in forms.
 *
 * `workspace.payments_state` is the server's answer to every gate (kill
 * switch, launch or staff access, plan); this screen follows it and never
 * second-guesses it. Disconnecting stays possible whatever the state.
 */
const alert = useAlert()
const { t } = useI18n()
const { current: workspace } = useCurrentWorkspace()
const { requestUpgrade } = usePlanFeatureGate(planFeatureFor('form_payments'), { scenario: 'form_payments' })

const connections = ref([])
const loaded = ref(false)
const busyId = ref(null)
const busyAction = ref(null)
// 'closed', 'create' (another terminal) or 'update' (new API name).
const formMode = ref('closed')
const updateTarget = ref(null)
const formKey = ref(0)
const formRegion = ref(null)
const connectForm = ref(null)
const headingEl = ref(null)
const disconnectTarget = ref(null)
const disconnectOpen = ref(false)
const announcement = ref('')
const formHeadingId = useId()
const cardRefs = new Map()

const workspaceId = computed(() => workspace.value?.id)
const isAdmin = computed(() => workspace.value?.is_admin === true)
const paymentsState = computed(() => workspace.value?.payments_state ?? 'off')
const available = computed(() => paymentsState.value === 'available')
const planRequired = computed(() => paymentsState.value === 'plan_required')
const canManage = computed(() => isAdmin.value && available.value)
const canUseTestTerminal = computed(() => workspace.value?.can_use_payment_test_terminal === true)

// With nothing connected the form is simply open; otherwise it opens on
// request, to connect another terminal or to replace an API name.
const showForm = computed(() => canManage.value
  && (formMode.value === 'update' ? Boolean(updateTarget.value) : (connections.value.length === 0 || formMode.value === 'create')))

// For someone who has no Cardcom account yet. Renders nothing until the
// partner link is configured.
const showPartnerCta = computed(() => isAdmin.value && connections.value.length === 0
  && (available.value || planRequired.value))

const formHeading = computed(() => {
  if (formMode.value === 'update' && updateTarget.value) {
    // U+2068/U+2069 isolate a name that may be Latin.
    return `עדכון הפרטים של ״\u2068${updateTarget.value.label}\u2069״`
  }

  return connections.value.length ? 'חיבור מסוף נוסף' : 'חיבור מסוף קארדקום'
})

function setCardRef (id, element) {
  if (element) cardRefs.set(id, element)
  else cardRefs.delete(id)
}

function load () {
  if (!workspaceId.value || !isAdmin.value) return Promise.resolve()
  const requestedWorkspaceId = workspaceId.value

  // Nothing stored and nothing to connect: no request to make.
  if (!available.value && workspace.value?.has_payment_connections !== true) {
    connections.value = []
    loaded.value = true
    return Promise.resolve()
  }

  return paymentsApi.connections.list(requestedWorkspaceId)
    .then((response) => {
      if (requestedWorkspaceId !== workspaceId.value) return
      connections.value = response?.data ?? []
    })
    .catch((error) => {
      if (requestedWorkspaceId !== workspaceId.value) return
      const status = error?.statusCode ?? error?.status ?? error?.response?.status
      // Unavailable with nothing stored: the empty screen says the rest.
      if (status === 403 || status === 404) {
        connections.value = []
        return
      }
      alert.error('טעינת החיבורים לקארדקום נכשלה. רעננו את העמוד ונסו שוב.')
    })
    .finally(() => {
      if (requestedWorkspaceId === workspaceId.value) loaded.value = true
    })
}

onMounted(load)

watch([workspaceId, isAdmin, paymentsState], ([id, admin], [previousId, previousAdmin]) => {
  if (id !== previousId || admin !== previousAdmin) {
    connections.value = []
    loaded.value = false
  }
  closeForm()
  load()
})

function replaceConnection (fresh) {
  if (!fresh?.id) return
  const index = connections.value.findIndex(item => item.id === fresh.id)
  if (index === -1) connections.value = [...connections.value, fresh]
  else connections.value = connections.value.map(item => (item.id === fresh.id ? fresh : item))
}

function revealForm () {
  formKey.value += 1
  nextTick(() => {
    formRegion.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    connectForm.value?.focus?.()
  })
}

function startCreate () {
  updateTarget.value = null
  formMode.value = 'create'
  revealForm()
}

function startUpdate (connection) {
  updateTarget.value = connection
  formMode.value = 'update'
  revealForm()
}

function closeForm () {
  formMode.value = 'closed'
  updateTarget.value = null
}

function focusConnectForm () {
  nextTick(() => {
    formRegion.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    connectForm.value?.focus?.()
  })
}

function focusCard (id) {
  nextTick(() => {
    const card = cardRefs.get(id)
    card?.$el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    card?.focus?.()
  })
}

function onConnected (connection, message) {
  alert.success(readableMessage(message) || 'קארדקום מחובר. מעכשיו אפשר להוסיף תשלום לטפסים.')
  closeForm()
  replaceConnection(connection)
  if (connection?.id) focusCard(connection.id)
}

function onUpdated (connection, message) {
  alert.success(readableMessage(message) || 'הפרטים עודכנו ונבדקו מול קארדקום.')
  closeForm()
  replaceConnection(connection)
  if (connection?.id) focusCard(connection.id)
}

function showExisting (id) {
  closeForm()
  focusCard(id)
}

function reportError (error, fallback) {
  if (handlePlanLimitError(error)) return
  const described = describeConnectFailure(error)
  const fieldMessage = Object.values(described.fieldErrors ?? {}).flat()[0]
  alert.error(described.message || fieldMessage || fallback)
}

function rename (connection, label) {
  if (busyId.value !== null) return
  busyId.value = connection.id
  busyAction.value = 'rename'

  return paymentsApi.connections.update(workspaceId.value, connection.id, { label })
    .then((response) => {
      replaceConnection(response?.data)
      announcement.value = 'השם נשמר.'
    })
    .catch(error => reportError(error, 'שינוי השם לא הצליח. נסו שוב.'))
    .finally(() => {
      busyId.value = null
      busyAction.value = null
    })
}

function check (connection) {
  // One check at a time: a second press while Cardcom answers would only
  // race the first.
  if (busyId.value !== null) return
  busyId.value = connection.id
  busyAction.value = 'check'

  return paymentsApi.connections.check(workspaceId.value, connection.id)
    .then((response) => {
      replaceConnection(response?.data)
      alert.success(readableMessage(response?.message) || 'החיבור לקארדקום תקין.')
    })
    .catch((error) => {
      if (handlePlanLimitError(error)) return
      const described = describeConnectFailure(error)
      if (described.connection) replaceConnection(described.connection)

      // A refusal is recorded on the connection and its card explains it.
      // Anything else (Cardcom not answering) leaves the card as it was.
      if (described.connection?.status === 'invalid' && described.tone === 'error') {
        cardRefs.get(connection.id)?.focusProblem?.()
        return
      }
      const fieldMessage = Object.values(described.fieldErrors ?? {}).flat()[0]
      alert.warning(described.message || fieldMessage || 'לא הצלחנו לבדוק את החיבור מול קארדקום כרגע. נסו שוב בעוד דקה.')
    })
    .finally(() => {
      busyId.value = null
      busyAction.value = null
    })
}

function startDisconnect (connection) {
  disconnectTarget.value = connection
  disconnectOpen.value = true
}

function onDisconnected (connection) {
  connections.value = connections.value.filter(item => item.id !== connection.id)
  if (updateTarget.value?.id === connection.id) closeForm()
  nextTick(() => headingEl.value?.focus?.())
}
</script>
