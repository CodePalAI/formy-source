// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { useState } from '#imports'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * The small first-run surfaces of the onboarding overhaul: the builder tour
 * offered rather than started, the Free limits said before the AI builds,
 * the response email a new form starts with, and the phone asked for after
 * the first publish instead of at sign-up.
 */
const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  flags: {} as Record<string, unknown>,
  integrations: null as unknown[] | null,
  trial: {
    available: false,
    days: 14,
    start: vi.fn(),
    markShown: vi.fn(),
  },
  savePhone: vi.fn(),
  invalidateUser: vi.fn(),
  success: vi.fn(),
  openUserSettings: vi.fn(),
}))

vi.mock('~/composables/usePlanTrialOffer', () => ({
  usePlanTrialOffer: () => ({
    available: computed(() => state.trial.available),
    days: computed(() => state.trial.days),
    planName: computed(() => 'Basic'),
    starting: ref(false),
    error: ref(''),
    start: state.trial.start,
    markShown: state.trial.markShown,
  }),
}))
vi.mock('~/composables/query/forms/useFormIntegrations.js', () => ({
  useFormIntegrations: () => ({
    list: () => ({
      data: computed(() => state.integrations),
      isSuccess: computed(() => state.integrations !== null),
    }),
  }),
}))
vi.mock('~/api/auth', () => ({
  authApi: { user: { savePhone: state.savePhone } },
}))
mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: computed(() => state.user) }),
  invalidateUser: state.invalidateUser,
}))
mockNuxtImport('useAlert', () => () => ({ success: state.success, error: vi.fn() }))
mockNuxtImport('useAppModals', () => () => ({ openUserSettings: state.openUserSettings }))
mockNuxtImport('useFeatureFlagRef', () => (path: string, fallback: unknown) => computed(() => (path in state.flags ? state.flags[path] : fallback)))

import EditorTourOffer from '~/components/open/forms/components/EditorTourOffer.vue'
import AiFreeLimitsNotice from '~/components/pages/forms/create/AiFreeLimitsNotice.vue'
import ShareResponseEmailNote from '~/components/pages/forms/show/ShareResponseEmailNote.vue'
import SharePhoneAsk from '~/components/pages/forms/show/SharePhoneAsk.vue'

const global = {
  stubs: {
    UIcon: true,
    Transition: false,
    UButton: {
      props: ['label', 'type', 'disabled', 'loading'],
      emits: ['click'],
      template: '<button :type="type || \'button\'" :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
    },
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
    AuthPhoneField: {
      props: ['modelValue', 'notice'],
      emits: ['update:modelValue'],
      methods: { validate: () => true },
      template: '<label><input data-testid="phone-input" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"><small data-testid="phone-notice">{{ notice }}</small></label>',
    },
  },
}

