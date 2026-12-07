// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useWorkspaceUsers } from '~/composables/query/useWorkspaceUsers'

const api = vi.hoisted(() => ({
  users: vi.fn(), invites: vi.fn(), add: vi.fn(), remove: vi.fn(),
  role: vi.fn(), resend: vi.fn(), cancel: vi.fn(), planLimit: vi.fn(),
}))

vi.mock('~/api/workspace', () => ({
  workspaceApi: {
    users: { list: api.users, add: api.add, remove: api.remove, updateRole: api.role },
    invites: { list: api.invites, resend: api.resend, cancel: api.cancel },
  },
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({ handlePlanLimitError: api.planLimit }))

type Member = { id: number; name: string; email: string; pivot: { role: string } }
type Invite = { id: number; email: string; role: string; status: string; expires_at: string }
let serverUsers: Record<number, Member[]>
let serverInvites: Record<number, Invite[]>
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
const success = { type: 'success', message: 'Member operation completed' }
const userKey = (id: number) => ['workspaces', id, 'users']
const inviteKey = (id: number) => ['workspaces', id, 'invites']

function mountQueries(options = {}, active = true) {
  const workspaceId = ref(1)
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, staleTime: Infinity },
      mutations: { retry: false },
    },
  })
  for (const id of [1, 2]) {
    client.setQueryData(userKey(id), structuredClone(serverUsers[id]))
    client.setQueryData(inviteKey(id), structuredClone(serverInvites[id]))
  }
  client.setQueryData(['forms', 'list'], { unrelated: true })
  const wrapper = mount(defineComponent({
    setup() {
      const queries = useWorkspaceUsers()
      return {
        queries,
        users: active ? queries.users(workspaceId) : null,
        invites: active ? queries.invites(workspaceId) : null,
        add: queries.addUser(workspaceId, options),
        remove: queries.removeUser(workspaceId, options),
        role: queries.updateUserRole(workspaceId, options),
        resend: queries.resendInvite(workspaceId, options),
        cancel: queries.cancelInvite(workspaceId, options),
      }
    },
    template: '<div />',
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  wrappers.push(wrapper)
  clients.push(client)
  return {
    client, workspaceId,
    queries: wrapper.vm.queries,
    users: wrapper.vm.users,
    invites: wrapper.vm.invites,
    add: wrapper.vm.add,
    remove: wrapper.vm.remove,
    role: wrapper.vm.role,
    resend: wrapper.vm.resend,
    cancel: wrapper.vm.cancel,
  }
}

beforeEach(() => {
  vi.stubGlobal('useAppStore', () => ({ currentId: 1 }))
  for (const mock of Object.values(api)) mock.mockReset()
  api.planLimit.mockReturnValue(false)
  serverUsers = {
    1: [{ id: 4, name: 'Shared member', email: 'shared@example.test', pivot: { role: 'user' } }],
    2: [{ id: 4, name: 'Shared member', email: 'shared@example.test', pivot: { role: 'readonly' } }],
  }
  serverInvites = {
    1: [{ id: 8, email: 'pending@example.test', role: 'user', status: 'pending', expires_at: '2026-01-01' }],
    2: [{ id: 9, email: 'other@example.test', role: 'user', status: 'pending', expires_at: '2026-01-01' }],
  }
  api.users.mockImplementation(async (id: number) => structuredClone(serverUsers[id]))
  api.invites.mockImplementation(async (id: number) => structuredClone(serverInvites[id]))
  api.add.mockImplementation(async (id: number, data: { email: string; role: string }) => {
    if (serverUsers[id].some(user => user.email === data.email)
      || serverInvites[id].some(invite => invite.email === data.email)) return success
    if (data.email === 'fresh-invite@example.test') {
      const invite = { id: 10, ...data, status: 'pending', expires_at: '2026-02-01' }
      serverInvites[id].push(invite)
      return { ...success, invite: structuredClone(invite) }
    }
    serverUsers[id].push({ id: 5, name: 'Added member', email: data.email, pivot: { role: data.role } })
    return success
  })
  api.remove.mockImplementation(async (id: number, userId: number) => {
    serverUsers[id] = serverUsers[id].filter(user => user.id !== userId)
    return success
  })
  api.role.mockImplementation(async (id: number, userId: number, data: { role: string }) => {
    serverUsers[id] = serverUsers[id].map(user =>
      user.id === userId ? { ...user, pivot: { ...user.pivot, role: data.role } } : user,
    )
    return success
  })
  api.resend.mockImplementation(async (id: number, inviteId: number) => {
    serverInvites[id] = serverInvites[id].map(invite =>
      invite.id === inviteId ? { ...invite, expires_at: '2026-03-01' } : invite,
    )
    return success
  })
  api.cancel.mockImplementation(async (id: number, inviteId: number) => {
    serverInvites[id] = serverInvites[id].filter(invite => invite.id !== inviteId)
    return success
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  vi.unstubAllGlobals()
})

describe('member success response contracts', () => {
  it('shows a changed role after the message-only success response', async () => {
    const { role, users } = mountQueries()
    await role.mutateAsync({ userId: 4, data: { role: 'admin' } })

    expect(users.data.value).toEqual(serverUsers[1])
    expect(users.data.value[0].pivot.role).toBe('admin')
  })

  it('refreshes billing-owner metadata when admin membership changes', async () => {
    const { role, client } = mountQueries()
    client.setQueryData(['workspaces', 'list'], [{ id: 1, account_seat_usage: { used: 2, included: 3 } }])
    client.setQueryData(['workspaces', 1], { id: 1, account_seat_usage: { used: 2, included: 3 } })
    client.setQueryData(['workspaces', 2], { id: 2 })

    await role.mutateAsync({ userId: 4, data: { role: 'admin' } })

    expect(client.getQueryState(['workspaces', 'list'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['workspaces', 1])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['workspaces', 2])?.isInvalidated).toBe(false)
  })

  it('loads a directly added member without manufacturing an invitation', async () => {
    const { add, users, invites } = mountQueries()
    await add.mutateAsync({ email: 'new@example.test', role: 'user' })

    expect(users.data.value).toEqual(serverUsers[1])
    expect(users.data.value).toHaveLength(2)
    expect(invites.data.value).toEqual(serverInvites[1])
  })

  it.each(['shared@example.test', 'pending@example.test'])('does not add a blank invitation for duplicate %s', async (email) => {
    const { add, users, invites } = mountQueries()
    await add.mutateAsync({ email, role: 'user' })

    expect(users.data.value).toEqual(serverUsers[1])
    expect(invites.data.value).toEqual(serverInvites[1])
  })

  it('retains new invitation details without duplicating the row', async () => {
    const { add, invites } = mountQueries()
    await add.mutateAsync({ email: 'fresh-invite@example.test', role: 'user' })

    expect(invites.data.value).toEqual(serverInvites[1])
    expect(invites.data.value).toHaveLength(2)
  })

  it('refreshes renewed invitation details instead of merging a status envelope into the row', async () => {
    const { resend, invites } = mountQueries()
    await resend.mutateAsync(8)

    expect(invites.data.value).toEqual(serverInvites[1])
    expect(invites.data.value[0].expires_at).toBe('2026-03-01')
  })
})

describe('captured workspace mutation ownership', () => {
  const operations = [
    { name: 'add', input: { email: 'new@example.test', role: 'user' }, key: inviteKey },
    { name: 'remove', input: 4, key: userKey },
    { name: 'role', input: { userId: 4, data: { role: 'admin' } }, key: userKey },
    { name: 'resend', input: 8, key: inviteKey },
    { name: 'cancel', input: 8, key: inviteKey },
  ] as const

  it.each(operations)('keeps $name completion in the request workspace after switching', async ({ name, input, key }) => {
    const fixture = mountQueries()
    const beforeUsers = structuredClone(serverUsers[2])
    const beforeInvites = structuredClone(serverInvites[2])
    const original = api[name].getMockImplementation()!
    let finish: () => void = () => { throw new Error('The mutation did not start') }
    api[name].mockImplementation((...args) => new Promise(resolve => {
      finish = () => resolve(original(...args))
    }))
    const pending = fixture[name].mutateAsync(input)
    await vi.waitFor(() => expect(api[name]).toHaveBeenCalledOnce())
    fixture.workspaceId.value = 2
    await flushPromises()
    finish()
    await pending

    expect(fixture.client.getQueryData(userKey(2))).toEqual(beforeUsers)
    expect(fixture.client.getQueryData(inviteKey(2))).toEqual(beforeInvites)
    expect(fixture.client.getQueryState(key(1))?.isInvalidated).toBe(true)
    expect(fixture.client.getQueryState(['forms', 'list'])?.isInvalidated).toBe(false)
  })

  it('retains the original workspace when a failed request is retried after switching', async () => {
    const fixture = mountQueries({ retry: 1, retryDelay: 0 })
    api.remove.mockImplementationOnce(async () => {
      fixture.workspaceId.value = 2
      throw new Error('Retry this controlled failure')
    })

    await fixture.remove.mutateAsync(4)

    expect(api.remove).toHaveBeenNthCalledWith(1, 1, 4)
    expect(api.remove).toHaveBeenNthCalledWith(2, 1, 4)
  })

  it('captures the workspace before an asynchronous onMutate callback changes it', async () => {
    const onMutate = vi.fn()
    const fixture = mountQueries({ onMutate })
    onMutate.mockImplementation(async () => { fixture.workspaceId.value = 2 })

    await fixture.remove.mutateAsync(4)

    expect(onMutate.mock.calls[0][0]).toBe(4)
    expect(api.remove).toHaveBeenCalledWith(1, 4)
  })

  it.each([
    { name: 'remove', input: { workspaceId: 1, userId: 4 }, expected: [1, 4] },
    { name: 'resend', input: { workspaceId: 1, inviteId: 8 }, expected: [1, 8] },
    { name: 'cancel', input: { workspaceId: 1, inviteId: 8 }, expected: [1, 8] },
    { name: 'role', input: { workspaceId: 1, userId: 4, data: { role: 'admin' } }, expected: [1, 4, { role: 'admin' }] },
    { name: 'add', input: { workspaceId: 1, email: 'new@example.test', role: 'user' }, expected: [1, { email: 'new@example.test', role: 'user' }] },
  ] as const)('accepts an explicitly captured $name target without leaking it into the request body', async ({ name, input, expected }) => {
    const fixture = mountQueries()
    fixture.workspaceId.value = 2
    await flushPromises()

    await fixture[name].mutateAsync(input)

    expect(api[name]).toHaveBeenCalledWith(...expected)
  })
})

describe('public mutation callbacks and invalidation', () => {
  it('preserves original variables and both callback layers while refreshing the cache', async () => {
    const context = { original: true }
    const onMutate = vi.fn().mockResolvedValue(context)
    const onSuccess = vi.fn()
    const onSettled = vi.fn()
    const perCallSuccess = vi.fn()
    const perCallSettled = vi.fn()
    const fixture = mountQueries({ onMutate, onSuccess, onSettled })

    await fixture.remove.mutateAsync(4, { onSuccess: perCallSuccess, onSettled: perCallSettled })
    await flushPromises()

    expect(onMutate.mock.calls[0][0]).toBe(4)
    for (const callback of [onSuccess, perCallSuccess]) {
      expect(callback).toHaveBeenCalledOnce()
      expect(callback.mock.calls[0].slice(0, 3)).toEqual([success, 4, context])
    }
    for (const callback of [onSettled, perCallSettled]) {
      expect(callback).toHaveBeenCalledOnce()
      expect(callback.mock.calls[0].slice(0, 4)).toEqual([success, null, 4, context])
    }
    expect(fixture.remove.variables.value).toBe(4)
    expect(fixture.users.data.value).toEqual([])
  })

  it('preserves error callbacks and never invalidates caches for a rejected request', async () => {
    const error = new Error('Controlled failure')
    api.remove.mockRejectedValue(error)
    const onError = vi.fn()
    const perCallError = vi.fn()
    const fixture = mountQueries({ onError })

    await expect(fixture.remove.mutateAsync(4, { onError: perCallError })).rejects.toBe(error)
    await flushPromises()

    for (const callback of [onError, perCallError]) {
      expect(callback.mock.calls[0].slice(0, 2)).toEqual([error, 4])
    }
    expect(fixture.client.getQueryState(userKey(1))?.isInvalidated).toBe(false)
    expect(fixture.users.data.value).toEqual(serverUsers[1])
  })

  it.each([true, false])('preserves the plan-limit interceptor when handled=%s', async (handled) => {
    const error = new Error('Controlled plan limit')
    api.planLimit.mockReturnValue(handled)
    api.add.mockRejectedValue(error)
    const onError = vi.fn()
    const fixture = mountQueries({ onError })
    const input = { email: 'new@example.test', role: 'user' }

    await expect(fixture.add.mutateAsync(input)).rejects.toBe(error)

    expect(api.planLimit).toHaveBeenCalledWith(error)
    expect(onError).toHaveBeenCalledTimes(handled ? 0 : 1)
    if (!handled) expect(onError.mock.calls[0].slice(0, 2)).toEqual([error, input])
  })

  it.each(['users', 'invites'])('invalidates only the requested workspace %s', async (kind) => {
    const fixture = mountQueries({}, false)
    const method = kind === 'users' ? 'invalidateUsers' : 'invalidateInvites'
    await fixture.queries[method](ref(1))

    expect(fixture.client.getQueryState(['workspaces', 1, kind])?.isInvalidated).toBe(true)
    expect(fixture.client.getQueryState(['workspaces', 2, kind])?.isInvalidated).toBe(false)
    expect(fixture.client.getQueryState(['workspaces', 1, kind === 'users' ? 'invites' : 'users'])?.isInvalidated).toBe(false)
    expect(fixture.client.getQueryState(['forms', 'list'])?.isInvalidated).toBe(false)
  })

  it.each(['add', 'remove'])('refreshes workspace member-count metadata after %s without touching another workspace detail', async (operation) => {
    const fixture = mountQueries()
    fixture.client.setQueryData(['workspaces', 'list'], [
      { id: 1, users_count: 1 }, { id: 2, users_count: 1 },
    ])
    fixture.client.setQueryData(['workspaces', 1], { id: 1, users_count: 1 })
    fixture.client.setQueryData(['workspaces', 2], { id: 2, users_count: 1 })

    if (operation === 'add') await fixture.add.mutateAsync({ email: 'new@example.test', role: 'user' })
    else await fixture.remove.mutateAsync(4)

    expect(fixture.client.getQueryState(['workspaces', 'list'])?.isInvalidated).toBe(true)
    expect(fixture.client.getQueryState(['workspaces', 1])?.isInvalidated).toBe(true)
    expect(fixture.client.getQueryState(['workspaces', 2])?.isInvalidated).toBe(false)
    expect(fixture.client.getQueryState(['forms', 'list'])?.isInvalidated).toBe(false)
  })
})
