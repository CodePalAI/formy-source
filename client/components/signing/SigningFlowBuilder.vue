<template>
  <div class="space-y-4">
    <p
      v-if="loadingConfiguration"
      class="text-sm text-neutral-500"
      role="status"
    >
      {{ $t('common.loading') }}
    </p>
    <div
      v-else-if="configurationError"
      class="space-y-2"
    >
      <p
        class="text-sm text-red-600"
        role="alert"
      >
        {{ configurationError }}
      </p>
      <UButton
        v-if="form?.id"
        color="neutral"
        variant="outline"
        size="sm"
        @click="load"
      >
        {{ $t('editor.signing.retry_configuration') }}
      </UButton>
    </div>

    <UAlert
      v-if="form.signing_document_type === 'will'"
      color="warning"
      variant="subtle"
      :title="$t('editor.signing.unsupported_document_title')"
      :description="$t('editor.signing.unsupported_document_help')"
    />
    <ToggleSwitchInput
      v-model="enabled"
      name="signing_flow_enabled"
      :label="$t('editor.signing.enable')"
      :help="$t('editor.signing.enable_help')"
      :disabled="!configurationReady || saving || (form.signing_document_type === 'will' && !enabled)"
    />

    <fieldset
      v-if="enabled"
      class="min-w-0 space-y-3"
      :disabled="!configurationReady || saving"
      :inert="!configurationReady || saving"
      :aria-label="$t('editor.signing.title')"
    >
      <ToggleSwitchInput
        v-model="notifyRespondent"
        name="signing_flow_notify_respondent"
        :label="$t('editor.signing.notify_respondent')"
        :help="$t('editor.signing.notify_respondent_help')"
      />

      <!--
        Not every response needs a manager. Routing the ones that do not
        buries the ones that do, and bills for signatures nobody asked for.
      -->
      <div class="rounded-xl border border-neutral-200 bg-white p-4">
        <ToggleSwitchInput
          v-model="conditional"
          name="signing_flow_conditional"
          :label="$t('editor.signing.start_conditions')"
          :help="$t('editor.signing.start_conditions_help')"
        />

        <div
          v-if="conditional"
          class="mt-3 rounded-lg border border-neutral-200 bg-neutral-50/60 p-3"
        >
          <ConditionEditor
            v-model="startConditions"
            :form="form"
          />
          <p
            v-if="conditionsIncomplete"
            class="mt-2 text-xs text-amber-600"
          >
            {{ $t('editor.signing.start_conditions_incomplete') }}
          </p>
        </div>
      </div>

      <!--
        What happens once the last person has acted. Everyone in the round
        gets the signed PDF unless the owner says otherwise, and the person
        who filled the form hears how it ended when there is an address to
        tell them at. No address, no control: the hint says how to get one.
      -->
      <div
        class="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900"
        role="group"
        :aria-labelledby="roundEndTitleId"
        data-testid="signing-round-end"
      >
        <p
          :id="roundEndTitleId"
          class="text-sm font-medium text-neutral-800 dark:text-neutral-100"
        >
          {{ $t('editor.signing.round_end_title') }}
        </p>
        <ToggleSwitchInput
          v-model="sendSignedCopy"
          name="signing_flow_send_signed_copy"
          :label="$t('editor.signing.send_signed_copy')"
          :help="protectedForm
            ? $t('editor.signing.send_signed_copy_protected_help')
            : $t('editor.signing.send_signed_copy_help')"
          :disabled="protectedForm"
        />
        <ToggleSwitchInput
          v-model="respondentOutcomeEmail"
          name="signing_flow_respondent_outcome_email"
          :label="$t('editor.signing.respondent_outcome_email')"
          :help="notifyRespondent
            ? $t('editor.signing.respondent_outcome_email_help')
            : $t('editor.signing.respondent_outcome_email_off_help')"
          :disabled="!notifyRespondent"
        />
        <template v-if="notifyRespondent && respondentOutcomeEmail">
          <UFormField
            v-if="emailFields.length"
            :label="$t('editor.signing.respondent_email_field')"
            :error="fieldErrors.respondent_email_field_id?.[0]"
            data-testid="signing-respondent-email-field"
          >
            <USelect
              :model-value="respondentEmailFieldValue"
              :items="respondentEmailFieldOptions"
              value-key="value"
              class="w-full"
              @update:model-value="onRespondentEmailField"
            />
          </UFormField>
          <p
            v-else
            class="text-xs leading-5 text-neutral-500 dark:text-neutral-400"
            data-testid="signing-respondent-email-missing"
          >
            {{ $t('editor.signing.respondent_email_field_missing') }}
          </p>
        </template>
      </div>

      <!--
        A linear list, not a flowchart. v1 has no branching, so a canvas
        would be pure ceremony — and the list reads top-to-bottom the way
        people actually describe the process out loud.
      -->
      <div
        class="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-600 shadow-sm dark:border-neutral-700 dark:bg-neutral-900/60 dark:text-neutral-300"
      >
        <span class="font-medium text-neutral-800 dark:text-neutral-100">{{ $t('editor.signing.chain_preview') }}</span>
        <div class="mt-2 flex flex-wrap items-center gap-1.5">
          <span class="rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 shadow-xs dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200">
            {{ $t('editor.signing.respondent') }}
          </span>
          <template
            v-for="(step, index) in steps"
            :key="`preview-${index}`"
          >
            <Icon
              name="i-heroicons-arrow-long-right"
              class="h-4 w-4 text-neutral-400 rtl:rotate-180"
              aria-hidden="true"
            />
            <span
              class="rounded-full border px-2.5 py-1 text-xs font-medium shadow-xs"
              :class="isOptionalStep(step)
                ? 'border-dashed border-neutral-300 bg-neutral-50 text-neutral-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-400'
                : 'border-neutral-300 bg-white text-neutral-700 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200'"
              data-testid="signing-chain-preview-step"
            >
              {{ previewLabel(step) }}
            </span>
          </template>
        </div>
      </div>

      <div
        v-if="sharesFixedEmail"
        class="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-5 text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100"
        role="note"
        data-testid="signing-shared-fixed-email-note"
      >
        <UIcon
          name="i-heroicons-information-circle"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <p>{{ $t('editor.signing.shared_fixed_email_note') }}</p>
      </div>

      <SigningFlowStepRow
        v-for="(step, index) in steps"
        :key="step._key"
        :step="step"
        :index="index"
        :email-fields="emailFields"
        :phone-fields="phoneFields"
        :errors="errorsFor(index)"
        :can-move-up="index > 0"
        :can-move-down="index < steps.length - 1"
        :workspace="planWorkspace"
        @update="onStepUpdate(index, $event)"
        @remove="removeStep(index)"
        @move-up="moveStep(index, -1)"
        @move-down="moveStep(index, 1)"
      />

      <div class="flex flex-wrap items-center gap-3">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-plus"
          :disabled="!configurationReady || saving || (atStepLimit && !nextStepPlan)"
          @click="addStep"
        >
          {{ $t('editor.signing.add_step') }}
          <ProTag
            v-if="atStepLimit && nextStepPlan"
            scenario="signing_steps"
            :plan="nextStepPlan"
            :allowed="false"
            :interactive="false"
          />
        </UButton>
        <span
          v-if="atStepLimit"
          class="text-xs text-neutral-500"
        >
          {{ stepLimitMessage }}
        </span>
      </div>

      <!--
        What the chain costs, before it starts costing it. Only signatures
        are metered, so a chain of approvals is free while adding one
        signing step can triple what every response spends — and the first
        anyone knew about it was the form quietly refusing responses once
        the quota ran out.
      -->
      <div
        class="flex items-start gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-700 dark:bg-neutral-900/60"
      >
        <UIcon
          name="i-heroicons-information-circle"
          class="mt-0.5 size-4 shrink-0 text-neutral-400"
          aria-hidden="true"
        />
        <p class="text-xs leading-5 text-neutral-600 dark:text-neutral-300">
          {{ meteredCost === 0
            ? $t('editor.signing.cost_none')
            : $t('editor.signing.cost_per_submission') }}
        </p>
      </div>
    </fieldset>

    <p
      v-if="overStepLimit"
      class="text-sm text-red-600"
      role="alert"
    >
      {{ stepLimitMessage }}
    </p>
    <p
      v-if="generalError"
      class="text-sm text-red-600"
      role="alert"
    >
      {{ generalError }}
    </p>
    <UButton
      v-if="configurationConflict"
      color="neutral"
      variant="outline"
      size="sm"
      :label="$t('editor.save_errors.review_latest')"
      @click="reviewLatest"
    />

    <div class="flex items-center gap-3 pt-2">
      <UButton
        color="primary"
        size="sm"
        :loading="saving"
        :disabled="!configurationReady || saving || configurationConflict"
        @click="save"
      >
        {{ $t('editor.signing.save') }}
      </UButton>
      <span
        v-if="savedAt && configurationReady && !overStepLimit"
        class="text-xs text-neutral-500"
      >
        {{ $t('editor.signing.saved') }}
      </span>
    </div>
  </div>
