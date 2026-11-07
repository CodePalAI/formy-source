// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import Form from '~/composables/lib/vForm/Form'
import { authApi } from '~/api/auth'
import { resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'

const state = vi.hoisted(() => ({
  route: { fullPath: '', query: {} as Record<string, string>, params: { provider: 'google' } },
  register: vi.fn(), login: vi.fn(), connect: vi.fn(), navigate: vi.fn(), transport: vi.fn(),
  callback: vi.fn(), send: vi.fn(), verified: vi.fn(), cancel: vi.fn(),
  modal: { value: false }, pending: { value: null as string | null },
  listeners: [] as Array<(payload?: Record<string, unknown>) => void>,
  forms: [] as Form[],
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    register: () => ({ mutateAsync: state.register }),
    login: () => ({ mutateAsync: state.login }),
    user: () => ({ data: ref(null) }),
  }),
}))
vi.mock('~/composables/query/useOAuth', () => ({
  useOAuth: () => ({ guestConnect: state.connect }),
}))
vi.mock('~/composables/useAuthFlow', () => ({
  useAuthFlow: () => ({
    showTwoFactorModal: state.modal, pendingAuthToken: state.pending,
    handleTwoFactorVerified: state.verified, handleTwoFactorCancel: state.cancel,
    handleTwoFactorError: (error: { requires_2fa?: boolean }) => error.requires_2fa ? error : null,
    handleAuthSuccess: vi.fn().mockResolvedValue(undefined),
  }),
  useIsAuthenticated: () => ({ isAuthenticated: ref(false) }),
}))
vi.mock('~/composables/useOidcLinking', () => ({
  useOidcLinking: () => ({ completeLinkIfNeeded: vi.fn().mockResolvedValue(undefined) }),
}))
vi.mock('~/composables/usePostAuthNavigation', () => ({
  usePostAuthNavigation: () => ({ navigateAfterAuth: state.navigate }),
}))
vi.mock('~/composables/useWindowMessage', () => ({
  WindowMessageTypes: { LOGIN_COMPLETE: 'login', OAUTH_PROVIDER_CONNECTED: 'provider' },
  useWindowMessage: () => ({
    listen: (callback: (payload?: Record<string, unknown>) => void) => state.listeners.push(callback),
    send: state.send,
  }),
}))
vi.mock('~/api/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/api/auth')>()
  return {
    ...actual,
    authApi: {
      // Registration still exercises the real API body through the transport.
      ...actual.authApi,
      oauth: { ...actual.authApi.oauth, callback: (...args: unknown[]) => state.callback(...args) },
    },
  }
})
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRouter', () => () => ({ push: vi.fn() }))
mockNuxtImport('useRuntimeConfig', () => () => ({ public: {} }))
mockNuxtImport('opnFetch', () => state.transport)
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))
mockNuxtImport('useFeatureFlagRef', () => () => ref(false))
mockNuxtImport('useSocialAuth', () => () => ({ registrationOpen: ref(true) }))
mockNuxtImport('useAttribution', () => () => ({ getPayload: () => ({ version: 'unchanged' }) }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useReveal', () => () => {})
mockNuxtImport('useForm', () => (data: Record<string, unknown>) => {
  const form = reactive(new Form({
    ...data, email: 'employment-owner@business.test', password: 'Abcd@1234',
  }))
  state.forms.push(form)
  return form
})

import AuthEntryScaffold from '~/components/pages/auth/AuthEntryScaffold.vue'
import LoginForm from '~/components/pages/auth/components/LoginForm.vue'
import RegisterForm from '~/components/pages/auth/components/RegisterForm.vue'
import OAuthCallback from '~/pages/oauth/[provider]/callback.vue'

const global = {
  mocks: { $t: (key: string) => key },
  stubs: {
    TwoFactorVerificationModal: {
      name: 'TwoFactorVerificationModal', emits: ['verified', 'cancel'], template: '<div />',
    },
    ClientOnly: true, GoogleOneTap: true, ForgotPasswordModal: true,
    CaptchaInput: true, PasswordStrengthIndicator: true, UIcon: true, Loader: true,
    SocialAuthButtons: {
      name: 'SocialAuthButtons', emits: ['select'], template: '<button type="button" @click="$emit(\'select\', \'google\')">Google</button>',
    },
    VForm: { props: ['form'], template: '<form><slot /></form>' },
    TextInput: { props: ['name'], template: '<input :name="name">' },
    AuthPasswordInput: { props: ['name'], template: '<input :name="name" type="password">' },
    CheckboxInput: { props: ['name', 'size'], template: '<input :name="name" type="checkbox">' },
    UButton: { props: ['label'], template: '<button>{{ label }}</button>' },
    VTransition: { template: '<div><slot /></div>' },
    NuxtLink: {
      props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>',
    },
  },
}
const wrappers: VueWrapper[] = []
const templates = ['employment-agreement-form-template', 'employment-confirmation-letter-template', 'employee-onboarding-form-template']

function setRoute(path: string) {
  state.route.fullPath = path
  state.route.query = Object.fromEntries(new URLSearchParams(path.split('?')[1]))
}

function mountForm(component = LoginForm, props = {}) {
  const wrapper = mount(component, { props, global })
  wrappers.push(wrapper)
  return wrapper
}

function lastDestination() {
  return resolvePostAuthDestination(state.navigate.mock.calls.at(-1)?.[0])
}

function linkTarget(wrapper: VueWrapper, name: string) {
  return wrapper.findAll('a[data-to]').map(link => JSON.parse(link.attributes('data-to')))
    .find(target => target?.name === name)
}

beforeEach(() => {
  vi.clearAllMocks()
  state.route = reactive({ fullPath: '', query: {}, params: { provider: 'google' } })
  setRoute(`/login?template=${templates[0]}&ref=compare_jotform`)
  state.modal = ref(false)
  state.pending = ref(null)
  state.forms = []
  state.listeners = []
  state.register.mockResolvedValue({})
  state.transport.mockResolvedValue({})
  state.login.mockResolvedValue({})
  state.connect.mockResolvedValue(undefined)
  state.navigate.mockResolvedValue(true)
  state.verified.mockResolvedValue({ source: 'credentials', isNewUser: false })
  state.cancel.mockImplementation(() => { state.modal.value = false; state.pending.value = null })
  state.send.mockResolvedValue(true)
  state.callback.mockResolvedValue({
    token: 'synthetic-token', new_user: true, is_invited: false,
    auth_intention: `/register?template=${templates[0]}&ref=compare_jotform`,
  })
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
  Object.defineProperty(window, 'opener', { configurable: true, value: null })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  state.forms.forEach(form => form.clear())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe.each(templates)('%s auth entry continuity', (template) => {
  it.each(['login', 'register'])('retains only bounded context on the %s header switch', (mode) => {
    setRoute(`/${mode}?template=${template}&ref=compare_jotform&plan=pro&yearly=true&email=private&redirect=https://foreign.test&invite_token=private`)
    const wrapper = mount(AuthEntryScaffold, { props: { mode, title: 'Synthetic auth' }, global })
    wrappers.push(wrapper)
    expect(linkTarget(wrapper, mode === 'login' ? 'register' : 'login')).toEqual({
      name: mode === 'login' ? 'register' : 'login',
      query: { template, ref: 'compare_jotform', plan: 'pro', yearly: 'true' },
    })
  })

  it('retains the same context on the secondary registration link', () => {
    setRoute(`/login?template=${template}&ref=compare_jotform`)
    expect(linkTarget(mountForm(), 'register')).toEqual({
      name: 'register', query: { template, ref: 'compare_jotform' },
    })
  })

  it.each([
    ['login', LoginForm, 'forms-create'],
    ['register', RegisterForm, 'forms-create'],
  ] as const)('uses the submitted %s selection even when the route changes', async (mode, component, destination) => {
    setRoute(`/${mode}?template=${template}&ref=compare_jotform`)
    let finish: (value: object) => void = () => {}
    state[mode].mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const wrapper = mountForm(component)
    // The register form checks its own fields before it sends anything.
    if (mode === 'register') state.forms[0].name = 'Synthetic employment acceptance'
    await wrapper.get('form').trigger('submit')
    setRoute(`/${mode}?template=different-template&ref=compare_tally`)
    finish({})
    await flushPromises()
    expect(state.navigate).toHaveBeenCalledOnce()
    expect(lastDestination()).toEqual({ name: destination, query: { template, ref: 'compare_jotform' } })
    if (mode === 'register') {
      expect(state.register.mock.calls[0][0]).toMatchObject({
        template_intention: `/register?template=${template}&ref=compare_jotform`,
        acquisition: { version: 'unchanged' },
      })
    }
  })

  it.each([LoginForm, RegisterForm])('uses bounded completion-message context in the opener', async (component) => {
    setRoute(`/register?template=${template}`)
    mountForm(component)
    await nextTick()
    setRoute('/register?template=later-template')
    state.listeners[0]({
      isNewUser: true, isInvited: false,
      authIntention: `/register?template=${template}&ref=compare_jotform&email=private`,
    })
    await flushPromises()
    expect(lastDestination()).toEqual({ name: 'forms-create', query: { template, ref: 'compare_jotform' } })
  })

  it.each([false, true])('keeps credential intent through pending 2FA with cancelled attempt=%s', async (cancelled) => {
    setRoute(`/login?template=${template}`)
    state.login.mockImplementation(() => {
      state.pending.value = 'synthetic-pending'
      state.modal.value = true
      return Promise.reject({ requires_2fa: true })
    })
    const wrapper = mountForm()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(state.navigate).not.toHaveBeenCalled()
    setRoute('/login?template=later-template')
    if (cancelled) {
      wrapper.getComponent({ name: 'TwoFactorVerificationModal' }).vm.$emit('cancel')
      await flushPromises()
      expect(state.navigate).not.toHaveBeenCalled()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      setRoute('/login?template=another-later-template')
    }
    wrapper.getComponent({ name: 'TwoFactorVerificationModal' }).vm.$emit('verified', { token: 'synthetic-retry' })
    await flushPromises()
    expect(lastDestination()).toEqual({ name: 'forms-create', query: { template: cancelled ? 'later-template' : template } })
  })
})

describe('bounded context and existing priorities', () => {
  it.each([
    { surface: 'page', props: {}, invited: false },
    { surface: 'quick', props: { isQuick: true }, invited: false },
    { surface: 'setup', props: { isSetup: true }, invited: false },
    { surface: 'invited', props: {}, invited: true },
  ])('sends the bounded $surface registration intention at the actual API body root', async ({ props, invited }) => {
    const intention = `/register?template=${templates[0]}&ref=compare_jotform`
    setRoute(`${intention}&redirect=https://foreign.test${invited ? '&invite_token=synthetic-invite' : ''}`)
    state.register.mockImplementation(payload => authApi.register(payload))
    const wrapper = mountForm(RegisterForm, props)
    state.forms[0].name = 'Synthetic employment acceptance'
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(state.transport).toHaveBeenCalledOnce()
    const [endpoint, options] = state.transport.mock.calls[0]
    expect(endpoint).toBe('/register')
    expect(options.method).toBe('POST')
    expect(options.body).toMatchObject({
      name: 'Synthetic employment acceptance',
      email: 'employment-owner@business.test',
      password: 'Abcd@1234',
      password_confirmation: 'Abcd@1234',
      agree_terms: true,
      acquisition: { version: 'unchanged' },
      source: 'credentials',
      template_intention: props.isQuick || props.isSetup ? null : intention,
      signup_ref: 'compare_jotform',
    })
    expect(options.body).not.toHaveProperty('formData')
    if (invited) expect(options.body.invite_token).toBe('synthetic-invite')
    else expect(options.body).not.toHaveProperty('invite_token')
  })

  it.each([
    ['/register?ref=home_org_quote', 'home_org_quote'],
    ['/register?ref=private-person', 'private-person'],
    ['/register', null],
  ])('sends the raw CTA ref from %s at the body root for the server to classify', async (path, signupRef) => {
    setRoute(path)
    state.register.mockImplementation(payload => authApi.register(payload))
    const wrapper = mountForm(RegisterForm)
    state.forms[0].name = 'Synthetic employment acceptance'
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(state.transport.mock.calls[0][1].body).toMatchObject({ signup_ref: signupRef, template_intention: '/register' })
  })

  it.each([
    '/login',
    '/login?template=one&template=two&ref=private&plan=enterprise',
    '/oauth/google/callback?template=employment-agreement-form-template&code=private',
  ])('does not invent context for %s', (path) => {
    setRoute(path)
    const wrapper = mount(AuthEntryScaffold, { props: { mode: 'login', title: 'Synthetic auth' }, global })
    wrappers.push(wrapper)
    expect(linkTarget(wrapper, 'register')).toEqual({ name: 'register' })
  })

  it.each([LoginForm, RegisterForm])('treats a legacy popup message as a bounded local fallback', async (component) => {
    setRoute(`/register?template=${templates[0]}`)
    const wrapper = mountForm(component)
    wrapper.getComponent({ name: 'SocialAuthButtons' }).vm.$emit('select', 'google')
    await flushPromises()
    setRoute('/register?template=later-template')
    state.listeners[0]({ isNewUser: true, isInvited: false })
    await flushPromises()
    expect(lastDestination()).toEqual({ name: 'forms-create', query: { template: templates[0] } })
  })

  it.each([LoginForm, RegisterForm])('does not reuse a failed OAuth launch as legacy completion context', async (component) => {
    state.connect.mockRejectedValueOnce(new Error('Synthetic OAuth launch failure'))
    const wrapper = mountForm(component)
    wrapper.getComponent({ name: 'SocialAuthButtons' }).vm.$emit('select', 'google')
    await flushPromises()
    expect(state.navigate).not.toHaveBeenCalled()
    setRoute(`/register?template=${templates[1]}`)
    state.listeners[0]({ isNewUser: true, isInvited: false })
    await flushPromises()
    expect(lastDestination()).toEqual({ name: 'forms-create', query: { template: templates[1] } })
  })

  it.each([LoginForm, RegisterForm])('does not reinterpret an explicit context-free popup result as the later template', async (component) => {
    mountForm(component)
    state.listeners[0]({ isNewUser: true, authIntention: '/register' })
    await flushPromises()
    expect(lastDestination()).toEqual({ name: 'forms-create' })
  })

  it.each([null, '/forms/private/edit', { template: 'private' }])('uses the bounded local fallback for invalid legacy context: %j', async (authIntention) => {
    const wrapper = mountForm()
    wrapper.getComponent({ name: 'SocialAuthButtons' }).vm.$emit('select', 'google')
    await flushPromises()
    setRoute('/register?template=later-template')
    state.listeners[0]({ isNewUser: true, authIntention })
    await flushPromises()
    expect(lastDestination()).toEqual({
      name: 'forms-create', query: { template: templates[0], ref: 'compare_jotform' },
    })
  })

  it('does not replace explicit false invitation or new-user flags with local defaults', async () => {
    setRoute(`/register?template=${templates[0]}&invite_token=synthetic-invite`)
    mountForm(RegisterForm)
    await nextTick()
    state.listeners[0]({
      isNewUser: false, isInvited: false,
      authIntention: `/register?template=${templates[0]}`,
    })
    await flushPromises()
    expect(lastDestination()).toEqual({ name: 'forms-create', query: { template: templates[0] } })
  })

  it.each([LoginForm, RegisterForm])('keeps quick authentication on its original surface', async (component) => {
    const wrapper = mountForm(component, { isQuick: true })
    if (component === RegisterForm) state.forms[0].name = 'Synthetic employment acceptance'
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(lastDestination()).toBeNull()
  })

  it('does not navigate setup registration', async () => {
    const wrapper = mountForm(RegisterForm, { isSetup: true })
    state.forms[0].name = 'Synthetic employment acceptance'
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(state.navigate).not.toHaveBeenCalled()
    expect(wrapper.emitted('registered')).toHaveLength(1)
  })

  it.each([false, true])('keeps paid-new-user and invited=%s priority in completion messages', async (isInvited) => {
    mountForm()
    state.listeners[0]({
      isNewUser: true, isInvited,
      authIntention: `/register?template=${templates[0]}&plan=pro&yearly=true`,
    })
    await flushPromises()
    expect(lastDestination()).toMatchObject(isInvited
      ? { name: 'home' }
      : { name: 'redirect-checkout', query: { plan: 'pro', yearly: 'true' } })
  })

  it('keeps a returning safe intended URL ahead of the template fallback', async () => {
    const wrapper = mountForm()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(resolvePostAuthDestination({
      ...state.navigate.mock.calls[0][0], intendedUrl: '/forms/existing-draft/edit',
    })).toBe('/forms/existing-draft/edit')
  })

  it('does not navigate after rejected credentials and uses the next submitted selection', async () => {
    state.login.mockRejectedValueOnce({ data: { error_code: 'invalid_credentials' } })
    const wrapper = mountForm()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(state.navigate).not.toHaveBeenCalled()
    setRoute(`/login?template=${templates[1]}`)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(lastDestination()).toEqual({ name: 'forms-create', query: { template: templates[1] } })
  })

  it('sends the normalized request-time intention in an acknowledged OAuth popup', async () => {
    Object.defineProperty(window, 'opener', { configurable: true, value: { closed: false } })
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mount(OAuthCallback, { global })
    wrappers.push(wrapper)
    await flushPromises()
    expect(state.send.mock.calls[0][1].payload).toEqual({
      isNewUser: true, isInvited: false, source: 'google',
      authIntention: `/register?template=${templates[0]}&ref=compare_jotform`,
    })
    expect(close).toHaveBeenCalledOnce()
    expect(state.navigate).not.toHaveBeenCalled()
  })

  it.each([null, '/register', '/forms/private/edit'])('keeps empty versus unavailable callback context distinct: %s', async (intention) => {
    Object.defineProperty(window, 'opener', { configurable: true, value: { closed: false } })
    vi.spyOn(window, 'close').mockImplementation(() => {})
    state.callback.mockResolvedValue({ token: 'synthetic', new_user: true, auth_intention: intention })
    const wrapper = mount(OAuthCallback, { global })
    wrappers.push(wrapper)
    await flushPromises()
    const payload = state.send.mock.calls[0][1].payload
    if (intention === '/register') expect(payload.authIntention).toBe('/register')
    else expect(payload).not.toHaveProperty('authIntention')
  })
})