const wrappers: VueWrapper[] = []
const track = <T extends VueWrapper>(wrapper: T) => {
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  state.user = { id: 7, email: 'dana@example.test', phone: null }
  state.flags = {}
  state.integrations = null
  state.trial.available = false
  state.trial.days = 14
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
  window.localStorage.clear()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('EditorTourOffer', () => {
  it('stays away until it is offered', () => {
    const wrapper = track(mount(EditorTourOffer, { props: { show: false }, global }))
    expect(wrapper.find('[data-testid="editor-tour-offer"]').exists()).toBe(false)
  })

  it('offers the tour and leaves the choice to the author', async () => {
    const wrapper = track(mount(EditorTourOffer, { props: { show: true }, global }))

    expect(wrapper.get('[data-testid="editor-tour-offer"]').text()).toContain('editor.tour.offer.title')
    await wrapper.get('[data-testid="editor-tour-offer-start"]').trigger('click')
    await wrapper.get('[data-testid="editor-tour-offer-dismiss"]').trigger('click')

    expect(wrapper.emitted('start')).toHaveLength(1)
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })

  it('sits above the cookie sheet while it is open', () => {
    useState('cookie-consent-height', () => 0).value = 180
    const wrapper = track(mount(EditorTourOffer, { props: { show: true }, global }))
    expect((wrapper.get('[data-testid="editor-tour-offer"]').element.parentElement as HTMLElement).style.bottom).toBe('180px')
    useState('cookie-consent-height').value = 0
  })
})

describe('AiFreeLimitsNotice', () => {
  const free = { plan_tier: 'free', features: { file_upload: false }, limits: { fields_per_form: 30 } }

  it('says nothing to a workspace on a paid plan', () => {
    const wrapper = track(mount(AiFreeLimitsNotice, {
      props: { workspace: { plan_tier: 'basic', features: { file_upload: true } }, prompt: '' },
      global,
    }))
    expect(wrapper.find('[data-testid="ai-composer-free-limits"]').exists()).toBe(false)
  })

  it('names the Free limits before the AI builds, quietly by default', () => {
    const wrapper = track(mount(AiFreeLimitsNotice, { props: { workspace: free, prompt: 'טופס הרשמה לחוג' }, global }))

    const notice = wrapper.get('[data-testid="ai-composer-free-limits"]')
    expect(notice.text()).toContain('forms.create.ai.free_limits.both')
    expect(notice.attributes('data-pressing')).toBe('false')
    expect(wrapper.find('[data-testid="ai-composer-free-limits-plans"]').exists()).toBe(true)
  })

  it('speaks up when the request asks for files', () => {
    const wrapper = track(mount(AiFreeLimitsNotice, {
      props: { workspace: free, prompt: 'טופס קליטה עם העלאת צילום תעודת זהות' },
      global,
    }))
    expect(wrapper.get('[data-testid="ai-composer-free-limits"]').attributes('data-pressing')).toBe('true')
  })

  it('offers the 14-day trial right there, for the form about to be built', async () => {
    state.trial.available = true
    state.trial.start.mockResolvedValue({ message: 'started' })
    const wrapper = track(mount(AiFreeLimitsNotice, { props: { workspace: free, prompt: '' }, global }))

    expect(state.trial.markShown).toHaveBeenCalledWith('ai_create')
    await wrapper.get('[data-testid="ai-composer-free-limits-trial"]').trigger('click')
    await flushPromises()

    expect(state.trial.start).toHaveBeenCalledWith({ surface: 'ai_create' })
    expect(state.success).toHaveBeenCalledWith('started')
  })

  it('points to the plans once the trial is not on offer', async () => {
    const wrapper = track(mount(AiFreeLimitsNotice, { props: { workspace: free, prompt: '' }, global }))

    await wrapper.get('[data-testid="ai-composer-free-limits-plans"]').trigger('click')
    expect(state.openUserSettings).toHaveBeenCalledWith('billing')
    expect(wrapper.find('[data-testid="ai-composer-free-limits-trial"]').exists()).toBe(false)
  })
})

describe('ShareResponseEmailNote', () => {
  const form = { id: 3, slug: 'intake' }

  it('waits for the integrations before saying anything', () => {
    const wrapper = track(mount(ShareResponseEmailNote, { props: { form }, global }))
    expect(wrapper.find('[data-testid="share-response-email-note"]').exists()).toBe(false)
  })

  it('confirms the owner gets an email for each response, and where to change it', () => {
    state.integrations = [{ integration_id: 'email', status: 'active', data: { send_to: 'Dana@Example.test' } }]
    const wrapper = track(mount(ShareResponseEmailNote, { props: { form }, global }))

    const note = wrapper.get('[data-testid="share-response-email-note"]')
    expect(note.attributes('data-state')).toBe('on')
    expect(note.text()).toContain('dana@example.test')
    expect(wrapper.get('[data-testid="share-response-email-link"]').text()).toBe('forms.share.response_email.change')
  })

  it('says how to turn it on when the owner gets no email', () => {
    state.integrations = [{ integration_id: 'email', status: 'inactive', data: { send_to: 'dana@example.test' } }]
    const wrapper = track(mount(ShareResponseEmailNote, { props: { form }, global }))

    expect(wrapper.get('[data-testid="share-response-email-note"]').attributes('data-state')).toBe('off')
    expect(wrapper.get('[data-testid="share-response-email-link"]').text()).toBe('forms.share.response_email.turn_on')
  })
})

describe('SharePhoneAsk', () => {
  it('asks for the number only while sign-up treats it as optional', async () => {
    const wrapper = track(mount(SharePhoneAsk, { global }))
    await flushPromises()
    expect(wrapper.find('[data-testid="share-phone-ask"]').exists()).toBe(false)

    state.flags = { 'auth.registration_phone': 'optional' }
    const asked = track(mount(SharePhoneAsk, { global }))
    await flushPromises()
    expect(asked.find('[data-testid="share-phone-ask"]').exists()).toBe(true)
  })

  it('does not ask an account that already has a number', async () => {
    state.flags = { 'auth.registration_phone': 'optional' }
    state.user = { id: 7, email: 'dana@example.test', phone: '+972501234567' }
    const wrapper = track(mount(SharePhoneAsk, { global }))
    await flushPromises()
    expect(wrapper.find('[data-testid="share-phone-ask"]').exists()).toBe(false)
  })

  it('remembers "not now" for this account on this browser', async () => {
    state.flags = { 'auth.registration_phone': 'optional' }
    const wrapper = track(mount(SharePhoneAsk, { global }))
    await flushPromises()

    await wrapper.get('[data-testid="share-phone-ask-dismiss"]').trigger('click')
    expect(wrapper.find('[data-testid="share-phone-ask"]').exists()).toBe(false)
    expect(window.localStorage.getItem('formy:share-phone-ask:7')).toBe('1')

    const again = track(mount(SharePhoneAsk, { global }))
    await flushPromises()
    expect(again.find('[data-testid="share-phone-ask"]').exists()).toBe(false)
  })

  it('saves the number with the notice it was asked under', async () => {
    state.flags = { 'auth.registration_phone': 'optional' }
    state.savePhone.mockResolvedValue({})
    const wrapper = track(mount(SharePhoneAsk, { global }))
    await flushPromises()

    await wrapper.get('[data-testid="phone-input"]').setValue('0501234567')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(state.savePhone).toHaveBeenCalledWith('0501234567', expect.any(String))
    expect(state.invalidateUser).toHaveBeenCalled()
    expect(state.success).toHaveBeenCalledWith('forms.share.phone_ask.saved')
    expect(wrapper.find('[data-testid="share-phone-ask"]').exists()).toBe(false)
  })
})
