<template>
  <UModal
    v-model:open="isOpen"
    :title="t('workspaces.invite_user.modal_title')"
    :close="{ 'aria-label': t('common.close') }"
    :content="{
      onPointerDownOutside: (event) => { if (event.target?.closest('.crisp-client')) {return event.preventDefault()}}
    }"
  >
    <template #title>
      <span class="inline-flex flex-wrap items-center gap-2">
        {{ t('workspaces.invite_user.modal_title') }}
        <ProTag
          feature="team_invites"
          scenario="team_seats"
          :allowed="canInviteTeamMembers"
          :interactive="false"
        />
      </span>
    </template>

    <template #actions>
      <UButton
        v-if="crisp.isEnabled"
        color="neutral"
        variant="outline"
        icon="i-heroicons-question-mark-circle"
        size="sm"
        @click="crisp.openHelpdeskArticle('how-to-invite-users-team-members-to-my-workspace-qyw16g')"
      >
        {{ t('common.help') }}
      </UButton>
    </template>

    <template #body>
      <template v-if="paidPlansEnabled && (!hasActiveLicense || workspace?.account_seat_usage)">
        <UAlert
          v-if="canInviteTeamMembers && seatsAreBilled"
          :icon="nextSeatIsBilled ? 'i-heroicons-credit-card' : 'i-heroicons-information-circle'"
          color="primary"
          variant="subtle"
          class="mb-4"
          :title="seatNoticeTitle"
        >
          <template #description>
            {{ t('workspaces.invite_user.billing_notice_prefix', {
              included: includedSeats,
              monthly: extraSeatMonthly,
              yearly: extraSeatYearly,
            }) }}
            <NuxtLink
              target="_blank"
              class="underline cursor-pointer"
              @click="openBilling"
            >
              {{ t('workspaces.invite_user.billing_link') }}
            </NuxtLink>
            {{ t('workspaces.invite_user.billing_notice_middle') }}
            <NuxtLink
              target="_blank"
              class="underline"
              :to="{name:'pricing'}"
            >
              {{ t('workspaces.invite_user.pricing_link') }}
            </NuxtLink>
            {{ t('workspaces.invite_user.billing_notice_suffix') }}
            <p class="mt-2">
              {{ t('workspaces.invite_user.pending_seats_notice') }}
            </p>
          </template>
        </UAlert>
        <UAlert
          v-else-if="!canInviteTeamMembers"
          icon="i-heroicons-user-group-20-solid"
          class="mb-4"
          color="warning"
          variant="subtle"
          :title="t('workspaces.invite_user.plan_required_title', { plan: teamPlanLabel })"
          :description="t('workspaces.invite_user.plan_required_description')"
          :actions="[{
            label: t('workspaces.invite_user.plan_required_cta', { plan: teamPlanLabel }),
            color: 'warning',
            variant: 'solid',
            onClick: requestTeamUpgrade
          }]"
        />
      </template>

      <PlanFeatureGate
        feature="team_invites"
        scenario="team_seats"
        :allowed="canInviteTeamMembers || !canManageMembers"
        :label="t('workspaces.invite_user.submit')"
        :upgrade-modal-title="t('dashboard.workspace.upgrade_invite_title')"
        :upgrade-modal-description="t('workspaces.invite_user.upgrade_description', { plan: teamPlanLabel })"
      >
        <VForm
          size="sm"
          class="my-2"
          @submit.prevent="addUser"
        >
          <TextInput
            :form="inviteUserForm"
            name="email"
            dir="ltr"
            :label="t('workspaces.invite_user.email_label')"
            :required="true"
            :disabled="!canManageMembers"
            :placeholder="t('workspaces.invite_user.email_placeholder')"
          />
          <FlatSelectInput
            :key="canInviteTeamMembers"
            :form="inviteUserForm"
            name="role"
            :options="roleOptions"
            :disabled="!canManageMembers"
            :placeholder="t('workspaces.invite_user.role_placeholder')"
            :label="t('workspaces.invite_user.role_label')"
            :required="true"
          />
          <div class="flex justify-center mt-4">
            <UButton
              type="submit"
              :disabled="!canManageMembers"
              :loading="inviteUserMutation.isPending.value"
              icon="i-heroicons-envelope"
            >
              {{ t('workspaces.invite_user.submit') }}
            </UButton>
          </div>
        </VForm>
      </PlanFeatureGate>
    </template>
  </UModal>
</template>

<script setup>
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { readableServerMessage } from '~/lib/server-message.js'
import { extractEmailVerificationPayload, showEmailVerificationNotice } from '~/composables/useEmailVerificationRequired'
const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  }
})

const { t } = useI18n()
const { data: user } = useAuth().user()
const { addUser: addUserMutation } = useWorkspaceUsers()

// Local computed for active license check
const hasActiveLicense = computed(() => {
  return user.value !== null && user.value !== undefined && user.value.active_license !== null
})
const crisp = useCrisp()
const { current: workspace, currentId: workspaceId } = useCurrentWorkspace()
const canManageMembers = computed(() => workspace.value?.is_admin ?? false)
const alert = useAlert()

