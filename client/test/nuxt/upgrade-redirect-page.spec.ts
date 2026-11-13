// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const { routeState, replace, openUpgrade, getUser } = vi.hoisted(() => ({
  routeState: { value: { query: {} as Record<string, string> } },
  replace: vi.fn(() => Promise.resolve()),
  openUpgrade: vi.fn(),
  getUser: vi.fn(),
}))

mockNuxtImport('useRoute', () => () => routeState.value)
mockNuxtImport('useRouter', () => () => ({ replace }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAppModals', () => () => ({}))
mockNuxtImport('useBreadcrumbs', () => () => ({ dashboardCrumb: () => ({ label: 'home' }) }))

vi.mock('~/api/auth', () => ({ authApi: { user: { get: getUser } } }))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (payload: unknown, options: unknown) => openUpgrade(payload, options),
}))
vi.mock('@tanstack/vue-query', async (original) => ({
  ...(await original<typeof import('@tanstack/vue-query')>()),
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import UpgradeRedirectPage from '../../pages/redirect/upgrade.vue'

async function visit(query: Record<string, string>, user: Record<string, unknown> | null) {
  routeState.value = { query }
  getUser.mockResolvedValue(user)
  const wrapper = mount(UpgradeRedirectPage, {
    global: {
      stubs: { Loader: true, UButton: true, AppBreadcrumbs: true },
      mocks: { $t: (key: string) => key },
    },
  })
  await flushPromises()

  return wrapper
}

const emailLink = { plan: 'basic', workspace: '12', source_surface: 'email', gate: 'quota_warning_email' }

describe('upgrade links from emails', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  })

  it('opens the plan change with the plan preselected for a paying subscriber', async () => {
    await visit(emailLink, { id: 1, is_subscribed: true, active_plan_grant: null })

    expect(replace).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'signed_submissions', target_plan: 'basic' }),
      expect.objectContaining({ workspaceId: 12, sourceSurface: 'email', gate: 'quota_warning_email' }),
    )
  })

  it('sends someone with nothing to change to checkout, keeping the attribution', async () => {
    await visit(emailLink, { id: 1, is_subscribed: false })

    expect(openUpgrade).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith({
      name: 'redirect-checkout',
      query: { plan: 'basic', source_surface: 'email', gate: 'quota_warning_email' },
    })
  })

  it('opens the callback form for Unlimited', async () => {
    await visit({ ...emailLink, plan: 'enterprise' }, { id: 1, is_subscribed: true })

    expect(replace).toHaveBeenCalledWith(expect.objectContaining({ name: 'pricing', hash: '#org-quote' }))
  })

  it('falls back to the price list for a plan it does not know', async () => {
    await visit({ ...emailLink, plan: 'platinum' }, { id: 1, is_subscribed: true })

    expect(replace).toHaveBeenCalledWith({ name: 'pricing' })
  })
})
