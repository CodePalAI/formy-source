// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const { navigateToMock, routeState } = vi.hoisted(() => ({
  navigateToMock: vi.fn(),
  routeState: {
    value: {
      fullPath: '/email/preferences',
      query: {},
    } as { fullPath: string, query: Record<string, string> },
  },
}))

vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ direction: ref('rtl') }),
}))

mockNuxtImport('useRoute', () => () => routeState.value)
mockNuxtImport('navigateTo', () => navigateToMock)
mockNuxtImport('useOpnSeoMeta', () => () => {})

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PreferencesRedirectPage from '../../pages/email/preferences.vue'

async function render() {
  const wrapper = mount(PreferencesRedirectPage, {
    global: {
      stubs: { UIcon: true },
      mocks: { $t: (key: string) => key },
    },
  })
  await flushPromises()

  return wrapper
}

function setRoute(fullPath: string, query: Record<string, string>) {
  routeState.value = { fullPath, query }
  window.history.pushState({}, '', fullPath)
}

describe('email preferences redirect page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setRoute('/email/preferences?email=a%2Bb%40c.co.il&signature=abc123&future_binding=kept', {
      email: 'a+b@c.co.il',
      signature: 'abc123',
      future_binding: 'kept',
    })
  })

  it('redirects to notification settings with the raw signed query intact', async () => {
    await render()

    expect(navigateToMock).toHaveBeenCalledWith(
      '/settings/notifications?email=a%2Bb%40c.co.il&signature=abc123&future_binding=kept',
      { replace: true },
    )
  })
})