const emit = defineEmits(['update:modelValue', 'user-added'])

const roleOptions = computed(() => [
  { name: t('workspaces.invite_user.roles.user'), value: 'user' },
  { name: t('workspaces.invite_user.roles.admin'), value: 'admin' },
  { name: t('workspaces.invite_user.roles.readonly'), value: 'readonly' }
])

// Modal state
const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

let inviteSession = 0
watch(() => props.modelValue, (open) => {
  if (open) inviteSession += 1
}, { immediate: true })

// Create mutation during setup
const inviteUserMutation = addUserMutation(workspaceId)

// Methods
const closeModal = () => {
  isOpen.value = false
}

const {
  isAllowed: canInviteTeamMembers,
  minimumPlanLabel: teamPlanLabel,
  requestUpgrade: requestTeamUpgrade,
} = usePlanFeatureGate('team_invites', {
  scenario: 'team_seats',
  modalTitle: () => t('dashboard.workspace.upgrade_invite_title'),
  modalDescription: () => t('workspaces.invite_user.upgrade_description', { plan: teamPlanLabel.value }),
})

const paidPlansEnabled = ref(useFeatureFlag('billing.enabled'))

// The seat charge is quoted from the same matrix the backend bills against,
// rather than typed into the copy: this notice sits at the exact moment a
// customer commits to a seat, so a stale number here is a mis-quoted price.
const { limit } = useWorkspaceAbilities()
const { extraSeatPrice, currencySymbol } = usePlanMatrix()

const includedSeats = computed(() => workspace.value?.account_seat_usage === undefined
  ? limit('included_seats')
  : workspace.value.account_seat_usage?.included)
// A null bundle means unlimited seats, so nothing is billed and the notice
// would be a false warning. Guarded explicitly because Number(null) is 0,
// which reads as a perfectly finite bundle of zero seats.
const seatsAreBilled = computed(() => {
  const seats = includedSeats.value
  return seats !== null && seats !== undefined && Number.isFinite(Number(seats))
})

// Billing counts active memberships across the billing owner's account.
// Invitations do not reserve seats; a workspace-local count cannot quote it.
const usedSeats = computed(() => workspace.value?.account_seat_usage?.used)
const remainingIncludedSeats = computed(
  () => Math.max(Number(includedSeats.value) - Number(usedSeats.value), 0),
)
const seatCountsKnown = computed(
  () => typeof usedSeats.value === 'number' && Number.isFinite(usedSeats.value),
)
const nextSeatIsBilled = computed(
  () => seatCountsKnown.value && remainingIncludedSeats.value <= 0,
)
const seatNoticeTitle = computed(() => {
  if (!seatCountsKnown.value) return t('workspaces.invite_user.billing_notice_title_unknown')
  return nextSeatIsBilled.value
    ? t('workspaces.invite_user.billing_notice_title')
    : t('workspaces.invite_user.billing_notice_title_included', { remaining: remainingIncludedSeats.value })
})
const extraSeatMonthly = computed(() => `${currencySymbol.value}${extraSeatPrice.value.monthly}`)
const extraSeatYearly = computed(() => `${currencySymbol.value}${extraSeatPrice.value.yearly}`)

const inviteUserForm = useForm({
  email: '',
  role: 'user'
})

watch([workspaceId, canManageMembers], ([id, canManage], [previousId]) => {
  if (id === previousId && canManage) return

  inviteSession += 1
  inviteUserForm.reset()
  if (isOpen.value) {
    closeModal()
    alert.warning(id !== previousId
      ? t('workspaces.settings.members.workspace_changed')
      : t('workspaces.settings.members.permissions_changed'))
  }
})

const openBilling = () => {
  closeModal()
  useAppModals().openUserSettings('billing')
}

const addUser = () => {
  if (!workspaceId.value) return
  if (!canManageMembers.value) {
    closeModal()
    alert.warning(t('workspaces.settings.members.permissions_changed'))
    return
  }
  if (!canInviteTeamMembers.value) {
    requestTeamUpgrade()
    return
  }

  const requestSession = inviteSession
  inviteUserMutation.mutateAsync({
    workspaceId: workspaceId.value,
    email: inviteUserForm.email,
    role: inviteUserForm.role
  }).then((data) => {
    alert.success(data.message || t('workspaces.invite_user.success'))
    if (requestSession === inviteSession) {
      inviteUserForm.reset()
      emit('user-added')
      closeModal()
    }
  }).catch((error) => {
    // Plan-limit hard block (e.g. `team_seats` exhausted): the invite
    // mutation's composed onError already opened the scenario upgrade
    // modal — swallow here to avoid stacking a generic toast on top.
    if (isPlanLimitError(error)) {
      handlePlanLimitError(error)
      return
    }
    // An account that never verified its email cannot let anyone in; the
    // notice offers to resend the verification email.
    const verification = extractEmailVerificationPayload(error)
    if (verification) {
      showEmailVerificationNotice(verification, { title: t('account_verification.invite_members.title') })
      return
    }
    alert.error(readableServerMessage(error) || t('workspaces.invite_user.error'))
  })
}
</script>
