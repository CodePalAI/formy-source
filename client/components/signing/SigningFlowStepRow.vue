<template>
  <div class="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-700 dark:bg-neutral-900">
    <div class="flex items-start gap-3">
      <span
        class="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
      >
        {{ index + 1 }}
      </span>

      <div class="min-w-0 grow space-y-3">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField
            :label="$t('editor.signing.step_label')"
            :error="errors.label"
          >
            <UInput
              :model-value="step.label"
              :dir="fieldDir(step.label)"
              :placeholder="$t('editor.signing.step_label_placeholder')"
              @update:model-value="emitPatch({ label: $event })"
            />
          </UFormField>

          <UFormField
            :label="$t('editor.signing.step_action')"
            :help="actionHelp"
            :error="errors.action"
          >
            <USelect
              :model-value="step.action"
              :items="actionOptions"
              value-key="value"
              @update:model-value="emitPatch({ action: $event })"
            />
          </UFormField>
        </div>

        <!--
          "חתימה וחותמת": the signer adds their company stamp and signs over
          it. Sold with uploads, since the stamp is an image they bring. A
          step that already asks for one can always be turned back off.
        -->
        <UFormField
          v-if="step.action === 'sign'"
          :help="stampHelp"
          :error="errors.stamp"
          data-testid="signing-step-stamp"
        >
          <template #label>
            <span class="inline-flex items-center gap-1.5">
              {{ $t('editor.signing.stamp') }}
              <ProTag
                feature="file_upload"
                scenario="signature_stamp"
                :allowed="stampAllowed"
                :workspace="workspace"
                :interactive="false"
              />
            </span>
          </template>
          <PlanFeatureGate
            feature="file_upload"
            scenario="signature_stamp"
            :allowed="stampAllowed || stampMode !== 'off'"
            :workspace="workspace"
            :label="$t('editor.signing.stamp')"
            :upgrade-modal-title="$t('plan_limits.scenarios.signature_stamp.title')"
            :upgrade-modal-description="$t('plan_limits.scenarios.signature_stamp.description')"
          >
            <USelect
              :model-value="stampMode"
              :items="stampOptions"
              value-key="value"
              class="w-full sm:w-64"
              @update:model-value="onStampChange"
            />
          </PlanFeatureGate>
        </UFormField>

        <UFormField :label="$t('editor.signing.recipient_source')">
          <URadioGroup
            :model-value="step.assignment_mode"
            :items="assignmentOptions"
            value-key="value"
            @update:model-value="onModeChange"
          />
        </UFormField>

        <div
          v-if="step.assignment_mode === 'fixed'"
          class="grid gap-3 sm:grid-cols-2"
        >
          <UFormField
            :label="$t('editor.signing.recipient_email')"
            :error="errors.assigned_email"
            required
          >
            <UInput
              :model-value="step.assigned_email"
              type="email"
              dir="ltr"
              placeholder="manager@company.co.il"
              @update:model-value="emitPatch({ assigned_email: $event })"
            />
          </UFormField>
          <UFormField
            :label="$t('editor.signing.recipient_name')"
            :error="errors.assigned_name"
          >
            <UInput
              :model-value="step.assigned_name"
              :dir="fieldDir(step.assigned_name)"
              @update:model-value="emitPatch({ assigned_name: $event })"
            />
          </UFormField>
        </div>

        <div
          v-else
          class="space-y-3"
        >
          <UFormField
            :label="$t('editor.signing.recipient_field')"
            :help="$t('editor.signing.recipient_field_help')"
            :error="errors.assigned_field_id"
            required
          >
            <USelect
              :model-value="step.assigned_field_id"
              :items="fieldOptions"
              value-key="value"
              :placeholder="$t('editor.signing.recipient_field_placeholder')"
              @update:model-value="emitPatch({ assigned_field_id: $event })"
            />
            <template
              v-if="!emailFields.length"
              #help
            >
              <span class="text-amber-600">{{ $t('editor.signing.no_email_fields') }}</span>
            </template>
          </UFormField>

          <!--
            "A second owner, if there is one." A step whose person comes from
            an answer can be left out when that answer is blank, so one form
            serves a document with one signer and a document with four. Only
            blank counts: a mistyped address still stops the round rather
            than quietly dropping somebody who was meant to sign.
          -->
          <div
            v-if="step.assignment_mode === 'from_field'"
            data-testid="signing-step-optional"
          >
            <ToggleSwitchInput
              :name="`signing_step_${index}_optional`"
              :model-value="step.is_optional === true"
              :label="$t('editor.signing.optional_step')"
              :help="$t('editor.signing.optional_step_help')"
              @update:model-value="emitPatch({ is_optional: $event === true })"
            />
            <p
              v-if="step.is_optional && selectedFieldRequired"
              class="mt-1 flex items-start gap-1.5 text-xs leading-5 text-amber-700 dark:text-amber-300"
              data-testid="signing-step-optional-required-field"
            >
              <UIcon
                name="i-heroicons-exclamation-triangle"
                class="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{{ $t('editor.signing.optional_step_required_field') }}</span>
            </p>
            <p
              v-if="errors.is_optional"
              class="mt-1 text-xs text-red-600"
              role="alert"
            >
              {{ errors.is_optional }}
            </p>
          </div>
        </div>

        <!--
          Delivery channel. Only offered for steps that are actually asked for
          something: a cc recipient gets a copy for their records, and paying
          to WhatsApp somebody a document they need take no action on is spend
          without a purpose.
        -->
        <template v-if="requiresAction">
          <UFormField
            :label="$t('editor.signing.delivery_channel')"
            :help="$t('editor.signing.delivery_channel_help')"
            :error="errors.delivery_channel"
          >
            <template #label>
              <span class="inline-flex items-center gap-1.5">
                {{ $t('editor.signing.delivery_channel') }}
                <ProTag
                  v-if="usesPhone && !channelNeedsSetup"
                  feature="phone_delivery"
                  :allowed="phoneDeliveryAllowed"
                  :workspace="workspace"
                  :interactive="false"
                />
              </span>
            </template>
            <USelect
              v-model:open="channelMenuOpen"
              :model-value="step.delivery_channel || 'email'"
              :items="channelOptions"
              value-key="value"
              @update:model-value="onChannelChange"
            >
              <template #item-trailing="{ item }">
                <ProTag
                  v-if="item.value !== 'email' && channelAvailability[item.value]"
                  feature="phone_delivery"
                  :allowed="phoneDeliveryAllowed"
                  :workspace="workspace"
                  :interactive="false"
                />
              </template>
            </USelect>
          </UFormField>

          <!--
            Unconfigured channels stay selectable rather than disappearing.
            Hiding them leaves an owner comparing us with a competitor that
            advertises WhatsApp and concluding we cannot do it; saying "this
            needs setting up" tells them who to ask.
          -->
          <UAlert
            v-if="channelNeedsSetup"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="$t('editor.signing.channel_unconfigured')"
            :description="$t('editor.signing.channel_unconfigured_help')"
          />

          <PlanFeatureGate
            v-if="usesPhone"
            feature="phone_delivery"
            :allowed="phoneDeliveryAllowed || channelNeedsSetup"
            :workspace="workspace"
            :label="$t('editor.signing.delivery_channel')"
          >
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField
              :label="$t('editor.signing.recipient_phone')"
              :help="$t('editor.signing.recipient_phone_help')"
              :error="errors.assigned_phone"
              :required="!step.assigned_phone_field_id"
            >
              <UInput
                :model-value="step.assigned_phone"
                type="tel"
                inputmode="tel"
                autocomplete="tel"
                dir="ltr"
                class="text-start"
                placeholder="052-234-5678"
                :disabled="Boolean(step.assigned_phone_field_id)"
                @update:model-value="emitPatch({ assigned_phone: $event })"
              />
            </UFormField>

            <UFormField
              :label="$t('editor.signing.recipient_phone_field')"
              :help="$t('editor.signing.recipient_phone_field_help')"
              :error="errors.assigned_phone_field_id"
            >
              <USelect
                :model-value="step.assigned_phone_field_id"
                :items="phoneFieldOptions"
                value-key="value"
                :placeholder="$t('editor.signing.recipient_phone_field_placeholder')"
                @update:model-value="onPhoneFieldChange"
              />
            </UFormField>
          </div>
          </PlanFeatureGate>
        </template>

        <UCheckbox
          v-if="requiresAction"
          :model-value="step.require_identity_verification"
          :label="$t('editor.signing.require_otp')"
          :description="$t('editor.signing.require_otp_help')"
          @update:model-value="emitPatch({ require_identity_verification: $event })"
        />
        <!--
          Disclosed here because it spends credits the owner did not
          otherwise opt into: a code mailed to an inbox several signers share
          would reach all of them, so it goes to the signer's own phone.
        -->
        <p
          v-if="requiresAction && step.require_identity_verification"
          class="flex items-start gap-1 ps-6 text-xs text-neutral-500"
          data-testid="signing-step-otp-shared-note"
        >
          <UIcon
            name="i-heroicons-information-circle"
            class="mt-0.5 h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          />
          <span>{{ $t('editor.signing.otp_shared_email_sms_note') }}</span>
        </p>

        <UCollapsible v-if="requiresAction">
          <UButton
            color="neutral"
            variant="link"
            size="xs"
            trailing-icon="i-heroicons-chevron-down"
            class="px-0"
          >
            {{ $t('editor.signing.advanced') }}
          </UButton>

          <template #content>
            <div class="space-y-3 pt-3">
              <UFormField
                :label="$t('editor.signing.recipient_language')"
                :help="$t('editor.signing.recipient_language_help')"
              >
                <USelect
                  :model-value="step.assigned_locale"
                  :items="localeOptions"
                  value-key="value"
                  @update:model-value="emitPatch({ assigned_locale: $event })"
                />
              </UFormField>

              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField
                  :label="$t('editor.signing.reminder_hours')"
                  :error="errors.reminder_after_hours"
                >
                  <UInput
                    :model-value="step.reminder_after_hours"
                    type="number"
                    dir="ltr"
                    min="1"
                    @update:model-value="emitPatch({ reminder_after_hours: toNumber($event) })"
                  />
                </UFormField>
                <UFormField
                  :label="$t('editor.signing.expiry_hours')"
                  :error="errors.expires_after_hours"
                >
                  <UInput
                    :model-value="step.expires_after_hours"
                    type="number"
                    dir="ltr"
                    min="1"
                    @update:model-value="emitPatch({ expires_after_hours: toNumber($event) })"
                  />
                </UFormField>
              </div>

              <UCheckbox
                :model-value="step.can_request_changes"
                :label="$t('editor.signing.can_request_changes')"
                @update:model-value="emitPatch({ can_request_changes: $event })"
              />
            </div>
          </template>
        </UCollapsible>
      </div>

      <div class="flex shrink-0 flex-col gap-1">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-heroicons-chevron-up"
          class="min-h-11 min-w-11 justify-center"
          :disabled="!canMoveUp"
          :aria-label="$t('editor.signing.move_up')"
          @click="emit('move-up')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-heroicons-chevron-down"
          class="min-h-11 min-w-11 justify-center"
          :disabled="!canMoveDown"
          :aria-label="$t('editor.signing.move_down')"
          @click="emit('move-down')"
        />
        <UButton
          color="error"
          variant="ghost"
          size="xs"
          icon="i-heroicons-trash"
          class="min-h-11 min-w-11 justify-center"
          :aria-label="$t('editor.signing.remove_step')"
          @click="emit('remove')"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import ProTag from '~/components/app/ProTag.vue'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ToggleSwitchInput from '~/components/forms/core/ToggleSwitchInput.vue'
