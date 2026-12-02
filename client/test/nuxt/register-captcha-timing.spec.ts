// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import Form from '~/composables/lib/vForm/Form'

/**
 * reCAPTCHA is drawn once someone starts the email path, not on arrival.
 *
 * Google sign-up never needs it, and most visitors who leave /register do so
 * within seconds. What must not change is that the email path still carries
 * the widget before anyone can finish it, and that a submission made before
 * it appeared still reaches the API — which rejects a missing token on its own
 * (RegisterTest: "requires hcaptcha token in production").
 */

const state = vi.hoisted(() => ({
  route: { fullPath: '/register', query: {} as Record<string, string> },
  register: vi.fn(),
  logEvent: vi.fn(),
  forms: [] as Form[],
  flags: {} as Record<string, unknown>,
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ register: () => ({ mutateAsync: state.register }) }),
}))
vi.mock('~/composables/query/useOAuth', () => ({
  useOAuth: () => ({ guestConnect: vi.fn() }),
}))
vi.mock('~/composables/useAuthFlow', () => ({
  useAuthFlow: () => ({
    showTwoFactorModal: ref(false), pendingAuthToken: ref(null),
    handleTwoFactorVerified: vi.fn(), handleTwoFactorCancel: vi.fn(),
  }),
  useIsAuthenticated: () => ({ isAuthenticated: ref(false) }),
}))
vi.mock('~/composables/usePostAuthNavigation', () => ({
  usePostAuthNavigation: () => ({ navigateAfterAuth: vi.fn().mockResolvedValue(true) }),
}))
vi.mock('~/composables/useWindowMessage', () => ({
  WindowMessageTypes: { LOGIN_COMPLETE: 'login' },
  useWindowMessage: () => ({ listen: vi.fn(), send: vi.fn() }),
}))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRuntimeConfig', () => () => ({ public: {} }))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.logEvent }))
mockNuxtImport('useFeatureFlagRef', () => (path: string, fallback: unknown) => computed(() => (path in state.flags ? state.flags[path] : fallback)))
mockNuxtImport('useAttribution', () => () => ({ attribution: ref(null), getPayload: () => null }))
mockNuxtImport('useForm', () => (data: Record<string, unknown>) => {
  const form = reactive(new Form(data))
  state.forms.push(form)
  return form
})

import RegisterForm from '~/components/pages/auth/components/RegisterForm.vue'

const global = {
  mocks: { $t: (key: string) => key },
  stubs: {
    TwoFactorVerificationModal: true, ClientOnly: true, GoogleOneTap: true,
    PasswordStrengthIndicator: true, UIcon: true,
    CaptchaInput: { props: ['siteKey'], methods: { reset() {} }, template: '<div data-testid="captcha" :data-site-key="siteKey" />' },
    SocialAuthButtons: { template: '<button type="button" data-testid="google">Google</button>' },
    VForm: { props: ['form'], template: '<form><slot /></form>' },
    TextInput: { props: ['name'], template: '<input :name="name">' },
    AuthPasswordInput: { props: ['name'], template: '<input :name="name" type="password">' },
    CheckboxInput: { props: ['name'], template: '<input :name="name" type="checkbox">' },
    UButton: { props: ['label', 'type'], template: '<button :type="type">{{ label }}</button>' },
    NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
  },
}

const wrappers: VueWrapper[] = []
function mountForm() {
  const wrapper = mount(RegisterForm, { global, attachTo: document.body })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  state.route = reactive({ fullPath: '/register', query: {} })
  state.flags = { 'services.captcha_site_keys': { recaptcha: 'site-key' }, self_hosted: false }
  state.forms = []
  state.register.mockReset().mockResolvedValue({})
  state.logEvent.mockReset()
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('register form captcha timing', () => {
  it('holds the captcha back on arrival', async () => {
    const wrapper = mountForm()
    await nextTick()

    expect(wrapper.find('[data-testid="google"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="captcha"]').exists()).toBe(false)
  })

  it('draws the captcha as soon as the email path is entered', async () => {
    const wrapper = mountForm()
    await nextTick()
    await wrapper.get('input[name="name"]').trigger('focusin')

    expect(wrapper.get('[data-testid="captcha"]').attributes('data-site-key')).toBe('site-key')
  })

  it('draws it when autofill fills a field without focusing it', async () => {
    const wrapper = mountForm()
    await nextTick()
    state.forms[0].email = 'owner@business.test'
    await nextTick()

    expect(wrapper.find('[data-testid="captcha"]').exists()).toBe(true)
  })

  it('does not draw it for the Google path', async () => {
    const wrapper = mountForm()
    await nextTick()
    await wrapper.get('[data-testid="google"]').trigger('focusin')

    expect(wrapper.find('[data-testid="captcha"]').exists()).toBe(false)
  })

  it('draws it on a bare submission, which stops at the form\'s own checks', async () => {
    const wrapper = mountForm()
    await nextTick()
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="captcha"]').exists()).toBe(true)
    expect(state.register).not.toHaveBeenCalled()
    expect(state.forms[0].errors.has('email')).toBe(true)
  })

  it('still sends a complete submission without a token, for the API to judge', async () => {
    const wrapper = mountForm()
    await nextTick()
    Object.assign(state.forms[0], { name: 'נועה', email: 'owner@business.test', password: 'Abcd1234' })
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="captcha"]').exists()).toBe(true)
    expect(state.register).toHaveBeenCalledOnce()
    expect(state.register.mock.calls[0][0]).toMatchObject({ 'g-recaptcha-response': null, agree_terms: true })
  })

  it('never draws a captcha the API does not ask for', async () => {
    state.flags['services.captcha_site_keys'] = null
    const wrapper = mountForm()
    await nextTick()
    await wrapper.get('input[name="email"]').trigger('focusin')

    expect(wrapper.find('[data-testid="captcha"]').exists()).toBe(false)
  })
})
