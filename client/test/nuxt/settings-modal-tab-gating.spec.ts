// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))

/**
 * Strict-parity contract — settings modal tab surface under LocalActor mode.
 *
 * Contract: LocalActor mode no longer hides product settings tabs in the UI.
 * Both LocalActor and real-auth modes expose the same tab surface; backend
 * policies enforce what actions can succeed.
 *
 * Implementation detail: `SettingsModal` + `SettingsModalPage` are stubbed to
 * avoid pulling in the URL-synced `useRouteQuery` machinery. We assert against
 * the `data-tab-id` attributes rendered by the page stub.
 */

type MockWorkspace = {
  id: string
  is_readonly: boolean
  is_admin: boolean
  /**
   * `WorkspaceResource` sends this as the `{ key: boolean }` map that
   * `PlanPolicy::workspaceFeatures()` builds. Most cases here leave it off,
   * which is how a gate that called `.includes()` on it passed this spec for
   * as long as it did — the absent key fell back to `[]`. The activity-log
   * cases below supply the real shape on purpose.
   */
  features?: Record<string, boolean>
  payments_state?: 'off' | 'available' | 'plan_required'
  has_payment_connections?: boolean
  enterprise?: { customer_name: string; phase: string; ends_at: string; is_customer_admin: boolean }
}

const workspaceRef = ref<MockWorkspace | null>({
  id: 'ws-1',
  is_readonly: false,
  is_admin: true,
})
const userRef = ref<{ has_customer_id: boolean; active_license: unknown } | null>({
  has_customer_id: true,
  active_license: null,
})
const isLocalActorModeRef = ref(true)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspaceRef }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: userRef }) }),
}))
vi.mock('~/composables/useCurrentActor', () => ({
  useCurrentActor: () => ({ isLocalActorMode: isLocalActorModeRef }),
}))
;(globalThis as unknown as Record<string, unknown>).useCurrentWorkspace = () => ({ current: workspaceRef })
;(globalThis as unknown as Record<string, unknown>).useAuth = () => ({ user: () => ({ data: userRef }) })
;(globalThis as unknown as Record<string, unknown>).useCurrentActor = () => ({
  isLocalActorMode: isLocalActorModeRef,
})

// Stub the shared SettingsModal + SettingsModalPage so we can count pages by id.
vi.mock('~/components/pages/settings/SettingsModal.vue', () => ({
  default: {
    name: 'SettingsModalStub',
    props: ['modelValue', 'activeTab'],
    emits: ['update:modelValue', 'update:active-tab', 'close'],
    template: '<div class="settings-modal-stub"><slot /></div>',
  },
}))
vi.mock('~/components/pages/settings/SettingsModalPage.vue', () => ({
  default: {
    name: 'SettingsModalPageStub',
    props: ['id', 'label', 'icon'],
    template: '<div class="settings-modal-page-stub" :data-tab-id="id" :data-tab-label="label" />',
  },
}))

// Stub the heavy tab content components so they never mount.
vi.mock('~/components/users/settings/Account.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/users/settings/Security.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/users/settings/Connections.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/users/settings/AccessTokens.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/users/settings/Billing.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/Information.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/Members.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/Domains.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/Emails.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/ExternalFileLinks.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/sso/index.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/CustomCode.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/ActivityLog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/Payments.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/workspaces/settings/EnterpriseUsage.vue', () => ({ default: { template: '<div />' } }))

// @ts-expect-error — SFC without TS types
import UsersSettingsModal from '../../components/users/settings/Modal.vue'
// @ts-expect-error — SFC without TS types
import WorkspacesSettingsModal from '../../components/workspaces/settings/Modal.vue'

const tabIds = (html: string) => {
  const matches = html.match(/data-tab-id="([^"]+)"/g) ?? []
  return matches.map((m) => m.replace(/data-tab-id="([^"]+)"/, '$1'))
}

beforeEach(() => {
  workspaceRef.value = { id: 'ws-1', is_readonly: false, is_admin: true }
  userRef.value = { has_customer_id: true, active_license: null }
  isLocalActorModeRef.value = true
})

describe('User settings modal tab surface (strict parity)', () => {
  it('shows billing + access-tokens tabs under LocalActor mode', () => {
    isLocalActorModeRef.value = true
    const wrapper = mount(UsersSettingsModal, { props: { activeTab: 'account' } })
    const ids = tabIds(wrapper.html())

    expect(ids).toContain('account')
    expect(ids).toContain('security')
    expect(ids).toContain('connections')
    expect(ids).toContain('access-tokens')
    expect(ids).toContain('billing')
  })

  it('shows billing + access-tokens tabs under real auth', () => {
    isLocalActorModeRef.value = false
    const wrapper = mount(UsersSettingsModal, { props: { activeTab: 'account' } })
    const ids = tabIds(wrapper.html())

    expect(ids).toContain('access-tokens')
    expect(ids).toContain('billing')
  })

  it('shows billing and usage to free customers without a Paddle id', () => {
    userRef.value = { has_customer_id: false, active_license: null }
    const wrapper = mount(UsersSettingsModal, { props: { activeTab: 'account' } })

    expect(tabIds(wrapper.html())).toContain('billing')
  })
})