import { fieldDir } from '~/lib/bidi.js'

/**
 * One stage of the chain.
 *
 * Reordering is done with buttons rather than drag alone: a chain's order is
 * its legal meaning, and drag-only reordering cannot be operated by keyboard
 * or screen reader.
 */
const props = defineProps({
  step: { type: Object, required: true },
  index: { type: Number, required: true },
  emailFields: { type: Array, default: () => [] },
  phoneFields: { type: Array, default: () => [] },
  errors: { type: Object, default: () => ({}) },
  canMoveUp: { type: Boolean, default: false },
  canMoveDown: { type: Boolean, default: false },
  workspace: { type: Object, default: undefined },
})

const emit = defineEmits(['update', 'remove', 'move-up', 'move-down'])

const { t } = useI18n()
const { isAllowed: phoneDeliveryAllowed, requestUpgrade: requestPhoneDeliveryUpgrade } = usePlanFeatureGate(
  'phone_delivery',
  { workspace: () => props.workspace },
)
const channelMenuOpen = ref(false)
const { isAllowed: stampAllowed, requestUpgrade: requestStampUpgrade } = usePlanFeatureGate(
  'file_upload',
  {
    workspace: () => props.workspace,
    scenario: 'signature_stamp',
    modalTitle: () => t('plan_limits.scenarios.signature_stamp.title'),
    modalDescription: () => t('plan_limits.scenarios.signature_stamp.description'),
  },
)
const stampMode = computed(() => (['optional', 'required'].includes(props.step.stamp) ? props.step.stamp : 'off'))
const stampOptions = computed(() => [
  { value: 'off', label: t('editor.signing.stamp_off') },
  { value: 'optional', label: t('editor.signing.stamp_optional') },
  { value: 'required', label: t('editor.signing.stamp_required') },
])
// A mode kept from a higher plan is off for signers until the owner upgrades.
const stampHelp = computed(() => {
  if (stampMode.value !== 'off' && !stampAllowed.value) return t('editor.signing.stamp_help_locked')
  if (stampMode.value === 'required') return t('editor.signing.stamp_help_required')
  if (stampMode.value === 'optional') return t('editor.signing.stamp_help_optional')
  return t('editor.signing.stamp_help_off')
})
const onStampChange = (value) => {
  if (value !== 'off' && !stampAllowed.value) {
    requestStampUpgrade()
    return
  }
  emitPatch({ stamp: value })
}

