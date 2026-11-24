import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { computed, effectScope, reactive, ref, type EffectScope } from 'vue'
import { useAppModals } from '~/composables/useAppModals'

type Query = Record<string, string | undefined>
type OverlayProps = {
  activeTab?: string | null
  'onUpdate:activeTab'?: (value: string | null) => void
  'onAfter:leave'?: () => void
  onClose?: () => void
  [key: string]: unknown
}

const mocks = vi.hoisted(() => ({
  route: vi.fn(),
  router: vi.fn(),
  authentication: vi.fn(),
  overlay: vi.fn(),
}))

vi.mock('@vueuse/router', () => ({
  useRouteQuery: (
    key: string,
    defaultValue: undefined,
    options: { route: { query: Query }; router: { replace: (location: { query: Query }) => Promise<void> } },
  ) => computed({
    get: () => options.route.query[key] ?? defaultValue,
    set: (value: string | undefined) => {
      const query = { ...options.route.query }
      if (value === undefined) delete query[key]
      else query[key] = value
      options.router.replace({ query })
    },
  }),
}))

function createOverlay() {
  const props: OverlayProps = {}
  const overlay = {
    props,
    open: vi.fn((props: OverlayProps) => {
      overlay.props = props
      return Promise.resolve()
    }),
    close: vi.fn(() => {
      overlay.props['onUpdate:activeTab']?.('teardown-fallback')
    }),
  }
  return overlay
}

let scope: EffectScope
let route: { query: Query }
let overlays: ReturnType<typeof createOverlay>[]
let modals: ReturnType<typeof useAppModals>

beforeEach(() => {
  overlays = []
  route = reactive({ query: {} })
  scope = effectScope()
  mocks.route.mockReturnValue(route)
  mocks.router.mockReturnValue({
    replace: vi.fn(({ query }: { query: Query }) => {
      route.query = { ...query }
      return Promise.resolve()
    }),
  })
  mocks.authentication.mockReturnValue({ isAuthenticated: ref(true) })
  mocks.overlay.mockReturnValue({
    create: vi.fn(() => {
      const overlay = createOverlay()
      overlays.push(overlay)
      return overlay
    }),
  })
  vi.stubGlobal('useOverlay', mocks.overlay)
  vi.stubGlobal('useRoute', mocks.route)
  vi.stubGlobal('useRouter', mocks.router)
  vi.stubGlobal('useIsAuthenticated', mocks.authentication)
})

afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

function initialize(query: Query = {}) {
  route.query = query
  scope.run(() => { modals = useAppModals() })
}

function settings(kind: 'user' | 'workspace') {
  return kind === 'user'
    ? {
      overlay: overlays[0], tab: modals.userSettingsTab, isOpen: modals.isUserSettingsOpen,
      open: modals.openUserSettings, close: modals.closeUserSettings,
    }
    : {
      overlay: overlays[1], tab: modals.workspaceSettingsTab, isOpen: modals.isWorkspaceSettingsOpen,
      open: modals.openWorkspaceSettings, close: modals.closeWorkspaceSettings,
    }
}