describe('Workspace settings modal tab surface (strict parity)', () => {
  it('hides disabled SSO and shows custom-code under LocalActor mode', () => {
    isLocalActorModeRef.value = true
    const wrapper = mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })
    const ids = tabIds(wrapper.html())

    expect(ids).toContain('information')
    expect(ids).toContain('members')
    expect(ids).toContain('domains')
    expect(ids).toContain('emails')
    expect(ids).toContain('external-file-links')
    expect(ids).not.toContain('sso')
    expect(ids).toContain('custom-code')
  })

  it('hides disabled SSO and shows custom-code for workspace admin in real auth', () => {
    isLocalActorModeRef.value = false
    const wrapper = mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })
    const ids = tabIds(wrapper.html())

    expect(ids).not.toContain('sso')
    expect(ids).toContain('external-file-links')
    expect(ids).toContain('custom-code')
  })

  it('hides admin-only tabs from workspace members', () => {
    workspaceRef.value = { id: 'ws-1', is_readonly: false, is_admin: false }
    const wrapper = mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })
    const ids = tabIds(wrapper.html())

    expect(ids).not.toContain('external-file-links')
    expect(ids).not.toContain('emails')
    expect(ids).not.toContain('domains')
  })
})

describe('Activity log tab is gated on the entitlement, not the plan', () => {
  it('shows the tab when the feature map grants it', () => {
    workspaceRef.value = {
      id: 'ws-1',
      is_readonly: false,
      is_admin: true,
      features: { activity_log: true, custom_domain: false },
    }
    const wrapper = mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })

    expect(tabIds(wrapper.html())).toContain('activity-log')
  })

  it('hides the tab from an admin the flag was never granted to', () => {
    workspaceRef.value = {
      id: 'ws-1',
      is_readonly: false,
      is_admin: true,
      features: { activity_log: false, custom_domain: true },
    }
    const wrapper = mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })

    expect(tabIds(wrapper.html())).not.toContain('activity-log')
  })

  it('hides the tab from a member even where the workspace is entitled', () => {
    workspaceRef.value = {
      id: 'ws-1',
      is_readonly: false,
      is_admin: false,
      features: { activity_log: true },
    }
    const wrapper = mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })

    expect(tabIds(wrapper.html())).not.toContain('activity-log')
  })

  it('renders the rest of the modal when features arrive as the map the API sends', () => {
    // The regression this pins: reading the map with `.includes()` throws, and
    // it throws during render, so it takes down every tab rather than just its
    // own — for entitled and unentitled customers alike.
    workspaceRef.value = {
      id: 'ws-1',
      is_readonly: false,
      is_admin: true,
      features: { activity_log: false },
    }

    expect(() => mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })).not.toThrow()

    const wrapper = mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } })
    expect(tabIds(wrapper.html())).toContain('information')
    expect(tabIds(wrapper.html())).toContain('members')
  })
})

describe('Payments tab follows the payments state the server sends', () => {
  const mountWith = (overrides: Partial<MockWorkspace>) => {
    workspaceRef.value = { id: 'ws-1', is_readonly: false, is_admin: true, ...overrides }
    return tabIds(mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } }).html())
  }

  it('stays hidden while payments are off for the workspace, which is every customer before launch', () => {
    expect(mountWith({})).not.toContain('payments')
    expect(mountWith({ payments_state: 'off', has_payment_connections: false })).not.toContain('payments')
  })

  it('shows to admins where payments are available', () => {
    expect(mountWith({ payments_state: 'available' })).toContain('payments')
  })

  it('shows on a plan without payments, to explain the upgrade', () => {
    expect(mountWith({ payments_state: 'plan_required' })).toContain('payments')
  })

  it('stays while a connection is stored, so it can be disconnected', () => {
    expect(mountWith({ payments_state: 'off', has_payment_connections: true })).toContain('payments')
  })

  it('is never shown to members', () => {
    expect(mountWith({ is_admin: false, payments_state: 'available', has_payment_connections: true })).not.toContain('payments')
  })
})

describe('Usage and quotas tab follows the contract the workspace is covered by', () => {
  const contract = { customer_name: 'הביטוח הלאומי', phase: 'active', ends_at: '2027-11-01T00:00:00+02:00', is_customer_admin: false }
  const mountWith = (overrides: Partial<MockWorkspace>) => {
    workspaceRef.value = { id: 'ws-1', is_readonly: false, is_admin: true, ...overrides }
    return tabIds(mount(WorkspacesSettingsModal, { props: { activeTab: 'information' } }).html())
  }

  it('stays hidden on a workspace no contract covers, which is every self-serve customer', () => {
    expect(mountWith({})).not.toContain('enterprise-usage')
  })

  it('shows to every member of a covered workspace, since they all draw on the pool', () => {
    expect(mountWith({ enterprise: contract })).toContain('enterprise-usage')
    expect(mountWith({ is_admin: false, enterprise: contract })).toContain('enterprise-usage')
    expect(mountWith({ is_admin: false, is_readonly: true, enterprise: contract })).toContain('enterprise-usage')
  })
})
