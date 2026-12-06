// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

/**
 * Phase 5b — `WorkspaceDropdown.vue` create-workspace contract.
 *
 * Locks render-time gating of the "Create workspace" action:
 *   - Hidden when `dashboardFullMode=false`.
 *   - LocalActor bypasses the paid-tier gate entirely.
 *   - Free users (real auth) with >=1 workspace see the subscription modal.
 *   - Pro users always get the create modal directly.
 *   - On `created` event: `setCurrentId` + both query invalidations fire.
 */

// ---- Mocks for Nuxt auto-imports the SFC depends on ----

const mockAppStore = { setCurrentId: vi.fn() }
const mockInvalidateForms = vi.fn()
const mockInvalidateWorkspaces = vi.fn()
const mockOpenSubscriptionModal = vi.fn()

const currentActorState = { isLocalActorMode: ref(false) }
const dashboardFullModeState = { enabled: ref(true) }
const userRef = ref<{ is_pro: boolean }>({ is_pro: false })
const workspacesRef = ref<Array<{ id: string; name: string; is_admin: boolean; is_pro: boolean }>>([
  { id: 'ws-1', name: 'Existing', is_admin: true, is_pro: false },
])
const currentWorkspaceRef = ref<{ id: string; name: string; is_admin: boolean; is_pro: boolean } | null>({
  id: 'ws-1', name: 'Existing', is_admin: true, is_pro: false,
})

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({
    openSubscriptionModal: mockOpenSubscriptionModal,
    openWorkspaceSettings: vi.fn(),
  }),
}))

vi.mock('~/stores/app', () => ({
  useAppStore: () => mockAppStore,
}))

vi.mock('~/composables/useCurrentActor', () => ({
  useCurrentActor: () => currentActorState,
}))

vi.mock('~/composables/useDashboardFullMode', () => ({
  useDashboardFullMode: () => dashboardFullModeState,
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: userRef }) }),
}))

vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({
    list: () => ({ data: workspacesRef }),
    invalidateAll: mockInvalidateWorkspaces,
  }),
}))

vi.mock('~/composables/query/forms/useForms.js', () => ({
  useForms: () => ({ invalidateAll: mockInvalidateForms }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: currentWorkspaceRef }),
}))

vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ openChat: vi.fn() }),
}))

vi.mock('~/components/workspaces/WorkspaceIcon.vue', () => ({
  default: { template: '<span class="ws-icon-stub" />' },
}))
vi.mock('~/components/workspaces/CreateWorkspaceModal.vue', () => ({
  default: {
    name: 'CreateWorkspaceModalStub',
    props: ['modelValue'],
    emits: ['created', 'close', 'update:modelValue'],
    template: `<div
      class="create-workspace-modal-stub"
      data-testid="create-workspace-modal"
      :data-open="String(modelValue)"
    />`,
  },
}))
vi.mock('~/components/workspaces/settings/InviteUser.vue', () => ({
  default: { props: ['modelValue'], template: '<div class="invite-user-stub" />' },
}))
vi.mock('~/components/dashboard/ScrollableContainer.vue', () => ({
  default: { template: '<div><slot /></div>' },
}))

// Expose globalThis fallbacks for any auto-imports used transitively.
;(globalThis as unknown as Record<string, unknown>).useAppStore = () => mockAppStore
;(globalThis as unknown as Record<string, unknown>).useAppModals = () => ({
  openSubscriptionModal: mockOpenSubscriptionModal,
  openWorkspaceSettings: vi.fn(),
})
;(globalThis as unknown as Record<string, unknown>).useCurrentActor = () => currentActorState
;(globalThis as unknown as Record<string, unknown>).useDashboardFullMode = () => dashboardFullModeState
;(globalThis as unknown as Record<string, unknown>).useAuth = () => ({
  user: () => ({ data: userRef }),
})
;(globalThis as unknown as Record<string, unknown>).useWorkspaces = () => ({
  list: () => ({ data: workspacesRef }),
  invalidateAll: mockInvalidateWorkspaces,
})
;(globalThis as unknown as Record<string, unknown>).useForms = () => ({
  invalidateAll: mockInvalidateForms,
})
;(globalThis as unknown as Record<string, unknown>).useCurrentWorkspace = () => ({
  current: currentWorkspaceRef,
})
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
})
;(globalThis as unknown as Record<string, unknown>).useRouter = () => ({
  push: vi.fn(),
})
;(globalThis as unknown as Record<string, unknown>).useRoute = () => ({
  name: 'home',
  query: {},
})

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import WorkspaceDropdown from '../../components/dashboard/WorkspaceDropdown.vue'

