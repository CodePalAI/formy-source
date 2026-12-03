import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, renderToString } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import LoginForm from '~/components/pages/auth/components/LoginForm.vue'
import RegisterForm from '~/components/pages/auth/components/RegisterForm.vue'
import Form from '~/composables/lib/vForm/Form.js'

vi.mock('~/composables/useAuthFlow', () => ({
  useAuthFlow: () => ({
    showTwoFactorModal: ref(false), pendingAuthToken: ref(null),
    handleTwoFactorVerified: vi.fn(), handleTwoFactorCancel: vi.fn(), handleTwoFactorError: vi.fn(),
  }),
  useIsAuthenticated: () => ({ isAuthenticated: ref(false) }),
}))
vi.mock('~/composables/query/useOAuth', () => ({
  useOAuth: () => ({ guestConnect: vi.fn() }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    login: () => ({ mutateAsync: vi.fn() }),
    register: () => ({ mutateAsync: vi.fn() }),
  }),
}))
vi.mock('~/composables/usePostAuthNavigation', () => ({
  usePostAuthNavigation: () => ({ navigateAfterAuth: vi.fn() }),
}))
vi.mock('~/composables/useOidcLinking', () => ({
  useOidcLinking: () => ({ completeLinkIfNeeded: vi.fn() }),
}))

const global = {
  mocks: { $t: (key: string) => key },
  stubs: {
    ForgotPasswordModal: true, TwoFactorVerificationModal: true, ClientOnly: true,
    GoogleOneTap: true, CaptchaInput: true, PasswordStrengthIndicator: true, UIcon: true,
    VForm: { props: ['form'], template: '<form><slot /></form>' },
    TextInput: { props: ['name'], template: '<input :name="name">' },
    AuthPasswordInput: { props: ['name'], template: '<div><input :name="name" type="password"><button type="button">Show password</button></div>' },
    CheckboxInput: { props: ['name'], template: '<label><input :name="name" type="checkbox"><slot name="label" /></label>' },
    UButton: { props: ['label'], template: '<button>{{ label }}</button>' },
    VTransition: { template: '<div><slot /></div>' },
    SocialAuthButtons: { props: ['disabled'], template: '<div><button type="button" :disabled="disabled">OAuth</button><a href="/terms-conditions">Terms</a></div>' },
    NuxtLink: { props: ['to'], template: '<a href="/native-link"><slot /></a>' },
  },
}

beforeEach(() => {
  vi.stubGlobal('useRoute', () => ({ query: {}, params: {} }))
  vi.stubGlobal('useRuntimeConfig', () => ({ public: {} }))
  vi.stubGlobal('useAlert', () => ({ success: vi.fn(), error: vi.fn() }))
  vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
  vi.stubGlobal('useFeatureFlagRef', () => ref(false))
  vi.stubGlobal('useSocialAuth', () => ({ registrationOpen: ref(true) }))
  vi.stubGlobal('useWindowMessage', () => ({ listen: vi.fn(), send: vi.fn() }))
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
  vi.stubGlobal('useForm', (data: Record<string, unknown>) => reactive(new Form(data)))
})

afterEach(() => { vi.unstubAllGlobals() })

describe.each([
  { name: 'page login', component: LoginForm, props: {} },
  { name: 'quick login', component: LoginForm, props: { isQuick: true } },
  { name: 'page registration', component: RegisterForm, props: {} },
  { name: 'quick registration', component: RegisterForm, props: { isQuick: true } },
  { name: 'setup registration', component: RegisterForm, props: { isSetup: true } },
])('$name hydration readiness', ({ component, props }) => {
  it('renders visible but natively disabled inputs and action buttons without disabling links', async () => {
    const html = await renderToString(component, { props, global })
    const container = document.createElement('div')
    container.innerHTML = html
    const form = container.querySelector('form')!
    expect(form.getAttribute('method')).toBe('POST')
    expect(form.getAttribute('aria-busy')).toBe('true')
    const controls = [...form.querySelectorAll('input, button')]
    expect(controls.length).toBeGreaterThan(3)
    expect(controls.every(control => control.matches(':disabled'))).toBe(true)
    const links = [...form.querySelectorAll('a[href]')]
    expect(links.length).toBeGreaterThan(0)
    expect(links.every(link => !link.closest('[inert]') && !link.matches(':disabled'))).toBe(true)
  })

  it('enables controls only after mounting the existing form component', async () => {
    const wrapper = mount(component, { props, global })
    await nextTick()
    expect(wrapper.get('form').attributes('aria-busy')).toBe('false')
    expect(wrapper.find('fieldset[disabled]').exists()).toBe(false)
    expect(wrapper.findAll('input, button').every(control => !control.element.matches(':disabled'))).toBe(true)
    wrapper.unmount()
  })
})
