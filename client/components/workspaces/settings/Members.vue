<template>
  <div class="space-y-4">
    <div class="flex flex-col flex-wrap items-start justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h3 class="text-lg font-medium text-neutral-900">{{ t('workspaces.settings.members.title') }}</h3>
        <p class="mt-1 text-sm text-neutral-500">
          {{ t('workspaces.settings.members.description') }}
        </p>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <UButton
          v-if="canManageMembers"
          :label="t('workspaces.settings.members.invite')"
          icon="i-heroicons-user-plus-20-solid"
          :loading="isLoadingData"
          @click="openInviteUserModal"
        >
          <template #trailing>
            <ProTag
              feature="team_invites"
              :allowed="canInviteTeamMembers"
              :interactive="false"
            />
          </template>
        </UButton>
      </div>
    </div>

    <DashboardErrorState
      v-if="hasLoadError"
      data-testid="workspace-members-load-error"
      :title="t('workspaces.settings.members.load_error_title')"
      :loading="isRefreshingData"
      @retry="refreshMembers"
    />
    <UTable
      v-else
      class="w-full"
      :loading="isLoadingData"
      :data="combinedUsers"
      :columns="tableColumns"
      v-model:column-pinning="columnPinning"
    >
      <template #role-cell="{ row: { original: item } }">
        {{ roleLabels[item.role] || item.role }}
      </template>
      <template #actions-cell="{ row: { original: item } }">
        <div class="space-x-2 flex justify-center">
          <template v-if="item.type == 'user'">
            <p
              v-if="item.is_current_user"
              class="text-neutral-500 text-center text-sm"
            >
              -
            </p>
            <div v-else class="flex items-center gap-1">
              <UTooltip :text="t('workspaces.settings.members.tooltips.edit')">
                <UButton
                  icon="i-heroicons-pencil-square"
                  :aria-label="t('workspaces.settings.members.tooltips.edit')"
                  color="primary"
                  variant="soft"
                  size="xs"
                  square
                  @click="editUser(item)"
                />
              </UTooltip>
              <UTooltip :text="t('workspaces.settings.members.tooltips.remove')">
                <UButton
                  v-if="item.type == 'user'"
                  color="error" 
                  variant="soft"
                  icon="i-heroicons-trash"
                  :aria-label="t('workspaces.settings.members.tooltips.remove')"
                  size="xs"
                  square
                  :loading="removeMutation.isPending.value"
                  @click="removeUserHandler(item)"
                />
              </UTooltip>
            </div>
          </template>
          <div
            v-else-if="item.type == 'invitee'"
            class="flex items-center gap-1"
          >
            <UTooltip :text="t('workspaces.settings.members.tooltips.resend')">
              <UButton
                icon="i-heroicons-envelope"
                :aria-label="t('workspaces.settings.members.tooltips.resend')"
                color="neutral"
                variant="soft"
                size="xs"
                :loading="resendMutation.isPending.value"
                @click="resendInviteHandler(item)"
              />
            </UTooltip>
            <UTooltip :text="t('workspaces.settings.members.tooltips.cancel')">
              <UButton
                icon="i-heroicons-x-mark"
                :aria-label="t('workspaces.settings.members.tooltips.cancel')"
                color="error"
                variant="soft"
                size="xs"
                :loading="cancelMutation.isPending.value"
                @click="cancelInviteHandler(item)"
              />
            </UTooltip>
          </div>
        </div>
      </template>
    </UTable>

    <UModal
      v-model:open="showEditUserModal"
      @close="showEditUserModal = false"
      :title="t('workspaces.settings.members.edit_role_title')"
    > 
      <template #body>
        <form
          @submit.prevent="updateUserRole"
        >
          <div>
            <FlatSelectInput
              :form="editUserForm"
              name="role"
              :label="t('workspaces.settings.members.new_role_label', { name: selectedUser?.name ?? '' })"
              :options="roleOptions"
              option-key="value"
              display-key="name"
            />
          </div>

          <div class="flex justify-center mt-4">
            <UButton
              type="submit"
              :loading="updateMutation.isPending.value"
            >
              {{ t('workspaces.settings.members.save_role') }}
            </UButton>
          </div>
        </form>
      </template>
    </UModal>

    <WorkspacesSettingsInviteUser
      v-if="canManageMembers"
      v-model="showInviteUserModal"
      @user-added="handleUserAdded"
    />
  </div>