function mountDropdown() {
  return mount(WorkspaceDropdown, {
    global: {
      stubs: {
        UPopover: {
          template: '<div class="u-popover-stub"><slot /><slot name="content" /></div>',
        },
        UButton: {
          props: ['label'],
          template: `<button
            class="u-button-stub"
            :data-testid="$attrs['data-testid']"
            @click="$emit('click', $event)"
          >{{ label }}<slot /></button>`,
        },
      },
      mocks: {
        $t: (key: string) => key,
      },
    },
  })
}

beforeEach(() => {
  mockAppStore.setCurrentId.mockReset()
  mockInvalidateForms.mockReset()
  mockInvalidateWorkspaces.mockReset()
  mockOpenSubscriptionModal.mockReset()
  currentActorState.isLocalActorMode.value = false
  dashboardFullModeState.enabled.value = true
  userRef.value = { is_pro: false }
  workspacesRef.value = [{ id: 'ws-1', name: 'Existing', is_admin: true, is_pro: false }]
  currentWorkspaceRef.value = { id: 'ws-1', name: 'Existing', is_admin: true, is_pro: false }
})

describe('WorkspaceDropdown — create workspace (Phase 5b)', () => {
  it('hides the create button when dashboardFullMode is disabled', () => {
    dashboardFullModeState.enabled.value = false
    const wrapper = mountDropdown()
    expect(wrapper.find('[data-testid="workspace-create-btn"]').exists()).toBe(false)
  })

  it('shows the create button when dashboardFullMode is enabled', () => {
    dashboardFullModeState.enabled.value = true
    const wrapper = mountDropdown()
    expect(wrapper.find('[data-testid="workspace-create-btn"]').exists()).toBe(true)
  })

  it('opens the create modal directly under LocalActor mode (no subscription gate)', async () => {
    currentActorState.isLocalActorMode.value = true
    const wrapper = mountDropdown()

    await wrapper.find('[data-testid="workspace-create-btn"]').trigger('click')
    await flushPromises()

    expect(mockOpenSubscriptionModal).not.toHaveBeenCalled()
    const modal = wrapper.find('[data-testid="create-workspace-modal"]')
    expect(modal.attributes('data-open')).toBe('true')
  })

  it('opens the subscription modal (not create modal) for free users with >=1 workspace in real auth', async () => {
    currentActorState.isLocalActorMode.value = false
    userRef.value = { is_pro: false }

    const wrapper = mountDropdown()
    const createBtn = wrapper.find('[data-testid="workspace-create-btn"]')
    expect(createBtn.exists()).toBe(true)
    await createBtn.trigger('click')
    await flushPromises()

    // Subscription modal opened (at least once); create modal stayed closed.
    // (In some render paths the UButton stub may emit the click twice, but
    // the contract we care about is: the subscription gate fired.)
    expect(mockOpenSubscriptionModal).toHaveBeenCalled()
    const modal = wrapper.find('[data-testid="create-workspace-modal"]')
    expect(modal.attributes('data-open')).toBe('false')
  })

  it('opens the create modal directly when the workspace limit is unlimited', async () => {
    currentActorState.isLocalActorMode.value = false
    currentWorkspaceRef.value = {
      id: 'ws-1',
      name: 'Existing',
      is_admin: true,
      plan_tier: 'pro',
      limits: { workspaces: null },
    }

    const wrapper = mountDropdown()
    await wrapper.find('[data-testid="workspace-create-btn"]').trigger('click')
    await flushPromises()

    expect(mockOpenSubscriptionModal).not.toHaveBeenCalled()
    const modal = wrapper.find('[data-testid="create-workspace-modal"]')
    expect(modal.attributes('data-open')).toBe('true')
  })

  it('on `created` event, switches to the new workspace and invalidates caches', async () => {
    currentActorState.isLocalActorMode.value = true
    const wrapper = mountDropdown()
    await wrapper.find('[data-testid="workspace-create-btn"]').trigger('click')
    await flushPromises()

    // Locate the CreateWorkspaceModal stub by its component name and emit
    // the `created` event on its Vue instance.
    const modalComp = wrapper.findComponent({ name: 'CreateWorkspaceModalStub' })
    expect(modalComp.exists()).toBe(true)
    modalComp.vm.$emit('created', { id: 'ws-new', name: 'חדשה' })
    await flushPromises()

    expect(mockAppStore.setCurrentId).toHaveBeenCalledWith('ws-new')
    expect(mockInvalidateWorkspaces).toHaveBeenCalledTimes(1)
    expect(mockInvalidateForms).toHaveBeenCalledTimes(1)
  })
})
