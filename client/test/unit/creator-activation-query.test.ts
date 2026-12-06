import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope, nextTick, ref } from 'vue'
import { focusManager, onlineManager, QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { backofficeApi } from '../../api/backoffice.js'
import { useBackofficeCreatorActivation } from '../../composables/query/useBackoffice.js'
import { activationBounds, creatorActivationPayload } from '../fixtures/creator-activation'

const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: { get } }))
vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))

const cleanups: (() => void)[] = []

function setup(bounds = ref<Record<string, string> | null>(null)) {
  const client = new QueryClient()
  const app = createApp({})
  app.use(VueQueryPlugin, { queryClient: client })
  const scope = effectScope()
  const query = app.runWithContext(() => scope.run(() => useBackofficeCreatorActivation(bounds)))!
  cleanups.push(() => { scope.stop(); client.unmount(); client.clear() })
  return { query, client, bounds }
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-09T12:00:00Z'))
  get.mockReset().mockImplementation((_path, options) => Promise.resolve(creatorActivationPayload(options.params)))
})

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

describe('backoffice creator activation API and manual query', () => {
  it('uses only the admin aggregate route, preserves abort, and enforces no-store/no HTTP retries', async () => {
    const signal = new AbortController().signal
    await backofficeApi.creatorActivation(
      { ...activationBounds, email: 'withheld@example.invalid', user_id: 7 },
      { signal, params: { all: true }, cache: 'force-cache', retry: 3 },
    )
    expect(get).toHaveBeenCalledExactlyOnceWith('/admin/analytics/creator-activation', {
      params: activationBounds, signal, cache: 'no-store', retry: 0,
    })
  })

  it('does not fetch on mount, pending bound edits, focus, reconnect or invalidation', async () => {
    const { query, bounds, client } = setup()
    await nextTick()
    bounds.value = { ...activationBounds }
    await nextTick()
    expect(get).not.toHaveBeenCalled()
    await query.refetch()
    expect(get).toHaveBeenCalledOnce()
    const stored = client.getQueryCache().getAll()[0].options
    expect(stored).toMatchObject({
      enabled: false, gcTime: 0, staleTime: Infinity, retry: false, networkMode: 'always',
      refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchInterval: false,
    })
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    onlineManager.setOnline(false)
    onlineManager.setOnline(true)
    await client.invalidateQueries({ queryKey: ['backoffice'] })
    await nextTick()
    expect(get).toHaveBeenCalledOnce()
    expect(query.data.value?.totals.d7.activation.denominator).toBe(8)
  })

  it('requests the exact new key on Apply and repeats the frozen cutoff on Refresh', async () => {
    const { query, bounds } = setup()
    bounds.value = { ...activationBounds }
    await query.refetch()
    expect(get.mock.calls[0][1].params).toEqual(activationBounds)
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-10T12:00:00Z'))
    await query.refetch()
    expect(get.mock.calls[1][1].params).toEqual(activationBounds)
    const next = { ...activationBounds, from: '2026-08-02T21:00:00Z', as_of: '2026-09-10T12:00:00Z' }
    bounds.value = next
    await query.refetch()
    expect(get.mock.calls[2][1].params).toEqual(next)
    expect(query.data.value?.signup_from).toBe(next.from)
    expect(query.data.value?.observed_at).toBe(next.as_of)
  })

  it('aborts a superseded request and never installs its late response under the new bounds', async () => {
    const pending: ((value: unknown) => void)[] = []
    get.mockImplementation(() => new Promise(resolve => pending.push(resolve)))
    const { query, bounds } = setup(ref({ ...activationBounds }))
    const first = query.refetch()
    const signal = get.mock.calls[0][1].signal
    const next = { ...activationBounds, from: '2026-08-03T21:00:00Z' }
    bounds.value = next
    await nextTick()
    expect(signal.aborted).toBe(true)
    expect(query.data.value).toBeUndefined()
    const second = query.refetch()
    pending[1](creatorActivationPayload(next))
    await second
    pending[0](creatorActivationPayload(activationBounds))
    await first
    expect(query.data.value?.signup_from).toBe(next.from)
  })

  it('does not issue requests for incomplete or oversized client bounds even if refetch is called', async () => {
    const { query, bounds } = setup()
    await query.refetch()
    expect(query.error.value).toMatchObject({ code: 'invalid_activation_bounds' })
    bounds.value = { ...activationBounds, from: '2026-01-01T00:00:00Z' }
    await query.refetch()
    expect(get).not.toHaveBeenCalled()
  })

  it.each([401, 403, 422, 500])('keeps an HTTP %s as an error, without retries or fake empty totals', async (status) => {
    const failure = { statusCode: status, data: { message: 'Not a report' } }
    get.mockRejectedValue(failure)
    const { query } = setup(ref({ ...activationBounds }))
    await query.refetch()
    expect(get).toHaveBeenCalledOnce()
    expect(query.error.value).toEqual(failure)
    expect(query.data.value).toBeUndefined()
    expect(query.isError.value).toBe(true)
  })

  it('rejects wrong-bound or malformed successful responses before caching aggregate data', async () => {
    get.mockResolvedValue(creatorActivationPayload({ ...activationBounds, as_of: '2026-09-08T12:00:00Z' }))
    const { query } = setup(ref({ ...activationBounds }))
    await query.refetch()
    expect(query.error.value).toMatchObject({ code: 'invalid_activation_report' })
    expect(query.data.value).toBeUndefined()
  })
})