</template>

<script setup>
import { useId } from 'vue'
import ToggleSwitchInput from '~/components/forms/core/ToggleSwitchInput.vue'
import ConditionEditor from '~/components/open/forms/components/form-logic-components/ConditionEditor.client.vue'
import SigningFlowStepRow from './SigningFlowStepRow.vue'
import { hasCompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'
import { signingApi } from '~/api/signing'
import { updateSigningStep } from '~/lib/forms/signingDefaults.js'
import { readableServerMessage } from '~/lib/server-message'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { openPlanLimitUpgrade, handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import { hasFormDefinitionRevision, snapshotFormDefinition, reconcileRelatedDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'
import cloneDeep from '~/lib/cloneDeep'

/**
 * The form owner's chain builder.
 *
 * Saved as one list rather than row by row, because a chain is only
 * meaningful as an ordered whole. Half a chain routes to the first manager
 * and then stops, which looks identical to a manager who has not replied.
 */
const props = defineProps({
  form: { type: Object, required: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const billingEnabled = useFeatureFlagRef('billing.enabled', false)
const { minimumTierForLimit } = usePlanMatrix()

const enabled = ref(false)
const notifyRespondent = ref(true)
const sendSignedCopy = ref(true)
const respondentOutcomeEmail = ref(true)
const respondentEmailFieldId = ref(null)
const roundEndTitleId = `signing-round-end-${useId()}`
const startConditions = ref(null)
const conditional = ref(false)
const steps = ref([])
const maxSteps = ref(null)
const saving = ref(false)
const savedAt = ref(null)
const fieldErrors = ref({})
const generalError = ref('')
const loadedFormId = ref(null)
const loadingConfiguration = ref(false)
const configurationError = ref('')
const configurationConflict = ref(false)
const configurationReady = computed(() =>
  Boolean(props.form?.id)
    && loadedFormId.value === props.form.id
    && !loadingConfiguration.value
    && !configurationError.value,
)
let configurationVersion = 0
let disposed = false

// A form id alone cannot distinguish A -> B -> A or a later retry.
const isCurrentConfiguration = (formId, version) =>
  !disposed && props.form?.id === formId && configurationVersion === version

const canEditConfiguration = () => {
  if (disposed) return false
  if (configurationReady.value && !saving.value) return true

  alert.error(loadingConfiguration.value || saving.value
    ? t('common.loading')
    : (configurationError.value || t('editor.signing.load_failed')))
  return false
}

const emailFields = computed(() =>
  (props.form?.properties || [])
    .filter((block) => block.type === 'email')
    .map((block) => ({ id: block.id, name: block.name, required: block.required === true })),
)

// A protected questionnaire keeps answer content out of mail, so the signed
// PDF is never attached there whatever this toggle says.
const protectedForm = computed(() => props.form?.privacy_preset === 'protected')

// A question that was deleted, or is no longer an email question, cannot be
// followed. Shown and saved as automatic, which is what the server does.
const respondentEmailFieldValue = computed(() =>
  emailFields.value.some((field) => field.id === respondentEmailFieldId.value)
    ? respondentEmailFieldId.value
    : null,
)

const respondentEmailFieldOptions = computed(() => [
  { value: null, label: t('editor.signing.respondent_email_field_auto') },
  ...emailFields.value.map((field) => ({ value: field.id, label: field.name || field.id })),
])

const onRespondentEmailField = (value) => {
  respondentEmailFieldId.value = value ?? null
}

// Older responses carry none of these; absent means the default.
const roundEndSettings = (response) => ({
  send_signed_copy: response.send_signed_copy !== false,
  respondent_outcome_email: response.respondent_outcome_email !== false,
  respondent_email_field_id: typeof response.respondent_email_field_id === 'string' && response.respondent_email_field_id !== ''
    ? response.respondent_email_field_id
    : null,
})

// Several fixed steps addressed to one mailbox — a couple who share an
// address, an office inbox. Allowed: each person still gets their own link
// and confirms their name before signing. Worth a note, not an error.
const sharesFixedEmail = computed(() => {
  const seen = new Set()

  return steps.value.some((step) => {
    if (step.assignment_mode !== 'fixed' || step.action === 'cc') return false
    const email = String(step.assigned_email || '').trim().toLowerCase()
    if (!email) return false
    if (seen.has(email)) return true
    seen.add(email)
    return false
  })
})

// Mirrors FormSigningStep::isOptional(): the flag means something only on a
// step whose address comes from an answer.
const isOptionalStep = (step) => step.is_optional === true && step.assignment_mode === 'from_field'

const previewLabel = (step) => {
  const label = step.label || step.assigned_email || t('editor.signing.step_untitled')

  return isOptionalStep(step) ? `${label} ${t('editor.signing.optional_suffix')}` : label
}

// Text blocks count as phone sources, matching the server: Hebrew forms in
// the wild collect mobiles in plain text constantly, and excluding them would
// make the channel unusable on the forms most likely to want it.
const phoneFields = computed(() =>
  (props.form?.properties || [])
    .filter((block) => ['phone_number', 'text'].includes(block.type))
    .map((block) => ({ id: block.id, name: block.name })),
)

// Nominal plan limits do not bypass UpdateSigningStepsRequest's array maximum.
const configurationLimit = 20
const effectiveMaxSteps = computed(
  () => Math.min(maxSteps.value ?? configurationLimit, configurationLimit),
)
const atStepLimit = computed(() => steps.value.length >= effectiveMaxSteps.value)
const overStepLimit = computed(() => steps.value.length > effectiveMaxSteps.value)
function upgradePlanForSteps(count) {
  if (!billingEnabled.value || count > configurationLimit) return null
  return minimumTierForLimit('max_signing_steps', count, { currentTier: planWorkspace.value?.plan_tier })
}
const nextStepPlan = computed(() => atStepLimit.value ? upgradePlanForSteps(steps.value.length + 1) : null)

function requestStepUpgrade(count) {
  const plan = upgradePlanForSteps(count)
  if (!plan) return false
  openPlanLimitUpgrade({
    type: 'plan_limit',
    code: 'signing_steps',
    feature: 'signing_flows',
    limit: effectiveMaxSteps.value,
    current: count,
    target_plan: plan,
  })
  return true
}

const stepLimitMessage = computed(() =>
  t(
    effectiveMaxSteps.value < configurationLimit
      ? 'editor.signing.step_limit'
      : 'editor.signing.configuration_limit',
    { max: effectiveMaxSteps.value },
  ),
)

// A rule the author started but never finished routes everything, the same as
// no rule at all. Saying so is what stops an owner believing they have gated
// their chain when they have not.
const conditionsIncomplete = computed(
  () => conditional.value && !hasCompleteConditions(startConditions.value),
)

// Mirrors `SigningFlowService::meteredDocumentCount()` on the server: a
// response costs one document if the respondent signs it, or if it will be
// routed to at least one real signer. It is one either way — a chain with five
// signers costs exactly what a chain with one costs. Approvals,
// acknowledgements and copies never make a response cost anything by
// themselves.
const meteredCost = computed(() => {
  const respondentSigns = (props.form?.properties || []).some(
    (block) => block.type === 'signature',
  )

  const hasSigningStep = steps.value.some((step) => step.action === 'sign')

  return (respondentSigns || hasSigningStep) ? 1 : 0
})

let keySeed = 0
const withKey = (step) => ({ ...step, _key: `step-${keySeed++}` })

const blankStep = () =>
  withKey({
    routing_order: steps.value.length + 1,
    // Approving is the common case — someone authorising what the respondent
    // already signed — so it is the default. A full signature step is one
    // dropdown away for people who need the stronger ceremony.
    action: 'approve',
    assignment_mode: 'fixed',
    // Email by default. A new step should not silently commit an owner to a
    // paid channel they never chose.
    delivery_channel: 'email',
    assigned_email: '',
    assigned_phone: null,
    assigned_phone_field_id: null,
    assigned_name: '',
    assigned_field_id: null,
    assigned_locale: null,
    label: '',
    can_request_changes: true,
    require_identity_verification: false,
    is_optional: false,
    stamp: 'off',
    reminder_after_hours: null,
    expires_after_hours: null,
  })

const errorsFor = (index) => {
  const prefix = `steps.${index}.`

  return Object.entries(fieldErrors.value)
    .filter(([key]) => key.startsWith(prefix))
    .reduce((carry, [key, messages]) => {
      carry[key.slice(prefix.length)] = Array.isArray(messages) ? messages[0] : messages
      return carry
    }, {})
}

const addStep = () => {
  if (!canEditConfiguration()) return

  if (atStepLimit.value) {
    if (requestStepUpgrade(steps.value.length + 1)) return
    alert.error(stepLimitMessage.value)
    return
  }

  steps.value.push(blankStep())
}

const removeStep = (index) => {
  if (!canEditConfiguration()) return

  steps.value.splice(index, 1)
  renumber()
}

const moveStep = (index, delta) => {
  if (!canEditConfiguration()) return

  const target = index + delta

  if (target < 0 || target >= steps.value.length) return

  const [moved] = steps.value.splice(index, 1)
  steps.value.splice(target, 0, moved)
  renumber()
}

const renumber = () => {
  steps.value.forEach((step, index) => {
    step.routing_order = index + 1
  })
}

const onStepUpdate = (index, patch) => {
  if (!canEditConfiguration()) return

  steps.value[index] = updateSigningStep(steps.value[index], patch)
}

const isConfigurationResponse = (response) =>
  response !== null
    && typeof response === 'object'
    && !Array.isArray(response)
    && hasFormDefinitionRevision(props.form.id, response)
    && typeof response.signing_flow_enabled === 'boolean'
    && typeof response.notify_respondent === 'boolean'
    && Array.isArray(response.steps)
    && response.steps.every(step => step !== null && typeof step === 'object' && !Array.isArray(step))
    && (response.max_steps === null || (Number.isInteger(response.max_steps) && response.max_steps >= 0))
    && (response.start_conditions === null || typeof response.start_conditions === 'object')
    && ['send_signed_copy', 'respondent_outcome_email'].every(key => response[key] === undefined || typeof response[key] === 'boolean')
    && (response.respondent_email_field_id === undefined || response.respondent_email_field_id === null || typeof response.respondent_email_field_id === 'string')

const applyConfig = (response) => {
  if (!isConfigurationResponse(response)) return false

  const roundEnd = roundEndSettings(response)

  enabled.value = response.signing_flow_enabled
  notifyRespondent.value = response.notify_respondent
  sendSignedCopy.value = roundEnd.send_signed_copy
  respondentOutcomeEmail.value = roundEnd.respondent_outcome_email
  respondentEmailFieldId.value = roundEnd.respondent_email_field_id
  maxSteps.value = response.max_steps
  steps.value = response.steps.map(withKey)
  startConditions.value = response.start_conditions
  // Whether a rule exists, not whether it is finished. Deriving the toggle
  // from completeness turned saving a half-written rule into the toggle
  // switching itself off, taking the editor and the warning that explains
  // the situation with it — and the next save then wiped the rule.
  conditional.value = response.start_conditions !== null
  return true
}

const configurationRevision = ref(null)

const reviewLatest = () => {
  const latest = useRouter().resolve({ name: 'forms-slug-edit', params: { slug: props.form.slug ?? props.form.id } })
  window.open(latest.href, '_blank', 'noopener,noreferrer')
}

const load = () => {
  if (disposed) return
  const formId = props.form?.id
  if ((saving.value || configurationConflict.value) && loadedFormId.value === formId) {
    alert.error(t(configurationConflict.value ? 'editor.save_errors.failure_conflict' : 'common.loading'))
    return
  }

  const version = ++configurationVersion
  if (configurationConflict.value) generalError.value = ''
  configurationConflict.value = false
  configurationRevision.value = null
  loadedFormId.value = null
  loadingConfiguration.value = Boolean(formId)
  configurationError.value = ''
  savedAt.value = null
  saving.value = false
  if (!formId) {
    configurationError.value = t('editor.signing.load_failed')
    return
  }

  signingApi.steps.get(formId)
    .then((response) => {
      if (!isCurrentConfiguration(formId, version)) return
      if (!applyConfig(response)) {
        configurationError.value = t('editor.signing.load_failed')
        return
      }
      configurationRevision.value = response.definition_revision
      loadedFormId.value = formId
    })
    .catch(() => {
      if (!isCurrentConfiguration(formId, version)) return
      configurationError.value = t('editor.signing.load_failed')
    })
    .finally(() => {
      if (isCurrentConfiguration(formId, version)) loadingConfiguration.value = false
    })
}

const save = () => {
  if (configurationConflict.value) {
    alert.error(t('editor.save_errors.failure_conflict'))
    return
  }
  if (!canEditConfiguration()) return
  savedAt.value = null

  if (props.form.signing_document_type === 'will'
    && (enabled.value || steps.value.some(step => step.action === 'sign'))) {
    generalError.value = t('editor.signing.unsupported_document_help')
    return
  }

  if (overStepLimit.value) {
    if (requestStepUpgrade(steps.value.length)) return
    alert.error(stepLimitMessage.value)
    return
  }

  saving.value = true
  fieldErrors.value = {}
  generalError.value = ''
  const formId = props.form.id
  const version = configurationVersion
  const submitted = {
    ...snapshotFormDefinition(props.form, ['signing_flow_enabled', 'signing_flow_settings']),
    definition_revision: configurationRevision.value,
    etag: `"form-${formId}-v${configurationRevision.value}"`,
  }

  const payload = cloneDeep({
    expected_revision: configurationRevision.value,
    signing_flow_enabled: enabled.value,
    notify_respondent: notifyRespondent.value,
    send_signed_copy: sendSignedCopy.value,
    respondent_outcome_email: respondentOutcomeEmail.value,
    respondent_email_field_id: respondentEmailFieldValue.value,
    // Switching the rule off has to clear it, not merely hide it. A stored
    // rule the owner can no longer see would go on deciding which responses
    // get routed.
    start_conditions: conditional.value ? startConditions.value : null,
    steps: steps.value.map(({ _key, ...step }) => step),
  })

  signingApi.steps.update(formId, payload)
    .then((response) => {
      if (!isCurrentConfiguration(formId, version)) return
      if (!isConfigurationResponse(response) || response.definition_revision < payload.expected_revision) {
        loadedFormId.value = null
        configurationError.value = t('editor.signing.save_unconfirmed')
        return
      }
      reconcileRelatedDefinition(props.form, submitted, {
        ...response,
        signing_flow_settings: {
          ...submitted.signing_flow_settings,
          notify_respondent: response.notify_respondent,
          start_conditions: response.start_conditions,
          ...roundEndSettings(response),
        },
      })
      applyConfig(response)
      configurationRevision.value = response.definition_revision
      savedAt.value = Date.now()
      alert.success(t('editor.signing.saved'))
    })
    .catch((error) => {
      if (!isCurrentConfiguration(formId, version)) return
      if (isFormRevisionFailure(error)) {
        configurationConflict.value = true
        generalError.value = t('editor.save_errors.failure_conflict')
        return
      }
      if (handlePlanLimitError(error)) return
      fieldErrors.value = error?.data?.errors || {}

      const stepsError = fieldErrors.value.steps

      generalError.value = Array.isArray(stepsError)
        ? stepsError[0]
        : (readableServerMessage(error, { locale: locale.value }) ?? t('editor.signing.save_failed'))
    })
    .finally(() => {
      if (isCurrentConfiguration(formId, version)) saving.value = false
    })
}

watch(() => props.form?.id, load, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => {
  disposed = true
  configurationVersion += 1
})
</script>