describe.each(['user', 'workspace'] as const)('%s settings lifecycle', (kind) => {
  const key = `${kind}-settings`
  const initialTab = kind === 'user' ? 'account' : 'information'
  const nextTab = kind === 'user' ? 'security' : 'members'

  it('closes a deep-linked modal and clears only its own query when the active tab becomes null', async () => {
    initialize({ [key]: initialTab, search: 'retained', workspace_id: '44' })
    const selected = settings(kind)
    await flushPromises()
    const opens = selected.overlay.open.mock.calls.length

    selected.overlay.props['onUpdate:activeTab']?.(null)
    await flushPromises()

    expect(selected.isOpen.value).toBe(false)
    expect(selected.tab.value).toBeNull()
    expect(route.query).toEqual({ search: 'retained', workspace_id: '44' })
    expect(selected.overlay.close).toHaveBeenCalled()
    expect(selected.overlay.open).toHaveBeenCalledTimes(opens)
  })

  it('closes an imperatively opened modal through the same null-tab event', async () => {
    initialize({ search: 'retained' })
    const selected = settings(kind)
    await selected.open(initialTab)
    await flushPromises()
    const opens = selected.overlay.open.mock.calls.length

    selected.overlay.props['onUpdate:activeTab']?.(null)
    await flushPromises()

    expect(selected.isOpen.value).toBe(false)
    expect(route.query).toEqual({ search: 'retained' })
    expect(selected.overlay.close).toHaveBeenCalled()
    expect(selected.overlay.open).toHaveBeenCalledTimes(opens)
  })

  it('ignores delayed fallback-tab events after an explicit close', async () => {
    initialize({ [key]: initialTab })
    const selected = settings(kind)
    await flushPromises()
    const updateTab = selected.overlay.props['onUpdate:activeTab']

    await selected.close()
    await flushPromises()
    const opens = selected.overlay.open.mock.calls.length
    updateTab?.(nextTab)
    await flushPromises()

    expect(route.query).toEqual({})
    expect(selected.isOpen.value).toBe(false)
    expect(selected.overlay.open).toHaveBeenCalledTimes(opens)
  })

  it('ignores delayed fallback-tab events after the overlay closes itself', async () => {
    initialize({ [key]: initialTab })
    const selected = settings(kind)
    await flushPromises()
    const updateTab = selected.overlay.props['onUpdate:activeTab']

    selected.overlay.props.onClose?.()
    updateTab?.(nextTab)
    await flushPromises()

    expect(route.query).toEqual({})
    expect(selected.isOpen.value).toBe(false)
  })

  it('still changes tabs while open and can reopen after being closed', async () => {
    initialize({ [key]: initialTab })
    const selected = settings(kind)
    await flushPromises()

    selected.overlay.props['onUpdate:activeTab']?.(nextTab)
    await flushPromises()
    expect(route.query[key]).toBe(nextTab)
    expect(selected.overlay.props.activeTab).toBe(nextTab)

    await selected.close()
    await flushPromises()
    await selected.open(initialTab)
    await flushPromises()

    expect(selected.isOpen.value).toBe(true)
    expect(selected.tab.value).toBe(initialTab)
    expect(selected.overlay.props.activeTab).toBe(initialTab)
    expect(route.query[key]).toBe(initialTab)
  })

  it('closes when external navigation removes its query parameter', async () => {
    initialize({ [key]: initialTab, search: 'retained' })
    const selected = settings(kind)
    await flushPromises()
    const opens = selected.overlay.open.mock.calls.length

    route.query = { search: 'retained' }
    await flushPromises()

    expect(selected.isOpen.value).toBe(false)
    expect(selected.overlay.close).toHaveBeenCalled()
    expect(route.query).toEqual({ search: 'retained' })
    expect(selected.overlay.open).toHaveBeenCalledTimes(opens)
  })

  it('keeps the current settings tab mounted when a feature opens pricing', async () => {
    initialize({ [key]: initialTab, search: 'retained' })
    const selected = settings(kind)
    await flushPromises()
    const opens = selected.overlay.open.mock.calls.length

    await modals.openSubscriptionModal({ plan: 'pro' }, { preserveSettings: true })
    await flushPromises()
    expect(selected.isOpen.value).toBe(true)
    expect(selected.tab.value).toBe(initialTab)
    expect(selected.overlay.close).not.toHaveBeenCalled()
    expect(selected.overlay.open).toHaveBeenCalledTimes(opens)
    expect(route.query).toEqual({ [key]: initialTab, search: 'retained' })
    expect(modals.isSubscriptionModalOpen.value).toBe(true)

    overlays[2].props.onClose?.()
    await flushPromises()
    expect(modals.isSubscriptionModalOpen.value).toBe(false)
    expect(selected.isOpen.value).toBe(true)
    expect(selected.tab.value).toBe(initialTab)
    expect(selected.overlay.open).toHaveBeenCalledTimes(opens)
  })

  it('restores focus after pricing leaves, falling back to the settings dialog after an upgrade', async () => {
    initialize({ [key]: initialTab })
    const dialog = { isConnected: true, focus: vi.fn() }
    const trigger = { isConnected: true, focus: vi.fn(), closest: () => dialog }
    vi.stubGlobal('document', { activeElement: trigger })
    const afterLeave = vi.fn()
    await modals.openSubscriptionModal({ 'onAfter:leave': afterLeave }, { preserveSettings: true })
    overlays[2].props.onClose?.()
    expect(trigger.focus).not.toHaveBeenCalled()
    overlays[2].props['onAfter:leave']?.()
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(afterLeave).toHaveBeenCalledOnce()

    trigger.isConnected = false
    await modals.openSubscriptionModal({}, { preserveSettings: true })
    overlays[2].props.onClose?.()
    overlays[2].props['onAfter:leave']?.()
    expect(dialog.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('does not move focus out of reopened pricing on a late leave event', async () => {
    initialize({ [key]: initialTab })
    const trigger = { isConnected: true, focus: vi.fn(), closest: () => null }
    vi.stubGlobal('document', { activeElement: trigger })
    await modals.openSubscriptionModal({}, { preserveSettings: true })
    const afterLeave = overlays[2].props['onAfter:leave']
    overlays[2].props.onClose?.()
    await modals.openSubscriptionModal({}, { preserveSettings: true })
    afterLeave?.()
    expect(trigger.focus).not.toHaveBeenCalled()
  })
})

it('closing workspace settings does not remove an independently open user-settings query', async () => {
  initialize({ 'user-settings': 'account', 'workspace-settings': 'information', search: 'retained' })
  await flushPromises()

  overlays[1].props['onUpdate:activeTab']?.(null)
  await flushPromises()

  expect(route.query).toEqual({ 'user-settings': 'account', search: 'retained' })
  expect(modals.isUserSettingsOpen.value).toBe(true)
  expect(modals.isWorkspaceSettingsOpen.value).toBe(false)
})

it('keeps subscription-modal transitions closed against late settings-page teardown events', async () => {
  initialize({ 'user-settings': 'billing', search: 'retained' })
  await flushPromises()
  const updateTab = overlays[0].props['onUpdate:activeTab']

  await modals.openSubscriptionModal({ feature: 'forms' })
  updateTab?.('security')
  await flushPromises()

  expect(route.query).toEqual({ search: 'retained' })
  expect(modals.isUserSettingsOpen.value).toBe(false)
  expect(modals.isSubscriptionModalOpen.value).toBe(true)
  expect(overlays[2].props.feature).toBe('forms')
})
