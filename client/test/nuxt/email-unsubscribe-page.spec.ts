// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const { unsubscribe, resubscribe, routeState } = vi.hoisted(() => ({
  unsubscribe: vi.fn(),
  resubscribe: vi.fn(),
  routeState: {
    value: {
      query: {},
      fullPath: '/email/unsubscribe',
    } as { query: Record<string, string>, fullPath: string },
  },
}))

vi.mock('~/api/emailConsent', () => ({
  emailConsentApi: {
    unsubscribe,
    resubscribe,
  },
}))

vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ direction: ref('rtl') }),
}))

mockNuxtImport('useRoute', () => () => routeState.value)
mockNuxtImport('useOpnSeoMeta', () => () => {})

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import UnsubscribePage from '../../pages/email/unsubscribe.vue'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import ResubscribePage from '../../pages/email/resubscribe.vue'

const globalStubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: {
    props: ['label', 'loading', 'disabled'],
    template: '<button type="button" :disabled="disabled || loading" v-bind="$attrs">{{ label }}</button>',
  },
}

async function render(component = UnsubscribePage) {
  const wrapper = mount(component, {
    global: { stubs: globalStubs, mocks: { $t: (key: string) => key } },
  })
  await flushPromises()

  return wrapper
}

function setRoute(fullPath: string, query: Record<string, string>) {
  routeState.value = { fullPath, query }
  window.history.pushState({}, '', fullPath)
}

describe('email unsubscribe page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setRoute('/email/unsubscribe?email=reader%40example.test&signature=abc123', {
      email: 'reader@example.test',
      signature: 'abc123',
    })
    unsubscribe.mockResolvedValue({
      message: 'הוסרתם מהדיוור',
      resubscribe_url: 'https://formy.co.il/email/resubscribe?email=a%2Bb%40c.co.il&signature=resig',
    })
    resubscribe.mockResolvedValue({ message: 'נרשמתם מחדש' })
  })

  it('forwards the whole signed query to the unsubscribe endpoint on mount', async () => {
    const rawSearch = '?category=lifecycle&email=a%2Bb%40c.co.il&signature=abc123&future_binding=kept'
    setRoute(`/email/unsubscribe${rawSearch}`, {
      email: 'a+b@c.co.il',
      category: 'lifecycle',
      signature: 'abc123',
      future_binding: 'kept',
    })

    const wrapper = await render()

    expect(unsubscribe).toHaveBeenCalledWith(rawSearch)
    expect(wrapper.text()).toContain('הוסרתם מהדיוור')
  })

  it('calls the returned resubscribe URL through the API instead of navigating to it', async () => {
    const wrapper = await render()

    await wrapper.find('[data-test="resubscribe"]').trigger('click')
    await flushPromises()

    expect(resubscribe).toHaveBeenCalledWith('?email=a%2Bb%40c.co.il&signature=resig')
    expect(wrapper.text()).toContain('נרשמתם מחדש')
  })

  it('turns an invalid signature into a friendly recovery path', async () => {
    unsubscribe.mockRejectedValue({ status: 403 })

    const wrapper = await render()

    expect(wrapper.find('[role="alert"]').text()).toContain('email_unsubscribe.link_expired')
    expect(wrapper.text()).toContain('email_unsubscribe.manage_preferences')
  })

  it('does not call the API when the link has no signature', async () => {
    setRoute('/email/unsubscribe?email=reader%40example.test', { email: 'reader@example.test' })

    const wrapper = await render()

    expect(unsubscribe).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('email_unsubscribe.link_expired')
  })
})

describe('email resubscribe page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setRoute('/email/resubscribe?email=a%2Bb%40c.co.il&signature=resig', {
      email: 'a+b@c.co.il',
      signature: 'resig',
    })
    resubscribe.mockResolvedValue({ message: 'נרשמתם מחדש' })
  })

  it('forwards the signed query to the resubscribe endpoint on mount', async () => {
    const wrapper = await render(ResubscribePage)

    expect(resubscribe).toHaveBeenCalledWith('?email=a%2Bb%40c.co.il&signature=resig')
    expect(wrapper.text()).toContain('נרשמתם מחדש')
  })
})