const emitPatch = (patch) => {
  const editsPhone = 'assigned_phone' in patch || 'assigned_phone_field_id' in patch
  if (editsPhone && usesPhone.value && patch.delivery_channel !== 'email'
    && !guardPhoneChannel(props.step.delivery_channel)) return
  emit('update', patch)
}

const toNumber = (value) => {
  if (value === '' || value === null || value === undefined) return null

  const parsed = Number(value)

  return Number.isFinite(parsed) ? parsed : null
}

const actionOptions = computed(() => [
  { value: 'approve', label: t('editor.signing.action_approve') },
  { value: 'sign', label: t('editor.signing.action_sign') },
  { value: 'acknowledge', label: t('editor.signing.action_acknowledge') },
  { value: 'cc', label: t('editor.signing.action_cc') },
])

const assignmentOptions = computed(() => [
  { value: 'fixed', label: t('editor.signing.mode_fixed') },
  { value: 'from_field', label: t('editor.signing.mode_from_field') },
])

const localeOptions = computed(() => [
  { value: null, label: t('editor.signing.language_default') },
  { value: 'he', label: t('editor.signing.language_he') },
  { value: 'en', label: t('editor.signing.language_en') },
])

const fieldOptions = computed(() =>
  props.emailFields.map((field) => ({ value: field.id, label: field.name })),
)

