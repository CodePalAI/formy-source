// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import OidcCallbackPage from '../../pages/auth/[slug]/callback.vue'

const state = vi.hoisted(() => ({ route: null as unknown }))
const api = vi.hoisted(() => {
  const pending = () => new Promise(() => {})
  return { get: vi.fn(pending), post: vi.fn(pending), put: vi.fn(pending), patch: vi.fn(pending), delete: vi.fn(pending) }
})
const flow = vi.hoisted(() => ({ handleAuthSuccess: vi.fn(), navigateAfterAuth: vi.fn() }))
const authStore = vi.hoisted(() => ({
  token: null as string | null,
  setToken: vi.fn(function (this: { token: string | null }, token: string) { authStore.token = token }),
  clearToken: vi.fn(() => { authStore.token = null }),
}))
// The stores are globals here, not Nuxt imports, as auth-flow-manual-logout.spec.ts stubs them.
vi.stubGlobal('useAuthStore', () => authStore)
vi.mock('~/api/base', () => ({ apiService: api }))
vi.mock('~/composables/useAuthFlow', () => ({
  useAuthFlow: () => ({
    showTwoFactorModal: ref(false),
    pendingAuthToken: ref(null),
    handleAuthSuccess: flow.handleAuthSuccess,
    handleTwoFactorVerified: vi.fn(),
    handleTwoFactorCancel: vi.fn(),
    handleTwoFactorError: vi.fn(() => null),
  }),
}))
vi.mock('~/composables/useOidcLinking', () => ({ useOidcLinking: () => ({ startLink: vi.fn() }) }))
vi.mock('~/composables/usePostAuthNavigation', () => ({ usePostAuthNavigation: () => ({ navigateAfterAuth: flow.navigateAfterAuth }) }))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'he' } }),
}))

// vue-router hands the page its slug decoded: "/auth/..%2Fuser%3F/callback"
// gives the slug "../user?", which the browser would resolve to GET /user.
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/auth/:slug/callback', component: OidcCallbackPage }],
})
const wrappers: ReturnType<typeof mount>[] = []
function open(path: string) {
  state.route = router.resolve(path)
  const wrapper = mount(OidcCallbackPage, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        AuthEntryScaffold: { template: '<div><slot /></div>' },
        TwoFactorVerificationModal: true,
        Loader: true,
        UAlert: { props: ['title', 'description'], template: '<div data-testid="callback-error">{{ title }}</div>' },
        UButton: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
const requested = () => Object.values(api).flatMap(method => method.mock.calls.map(([url]) => String(url)))

beforeEach(() => {
  Object.values(api).forEach(method => method.mockClear())
  flow.handleAuthSuccess.mockReset()
  flow.navigateAfterAuth.mockReset()
  authStore.setToken.mockClear()
  authStore.clearToken.mockClear()
  authStore.token = null
})
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

describe('a sign-in callback link whose connection slug is not a slug', () => {
  it.each([
    '..%2Fuser%3F',
    '..%2Fmoderator%2Fimpersonate%2F1%3F',
    '..',
    'a%2Fb',
    'a%5Cb',
    'a%253F',
    'a.b',
    'a%23b',
  ])('asks the API nothing and says sign-in failed: %s', async slug => {
    const wrapper = open(`/auth/${slug}/callback?code=c&state=s`)
    await flushPromises()
    expect(requested()).toEqual([])
    expect(flow.handleAuthSuccess).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="callback-error"]').text()).toContain('auth.callback.auth_failed')
  })

  it('still asks the callback of a real slug, with its query beside the path', async () => {
    open('/auth/acme-sso/callback?code=c&state=s')
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(1)
    const [url, options] = api.get.mock.calls[0]
    expect(url).toBe('/auth/acme-sso/callback')
    expect(options.query).toEqual({ code: 'c', state: 's' })
  })
})

/**
 * Any other route's JSON that carries a token, such as staff impersonation's
 * { token, token_type, expires_in }, must never reach the session.
 */
describe('a sign-in callback whose answer is not an OIDC sign-in', () => {
  it.each([
    [{ token: 'jwt', token_type: 'bearer', expires_in: 60 }],
    [{ user: { id: 1 } }],
    [{ token: '', user: { id: 1 } }],
    [{ requires_2fa: true }],
    [{}],
  ])('stores nothing and says sign-in failed: %j', async answer => {
    api.get.mockResolvedValueOnce(answer)
    const wrapper = open('/auth/acme-sso/callback?code=c')
    await flushPromises()
    expect(flow.handleAuthSuccess).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="callback-error"]').exists()).toBe(true)
  })

  it.each([
    [{ token: 'jwt', user: { id: 1 }, new_user: false }],
    [{ requires_2fa: true, pending_auth_token: 'pending', user: { id: 1 } }],
  ])('hands a real sign-in or a pending 2FA step on: %j', async answer => {
    api.get.mockResolvedValueOnce(answer)
    open('/auth/acme-sso/callback?code=c')
    await flushPromises()
    expect(flow.handleAuthSuccess).toHaveBeenCalledWith(answer, 'oidc', answer.new_user)
    expect(flow.navigateAfterAuth).toHaveBeenCalledOnce()
  })
})

describe('a sign-in callback that fails after the token is stored', () => {
  it.each([
    ['the session the visitor came with', 'previous.jwt.token'],
    ['no session, as the visitor came', null],
  ])('leaves %s', async (_label, previous) => {
    authStore.token = previous
    flow.handleAuthSuccess.mockImplementationOnce(async (answer: { token: string }) => { authStore.token = answer.token })
    flow.navigateAfterAuth.mockRejectedValueOnce(new Error('navigation failed'))
    api.get.mockResolvedValueOnce({ token: 'new.jwt.token', user: { id: 1 } })
    const wrapper = open('/auth/acme-sso/callback?code=c')
    await flushPromises()
    expect(authStore.token).toBe(previous)
    expect(wrapper.find('[data-testid="callback-error"]').exists()).toBe(true)
  })
})
