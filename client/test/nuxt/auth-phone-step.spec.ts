import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed } from 'vue'
import AuthPhoneStep from '~/components/pages/auth/components/AuthPhoneStep.vue'

const state = vi.hoisted(() => ({
  savePhone: vi.fn(),
  log: vi.fn(),
  flags: {} as Record<string, unknown>,
}))

vi.mock('~/api/auth', () => ({
  authApi: { user: { savePhone: state.savePhone } },
}))

mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.log }))
mockNuxtImport('useFeatureFlagRef', () => (path: string, fallback: unknown) => computed(() => (path in state.flags ? state.flags[path] : fallback)))

const PREVIEW = {
  first_name: 'נועה',
  topic: 'שולחים טופס לחתימה',
  poster_url: '/video/how-to/form-with-signature-from-template-portrait.f9c21ea6.jpg',
}

const wrappers: VueWrapper[] = []
let client: QueryClient

function mountStep(props: Record<string, unknown> = {}) {
  const wrapper = mount(AuthPhoneStep, {
    props: { user: { id: 7, needs_phone: true, whatsapp_welcome_preview: null }, ...props },
    attachTo: document.body,
    global: {
      plugins: [[VueQueryPlugin, { queryClient: client }]],
      stubs: {
        UButton: {
          props: ['label', 'loading', 'disabled', 'type', 'icon'],
          template: '<button :type="type" :disabled="disabled" :data-icon="icon">{{ label }}</button>',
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
  state.flags = {}
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }))
})

afterEach(() => {
  vi.useRealTimers()
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('AuthPhoneStep', () => {
  it('promises no video when no welcome will be sent', async () => {
    const wrapper = mountStep()
    await flushPromises()

    expect(wrapper.find('.wa-preview').exists()).toBe(false)
    expect(wrapper.text()).toContain('auth.phone.notice_contact')
    expect(wrapper.text()).not.toContain('auth.phone_step.why_video_title')
    expect(state.log).toHaveBeenCalledWith('phone_step_viewed', { surface: 'page' })
  })

  it('shows the message it will receive and its notice when a welcome will be sent', async () => {
    const wrapper = mountStep({ user: { id: 7, needs_phone: true, whatsapp_welcome_preview: PREVIEW } })
    await flushPromises()

    expect(wrapper.get('.wa-preview').text()).toContain('שלום נועה, ברוכים הבאים')
    expect(wrapper.text()).toContain('auth.phone.notice_welcome')
    expect(wrapper.text()).toContain('auth.phone_step.why_video_title')
  })

  it('checks the format before sending anything', async () => {
    const wrapper = mountStep()
    await wrapper.get('input[name="phone"]').setValue('12')
    await wrapper.get('form').trigger('submit')

    expect(state.savePhone).not.toHaveBeenCalled()
    expect(wrapper.get('.has-error').text()).toBe('auth.phone.errors.invalid')
    expect(state.log).toHaveBeenCalledWith('phone_step_failed', { surface: 'page', reason: 'format' })
  })

  it('saves the number, refreshes the account and hands over after the saved state', async () => {
    vi.useFakeTimers()
    const saved = { id: 7, needs_phone: false, phone: '+972547182290' }
    state.savePhone.mockResolvedValue(saved)
    const wrapper = mountStep()

    await wrapper.get('input[name="phone"]').setValue('0547182290')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(state.savePhone).toHaveBeenCalledExactlyOnceWith('+972547182290', 'contact_v1')
    expect(wrapper.get('button[type="submit"]').text()).toBe('auth.phone_step.saved_contact')
    expect(state.log).toHaveBeenCalledWith('phone_step_submitted', { surface: 'page' })
    expect(state.log).toHaveBeenCalledWith('phone_step_saved', { surface: 'page' })
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(client.getQueryData(['user'])).toBeUndefined()

    vi.advanceTimersByTime(1100)
    expect(wrapper.emitted('saved')?.[0]).toEqual([saved])
    expect(client.getQueryData(['user'])).toEqual(saved)
  })

  it('sends the welcome notice when the video promise was on screen, and confirms that promise', async () => {
    state.savePhone.mockResolvedValue({ id: 7, needs_phone: false })
    const wrapper = mountStep({ user: { id: 7, needs_phone: true, whatsapp_welcome_preview: PREVIEW } })

    await wrapper.get('input[name="phone"]').setValue('054-718-2290')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(state.savePhone).toHaveBeenCalledExactlyOnceWith('+972547182290', 'welcome_v1')
    expect(wrapper.get('button[type="submit"]').text()).toBe('auth.phone_step.saved_welcome')
  })

  it('names SMS in the notice and sends welcome_v2 while a number without WhatsApp would get an SMS', async () => {
    state.flags = { 'auth.welcome_sms_fallback': true }
    state.savePhone.mockResolvedValue({ id: 7, needs_phone: false })
    const wrapper = mountStep({ user: { id: 7, needs_phone: true, whatsapp_welcome_preview: PREVIEW } })
    await flushPromises()
    expect(wrapper.text()).toContain('auth.phone.notice_welcome_sms')

    await wrapper.get('input[name="phone"]').setValue('054-718-2290')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(state.savePhone).toHaveBeenCalledExactlyOnceWith('+972547182290', 'welcome_v2')
  })

  it('keeps the contact notice when no welcome will be sent, SMS fallback or not', async () => {
    state.flags = { 'auth.welcome_sms_fallback': true }
    const wrapper = mountStep()
    await flushPromises()

    expect(wrapper.text()).toContain('auth.phone.notice_contact')
    expect(wrapper.text()).not.toContain('auth.phone.notice_welcome_sms')
  })

  it('shows the server verdict under the field', async () => {
    state.savePhone.mockRejectedValue({ status: 422, data: { errors: { phone: ['זה נראה כמו מספר קווי.'] } } })
    const wrapper = mountStep()

    await wrapper.get('input[name="phone"]').setValue('0547182290')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('.has-error').text()).toBe('זה נראה כמו מספר קווי.')
    expect(wrapper.get('input[name="phone"]').attributes('aria-invalid')).toBe('true')
    expect(state.log).toHaveBeenCalledWith('phone_step_failed', { surface: 'page', reason: 'validation' })
  })

  it('says why when it is throttled', async () => {
    state.savePhone.mockRejectedValue({ status: 429 })
    const wrapper = mountStep()

    await wrapper.get('input[name="phone"]').setValue('0547182290')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('.auth-general-error').text()).toBe('auth.phone.errors.throttled')
    expect(state.log).toHaveBeenCalledWith('phone_step_failed', { surface: 'page', reason: 'throttled' })
  })

  it('offers signing out as the only way out of the quick modal', async () => {
    const wrapper = mountStep({ surface: 'quick' })

    await wrapper.get('.auth-phone-step-signout button').trigger('click')

    expect(wrapper.emitted('sign-out')).toHaveLength(1)
    expect(state.log).toHaveBeenCalledWith('phone_step_signed_out', { surface: 'quick' })
  })
})
