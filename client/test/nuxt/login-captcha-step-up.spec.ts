import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref, reactive } from 'vue'
import LoginForm from '~/components/pages/auth/components/LoginForm.vue'
import Form from '~/composables/lib/vForm/Form.js'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

mockNuxtImport('useFeatureFlagRef', () => (key: string, fallback: unknown = null) => ref(
    key === 'services.captcha_site_keys' ? { recaptcha: 'site-key' } : fallback,
))

/**
 * After too many wrong passwords for one address from anywhere, the API asks
 * for a CAPTCHA (LoginController::validateLogin). The form shows the widget
 * only then, and sends the solved token with the next attempt.
 */

const captchaDemand = {
    data: {
        message: 'complete-captcha',
        errors: { 'g-recaptcha-response': ['complete-captcha'] },
    },
}

const { mutateAsyncSpy, resetSpy } = vi.hoisted(() => ({
    mutateAsyncSpy: vi.fn(),
    resetSpy: vi.fn(),
}))

vi.mock('~/composables/useAuthFlow', () => ({
    useAuthFlow: () => ({
        showTwoFactorModal: ref(false),
        pendingAuthToken: ref(null),
        handleTwoFactorVerified: vi.fn(() => Promise.resolve()),
        handleTwoFactorCancel: vi.fn(),
        handleTwoFactorError: vi.fn(() => null),
    }),
    useIsAuthenticated: () => ({ isAuthenticated: ref(false) }),
}))

vi.mock('~/composables/query/useOAuth', () => ({
    useOAuth: () => ({ guestConnect: vi.fn() }),
}))

vi.mock('~/composables/query/useAuth', () => ({
    useAuth: () => ({ login: () => ({ mutateAsync: mutateAsyncSpy }) }),
}))

vi.mock('~/composables/useOidcLinking', () => ({
    useOidcLinking: () => ({
        linkToken: ref(null),
        startLink: vi.fn(),
        clearLinkToken: vi.fn(),
        completeLinkIfNeeded: vi.fn(() => Promise.resolve(false)),
    }),
}))

describe('login form, CAPTCHA step-up', () => {
    const mountForm = () => {
        vi.stubGlobal('useRouter', () => ({ push: vi.fn(), replace: vi.fn() }))
        vi.stubGlobal('useRoute', () => ({ params: {}, query: {} }))
        vi.stubGlobal('useAlert', () => ({ success: vi.fn(), error: vi.fn() }))
        vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
        vi.stubGlobal('usePostAuthNavigation', () => ({
            navigateAfterAuth: vi.fn(() => Promise.resolve()),
        }))
        vi.stubGlobal('useWindowMessage', () => ({ listen: vi.fn(), send: vi.fn() }))
        vi.stubGlobal('useI18n', () => ({
            t: (key: string) => key,
            locale: ref('he'),
            setLocale: vi.fn(),
        }))
        vi.stubGlobal('useForm', (data: Record<string, unknown>) => reactive(new Form(data)))

        return mount(LoginForm, {
            global: {
                mocks: { $t: (key: string) => key },
                stubs: {
                    ForgotPasswordModal: true,
                    TwoFactorVerificationModal: true,
                    VForm: { template: '<form><slot /></form>', props: ['form'] },
                    TextInput: true,
                    AuthPasswordInput: true,
                    CheckboxInput: true,
                    UButton: true,
                    VTransition: { template: '<div><slot /></div>' },
                    NuxtLink: true,
                    ClientOnly: true,
                    GoogleOneTap: true,
                    CaptchaInput: {
                        name: 'CaptchaInput',
                        props: ['siteKey', 'provider', 'form', 'language'],
                        template: '<div data-test="captcha" :data-site-key="siteKey" />',
                        methods: { reset: resetSpy },
                    },
                },
            },
        })
    }

    beforeEach(() => {
        vi.clearAllMocks()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('shows no CAPTCHA until the API asks for one', async () => {
        mutateAsyncSpy.mockResolvedValue({})
        const wrapper = mountForm()

        expect(wrapper.find('[data-test="captcha"]').exists()).toBe(false)
    })

    it('shows the CAPTCHA once the API asks, and sends its token next time', async () => {
        mutateAsyncSpy.mockRejectedValueOnce(captchaDemand)
        const wrapper = mountForm()
        const vm = wrapper.vm as any

        vm.form.email = 'someone@example.com'
        vm.form.password = 'Abcd@1234'
        await vm.login()
        await flushPromises()

        const captcha = wrapper.find('[data-test="captcha"]')
        expect(captcha.exists()).toBe(true)
        expect(captcha.attributes('data-site-key')).toBe('site-key')

        mutateAsyncSpy.mockResolvedValueOnce({})
        vm.form['g-recaptcha-response'] = 'solved-token'
        await vm.login()
        await flushPromises()

        expect(mutateAsyncSpy).toHaveBeenLastCalledWith(
            expect.objectContaining({ 'g-recaptcha-response': 'solved-token' }),
        )
        // A token verifies once; the next attempt needs a fresh one.
        expect(resetSpy).toHaveBeenCalled()
        expect(vm.form['g-recaptcha-response']).toBeNull()
    })
})
