import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref, reactive } from 'vue'
import LoginForm from '~/components/pages/auth/components/LoginForm.vue'
import Form from '~/composables/lib/vForm/Form.js'

/**
 * A wrong password used to render as a red line under the *email* field, with
 * nothing to do about it. A real user hit that on production: six attempts,
 * a detour to the reset page she never submitted, and no sign-in. The form now
 * answers a rejected credential in its own block and puts the reset one tap
 * away, so this pins the behaviour that dead end is gone.
 */

const rejection = {
    data: {
        message: 'wrong-credentials-message',
        errors: { email: ['wrong-credentials-message'] },
        error_code: 'invalid_credentials',
    },
}

const { mutateAsyncSpy } = vi.hoisted(() => ({
    mutateAsyncSpy: vi.fn(),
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

describe('login form, rejected credentials', () => {
    const mountForm = () => {
        vi.stubGlobal('useRouter', () => ({ push: vi.fn(), replace: vi.fn() }))
        vi.stubGlobal('useRoute', () => ({ params: {}, query: {} }))
        vi.stubGlobal('useAlert', () => ({ success: vi.fn(), error: vi.fn() }))
        vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
        vi.stubGlobal('useFeatureFlagRef', () => ref(false))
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
                    NuxtLink: {
                        props: ['to'],
                        template: '<a :data-to="JSON.stringify(to)"><slot /></a>',
                    },
                    ClientOnly: true,
                    GoogleOneTap: true,
                },
            },
        })
    }

    beforeEach(() => {
        vi.clearAllMocks()
        mutateAsyncSpy.mockRejectedValue(rejection)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('offers a password reset instead of blaming the email field', async () => {
        const wrapper = mountForm()
        const vm = wrapper.vm as any

        vm.form.email = 'someone@example.com'
        vm.form.password = 'wrong-password'
        await vm.login()
        await flushPromises()

        expect(wrapper.text()).toContain('wrong-credentials-message')
        expect(wrapper.text()).toContain('auth.login.reset_password_cta')
        // The address was never the problem, so nothing is marked against it.
        expect(vm.form.errors.has('email')).toBe(false)
    })

    it('carries the address to the reset page so it is not retyped', async () => {
        const wrapper = mountForm()
        const vm = wrapper.vm as any

        vm.form.email = 'someone@example.com'
        vm.form.password = 'wrong-password'
        await vm.login()
        await flushPromises()

        const alert = wrapper.get('[role="alert"]')
        const resetLinks = alert.findAll('a[data-to]')
            .map((link) => JSON.parse(link.attributes('data-to') as string))

        expect(resetLinks).toHaveLength(1)
        expect(resetLinks[0]).toEqual({
            name: 'password-email',
            query: { email: 'someone@example.com' },
        })
    })

    it('drops the verdict as soon as the user changes what they typed', async () => {
        const wrapper = mountForm()
        const vm = wrapper.vm as any

        vm.form.email = 'someone@example.com'
        vm.form.password = 'wrong-password'
        await vm.login()
        await flushPromises()
        expect(wrapper.text()).toContain('auth.login.reset_password_cta')

        vm.form.password = 'another-try'
        await flushPromises()

        expect(wrapper.text()).not.toContain('auth.login.reset_password_cta')
    })

    it('leaves an unrelated failure to its normal field-level rendering', async () => {
        mutateAsyncSpy.mockRejectedValue({
            data: { message: 'blocked', errors: { email: ['blocked'] } },
        })

        const wrapper = mountForm()
        const vm = wrapper.vm as any

        vm.form.email = 'someone@example.com'
        vm.form.password = 'wrong-password'
        await vm.login()
        await flushPromises()

        expect(wrapper.text()).not.toContain('auth.login.reset_password_cta')
        expect(vm.form.errors.has('email')).toBe(true)
    })
})