</template>

<script setup>
import ProTag from '~/components/app/ProTag.vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import WorkspacesSettingsInviteUser from '~/components/workspaces/settings/InviteUser.vue'
import { readableServerMessage } from '~/lib/server-message.js'

const { t } = useI18n()

// Composables
const { 
  users, 
  invites, 
  updateUserRole: updateUserRoleMutation, 
  removeUser: removeUserMutation,
  resendInvite: resendInviteMutation,
  cancelInvite: cancelInviteMutation
} = useWorkspaceUsers()

const alert = useAlert()
const { current: workspace, currentId: workspaceId } = useCurrentWorkspace()
const canManageMembers = computed(() => workspace.value?.is_admin ?? false)
const {
  isAllowed: canInviteTeamMembers,
  requestUpgrade: requestTeamUpgrade,
} = usePlanFeatureGate('team_invites', {
  scenario: 'team_seats',
  modalTitle: () => t('dashboard.workspace.upgrade_invite_title'),
})
const auth = useAuth()

// Get current user
const { data: user } = auth.user()

// Reactive state
const showEditUserModal = ref(false)
const showInviteUserModal = ref(false)
const selectedUser = ref(null)
let editSession = 0
const editUserForm = useForm({
  role: 'user'
})

watch([workspaceId, canManageMembers], ([id, canManage], [previousId]) => {
  if (id === previousId && canManage) return

  editSession += 1
  selectedUser.value = null
  editUserForm.reset()
  const wasEditing = showEditUserModal.value
  const wasInviting = !canManage && showInviteUserModal.value
  showEditUserModal.value = false
  if (wasInviting) showInviteUserModal.value = false
  if (wasEditing || wasInviting) {
    alert.warning(id !== previousId
      ? t('workspaces.settings.members.workspace_changed')
      : t('workspaces.settings.members.permissions_changed'))
  }
})

const roleOptions = computed(() => [
  { name: t('workspaces.invite_user.roles.user'), value: 'user' },
  { name: t('workspaces.invite_user.roles.admin'), value: 'admin' },
  { name: t('workspaces.invite_user.roles.readonly'), value: 'readonly' },
])
const roleLabels = computed(() => Object.fromEntries(
  roleOptions.value.map(option => [option.value, option.name])
))

// Create all mutations during setup
const updateMutation = updateUserRoleMutation(workspaceId)
const removeMutation = removeUserMutation(workspaceId)
const resendMutation = resendInviteMutation(workspaceId)
const cancelMutation = cancelInviteMutation(workspaceId)

// Column pinning state
const columnPinning = ref({
  left: [],
  right: ['actions']
})

// Get workspace users and invites reactively
const {
  data: workspaceUsers,
  isLoading: isLoadingUsers,
  isError: isUsersError,
  isFetching: isFetchingUsers,
  refetch: refetchUsers,
} = users(workspaceId)
const {
  data: workspaceInvites,
  isLoading: isLoadingInvites,
  isError: isInvitesError,
  isFetching: isFetchingInvites,
  refetch: refetchInvites,
} = invites(workspaceId, {
  enabled: computed(() => !!workspaceId.value && canManageMembers.value),
})

// Combined loading state
const isLoadingData = computed(() =>
  (isLoadingUsers?.value || (canManageMembers.value && isLoadingInvites?.value)) ?? false)
const hasLoadError = computed(() => isUsersError.value || (canManageMembers.value && isInvitesError.value))
const isRefreshingData = computed(() => isFetchingUsers.value || (canManageMembers.value && isFetchingInvites.value))
const refreshMembers = () => Promise.all([
  refetchUsers(),
  ...(canManageMembers.value ? [refetchInvites()] : []),
])