// An optional step is skipped only when its answer is blank, and a required
// field is never blank — so the switch would silently do nothing. Saying so
// is cheaper than an owner wondering why their "optional" signer was asked.
const selectedFieldRequired = computed(() =>
  props.emailFields.some((field) => field.id === props.step.assigned_field_id && field.required === true),
)

const requiresAction = computed(() => props.step.action !== 'cc')

// The one thing an owner must understand before choosing: only a signature
// costs them a credit. Saying so here is what stops a three-manager approval
// chain being priced like three signatures by accident.
const actionHelp = computed(() =>
  props.step.action === 'sign'
    ? t('editor.signing.action_sign_help')
    : t('editor.signing.action_other_help'),
)

const onModeChange = (mode) => {
  emitPatch(
    mode === 'from_field'
      ? { assignment_mode: mode, assigned_email: '' }
      : { assignment_mode: mode, assigned_field_id: null },
  )
}

// Which channels this deployment can actually send on.
//
// The reactive variant, not the snapshot one: flags arrive via SSR but are
// refreshed by invalidateFlags(), and a builder that had already rendered
// would otherwise keep showing "needs setting up" after the deploy that set
// it up. Defaults to true so the selector does not flicker from enabled to
// warning while the payload is still in flight.
const smsAvailable = useFeatureFlagRef('messaging.sms', true)
const whatsappAvailable = useFeatureFlagRef('messaging.whatsapp', true)
// Per-channel feature denials are projected by the server for new-style contracts.
// Legacy contract channel values remain positive grants, not rollout denials.
const contractChannels = computed(() => props.workspace?.enterprise?.channels ?? {})

