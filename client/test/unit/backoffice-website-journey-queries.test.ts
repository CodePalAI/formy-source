import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useBackofficeWebsiteJourney } from '../../composables/query/useBackoffice.js'

const mocks = vi.hoisted(() => ({
  queries: [] as any[],
  journey: vi.fn(),
  replay: vi.fn(),
  invalidateQueries: vi.fn(),
}))
vi.mock('~/api/backoffice', () => ({
  backofficeApi: { userWebsiteJourney: mocks.journey, userWebsiteReplay: mocks.replay },
}))
vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('@tanstack/vue-query', () => ({
  useQuery: (options) => { mocks.queries.push(options); return options },
  useMutation: vi.fn(),
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
  keepPreviousData: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.queries.length = 0
})

describe('website journey queries', () => {
  it('captures user, days and page from the request key and passes cancellation', async () => {
    const user = ref(10)
    const params = ref({ days: 30, page: 1 })
    const query = useBackofficeWebsiteJourney().list(user, params)
    const queryKey = query.queryKey.value
    user.value = 11
    params.value = { days: 7, page: 2 }
    const signal = new AbortController().signal
    mocks.journey.mockResolvedValue({
      data: [], meta: {
        current_page: 1, last_page: 1, total: 0, generated_at: '2026-09-15T09:00:00Z', retention_days: 90,
        summary: { sessions: 0, page_views: 0, active_ms: 0 }, collection_enabled: true, replay_enabled: false,
      },
    })
    expect((await query.queryFn({ queryKey, signal })).userId).toBe(10)
    expect(mocks.journey).toHaveBeenCalledWith(10, { days: 30, page: 1 }, { signal })
    expect(query.queryKey.value).toEqual(['backoffice', 'website-journey', 11, 7, 2])
    expect(query.placeholderData).toBeUndefined()
    expect(query.gcTime).toBe(0)
    expect(query.refetchInterval).toBe(false)
  })

  it('never fetches replay without an explicit segment and rejects malformed output', async () => {
    const segment = ref(null)
    const query = useBackofficeWebsiteJourney().replay(() => 10, segment)
    expect(query.enabled.value).toBe(false)
    expect(mocks.replay).not.toHaveBeenCalled()
    segment.value = 7
    expect(query.enabled.value).toBe(true)
    mocks.replay.mockResolvedValue({ data: { events: [] } })
    const signal = new AbortController().signal
    await expect(query.queryFn({ queryKey: query.queryKey.value, signal })).rejects.toThrow('unsafe_website_replay')
    expect(mocks.replay).toHaveBeenCalledWith(10, 7, { signal })
  })

  it('propagates network and validation errors instead of returning empty journeys', async () => {
    const query = useBackofficeWebsiteJourney().list(10, { days: 90, page: 1 })
    const context = { queryKey: query.queryKey.value, signal: new AbortController().signal }
    mocks.journey.mockRejectedValue(new Error('offline'))
    await expect(query.queryFn(context)).rejects.toThrow('offline')
    mocks.journey.mockResolvedValue({ data: [], meta: { error: 'failed' } })
    await expect(query.queryFn(context)).rejects.toThrow('invalid_website_journey')
  })
})
