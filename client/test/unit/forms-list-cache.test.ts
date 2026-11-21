import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/vue-query'

const client = new QueryClient()
vi.mock('@tanstack/vue-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => client,
}))
vi.mock('~/api/forms', () => ({ formsApi: {} }))

import { useFormsListCache } from '../../composables/query/forms/useFormsList.js'

afterEach(() => client.clear())

describe('workspace form-list cache', () => {
  it('refetches new forms instead of inserting them into unrelated filters or shifting page boundaries', async () => {
    const all = ['forms', 'list', 1, { search: '', status: 'all', sort: 'recent' }]
    const filtered = ['forms', 'list', 1, { search: 'customer', status: 'public', sort: 'submissions' }]
    const otherWorkspace = ['forms', 'list', 2, { search: '', status: 'all', sort: 'recent' }]
    const data = { pages: [{ data: [{ id: 1 }], meta: { total: 2 } }, { data: [{ id: 2 }] }], pageParams: [1, 2] }
    for (const key of [all, filtered, otherWorkspace]) client.setQueryData(key, data)

    await useFormsListCache().add(1)

    expect(client.getQueryData(all)).toEqual(data)
    expect(client.getQueryData(filtered)).toEqual(data)
    expect(client.getQueryState(all)?.isInvalidated).toBe(true)
    expect(client.getQueryState(filtered)?.isInvalidated).toBe(true)
    expect(client.getQueryState(otherWorkspace)?.isInvalidated).toBe(false)
  })

  it('removes deleted or moved forms even when their detail cache was never loaded', () => {
    const key = ['forms', 'list', 1, { search: '', status: 'all', sort: 'recent' }]
    client.setQueryData(key, {
      pages: [{ data: [{ id: 1 }, { id: 2 }] }, { data: [{ id: 3 }] }],
      pageParams: [1, 2],
    })

    useFormsListCache().removeEverywhere(2)

    expect(client.getQueryData(key)).toEqual({
      pages: [{ data: [{ id: 1 }] }, { data: [{ id: 3 }] }],
      pageParams: [1, 2],
    })
  })
})
