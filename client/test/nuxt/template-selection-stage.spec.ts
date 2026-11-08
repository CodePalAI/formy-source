// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { listenForTemplateSelections } from '~/lib/audit/public-template'
import { resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'
import Form from '~/composables/lib/vForm/Form'

const state = vi.hoisted(() => ({
  register: vi.fn(), widget: vi.fn(), navigate: vi.fn(), verified: vi.fn(),
  pendingToken: null as string | null,
  route: { fullPath: '', query: {} as Record<string, string>, params: {} },
  credentialCallback: null as null | ((response: { credential: string }) => void),
  forms: [] as Array<Record<string, unknown>>,
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    register: () => ({ mutateAsync: state.register }), login: () => ({ mutateAsync: vi.fn() }),
    user: () => ({ data: ref(null) }),
  }),
}))
vi.mock('~/composables/query/useOAuth', () => ({
  useOAuth: () => ({ guestConnect: vi.fn(), widgetCallback: () => ({ mutateAsync: state.widget }) }),
}))
vi.mock('~/composables/useAuthFlow', () => ({
  useAuthFlow: () => ({
    showTwoFactorModal: ref(Boolean(state.pendingToken)), pendingAuthToken: ref(state.pendingToken),
    handleTwoFactorVerified: state.verified, handleTwoFactorCancel: vi.fn(), handleTwoFactorError: vi.fn(),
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
mockNuxtImport('useState', () => () => ref(true))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRuntimeConfig', () => () => ({ public: {} }))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))
mockNuxtImport('useFeatureFlagRef', () => (key: string) => ref(key === 'services.google.client_id' ? 'synthetic-client' : false))
mockNuxtImport('useSocialAuth', () => () => ({ registrationOpen: ref(true), providersFor: () => ref(['google']) }))
mockNuxtImport('useWindowMessage', () => () => ({ listen: vi.fn(), send: vi.fn() }))
mockNuxtImport('useAttribution', () => () => ({ getPayload: () => ({ version: 'existing-acquisition' }) }))
mockNuxtImport('useForm', () => (data: Record<string, unknown>) => {
  const form = reactive(new Form(data))
  state.forms.push(form)
  return form
})

import RegisterForm from '~/components/pages/auth/components/RegisterForm.vue'
import LoginForm from '~/components/pages/auth/components/LoginForm.vue'
import GoogleOneTap from '~/components/vendor/GoogleOneTap.vue'

const global = {
  mocks: { $t: (key: string) => key },
  stubs: {
    TwoFactorVerificationModal: { name: 'TwoFactorVerificationModal', emits: ['verified'], template: '<div />' },
    ClientOnly: true, GoogleOneTap: true, ForgotPasswordModal: true,
    CaptchaInput: true, PasswordStrengthIndicator: true, UIcon: true, SocialAuthButtons: true,
    VForm: { props: ['form'], template: '<form><slot /></form>' },
    TextInput: { props: ['name'], template: '<input :name="name">' },
    AuthPasswordInput: { props: ['name'], template: '<input :name="name" type="password">' },
    CheckboxInput: { props: ['name', 'size'], template: '<input :name="name" type="checkbox">' },
    UButton: { props: ['label'], template: '<button>{{ label }}</button>' },
    VTransition: { template: '<div><slot /></div>' },
    NuxtLink: { template: '<a href="/native-link"><slot /></a>' },
  },
}
let dispose: Array<() => void> = []

beforeEach(() => {
  vi.clearAllMocks()
  state.route = reactive({
    fullPath: '/register?template=price-quote-form-template&ref=compare_easy2sign',
    query: { template: 'price-quote-form-template', ref: 'compare_easy2sign' }, params: {},
  })
  state.register.mockResolvedValue({})
  state.navigate.mockResolvedValue(true)
  state.credentialCallback = null
  state.pendingToken = null
  state.forms = []
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
  vi.stubGlobal('google', { accounts: { id: {
    initialize: (options: { callback: typeof state.credentialCallback }) => { state.credentialCallback = options.callback },
    prompt: vi.fn(), cancel: vi.fn(),
  } } })
})
afterEach(() => { dispose.forEach(callback => callback()); dispose = []; vi.unstubAllGlobals() })

describe('real selection and registration surfaces', () => {
  it('observes a real SPA RouterLink before default prevention and removes the listener on cleanup', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: ['/templates/:slug', '/register'].map(path => ({ path, component: { template: '<div />' } })),
    })
    await router.push('/templates/private-preview')
    const emit = vi.fn()
    const stop = listenForTemplateSelections({
      document, allowed: () => true, emit,
      location: () => ({ pathname: '/templates/private-preview', href: 'https://formy.test/templates/private-preview' }),
    })
    dispose.push(stop)
    const wrapper = mount({
      components: { RouterLink },
      template: '<RouterLink to="/register?template=public-template"><span>Select</span></RouterLink>',
    }, { attachTo: document.body, global: { plugins: [router] } })
    dispose.push(() => wrapper.unmount())
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    wrapper.get('span').element.dispatchEvent(event)
    await flushPromises()
    expect(event.defaultPrevented).toBe(true)
    expect(router.currentRoute.value.path).toBe('/register')
    expect(emit).toHaveBeenCalledOnce()
    expect(emit.mock.calls[0][1].properties.source_family).toBe('template_detail_visibility_unknown')
    stop()
    wrapper.get('span').element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(emit).toHaveBeenCalledOnce()
  })

  it('handles middle and keyboard activation but ignores disabled, download and external links', () => {
    const emit = vi.fn()
    const stop = listenForTemplateSelections({
      document, allowed: () => true, emit,
      location: () => ({ pathname: '/compare/jotform', href: 'https://formy.test/compare/jotform' }),
    })
    dispose.push(stop)
    const link = document.createElement('a')
    link.href = 'https://formy.test/register?template=public-template'
    link.addEventListener('click', event => event.preventDefault())
    document.body.appendChild(link)
    dispose.push(() => link.remove())
    link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail: 0 }))
    expect(emit).toHaveBeenCalledTimes(2)
    link.setAttribute('aria-disabled', 'true')
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    link.removeAttribute('aria-disabled')
    link.download = 'template.pdf'
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    link.removeAttribute('download')
    link.href = 'https://foreign.test/register?template=public-template'
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(emit).toHaveBeenCalledTimes(2)
  })

  it.each([{}, { isQuick: true }, { isSetup: true }])('initializes the real credentials request without changing acquisition or readiness: %j', async (props) => {
    const wrapper = mount(RegisterForm, { props, global })
    dispose.push(() => wrapper.unmount())
    await nextTick()
    expect(wrapper.get('form').attributes('aria-busy')).toBe('false')
    // The form checks its own fields before anything is sent.
    Object.assign(state.forms[0], { name: 'Synthetic owner', email: 'owner@business.test', password: 'Abcd1234' })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(state.register).toHaveBeenCalledOnce()
    expect(state.register.mock.calls[0][0]).toMatchObject({
      acquisition: { version: 'existing-acquisition' },
      template_intention: props.isQuick || props.isSetup ? null : state.route.fullPath,
    })
  })

  it.each([false, true])('uses the request-time One Tap template and paid=%s choice after later route changes', async (paid) => {
    if (paid) {
      state.route.fullPath += '&plan=pro&yearly=true'
      Object.assign(state.route.query, { plan: 'pro', yearly: 'true' })
    }
    const original = state.route.fullPath
    let finish: (value: object) => void = () => {}
    state.widget.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const wrapper = mount(GoogleOneTap, { props: { context: 'signup' }, global })
    dispose.push(() => wrapper.unmount())
    expect(state.credentialCallback).toBeTypeOf('function')
    state.credentialCallback?.({ credential: 'synthetic-credential' })
    Object.assign(state.route, { fullPath: '/register?template=different-template', query: { template: 'different-template' } })
    finish({ token: 'synthetic-token', new_user: true })
    await flushPromises()
    expect(state.widget.mock.calls[0][0].data.intention).toBe(original)
    expect(state.navigate).toHaveBeenCalledOnce()
    expect(state.navigate.mock.calls[0][0]).toMatchObject({
      template: 'price-quote-form-template', templateRef: 'compare_easy2sign',
    })
    expect(resolvePostAuthDestination(state.navigate.mock.calls[0][0]).name).toBe(paid ? 'redirect-checkout' : 'forms-create')
  })

  describe.each([RegisterForm, LoginForm])('2FA request-time navigation', (component) => {
    it.each([
      ['/register?template=public-template', false, 'forms-create'],
      ['/register?template=public-template&plan=pro&yearly=true', false, 'redirect-checkout'],
      ['/register?template=public-template&plan=pro&yearly=true', true, 'home'],
      ['/register', false, 'forms-create'],
    ])('preserves captured %s and invited=%s after route mutation', async (intention, invited, destination) => {
      state.pendingToken = 'synthetic-pending'
      state.verified.mockResolvedValue({ source: 'google_one_tap', isNewUser: true, authIntention: intention, isInvited: invited })
      const wrapper = mount(component, { global })
      dispose.push(() => wrapper.unmount())
      Object.assign(state.route, { fullPath: '/register?template=later-template&plan=lite', query: { template: 'later-template', plan: 'lite' } })
      wrapper.findComponent({ name: 'TwoFactorVerificationModal' }).vm.$emit('verified', { token: 'synthetic' })
      await flushPromises()
      expect(state.navigate).toHaveBeenCalledOnce()
      const options = state.navigate.mock.calls[0][0]
      const resolved = resolvePostAuthDestination(options)
      expect(resolved.name).toBe(destination)
      expect(JSON.stringify(options)).not.toContain('later-template')
      if (intention.includes('yearly=true') && !invited) expect(resolved.query.yearly).toBe('true')
      if (intention === '/register') expect(resolved.query).toBeUndefined()
    })

    it('preserves the existing credentials fallback without a captured intention', async () => {
      state.pendingToken = 'synthetic-pending'
      state.verified.mockResolvedValue({ source: 'credentials', isNewUser: false })
      const wrapper = mount(component, { global })
      dispose.push(() => wrapper.unmount())
      wrapper.findComponent({ name: 'TwoFactorVerificationModal' }).vm.$emit('verified', { token: 'synthetic' })
      await flushPromises()
      expect(state.navigate).toHaveBeenCalledOnce()
      expect(state.navigate.mock.calls[0][0].template).toBe('price-quote-form-template')
    })
  })
})
