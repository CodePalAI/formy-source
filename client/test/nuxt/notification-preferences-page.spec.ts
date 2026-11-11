// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * The unsubscribe screen.
 *
 * Sixteen shipped templates link here from their footer, which makes this the
 * gentlest exit we offer. When it fails the reader does not try again — they
 * press the button marked spam, and that costs the sending domain that
 * password resets also depend on. So these cover the failures that would leave
 * the page looking fine while quietly removing that exit: a signed link losing
 * a parameter on the way to the API, a toggle that reports a change the server
 * refused, and a reader who stopped everything being unable to start again.
 */
const { signedGet, signedUpdate, mineGet, mineUpdate, routeQuery, routeFullPath } = vi.hoisted(() => ({
  signedGet: vi.fn(),
  signedUpdate: vi.fn(),
  mineGet: vi.fn(),
  mineUpdate: vi.fn(),
  routeQuery: { value: {} as Record<string, string> },
  routeFullPath: { value: '/settings/notifications' },
}))

vi.mock('~/api/emailPreferences', () => ({
  emailPreferencesApi: {
    signed: { get: signedGet, update: signedUpdate },
    mine: { get: mineGet, update: mineUpdate },
  },
}))

vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ direction: ref('rtl') }),
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery.value, fullPath: routeFullPath.value }))
mockNuxtImport('useOpnSeoMeta', () => () => {})

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import NotificationsPage from '../../pages/settings/notifications.vue'

const globalStubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: {
    props: ['label', 'loading'],
    template: '<button type="button" :disabled="loading" v-bind="$attrs">{{ label }}</button>',
  },
  // Faithful to the real control in the one way this page depends on: it is a
  // button, not an input, which is why the page names it with aria-labelledby
  // instead of a <label for>.
  USwitch: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: `<button
      type="button"
      role="switch"
      :disabled="disabled"
      :aria-checked="String(modelValue)"
      v-bind="$attrs"
      @click="$emit('update:modelValue', !modelValue)"
    />`,
  },
}

function preferences(overrides: Record<string, unknown> = {}) {
  return {
    email: 'hila.dadush222@gmail.com',
    identified: true,
    blocked: false,
    stopped_all: false,
    topics: [
      { key: 'product', subscribed: true },
      { key: 'tips', subscribed: true },
    ],
    ...overrides,
  }
}

async function render() {
  const wrapper = mount(NotificationsPage, {
    global: { stubs: globalStubs, mocks: { $t: (key: string) => key } },
  })
  await flushPromises()

  return wrapper
}

function setRoute(query: Record<string, string>, fullPath = '/settings/notifications') {
  routeQuery.value = query
  routeFullPath.value = fullPath
  window.history.pushState({}, '', fullPath)
}

beforeEach(() => {
  vi.clearAllMocks()
  setRoute({})
  mineGet.mockResolvedValue(preferences())
  signedGet.mockResolvedValue(preferences())
  mineUpdate.mockImplementation((data) => Promise.resolve(preferences(data)))
  signedUpdate.mockImplementation((_query, data) => Promise.resolve(preferences(data)))
})

describe('which endpoint the page speaks to', () => {
  it('forwards the whole signed query, not a known subset of it', async () => {
    const rawSearch = '?email=hila%2Bdadush%40example.co.il&signature=abc123&expires=1780000000&source=onboarding.welcome'
    setRoute({
      signature: 'abc123',
      email: 'hila+dadush@example.co.il',
      expires: '1780000000',
      // A parameter this page has never heard of. The API signs every one it
      // puts on the link, so dropping an unrecognised parameter invalidates
      // the signature — which is how the verification links broke once.
      source: 'onboarding.welcome',
    }, `/settings/notifications${rawSearch}`)

    await render()

    expect(mineGet).not.toHaveBeenCalled()
    expect(signedGet).toHaveBeenCalledWith(rawSearch)
  })

  it('uses the session endpoint when there is no signature to carry', async () => {
    setRoute({ email: 'hila.dadush222@gmail.com' }, '/settings/notifications?email=hila.dadush222%40gmail.com')

    await render()

    expect(signedGet).not.toHaveBeenCalled()
    expect(mineGet).toHaveBeenCalled()
  })

  it('keeps writing through the signed endpoint it read through', async () => {
    const rawSearch = '?signature=abc123&email=hila%2Bdadush%40example.co.il'
    setRoute({ signature: 'abc123', email: 'hila+dadush@example.co.il' }, `/settings/notifications${rawSearch}`)

    const wrapper = await render()
    await wrapper.find('[role="switch"]').trigger('click')
    await flushPromises()

    expect(mineUpdate).not.toHaveBeenCalled()
    expect(signedUpdate).toHaveBeenCalledWith(rawSearch, { topic: 'product', subscribed: false })
  })
})

