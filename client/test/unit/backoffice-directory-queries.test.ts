import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useBackofficeUser, useBackofficeUsers } from '../../composables/query/useBackoffice.js'

type Query = {
  queryKey: { value: unknown[] }
  queryFn: (context: { signal: AbortSignal; queryKey: unknown[] }) => Promise<Record<string, unknown>>
}

const { queries, users, user } = vi.hoisted(() => ({
  queries: [] as Query[],
  users: vi.fn(),
  user: vi.fn(),
}))

vi.mock('~/api/backoffice', () => ({ backofficeApi: { users, user } }))
vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('@tanstack/vue-query', () => ({
  useQuery: (options: Query) => { queries.push(options); return options },
  useMutation: vi.fn(),
  useQueryClient: vi.fn(),
  keepPreviousData: (previous: unknown) => previous,
}))

beforeEach(() => {
  queries.length = 0
  users.mockReset()
  user.mockReset()
  vi.spyOn(Date, 'now').mockReturnValue(1000)
})
afterEach(() => vi.restoreAllMocks())

function read(query: Query, key = query.queryKey.value) {
  return query.queryFn({ signal: new AbortController().signal, queryKey: key })
}

describe('directory read timestamps', () => {
  it('stamps the actual successful table read, without mutating the API result', async () => {
    const response = { data: [{ id: 42 }], meta: { total: 1 } }
    users.mockResolvedValue(response)
    useBackofficeUsers(ref({ page: 2 }))
    expect(await read(queries[0])).toEqual({ ...response, fetchedAt: 1000 })
    expect(response).not.toHaveProperty('fetchedAt')
    expect(users).toHaveBeenCalledWith({ page: 2 }, { signal: expect.any(AbortSignal) })
  })

  it('uses the captured identity and only stamps valid account reads', async () => {
    const account = {
      id: 42, email: 'test@example.test', email_verified_at: null,
      is_blocked: false, admin: false, moderator: false, two_factor_enabled: false,
    }
    user.mockResolvedValue({ data: account })
    const id = ref(42)
    useBackofficeUser(id)
    const key = queries[0].queryKey.value
    id.value = 43
    expect(await read(queries[0], key)).toEqual({ ...account, fetchedAt: 1000 })
    expect(user).toHaveBeenCalledWith(42, { signal: expect.any(AbortSignal) })
    expect(account).not.toHaveProperty('fetchedAt')
    await expect(read(queries[0])).rejects.toThrow('Invalid user detail response')
  })

  it('does not produce a successful read timestamp for a failed request', async () => {
    users.mockRejectedValue(new Error('Unavailable'))
    useBackofficeUsers({})
    await expect(read(queries[0])).rejects.toThrow('Unavailable')
  })
})
