// @vitest-environment nuxt
/**
 * The sign-in form must never dead-end a user who is already signed in.
 *
 * Reported from production: sign in, stay on /login, try again, get
 * "כבר התחברתם" ("already authenticated"). The first attempt had *worked* — the
 * token was stored — but the redirect never landed, so the form was still
 * there, and the second POST /login carried the token the first one minted.
 * The API's `guest` guard rejects that with 400, which the form then rendered
 * as a red error the user could do nothing about.
 *
 * Two ways out, both covered here: don't send the request at all when the token
 * says we are already in, and treat the API saying so as "go", not as a failure.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref, reactive } from 'vue'
import LoginForm from '~/components/pages/auth/components/LoginForm.vue'
import Form from '~/composables/lib/vForm/Form.js'

const { mutateAsyncSpy, navigateAfterAuthSpy, isAuthenticated } = vi.hoisted(() => ({
  mutateAsyncSpy: vi.fn(),
  navigateAfterAuthSpy: vi.fn(),
  isAuthenticated: { value: false },
}))

vi.mock('~/composables/useAuthFlow', () => ({
  useAuthFlow: () => ({
    showTwoFactorModal: ref(false),
    pendingAuthToken: ref(null),
    handleTwoFactorVerified: vi.fn(() => Promise.resolve()),
    handleTwoFactorCancel: vi.fn(),
    handleTwoFactorError: vi.fn(() => null),
  }),
  useIsAuthenticated: () => ({ isAuthenticated }),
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

// LoginForm imports this explicitly, so a global stub would not be seen.
vi.mock('~/composables/usePostAuthNavigation', () => ({
  usePostAuthNavigation: () => ({ navigateAfterAuth: navigateAfterAuthSpy }),
}))

const mountForm = () => {
  vi.stubGlobal('useRouter', () => ({ push: vi.fn(), replace: vi.fn() }))
  vi.stubGlobal('useRoute', () => ({ params: {}, query: {} }))
  vi.stubGlobal('useAlert', () => ({ success: vi.fn(), error: vi.fn() }))
  vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
  vi.stubGlobal('useFeatureFlagRef', () => ref(false))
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
        NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
        ClientOnly: true,
        GoogleOneTap: true,
      },
    },
  })
}

const fillCredentials = (vm: any) => {
  vm.form.email = 'someone@example.com'
  vm.form.password = 'correct-horse'
}

describe('login form, already-authenticated dead end', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isAuthenticated.value = false
    navigateAfterAuthSpy.mockResolvedValue(true)
    mutateAsyncSpy.mockResolvedValue({ token: 'jwt', expires_in: 3600 })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('leaves instead of re-authenticating when the token is already stored', async () => {
    isAuthenticated.value = true

    const wrapper = mountForm()
    const vm = wrapper.vm as any
    fillCredentials(vm)

    await vm.login()
    await flushPromises()

    // Sending this is what produced "already authenticated" in the first place.
    expect(mutateAsyncSpy).not.toHaveBeenCalled()
    expect(navigateAfterAuthSpy).toHaveBeenCalledOnce()
  })

  it('treats the API rejecting a signed-in caller as a cue to navigate', async () => {
    mutateAsyncSpy.mockRejectedValue({
      data: { error: 'כבר התחברתם.', error_code: 'already_authenticated' },
    })

    const wrapper = mountForm()
    const vm = wrapper.vm as any
    fillCredentials(vm)

    await vm.login()
    await flushPromises()

    expect(navigateAfterAuthSpy).toHaveBeenCalledOnce()
    // Nothing here is the user's to fix, so nothing is shown to them.
    expect(wrapper.text()).not.toContain('כבר התחברתם')
  })

  it('sends one request per gesture, not one per event that reaches it', async () => {
    // Enter in the password field emits `input-filled` *and* submits the form;
    // password managers fire both. The second request is the one that arrives
    // holding the token the first one just minted.
    let resolveLogin: (value: unknown) => void = () => {}
    mutateAsyncSpy.mockImplementation(() => new Promise((resolve) => { resolveLogin = resolve }))

    const wrapper = mountForm()
    const vm = wrapper.vm as any
    fillCredentials(vm)

    vm.login()
    vm.login()

    expect(mutateAsyncSpy).toHaveBeenCalledOnce()

    resolveLogin({ token: 'jwt', expires_in: 3600 })
    await flushPromises()

    expect(navigateAfterAuthSpy).toHaveBeenCalledOnce()
  })

  it('hands the form back if even the fallback navigation refuses', async () => {
    navigateAfterAuthSpy.mockRejectedValue(new Error('nowhere to go'))

    const wrapper = mountForm()
    const vm = wrapper.vm as any
    fillCredentials(vm)

    await vm.login()
    await flushPromises()

    // A permanently spinning button is its own dead end.
    expect(vm.redirecting).toBe(false)
  })
})
