<template>
  <UPopover
    v-model:open="isDropdownOpen"
    v-if="user && workspaces && workspaces.length >= 1"
    :content="content"
    arrow
    v-bind="$attrs"
  >
    <slot :workspace="workspace" />
    
    <template #content>
      <div class="w-60 flex flex-col">
        <!-- Workspace Info Header -->
        <div v-if="workspace" class="p-3 border-b border-neutral-200">
          <div class="flex items-center gap-3">
            <WorkspaceIcon size="size-8" :workspace="workspace" />
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium text-neutral-800 truncate">
                {{ workspace.name }}
              </p>
              <p class="text-xs text-neutral-500">
                {{ workspacePlanText }} • {{ memberCountText }}
              </p>
            </div>
          </div>
          <div class="mt-2 grid grid-cols-1 gap-2">
            <UButton
              icon="i-heroicons-cog-6-tooth"
              size="xs"
              color="neutral"
              variant="outline"
              block
              @click="openSettings"
              :label="$t('dashboard.workspace.settings')"
            />
            <UButton
              v-if="workspace.is_admin"
              icon="i-heroicons-user-plus"
              size="xs"
              color="neutral"
              variant="outline"
              block
              @click="openInviteUserModal"
              :label="$t('dashboard.workspace.invite_members')"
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

        <!-- Workspace List (with ScrollableContainer) -->
        <div v-if="workspaces.length > 1" class="p-1">
          <ScrollableContainer max-height-class="max-h-64" top-fade-height="h-10" bottom-fade-height="h-10">
            <div class="flex flex-col">
              <UButton
                v-for="worksp in workspaces"
                :key="worksp.id"
                class="w-full flex items-center gap-3 p-2 rounded-md text-start"
                color="neutral"
                variant="ghost"
                @click="switchWorkspace(worksp)"
                :label="worksp.name"
                size="sm"
                :trailing-icon="workspace?.id === worksp?.id ? 'i-heroicons-check' : undefined"
              >
                <template #leading>
                  <WorkspaceIcon :workspace="worksp" size="size-5" />
                </template>
              </UButton>
            </div>
          </ScrollableContainer>
        </div>

        <!-- Create Workspace Action -->
        <div v-if="dashboardFullModeEnabled" class="border-t border-neutral-200 p-1">
          <UButton
            class="w-full flex items-center gap-3 p-2 rounded-md hover:bg-neutral-100 transition-colors text-start"
            icon="i-heroicons-plus"
            color="neutral"
            variant="ghost"
            @click="createNewWorkspace"
            :label="$t('dashboard.workspace.create')"
            size="sm"
            data-testid="workspace-create-btn"
          >
            <template #trailing>
              <ProTag
                v-if="minimumCreationPlan"
                scenario="workspaces"
                :plan="minimumCreationPlan"
                :allowed="canCreateWorkspace"
                :interactive="false"
              />
            </template>
          </UButton>
        </div>
      </div>
    </template>
  </UPopover>

  <!-- Create Workspace Modal -->
  <CreateWorkspaceModal
    v-model="showCreateModal"
    @created="onWorkspaceCreated"
    @close="showCreateModal = false"
  />

  <WorkspacesSettingsInviteUser
    v-model="showInviteUserModal"
    @user-added="onUserAdded"
  />
</template>

<script setup>
import { computed, ref } from "vue"
import ProTag from '~/components/app/ProTag.vue'
import WorkspaceIcon from "~/components/workspaces/WorkspaceIcon.vue"
import CreateWorkspaceModal from "~/components/workspaces/CreateWorkspaceModal.vue"
import WorkspacesSettingsInviteUser from '~/components/workspaces/settings/InviteUser.vue'
import ScrollableContainer from '~/components/dashboard/ScrollableContainer.vue'
import { useWorkspaceCreationGate } from '~/components/workspaces/useWorkspaceCreationGate'


defineProps({
  content: {
    type: Object,
    default: () => ({
      side: 'bottom',
      align: 'start'
    })
  }
})

const router = useRouter()
const route = useRoute()
const appStore = useAppStore()
const { t } = useI18n()

const { data: user } = useAuth().user()
const { data: workspaces } = useWorkspaces().list()
const { current: workspace } = useCurrentWorkspace()

// Phase 5b/5e: orthogonal full-product flag + LocalActor bypass so the
// Hebrew dashboard can expose workspace creation without flipping `mvpMode`.
const { enabled: dashboardFullModeEnabled } = useDashboardFullMode()
const { canCreateWorkspace, minimumCreationPlan, requestWorkspaceUpgrade } = useWorkspaceCreationGate()
const {
  isAllowed: canInviteTeamMembers,
  requestUpgrade: requestTeamUpgrade,
} = usePlanFeatureGate('team_invites', {
  scenario: 'team_seats',
  modalTitle: () => t('dashboard.workspace.upgrade_invite_title'),
})

// Extract composable methods in setup context
const { invalidateAll: invalidateForms } = useForms()
const { invalidateAll: invalidateWorkspaces } = useWorkspaces()

// Modal state
const showCreateModal = ref(false)
const showInviteUserModal = ref(false)

// Dropdown state
const isDropdownOpen = ref(false)

// Computed text for workspace plan
// Tier-aware: reflects the workspace's actual plan_tier (free / lite / basic /
// pro / Unlimited) rather than a binary is_pro split, so Lite/Basic
// subscribers don't read as "Pro". Falls back to the free label when the tier
// is missing (e.g. a stale payload).
const PLAN_TEXT_KEY = {
  free: 'free_plan',
  lite: 'lite_plan',
  basic: 'basic_plan',
  pro: 'pro_plan',
  enterprise: 'enterprise_plan'
}
const workspacePlanText = computed(() => {
  if (!workspace.value) return ''
  const key = PLAN_TEXT_KEY[workspace.value.plan_tier] || 'free_plan'
  return t(`dashboard.workspace.${key}`)
})

// Computed text for member count (uses vue-i18n pipe plural)
const memberCountText = computed(() => {
  const count = workspace.value?.users_count || 1
  return t('dashboard.workspace.member_count', count, { count })
})

const switchWorkspace = (workspaceToSwitch) => {
  if (workspaceToSwitch.id === workspace.value.id) {
    return
  }
  appStore.setCurrentId(workspaceToSwitch.id)
  invalidateForms()

  if (route.name !== "home") {
    router.push({ name: "home" })
  }
}

const createNewWorkspace = () => {
  isDropdownOpen.value = false
  if (!canCreateWorkspace.value) {
    requestWorkspaceUpgrade()
    return
  }
  showCreateModal.value = true
}

const onWorkspaceCreated = (newWorkspace) => {
  // Phase 5b: switch to the freshly created workspace so the user lands on
  // a blank dashboard immediately. Refresh both queries so the list +
  // scoped forms are in sync.
  if (newWorkspace?.id) {
    appStore.setCurrentId(newWorkspace.id)
    invalidateWorkspaces()
    invalidateForms()
  }
}

const onUserAdded = () => {
  invalidateWorkspaces()
}

const openSettings = () => {
  isDropdownOpen.value = false
  useAppModals().openWorkspaceSettings('information')
}

const openInviteUserModal = () => {
  if (!workspace.value?.is_admin) return
  isDropdownOpen.value = false
  if (!canInviteTeamMembers.value) {
    requestTeamUpgrade()
    return
  }
  showInviteUserModal.value = true
}


</script>

<style></style>
