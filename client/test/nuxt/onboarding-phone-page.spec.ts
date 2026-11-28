import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import OnboardingPhonePage from '~/pages/onboarding/phone.vue'

const state = vi.hoisted(() => ({
  navigateTo: vi.fn(),
  log: vi.fn(),
  getUser: vi.fn(),
  logout: vi.fn(),
  query: {} as Record<string, unknown>,
  user: null as unknown,
}))

vi.mock('~/api/auth', () => ({
  authApi: { user: { get: state.getUser } },
}))

mockNuxtImport('navigateTo', () => state.navigateTo)
mockNuxtImport('useRoute', () => () => ({ query: state.query }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.log }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: ref(state.user) }),
  logout: () => ({ mutateAsync: state.logout }),
}))

const PREVIEW = { first_name: 'נועה', topic: 'שולחים טופס לחתימה', poster_url: null }
const wrappers: VueWrapper[] = []

function mountPage() {
  const wrapper = mount(OnboardingPhonePage, {
    global: {
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      stubs: {
        AuthEntryScaffold: {
          name: 'AuthEntryScaffold',
          props: ['mode', 'title', 'subtitle', 'stepLabel', 'exitLabel', 'exitPrompt', 'exitBusy'],
          emits: ['exit'],
          template: `<main :data-mode="mode">
            <h1>{{ title }}</h1><p class="sub">{{ subtitle }}</p><span class="step">{{ stepLabel }}</span>
            <button class="exit" @click="$emit('exit')">{{ exitLabel }}</button>
            <slot /><aside><slot name="desk" /></aside>
          </main>`,
        },
        AuthPhoneStep: {
          name: 'AuthPhoneStep',
          props: { surface: String, user: Object, autofocus: Boolean },
          emits: ['saved'],
          template: '<form data-phone-step />',
        },
        AuthWhatsAppPreview: { name: 'AuthWhatsAppPreview', props: ['preview', 'variant'], template: '<figure class="wa" />' },
        AuthPhoneReasons: { name: 'AuthPhoneReasons', props: ['welcome', 'desk'], template: '<section class="reasons" />' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  state.query = { next: '/forms/create?template=rental-agreement-form-template' }
  state.user = { id: 4, needs_phone: true, whatsapp_welcome_preview: null }
  state.getUser.mockResolvedValue({ id: 4, needs_phone: true, whatsapp_welcome_preview: null })
  state.logout.mockResolvedValue(undefined)
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('/onboarding/phone', () => {
  it('asks plainly for the number when no welcome will be sent', async () => {
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('main').attributes('data-mode')).toBe('onboarding')
    expect(wrapper.get('h1').text()).toBe('auth.phone_step.title_contact')
    expect(wrapper.get('.step').text()).toBe('')
    expect(wrapper.find('.wa').exists()).toBe(false)
    expect(wrapper.getComponent({ name: 'AuthPhoneStep' }).props()).toMatchObject({ surface: 'page', autofocus: true })
    expect(state.navigateTo).not.toHaveBeenCalled()
  })

  it('leads with the video when the welcome will really be sent', async () => {
    state.user = { id: 4, needs_phone: true, whatsapp_welcome_preview: PREVIEW }
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('auth.phone_step.title_welcome')
    expect(wrapper.get('.sub').text()).toContain('שולחים טופס לחתימה')
    expect(wrapper.get('.step').text()).toBe('auth.phone_step.eyebrow')
    expect(wrapper.getComponent({ name: 'AuthWhatsAppPreview' }).props('variant')).toBe('device')
  })

  it('moves on when the number was already given in another tab', async () => {
    state.getUser.mockResolvedValue({ id: 4, needs_phone: false })
    mountPage()
    await flushPromises()

    expect(state.navigateTo).toHaveBeenCalledExactlyOnceWith(
      '/forms/create?template=rental-agreement-form-template',
      { replace: true },
    )
  })

  it('continues to where the visitor was going once the number is saved', async () => {
    const wrapper = mountPage()
    await flushPromises()

    wrapper.getComponent({ name: 'AuthPhoneStep' }).vm.$emit('saved', { id: 4, needs_phone: false })

    expect(state.navigateTo).toHaveBeenCalledExactlyOnceWith(
      '/forms/create?template=rental-agreement-form-template',
      { replace: true },
    )
  })

  it('never follows a destination outside the app', async () => {
    state.query = { next: 'https://evil.example/phish' }
    const wrapper = mountPage()
    await flushPromises()

    wrapper.getComponent({ name: 'AuthPhoneStep' }).vm.$emit('saved', {})

    expect(state.navigateTo).toHaveBeenCalledExactlyOnceWith('/forms/create', { replace: true })
  })

  it('signs out as the one way out', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('.exit').trigger('click')

    expect(state.log).toHaveBeenCalledWith('phone_step_signed_out', { surface: 'page' })
    expect(state.logout).toHaveBeenCalledOnce()
  })
})
