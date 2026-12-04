import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope, nextTick, ref } from 'vue'
import { focusManager, onlineManager, QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { backofficeApi } from '../../api/backoffice.js'
import { useBackofficeCreatorActivation, useBackofficeCreatorReturn } from '../../composables/query/useBackoffice.js'
import { creatorReturnBounds, creatorReturnPayload } from '../fixtures/creator-return'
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
  const queries = app.runWithContext(() => scope.run(() => ({
    returning: useBackofficeCreatorReturn(bounds),
    activation: useBackofficeCreatorActivation(ref({ ...activationBounds })),
  })))!
  cleanups.push(() => { scope.stop(); client.unmount(); client.clear() })
  return { ...queries, bounds, client }
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-09T12:00:00Z'))
  get.mockReset().mockImplementation((path, options) => Promise.resolve(
    path.endsWith('/creator-return') ? creatorReturnPayload(options.params) : creatorActivationPayload(options.params),
  ))
})

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

describe('separate manual creator-return query', () => {
  it('sends all four required bounds to the admin return route without signup or identity filters', async () => {
    const signal = new AbortController().signal
    await backofficeApi.creatorReturn({ ...creatorReturnBounds, signup_from: '2026-08-01', user_id: 4 }, {
      signal, cache: 'force-cache', retry: 5, params: { email: 'private@example.invalid' },
    })
    expect(get).toHaveBeenCalledExactlyOnceWith('/admin/analytics/creator-return', {
      params: creatorReturnBounds, signal, cache: 'no-store', retry: 0,
    })
  })

  it('does not run a hidden/opening/draft query or automatic focus/reconnect/polling refetch', async () => {
    const { returning, bounds, client } = setup()
    await nextTick()
    bounds.value = { ...creatorReturnBounds }
    await nextTick()
    expect(get).not.toHaveBeenCalled()
    await returning.refetch()
    expect(get).toHaveBeenCalledOnce()
    const cached = client.getQueryCache().find({
      queryKey: ['backoffice', 'creator-return', creatorReturnBounds.from, creatorReturnBounds.to, creatorReturnBounds.as_of, creatorReturnBounds.history_from],
    })!
    expect(cached.options).toMatchObject({
      enabled: false, gcTime: 0, retry: false, staleTime: Infinity, networkMode: 'always',
      refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: false, refetchInterval: false,
    })
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    onlineManager.setOnline(false)
    onlineManager.setOnline(true)
    await client.invalidateQueries({ queryKey: ['backoffice'] })
    expect(get).toHaveBeenCalledOnce()
  })

  it('isolates return maturity from G3 signup/D7 denominators and cache keys', async () => {
    const { returning, activation } = setup(ref({ ...creatorReturnBounds }))
    await returning.refetch()
    expect(activation.data.value).toBeUndefined()
    expect(returning.data.value?.totals.return_24h_30d.denominator).toBe(5)
    await activation.refetch()
    expect(activation.data.value?.totals.d7.activation.denominator).toBe(8)
    expect(returning.data.value?.totals).not.toHaveProperty('d7')
    expect(get.mock.calls.map(([path]) => path)).toEqual(['/admin/analytics/creator-return', '/admin/analytics/creator-activation'])
  })

  it('freezes the cutoff on refresh and changes cache identity when only history changes', async () => {
    const { returning, bounds } = setup(ref({ ...creatorReturnBounds }))
    await returning.refetch()
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-10T12:00:00Z'))
    await returning.refetch()
    expect(get.mock.calls[1][1].params).toEqual(creatorReturnBounds)
    const next = { ...creatorReturnBounds, history_from: '2026-06-29T21:00:00Z' }
    bounds.value = next
    await nextTick()
    expect(get).toHaveBeenCalledTimes(2)
    expect(returning.data.value).toBeUndefined()
    await returning.refetch()
    expect(get.mock.calls[2][1].params).toEqual(next)
    expect(returning.data.value?.history_from).toBe(next.history_from)
  })

  it('cancels superseded history requests and never installs a late response under new bounds', async () => {
    const pending: ((value: unknown) => void)[] = []
    get.mockImplementation(() => new Promise(resolve => pending.push(resolve)))
    const { returning, bounds } = setup(ref({ ...creatorReturnBounds }))
    const first = returning.refetch()
    const oldSignal = get.mock.calls[0][1].signal
    const next = { ...creatorReturnBounds, history_from: '2026-06-29T21:00:00Z' }
    bounds.value = next
    await nextTick()
    expect(oldSignal.aborted).toBe(true)
    const second = returning.refetch()
    pending[1](creatorReturnPayload(next))
    await second
    pending[0](creatorReturnPayload())
    await first
    expect(returning.data.value?.history_from).toBe(next.history_from)
  })

  it('rejects a missing or excessive history bound even if refetch is requested directly', async () => {
    const { returning, bounds } = setup()
    await returning.refetch()
    expect(returning.error.value).toMatchObject({ code: 'invalid_return_bounds' })
    bounds.value = { ...creatorReturnBounds, history_from: '2025-01-01T00:00:00Z' }
    await returning.refetch()
    expect(get).not.toHaveBeenCalled()
    expect(returning.data.value).toBeUndefined()
  })

  it.each([401, 403, 422, 429, 500])('retains HTTP %s as an error without retries or replacement zeroes', async (status) => {
    const error = { statusCode: status }
    get.mockRejectedValueOnce(error)
    const { returning } = setup(ref({ ...creatorReturnBounds }))
    await returning.refetch()
    expect(returning.isError.value).toBe(true)
    expect(returning.error.value).toEqual(error)
    expect(returning.data.value).toBeUndefined()
    expect(get).toHaveBeenCalledOnce()
  })

  it('rejects a successful body for another history interval before it enters the cache', async () => {
    get.mockResolvedValueOnce(creatorReturnPayload({ ...creatorReturnBounds, history_from: '2026-06-29T21:00:00Z' }))
    const { returning } = setup(ref({ ...creatorReturnBounds }))
    await returning.refetch()
    expect(returning.error.value).toMatchObject({ code: 'invalid_return_report' })
    expect(returning.data.value).toBeUndefined()
  })
})