// Transform and combine data reactively
const combinedUsers = computed(() => {
  const users = workspaceUsers?.value || []
  const invites = canManageMembers.value ? workspaceInvites?.value || [] : []

  // Transform users
  const transformedUsers = users.map(d => ({
    ...d,
    id: d.id,
    is_current_user: d.id === user?.value?.id,
    name: d.name,
    email: d.email,
    status: 'accepted',
    role: d.pivot?.role,
    type: 'user'
  }))

  // Transform invites (exclude accepted ones)
  const transformedInvites = invites
    .filter(i => i.status !== 'accepted')
    .map(i => ({
      ...i,
      name: t('workspaces.settings.members.invitee_name'),
      email: i.email,
      status: i.status,
      type: 'invitee'
    }))

  return [...transformedUsers, ...transformedInvites]
})

// Table columns configuration
const tableColumns = computed(() => {
  return [
    {
      id: 'name',
      accessorKey: 'name',
      header: t('workspaces.settings.members.columns.name')
    },
    {
      id: 'email',
      accessorKey: 'email',
      header: t('workspaces.settings.members.columns.email')
    },
    {
      id: 'role',
      accessorKey: 'role',
      header: t('workspaces.settings.members.columns.role')
    },
    ...(canManageMembers.value ? [
      {
        id: 'actions',
        header: '',
      }] : [])
  ]
})

// User management handlers
const editUser = (user) => {
  editSession += 1
  selectedUser.value = user
  editUserForm.role = selectedUser.value.pivot?.role || selectedUser.value.role
  showEditUserModal.value = true
}

const updateUserRole = () => {
  if (!workspaceId.value || !selectedUser.value?.id) return

  const requestSession = editSession
  updateMutation.mutateAsync({
    workspaceId: workspaceId.value,
    userId: selectedUser.value.id,
    data: { role: editUserForm.role }
  }).then((data) => {
    alert.success(data.message || t('workspaces.settings.members.role_updated'))
    if (requestSession === editSession) showEditUserModal.value = false
  }).catch((error) => {
    alert.error(readableServerMessage(error) || t('workspaces.settings.members.role_update_error'))
  })
}

const removeUserHandler = (user) => {
  if (!workspaceId.value) return

  const target = { workspaceId: workspaceId.value, userId: user.id }
  alert.confirm(t('workspaces.settings.members.remove_confirm', { name: user.name }), () => {
    removeMutation.mutateAsync(target).then(() => {
      alert.success(t('workspaces.settings.members.remove_success'))
    }).catch((error) => {
      alert.error(readableServerMessage(error) || t('workspaces.settings.members.remove_error'))
    })
  })
}

// Invite management handlers  
const resendInviteHandler = (invite) => {
  if (!workspaceId.value) return

  const target = { workspaceId: workspaceId.value, inviteId: invite.id }
  alert.confirm(t('workspaces.settings.members.resend_confirm'), () => {
    resendMutation.mutateAsync(target).then(() => {
      alert.success(t('workspaces.settings.members.resend_success'))
    }).catch((error) => {
      alert.error(readableServerMessage(error) || t('workspaces.settings.members.resend_error'))
    })
  })
}

const cancelInviteHandler = (invite) => {
  if (!workspaceId.value) return

  const target = { workspaceId: workspaceId.value, inviteId: invite.id }
  alert.confirm(t('workspaces.settings.members.cancel_confirm'), () => {
    cancelMutation.mutateAsync(target).then(() => {
      alert.success(t('workspaces.settings.members.cancel_success'))
    }).catch((error) => {
      alert.error(readableServerMessage(error) || t('workspaces.settings.members.cancel_error'))
    })
  })
}

// Handle user added event from invite modal
const openInviteUserModal = () => {
  if (!canManageMembers.value) {
    alert.warning(t('workspaces.settings.members.permissions_changed'))
    return
  }
  if (!canInviteTeamMembers.value) {
    requestTeamUpgrade()
    return
  }
  showInviteUserModal.value = true
}

const handleUserAdded = () => {
  // TanStack Query will automatically update the cache, no manual refresh needed
  showInviteUserModal.value = false
}
</script> 