describe('what a toggle claims', () => {
  it('shows the server answer rather than the change that was asked for', async () => {
    // The server refuses the change and says so by returning the old state.
    // An optimistically patched toggle would sit there reading "off" while the
    // mail keeps arriving — a control lying about its own effect.
    mineUpdate.mockResolvedValue(preferences({ topics: [
      { key: 'product', subscribed: true },
      { key: 'tips', subscribed: true },
    ] }))

    const wrapper = await render()
    await wrapper.find('[role="switch"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="switch"]').attributes('aria-checked')).toBe('true')
  })

  it('names each switch by its own label and description', async () => {
    const wrapper = await render()
    const first = wrapper.find('[role="switch"]')

    expect(first.attributes('aria-labelledby')).toBe('topic-product-label')
    expect(first.attributes('aria-describedby')).toBe('topic-product-help')
    expect(wrapper.find('#topic-product-label').exists()).toBe(true)
    expect(wrapper.find('#topic-product-help').exists()).toBe(true)
  })

  it('announces the result without moving the reader off the control', async () => {
    const wrapper = await render()
    await wrapper.find('[role="switch"]').trigger('click')
    await flushPromises()

    const live = wrapper.find('[role="status"]')
    expect(live.attributes('aria-live')).toBe('polite')
    expect(live.text()).toBe('notification_preferences.saved')
  })
})

describe('when everything is stopped', () => {
  it('offers a way back that does not go through a per-topic write', async () => {
    // The reader most likely to have stopped everything is the one with no
    // account, and a per-topic write is exactly what the API refuses them.
    mineGet.mockResolvedValue(preferences({ stopped_all: true, identified: false }))
    mineUpdate.mockResolvedValue(preferences({ stopped_all: false, identified: false }))

    const wrapper = await render()
    const resume = wrapper.findAll('button').find(b => b.text() === 'notification_preferences.resume')
    expect(resume).toBeTruthy()

    await resume!.trigger('click')
    await flushPromises()

    expect(mineUpdate).toHaveBeenCalledWith({ stop_all: false })
  })

  it('does not offer switches that would each claim to control something already off', async () => {
    mineGet.mockResolvedValue(preferences({ stopped_all: true }))

    const wrapper = await render()

    expect(wrapper.findAll('[role="switch"]').every(s => s.attributes('disabled') !== undefined)).toBe(true)
    // And the blunt option is not offered twice.
    expect(wrapper.text()).not.toContain('notification_preferences.stop_all_action')
  })
})

describe('when the reader cannot be placed', () => {
  it('disables the topic switches and says why instead of failing on tap', async () => {
    mineGet.mockResolvedValue(preferences({ identified: false }))

    const wrapper = await render()

    expect(wrapper.findAll('[role="switch"]').every(s => s.attributes('disabled') !== undefined)).toBe(true)
    expect(wrapper.text()).toContain('notification_preferences.unidentified_help')
  })
})

describe('when the link no longer works', () => {
  it('distinguishes an expired link from a broken product', async () => {
    setRoute({ signature: 'stale' }, '/settings/notifications?signature=stale')
    signedGet.mockRejectedValue({ status: 403 })

    const wrapper = await render()

    const alert = wrapper.find('[role="alert"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('notification_preferences.link_expired')
    // A reader who cannot tell the two apart has no next step to take.
    expect(alert.text()).not.toContain('notification_preferences.load_error_body')
  })

  it('offers the retry that a transient failure actually needs', async () => {
    signedGet.mockReset()
    mineGet.mockRejectedValueOnce({ status: 500 }).mockResolvedValueOnce(preferences())

    const wrapper = await render()
    expect(wrapper.find('[role="alert"]').text()).toContain('notification_preferences.load_error_body')

    await wrapper.findAll('button').find(b => b.text() === 'notification_preferences.try_again')!.trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.findAll('[role="switch"]')).toHaveLength(2)
  })
})

describe('a blocked address', () => {
  it('says so above the switches that would otherwise promise mail', async () => {
    mineGet.mockResolvedValue(preferences({ blocked: true }))

    const wrapper = await render()
    const text = wrapper.text()

    expect(text).toContain('notification_preferences.blocked_title')
    expect(text.indexOf('notification_preferences.blocked_title'))
      .toBeLessThan(text.indexOf('notification_preferences.optional_heading'))
  })
})

/**
 * jsdom has no layout, so these assert the class rather than the measurement.
 * The measurement was taken in a real browser: Nuxt UI's `sm` button renders
 * 28px tall, and `min-h-11` is what the rest of this codebase uses to raise a
 * control to the 44px minimum.
 */
describe('every button is thumb-sized', () => {
  it('gives the stop-all button a 44px target', async () => {
    const wrapper = await render()

    expect(wrapper.find('[data-test="stop-all"]').classes()).toContain('min-h-11')
  })

  it('gives the resume button a 44px target', async () => {
    mineGet.mockResolvedValue(preferences({ stopped_all: true }))

    const wrapper = await render()

    expect(wrapper.find('[data-test="resume"]').classes()).toContain('min-h-11')
  })

  it('gives the retry button a 44px target', async () => {
    mineGet.mockRejectedValue({ status: 500 })

    const wrapper = await render()

    expect(wrapper.find('[data-test="retry"]').classes()).toContain('min-h-11')
  })
})