const channelAvailability = computed(() => ({
  email: true,
  sms: props.workspace?.features?.sms === false ? false : contractChannels.value.sms === true || smsAvailable.value !== false,
  whatsapp: props.workspace?.features?.whatsapp === false ? false : contractChannels.value.whatsapp === true || whatsappAvailable.value !== false,
}))

const channelOptions = computed(() => [
  { value: 'email', label: t('editor.signing.channel_email') },
  { value: 'whatsapp', label: t('editor.signing.channel_whatsapp'), onSelect: event => guardPhoneChannel('whatsapp', event) },
  { value: 'sms', label: t('editor.signing.channel_sms'), onSelect: event => guardPhoneChannel('sms', event) },
])

function guardPhoneChannel(channel, event) {
  if (channel === 'email' || !channelAvailability.value[channel] || phoneDeliveryAllowed.value) return true
  event?.preventDefault()
  channelMenuOpen.value = false
  requestPhoneDeliveryUpgrade()
  return false
}

const activeChannel = computed(() => props.step.delivery_channel || 'email')

const usesPhone = computed(() => ['sms', 'whatsapp'].includes(activeChannel.value))

// Selected a channel the server cannot send on. Worth saying plainly: the
// chain will still work, but over email, and an owner who is not told will
// conclude the feature is broken rather than unconfigured.
const channelNeedsSetup = computed(
  () => usesPhone.value && !channelAvailability.value[activeChannel.value],
)

const phoneFieldOptions = computed(() => [
  { value: null, label: t('editor.signing.recipient_phone_field_none') },
  ...props.phoneFields.map((field) => ({ value: field.id, label: field.name })),
])

// Clear the phone when moving back to email so a number left over from an
// earlier edit cannot reappear if the owner changes their mind again — and
// so the server is never asked to store a number for a channel that does not
// use one.
const onChannelChange = (channel) => {
  if (!guardPhoneChannel(channel)) return
  emitPatch(
    channel === 'email'
      ? { delivery_channel: channel, assigned_phone: null, assigned_phone_field_id: null }
      : { delivery_channel: channel },
  )
}

// The two phone sources are mutually exclusive: a fixed number and a field
// would both resolve at send time, and whichever won would be arbitrary.
const onPhoneFieldChange = (fieldId) => {
  emitPatch(
    fieldId
      ? { assigned_phone_field_id: fieldId, assigned_phone: null }
      : { assigned_phone_field_id: null },
  )
}
</script>
