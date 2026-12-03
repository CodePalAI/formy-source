import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import QuickRegister from '~/components/pages/auth/components/QuickRegister.vue'
import { WindowMessageTypes } from '~/composables/useWindowMessage'
import LoginForm from '~/components/pages/auth/components/LoginForm.vue'
import RegisterForm from '~/components/pages/auth/components/RegisterForm.vue'

const state = vi.hoisted(() => ({
  app: {
    quickLoginModal: true,
    quickRegisterModal: false,
    isUnauthorizedError: false,
  },
  authenticated: { value: false },
  push: vi.fn(),
  success: vi.fn(),
  listeners: {} as Record<string, () => void>,
  sent: [] as string[],
  getUser: vi.fn(),
  authStore: { initStore: vi.fn(), logout: vi.fn(), token: 'jwt-desktop-view' as string | null },
  reason: { value: 'expired' },
  refusal: { lift: vi.fn(), refuse: vi.fn() },
  manualLogout: vi.fn(),
  apiLogout: vi.fn(),
}))

vi.mock('~/api/auth', () => ({
  authApi: { user: { get: state.getUser }, logout: state.apiLogout },
}))


mockNuxtImport('useIsAuthenticated', () => () => ({ isAuthenticated: state.authenticated }))
mockNuxtImport('useUnauthorizedReason', () => () => state.reason)
mockNuxtImport('useAuthFlow', () => () => ({ handleManualLogout: state.manualLogout }))
mockNuxtImport('useRefusedToken', () => () => state.refusal)
mockNuxtImport('useRouter', () => () => ({ push: state.push }))
mockNuxtImport('useAlert', () => () => ({ success: state.success }))
mockNuxtImport('useWindowMessage', () => (type: string) => ({
  listen: (callback: () => void) => { state.listeners[type] = callback },
  send: () => { state.sent.push(type) },
}))

const wrappers: VueWrapper[] = []

