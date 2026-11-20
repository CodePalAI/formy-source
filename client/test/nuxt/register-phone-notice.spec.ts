// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import Form from '~/composables/lib/vForm/Form'

/**
 * The register form's phone notice is the permission recorded with the
 * number: it names SMS only while the server says a number without WhatsApp
 * would really be sent the tutorial by SMS.
 */
const state = vi.hoisted(() => ({
  route: { fullPath: '/register', query: {} as Record<string, string> },
  flags: {} as Record<string, unknown>,
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ register: () => ({ mutateAsync: vi.fn() }) }),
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
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))
mockNuxtImport('useFeatureFlagRef', () => (path: string, fallback: unknown) => computed(() => (path in state.flags ? state.flags[path] : fallback)))
mockNuxtImport('useAttribution', () => () => ({ attribution: ref(null), getPayload: () => null }))
mockNuxtImport('useForm', () => (data: Record<string, unknown>) => reactive(new Form(data)))

import RegisterForm from '~/components/pages/auth/components/RegisterForm.vue'

const global = {
  mocks: { $t: (key: string) => key },
  stubs: {
    TwoFactorVerificationModal: true, ClientOnly: true, GoogleOneTap: true,
    PasswordStrengthIndicator: true, UIcon: true, CaptchaInput: true,
    SocialAuthButtons: { template: '<button type="button">Google</button>' },
    VForm: { props: ['form'], template: '<form><slot /></form>' },
    TextInput: { props: ['name'], template: '<input :name="name">' },
    AuthPasswordInput: { props: ['name'], template: '<input :name="name" type="password">' },
    CheckboxInput: { props: ['name'], template: '<input :name="name" type="checkbox">' },
    AuthPhoneField: { props: ['notice'], template: '<p data-testid="phone-notice">{{ notice }}</p>' },
    UButton: { props: ['label', 'type'], template: '<button :type="type">{{ label }}</button>' },
    NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
  },
}

const wrappers: VueWrapper[] = []

beforeEach(() => {
  state.route = reactive({ fullPath: '/register', query: {} })
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('the register form phone notice', () => {
  it.each([
    [{ 'auth.whatsapp_welcome': true, 'auth.welcome_sms_fallback': true }, 'auth.phone.notice_welcome_sms'],
    [{ 'auth.whatsapp_welcome': true, 'auth.welcome_sms_fallback': false }, 'auth.phone.notice_welcome'],
    [{ 'auth.whatsapp_welcome': false, 'auth.welcome_sms_fallback': true }, 'auth.phone.notice_contact'],
    [{}, 'auth.phone.notice_contact'],
  ])('with %o shows %s', async (flags, notice) => {
    state.flags = { self_hosted: false, 'auth.registration_phone': 'required', ...flags }
    const wrapper = mount(RegisterForm, { global, attachTo: document.body })
    wrappers.push(wrapper)
    await nextTick()

    // The field is a lazy component: wait for its chunk, then read the notice it was given.
    await vi.waitFor(() => expect(document.querySelector('[data-testid="phone-notice"]')).not.toBeNull())
    expect(document.querySelector('[data-testid="phone-notice"]')?.textContent).toBe(notice)
  })
})
