import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/vue-query'

const client = new QueryClient()
vi.mock('@tanstack/vue-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => client,
}))
vi.mock('~/api/forms', () => ({ formsApi: {} }))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({ handlePlanLimitError: vi.fn() }))

import { useFormStats } from '../../composables/query/forms/useFormStats.js'

afterEach(() => client.clear())

describe('form stats refresh', () => {
  it('invalidates stats and private form details without touching other forms or public data', async () => {
    const form = { id: 42, slug: 'contact', views_count: 0 }
    const refreshedKeys = [
      ['forms', 42, 'stats', '2026-09-01', '2026-09-05'],
      ['forms', 42, 'stats', '2026-09-04', '2026-09-05'],
      ['forms', 42, 'stats-details'],
      ['forms', 42, 'summary', null, null],
      ['forms', 'private', 'slug', form.slug],
      ['forms', 'private', form.id],
    ]
    for (const key of refreshedKeys) client.setQueryData(key, form)

    const untouchedQueries = [
      { key: ['forms', 99, 'stats-details'], data: { views: 10 } },
      { key: ['forms', 'private', 'slug', 'another-form'], data: { id: 99 } },
      { key: ['forms', 'public', 'slug', form.slug], data: form },
    ]
    for (const { key, data } of untouchedQueries) client.setQueryData(key, data)

    await useFormStats().invalidateStats(form.id)

    for (const key of refreshedKeys) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true)
      expect(client.getQueryData(key)).toEqual(form)
    }
    for (const { key } of untouchedQueries) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(false)
    }
  })

  it('refetches the active header count when analytics are refreshed', async () => {
    const key = ['forms', 'private', 'slug', 'contact']
    const form = { id: 42, slug: 'contact', views_count: 0 }
    client.setQueryData(key, form)
    const fetchForm = vi.fn().mockResolvedValue({ ...form, views_count: 1 })
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: fetchForm,
      staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})

    await useFormStats().invalidateStats(form.id)
    unsubscribe()

    expect(fetchForm).toHaveBeenCalledOnce()
    expect(client.getQueryData(key)).toEqual({ ...form, views_count: 1 })
  })
})