function mountModal() {
  const wrapper = mount(QuickRegister, {
    global: {
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      mocks: { $t: (key: string) => key },
      stubs: {
        UModal: {
          props: ['open', 'title', 'description', 'dismissible', 'ui'],
          emits: ['update:open'],
          template: `<div v-if="open" role="dialog" :data-dismissible="dismissible">
            <h2><slot name="title">{{ title }}</slot></h2>
            <p v-if="description">{{ description }}</p>
            <section><slot name="body" /></section>
            <footer v-if="$slots.footer"><slot name="footer" /></footer>
            <button aria-label="Close" @click="$emit('update:open', false)" />
          </div>`,
        },
        LoginForm: {
          name: 'LoginForm',
          props: ['isQuick'],
          emits: ['openRegister'],
          template: '<form />',
        },
        RegisterForm: {
          name: 'RegisterForm',
          props: ['isQuick'],
          emits: ['openLogin'],
          template: '<form />',
        },
        UButton: {
          props: ['label', 'variant'],
          template: '<button :data-variant="variant">{{ label }}</button>',
        },
        AuthPhoneStep: {
          name: 'AuthPhoneStep',
          props: ['surface', 'user'],
          emits: ['saved', 'sign-out'],
          template: '<div data-phone-step :data-surface="surface" />',
        },
        UIcon: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  state.app = reactive({
    quickLoginModal: true,
    quickRegisterModal: false,
    isUnauthorizedError: false,
  })
  state.authenticated = ref(false)
  state.reason = ref('expired')
  state.authStore.token = 'jwt-desktop-view'
  state.listeners = {}
  state.sent = []
  state.authStore.initStore.mockImplementation(() => { state.authenticated.value = true })
  vi.stubGlobal('useAppStore', () => state.app)
  vi.stubGlobal('useAuthStore', () => state.authStore)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('quick login modal', () => {
  it('shows the normal sign-in header without a logout footer', () => {
    const wrapper = mountModal()

    expect(wrapper.get('h2').text()).toBe('auth.quick.login_title')
    expect(wrapper.text()).toContain('auth.login.subtitle')
    expect(wrapper.find('footer').exists()).toBe(false)
    expect(wrapper.get('[role="dialog"]').attributes('data-dismissible')).toBe('true')
    expect(wrapper.getComponent(LoginForm).props('isQuick')).toBe(true)
  })

  it('explains an expired session once in the header and retains the logout warning', () => {
    state.app.isUnauthorizedError = true
    const wrapper = mountModal()

    expect(wrapper.get('h2').text()).toBe('auth.quick.expired_title')
    expect(wrapper.text().match(/auth\.quick\.expired_body/g)).toHaveLength(1)
    expect(wrapper.get('[role="dialog"]').attributes('data-dismissible')).toBe('false')

    const logout = wrapper.get('footer button')
    expect(logout.attributes('data-variant')).toBe('link')
    expect(logout.attributes('type')).toBe('button')
    const warning = wrapper.get('footer p')
    expect(warning.text()).toBe('auth.quick.logout_warning')
    expect(logout.attributes('aria-describedby')).toBe(warning.attributes('id'))
  })

  it('still switches between quick sign-in and registration in place', async () => {
    const wrapper = mountModal()

    wrapper.getComponent(LoginForm).vm.$emit('openRegister')
    await nextTick()
    expect(state.app.quickLoginModal).toBe(false)
    expect(state.app.quickRegisterModal).toBe(true)
    expect(wrapper.get('h2').text()).toBe('auth.quick.register_title')
    expect(wrapper.emitted('reopen')).toHaveLength(1)

    wrapper.getComponent(RegisterForm).vm.$emit('openLogin')
    await nextTick()
    expect(state.app.quickLoginModal).toBe(true)
    expect(state.app.quickRegisterModal).toBe(false)
    expect(wrapper.get('h2').text()).toBe('auth.quick.login_title')
  })

  it('closes the expired-session modal after successful authentication', async () => {
    state.app.isUnauthorizedError = true
    const wrapper = mountModal()

    state.authenticated.value = true
    await nextTick()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(state.app.isUnauthorizedError).toBe(false)
    expect(state.success).toHaveBeenCalledExactlyOnceWith('auth.quick.success')
    expect(state.push).not.toHaveBeenCalled()
  })

  it('keeps the logout action available without submitting the login form', async () => {
    state.app.isUnauthorizedError = true
    const wrapper = mountModal()

    await wrapper.get('footer button').trigger('click')

    expect(state.app.quickLoginModal).toBe(false)
    expect(state.app.quickRegisterModal).toBe(false)
    expect(state.app.isUnauthorizedError).toBe(false)
    expect(state.push).toHaveBeenCalledExactlyOnceWith('/login')
  })

  it('retains the explicit close action', async () => {
    const wrapper = mountModal()

    await wrapper.get('button[aria-label="Close"]').trigger('click')

    expect(state.app.quickLoginModal).toBe(false)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })
  describe('a social sign-up that still owes its mobile number', () => {
    const completeSocialSignIn = async () => {
      state.listeners[WindowMessageTypes.LOGIN_COMPLETE]()
      await flushPromises()
      await nextTick()
    }

    it('finishes in the modal, undismissable, before anything navigates', async () => {
      state.app.quickLoginModal = false
      state.app.quickRegisterModal = true
      state.getUser.mockResolvedValue({ id: 3, needs_phone: true, whatsapp_welcome_preview: null })
      const wrapper = mountModal()

      await completeSocialSignIn()

      expect(state.app.quickRegisterModal).toBe(false)
      const dialog = wrapper.get('[role="dialog"]')
      expect(dialog.attributes('data-dismissible')).toBe('false')
      expect(dialog.get('h2').text()).toBe('auth.phone_step.title_contact')
      expect(dialog.get('[data-phone-step]').attributes('data-surface')).toBe('quick')
      expect(state.sent).not.toContain(WindowMessageTypes.AFTER_LOGIN)
      expect(state.success).not.toHaveBeenCalled()

      wrapper.getComponent({ name: 'AuthPhoneStep' }).vm.$emit('saved', { id: 3, needs_phone: false })
      await nextTick()

      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      expect(state.sent).toContain(WindowMessageTypes.AFTER_LOGIN)
      expect(state.success).toHaveBeenCalledExactlyOnceWith('auth.quick.success')
      expect(state.push).not.toHaveBeenCalled()
    })

    it('signs out in place, leaving the visitor on the page as a guest', async () => {
      state.getUser.mockResolvedValue({ id: 3, needs_phone: true, whatsapp_welcome_preview: null })
      const wrapper = mountModal()

      await completeSocialSignIn()
      wrapper.getComponent({ name: 'AuthPhoneStep' }).vm.$emit('sign-out')
      await nextTick()

      expect(state.authStore.logout).toHaveBeenCalledOnce()
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      expect(state.sent).not.toContain(WindowMessageTypes.AFTER_LOGIN)
      expect(state.push).not.toHaveBeenCalled()
    })

    it('does not stop an account that already has its number', async () => {
      state.getUser.mockResolvedValue({ id: 3, needs_phone: false })
      const wrapper = mountModal()

      await completeSocialSignIn()

      expect(wrapper.find('[data-phone-step]').exists()).toBe(false)
      expect(state.sent).toContain(WindowMessageTypes.AFTER_LOGIN)
      expect(state.success).toHaveBeenCalledExactlyOnceWith('auth.quick.success')
    })
  })
})

describe('quick login modal when the browser view changed', () => {
  it('says so in its own words, keeps the session, and offers to try again as well as signing in again', async () => {
    state.app.isUnauthorizedError = true
    state.reason.value = 'browser_changed'
    state.authenticated.value = true
    const wrapper = mountModal()

    expect(wrapper.get('h2').text()).toBe('auth.quick.browser_changed_title')
    expect(wrapper.text().match(/auth\.quick\.browser_changed_body/g)).toHaveLength(1)
    expect(wrapper.text()).not.toContain('auth.quick.expired_title')
    expect(wrapper.get('[role="dialog"]').attributes('data-dismissible')).toBe('false')
    expect(wrapper.getComponent(LoginForm).props('isQuick')).toBe(true)

    expect(wrapper.get('[data-testid="quick-login-try-again"]').text()).toBe('auth.quick.try_again')
    // Signing out instead is still there, with its warning
    expect(wrapper.findAll('footer button').map(button => button.text())).toEqual(['auth.quick.try_again', 'auth.quick.logout'])
  })

  it('tries the token once more on "ניסיון נוסף": working here again, the notice closes and nothing is lost', async () => {
    state.getUser.mockResolvedValueOnce({ id: 1 })
    state.app.isUnauthorizedError = true
    state.reason.value = 'browser_changed'
    state.authenticated.value = true
    const wrapper = mountModal()

    await wrapper.get('[data-testid="quick-login-try-again"]').trigger('click')
    await flushPromises()

    expect(state.getUser).toHaveBeenCalledWith({ headers: { Authorization: 'Bearer jwt-desktop-view' } })
    expect(state.refusal.lift).toHaveBeenCalledOnce()
    expect(state.app.isUnauthorizedError).toBe(false)
    expect(state.app.quickLoginModal).toBe(false)
  })

  it('keeps the notice, and the tab refusing the token, while the view is still the changed one', async () => {
    state.getUser.mockRejectedValueOnce(Object.assign(new Error('Unauthorized'), { status: 401 }))
    state.app.isUnauthorizedError = true
    state.reason.value = 'browser_changed'
    state.authenticated.value = true
    const wrapper = mountModal()

    await wrapper.get('[data-testid="quick-login-try-again"]').trigger('click')
    await flushPromises()

    expect(state.refusal.lift).not.toHaveBeenCalled()
    expect(state.app.isUnauthorizedError).toBe(true)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
  })

  it('closes once signed in again here, though the session never ended: a new token over the kept one', async () => {
    const session = reactive({ ...state.authStore, token: 'jwt-for-the-desktop-view' })
    vi.stubGlobal('useAuthStore', () => session)
    state.app.isUnauthorizedError = true
    state.reason.value = 'browser_changed'
    state.authenticated.value = true
    const wrapper = mountModal()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)

    session.token = 'jwt-for-the-phone-view'
    await flushPromises()

    expect(state.app.quickLoginModal).toBe(false)
    expect(state.app.isUnauthorizedError).toBe(false)
    expect(state.success).toHaveBeenCalledWith('auth.quick.success')
  })

  it('signs out for real from the kept session: the cache cleared and the sign-out run here, not asked of the API', async () => {
    const clear = vi.spyOn(QueryClient.prototype, 'clear')
    state.app.isUnauthorizedError = true
    state.reason.value = 'browser_changed'
    state.authenticated.value = true
    const wrapper = mountModal()

    await wrapper.findAll('footer button').find(button => button.text() === 'auth.quick.logout')!.trigger('click')
    await flushPromises()

    expect(state.manualLogout).toHaveBeenCalledOnce()
    expect(clear).toHaveBeenCalled()
    expect(state.apiLogout).not.toHaveBeenCalled()
    expect(state.app.isUnauthorizedError).toBe(false)
    expect(state.app.quickLoginModal).toBe(false)
    clear.mockRestore()
  })

  it('still only goes to sign-in from a session that expired, its token already gone', async () => {
    state.app.isUnauthorizedError = true
    const wrapper = mountModal()

    await wrapper.findAll('footer button').find(button => button.text() === 'auth.quick.logout')!.trigger('click')
    await flushPromises()

    expect(state.push).toHaveBeenCalledWith('/login')
    expect(state.manualLogout).not.toHaveBeenCalled()
  })

  it('keeps the words for a session that expired when the view did not change', () => {
    state.app.isUnauthorizedError = true
    const wrapper = mountModal()
    expect(wrapper.get('h2').text()).toBe('auth.quick.expired_title')
    expect(wrapper.find('[data-testid="quick-login-try-again"]').exists()).toBe(false)
  })
})
