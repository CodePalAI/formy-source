import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, reactive } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useBackofficeFilters } from '../../composables/useBackofficeFilters.js'

const { routeState, replace } = vi.hoisted(() => ({
  routeState: { current: { path: '/admin/users', query: {} as Record<string, string> } },
  replace: vi.fn((_location: { query: Record<string, string> }) => Promise.resolve()),
}))
mockNuxtImport('useRoute', () => () => routeState.current)
mockNuxtImport('useRouter', () => () => ({ replace }))
enableAutoUnmount(afterEach)

const defaults = { q: '', status: 'all', campaign: '', sort: 'newest', page: 1, per_page: 25 }

function setup(options = {}) {
  let result: ReturnType<typeof useBackofficeFilters>
  mount(defineComponent({
    setup() {
      result = useBackofficeFilters(defaults, { debounceKeys: ['q', 'campaign'], ...options })
      return () => null
    },
  }))
  return result!
}

beforeEach(() => {
  vi.useFakeTimers()
  routeState.current = reactive({ path: '/admin/users', query: {} })
  replace.mockReset().mockImplementation(({ query }) => {
    routeState.current.query = query
    return Promise.resolve()
  })
})
afterEach(() => vi.useRealTimers())

describe('backoffice filter navigation', () => {
  it('loads a bookmarked filter and its requested page without resetting it', () => {
    routeState.current.query = { status: 'blocked', page: '7', per_page: '50' }
    const state = setup()
    expect(state.params.value).toMatchObject({ status: 'blocked', page: 7, per_page: 50 })
  })

  it('resets paging immediately for a dropdown and preserves unrelated URL state', async () => {
    routeState.current.query = { page: '7', view: 'directory' }
    const state = setup()
    state.filters.status = 'blocked'
    await nextTick()
    expect(state.params.value).toMatchObject({ status: 'blocked', page: 1 })
    expect(routeState.current.query).toEqual({ status: 'blocked', view: 'directory' })
  })

  it('does not accidentally flush a half-typed query when resetting the page', async () => {
    routeState.current.query = { page: '7' }
    const state = setup()
    state.filters.q = 'dana'
    await nextTick()
    expect(state.params.value.q).toBe('')
    await vi.advanceTimersByTimeAsync(300)
    expect(state.params.value).toMatchObject({ q: 'dana', page: 1 })
  })

  it('clears text filters immediately instead of waiting for a typing debounce', async () => {
    routeState.current.query = { campaign: 'summer-sale' }
    const state = setup()
    state.filters.campaign = ''
    await nextTick()
    expect(state.params.value.campaign).toBe('')
    expect(routeState.current.query).toEqual({})
  })

  it('adopts same-route cohort links and browser navigation, canceling pending input', async () => {
    const state = setup()
    state.filters.q = 'unfinished'
    await nextTick()
    routeState.current.query = { campaign: 'summer-sale', page: '3' }
    await nextTick()
    expect(state.filters).toMatchObject({ q: '', campaign: 'summer-sale', page: 3 })
    expect(state.params.value).toMatchObject({ q: '', campaign: 'summer-sale', page: 3 })
    await vi.advanceTimersByTimeAsync(400)
    expect(routeState.current.query).toEqual({ campaign: 'summer-sale', page: '3' })
  })

  it('does not overwrite newer typing when an earlier internal URL write arrives late', async () => {
    const writes: Array<{ query: Record<string, string>; resolve: () => void }> = []
    replace.mockImplementation(({ query }) => new Promise<void>(resolve => writes.push({ query, resolve })))
    const state = setup()
    state.filters.q = 'd'
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    state.filters.q = 'dana'
    await nextTick()
    routeState.current.query = writes[0].query
    writes[0].resolve()
    await nextTick()
    expect(state.filters.q).toBe('dana')
    await vi.advanceTimersByTimeAsync(300)
    expect(state.params.value.q).toBe('dana')
  })

  it('does not adopt a different page route or write after navigating away', async () => {
    const state = setup()
    state.filters.q = 'unfinished'
    await nextTick()
    routeState.current.path = '/admin/forms'
    routeState.current.query = { q: 'form-search' }
    await nextTick()
    expect(state.filters.q).toBe('unfinished')
    await vi.advanceTimersByTimeAsync(300)
    expect(replace).not.toHaveBeenCalled()
  })

  it('keeps local-only filter controls independent of route changes', async () => {
    const state = setup({ syncUrl: false })
    routeState.current.query = { status: 'blocked' }
    await nextTick()
    expect(state.filters.status).toBe('all')
    state.filters.status = 'verified'
    await nextTick()
    expect(replace).not.toHaveBeenCalled()
  })
})
