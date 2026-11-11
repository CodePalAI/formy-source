// @vitest-environment nuxt
/**
 * Microsoft Clarity is a session recorder: it installs a document-wide
 * MutationObserver and serialises DOM diffs. `components/vendor/Clarity.vue`
 * only loads for authenticated users, which means the people who pay for it are
 * exactly the people using the form editor — the most main-thread-sensitive
 * surface in the app, where every keystroke re-renders blocks.
 *
 * These tests pin the route gate that keeps Clarity off the editor.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const { init, consent, identify } = vi.hoisted(() => ({
  init: vi.fn(),
  consent: vi.fn(),
  identify: vi.fn(),
}))

vi.mock('@microsoft/clarity', () => ({
  default: { init, consent, identify },
}))

const routeName = ref<string>('home')
const isAuthenticated = ref(true)
const analyticsAllowed = ref(true)

mockNuxtImport('useIsIframe', () => () => false)
mockNuxtImport('useRoute', () => () => ({
  get name() {
    return routeName.value
  },
}))
mockNuxtImport('useCookieConsent', () => () => ({
  analyticsAllowed: computed(() => analyticsAllowed.value),
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { clarityProjectId: 'test-project' },
}))

vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: computed(() => isAuthenticated.value) }),
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import Clarity from '../../components/vendor/Clarity.vue'

// The component watches module-level refs, so a wrapper left mounted from a
// previous test would keep reacting to them and pollute the next one.
let wrapper: ReturnType<typeof mount> | null = null

function mountClarity() {
  wrapper = mount(Clarity, { attachTo: document.body })
  return wrapper
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

beforeEach(() => {
  init.mockReset()
  consent.mockReset()
  identify.mockReset()
  routeName.value = 'home'
  isAuthenticated.value = true
  analyticsAllowed.value = true
  vi.stubGlobal('useAuthStore', () => ({ user: { id: 7 } }))
  // @ts-expect-error test double for the global the wrapper delegates to
  window.clarity = vi.fn()
})

describe('Clarity route gate', () => {
  it('loads on a normal authenticated route', async () => {
    mountClarity()
    await nextTick()
    expect(init).toHaveBeenCalledWith('test-project')
  })

  it.each([
    ['forms-slug-edit', '/forms/{slug}/edit'],
    ['forms-create', '/forms/create'],
  ])('does not load on the editor route %s (%s)', async (name) => {
    routeName.value = name
    mountClarity()
    await nextTick()
    expect(init).not.toHaveBeenCalled()
  })

  it('stops recording when navigating from the dashboard into the editor', async () => {
    mountClarity()
    await nextTick()
    expect(init).toHaveBeenCalledTimes(1)

    routeName.value = 'forms-slug-edit'
    await nextTick()

    expect(window.clarity).toHaveBeenCalledWith('stop')
  })

  it('resumes recording when leaving the editor', async () => {
    mountClarity()
    await nextTick()

    routeName.value = 'forms-slug-edit'
    await nextTick()
    routeName.value = 'home'
    await nextTick()

    expect(window.clarity).toHaveBeenCalledWith('start')
    // Resumed, not re-initialised.
    expect(init).toHaveBeenCalledTimes(1)
  })

  it('loads on first leaving the editor when it never initialised', async () => {
    routeName.value = 'forms-slug-edit'
    mountClarity()
    await nextTick()
    expect(init).not.toHaveBeenCalled()

    routeName.value = 'home'
    await nextTick()

    expect(init).toHaveBeenCalledWith('test-project')
  })

  it('never records or identifies staff impersonating an account', async () => {
    vi.stubGlobal('useAuthStore', () => ({ user: { id: 7 }, isImpersonating: true }))
    mountClarity()
    await nextTick()

    expect(init).not.toHaveBeenCalled()
    expect(identify).not.toHaveBeenCalled()
  })

  it('stops recording when an impersonation starts and resumes when it ends', async () => {
    const auth = reactive({ user: { id: 7 }, isImpersonating: false })
    vi.stubGlobal('useAuthStore', () => auth)
    mountClarity()
    await nextTick()
    expect(identify).toHaveBeenCalledTimes(1)

    auth.isImpersonating = true
    await nextTick()
    expect(window.clarity).toHaveBeenCalledWith('stop')

    auth.user = { id: 42 }
    await nextTick()
    expect(identify).toHaveBeenCalledTimes(1)

    auth.isImpersonating = false
    await nextTick()
    expect(window.clarity).toHaveBeenLastCalledWith('start')
  })

  it('waits for the operator\'s own account before identifying after an impersonation', async () => {
    const jwt = (sub: number) => `header.${btoa(JSON.stringify({ sub: String(sub) }))}.signature`
    // A page load that began while impersonating: Clarity never started.
    const auth = reactive({ user: { id: 42 }, token: jwt(42), isImpersonating: true })
    vi.stubGlobal('useAuthStore', () => auth)
    mountClarity()
    await nextTick()
    expect(init).not.toHaveBeenCalled()

    // Stopping swaps the token back first; the store still holds account 42.
    auth.token = jwt(7)
    auth.isImpersonating = false
    await nextTick()
    expect(identify).not.toHaveBeenCalled()

    auth.user = { id: 7 }
    await nextTick()
    expect(identify).toHaveBeenCalledTimes(1)
    expect(identify).toHaveBeenCalledWith('7', null, null, '7')
  })

  it('still respects the analytics consent gate on non-editor routes', async () => {
    analyticsAllowed.value = false
    mountClarity()
    await nextTick()
    expect(init).not.toHaveBeenCalled()
  })
})
