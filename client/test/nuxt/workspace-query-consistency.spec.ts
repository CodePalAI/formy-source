// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { isCancelledError, QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useWorkspaces } from '~/composables/query/useWorkspaces'

const api = vi.hoisted(() => ({
  list: vi.fn(), update: vi.fn(), remove: vi.fn(), leave: vi.fn(), create: vi.fn(), domains: vi.fn(),
  planLimit: vi.fn(), planWarning: vi.fn(),
}))
vi.mock('~/api/workspace', () => ({
  workspaceApi: {
    list: api.list, update: api.update, delete: api.remove, leave: api.leave, create: api.create,
    customDomains: { update: api.domains },
  },
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: api.planLimit,
  handlePlanLimitWarning: api.planWarning,
}))

const original = { id: 1, name: 'Original workspace', icon: 'A', users_count: 2 }
const destination = { id: 2, name: 'Destination workspace', icon: 'B', users_count: 3 }
const payload = { name: 'Updated original', emoji: 'C' }
const response = { type: 'success', message: 'Updated', workspace: { ...original, name: payload.name, icon: payload.emoji } }
const success = { type: 'success', message: 'Workspace operation completed' }
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []

function mountQueries(options = {}, getter = false, observeList = false) {
  const workspaceId = ref(1)
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, staleTime: Infinity },
      mutations: { retry: false },
    },
  })
  client.setQueryData(['workspaces', 'list'], [original, destination])
  for (const workspace of [original, destination]) {
    client.setQueryData(['workspaces', workspace.id], workspace)
    client.setQueryData(['workspaces', workspace.id, 'users'], [{ id: 4 }])
  }
  client.setQueryData(['forms', 'list'], { unrelated: true })
  const wrapper = mount(defineComponent({
    setup() {
      const queries = useWorkspaces()
      return {
        list: observeList ? queries.list({ enabled: true }) : null,
        update: queries.update(getter ? () => workspaceId.value : workspaceId, options),
        remove: queries.remove(options),
        leave: queries.leave(options),
        create: queries.create(options),
        domains: queries.updateCustomDomains(1, options),
      }
    },
    template: '<div />',
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  wrappers.push(wrapper)
  clients.push(client)
  return {
    client, workspaceId,
    list: wrapper.vm.list,
    update: wrapper.vm.update,
    remove: wrapper.vm.remove,
    leave: wrapper.vm.leave,
    create: wrapper.vm.create,
    domains: wrapper.vm.domains,
  }
}

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset()
  api.planLimit.mockReturnValue(false)
  api.list.mockResolvedValue([original, destination])
  api.update.mockResolvedValue(response)
  api.remove.mockResolvedValue(success)
  api.leave.mockResolvedValue(success)
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
})

describe('workspace update ownership and response contracts', () => {
  it('stores the workspace resource rather than the success envelope in the detail cache', async () => {
    const fixture = mountQueries()
    await fixture.update.mutateAsync(payload)

    expect(fixture.client.getQueryData(['workspaces', 1])).toEqual(response.workspace)
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual([response.workspace, destination])
    expect(fixture.client.getQueryData(['workspaces', 2])).toEqual(destination)
  })

  it('updates only the requested workspace when its reply arrives after switching', async () => {
    let reply!: (data: typeof response) => void
    api.update.mockImplementation(() => new Promise(resolve => { reply = resolve }))
    const fixture = mountQueries()
    const pending = fixture.update.mutateAsync(payload)
    await vi.waitFor(() => expect(api.update).toHaveBeenCalledWith(1, payload))
    fixture.workspaceId.value = 2
    reply(response)
    await pending

    expect(fixture.client.getQueryData(['workspaces', 1])).toEqual(response.workspace)
    expect(fixture.client.getQueryData(['workspaces', 2])).toEqual(destination)
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual([response.workspace, destination])
  })

  it('captures the target before an onMutate callback changes the selected workspace', async () => {
    const fixture = mountQueries({ onMutate: () => { fixture.workspaceId.value = 2 } })
    await fixture.update.mutateAsync(payload)

    expect(api.update).toHaveBeenCalledExactlyOnceWith(1, payload)
    expect(fixture.client.getQueryData(['workspaces', 2])).toEqual(destination)
  })

  it('keeps the original target when a failed request is retried after switching', async () => {
    const fixture = mountQueries({ retry: 1, retryDelay: 0 })
    api.update.mockImplementationOnce(() => {
      fixture.workspaceId.value = 2
      return Promise.reject(new Error('Temporary connection failure'))
    })
    await fixture.update.mutateAsync(payload)

    expect(api.update.mock.calls.map(([id]) => id)).toEqual([1, 1])
    expect(fixture.client.getQueryData(['workspaces', 2])).toEqual(destination)
  })

  it('uses the current factory getter when a different workspace is selected before submitting', async () => {
    const fixture = mountQueries({}, true)
    fixture.workspaceId.value = 2
    api.update.mockResolvedValue({ ...response, workspace: { ...destination, name: payload.name } })
    await fixture.update.mutateAsync(payload)

    expect(api.update).toHaveBeenCalledExactlyOnceWith(2, payload)
    expect(fixture.client.getQueryData(['workspaces', 1])).toEqual(original)
  })

  it('preserves public variables, mutation context and both success callback layers', async () => {
    const context = { owner: 'caller' }
    const onMutate = vi.fn(() => context)
    const onSuccess = vi.fn()
    const onSettled = vi.fn()
    const perCallSuccess = vi.fn()
    const fixture = mountQueries({ onMutate, onSuccess, onSettled })
    await fixture.update.mutateAsync(payload, { onSuccess: perCallSuccess })
    await flushPromises()

    expect(fixture.update.variables.value).toEqual(payload)
    expect(onMutate.mock.calls[0][0]).toEqual(payload)
    expect(onSuccess.mock.calls[0].slice(0, 3)).toEqual([response, payload, context])
    expect(perCallSuccess.mock.calls[0].slice(0, 3)).toEqual([response, payload, context])
    expect(onSettled.mock.calls[0].slice(0, 4)).toEqual([response, null, payload, context])
    expect(api.planWarning).toHaveBeenCalledWith(response)
  })

  it.each([false, true])('preserves error callbacks and the plan-limit interceptor when handled=%s', async handled => {
    const error = { data: { message: 'Controlled update failure' } }
    const context = { owner: 'caller' }
    const onError = vi.fn()
    const perCallError = vi.fn()
    api.planLimit.mockReturnValue(handled)
    api.update.mockRejectedValue(error)
    const fixture = mountQueries({ onMutate: () => context, onError })
    await expect(fixture.update.mutateAsync(payload, { onError: perCallError })).rejects.toBe(error)

    expect(api.planLimit).toHaveBeenCalledWith(error)
    if (handled) expect(onError).not.toHaveBeenCalled()
    else expect(onError.mock.calls[0].slice(0, 3)).toEqual([error, payload, context])
    expect(perCallError.mock.calls[0].slice(0, 3)).toEqual([error, payload, context])
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual([original, destination])
  })
})

describe.each(['remove', 'leave'] as const)('workspace %s completion', operation => {
  it('lets success callbacks resolve view ownership before cache eviction and still evicts the departed workspace', async () => {
    let duringCallback
    const context = { view: 7 }
    const onSuccess = vi.fn(() => {
      duringCallback = fixture.client.getQueryData(['workspaces', 1])
    })
    const fixture = mountQueries({ onMutate: () => context, onSuccess })
    await fixture[operation].mutateAsync(1)

    expect(duringCallback).toEqual(original)
    expect(onSuccess.mock.calls[0].slice(0, 3)).toEqual([success, 1, context])
    expect(fixture.client.getQueryData(['workspaces', 1])).toBeUndefined()
    expect(fixture.client.getQueryData(['workspaces', 1, 'users'])).toBeUndefined()
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual([destination])
    expect(fixture.client.getQueryData(['workspaces', 2])).toEqual(destination)
    expect(fixture.client.getQueryData(['workspaces', 2, 'users'])).toEqual([{ id: 4 }])
    expect(fixture.client.getQueryData(['forms', 'list'])).toEqual({ unrelated: true })
  })

  it('evicts synchronously even when the success callback is still awaiting navigation', async () => {
    let finishNavigation!: () => void
    const fixture = mountQueries({
      onSuccess: () => new Promise<void>(resolve => { finishNavigation = resolve }),
    })
    const pending = fixture[operation].mutateAsync(1)
    await vi.waitFor(() => expect(finishNavigation).toBeTypeOf('function'))
    const cachedWhileNavigating = fixture.client.getQueryData(['workspaces', 1])
    finishNavigation()
    await pending

    expect(cachedWhileNavigating).toBeUndefined()
  })

  it('does not retain deleted server state when the success callback itself fails', async () => {
    const error = new Error('Controlled navigation failure')
    const fixture = mountQueries({ onSuccess: () => { throw error } })
    await expect(fixture[operation].mutateAsync(1)).rejects.toBe(error)

    expect(fixture.client.getQueryData(['workspaces', 1])).toBeUndefined()
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual([destination])
  })

  it('retains the workspace and forwards errors when the server rejects departure', async () => {
    const error = new Error('Controlled server refusal')
    const onError = vi.fn()
    api[operation].mockRejectedValue(error)
    const fixture = mountQueries({ onError })
    await expect(fixture[operation].mutateAsync(1)).rejects.toBe(error)

    expect(onError.mock.calls[0].slice(0, 2)).toEqual([error, 1])
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual([original, destination])
    expect(fixture.client.getQueryData(['workspaces', 1])).toEqual(original)
  })
})

it.each(['create', 'update', 'remove', 'leave'] as const)(
  'does not let an older workspace-list read undo a successful %s or cancel unrelated details',
  async operation => {
    const added = { ...original, id: 3, name: 'Created workspace' }
    api.create.mockResolvedValue({ ...success, workspace: added })
    const fixture = mountQueries()
    let finishOldRead!: (data: typeof original[]) => void
    let finishOtherRead!: (data: typeof destination) => void
    const cancelled = (error: unknown) => {
      if (!isCancelledError(error)) throw error
      return true
    }
    const oldRead = fixture.client.fetchQuery({
      queryKey: ['workspaces', 'list'],
      queryFn: () => new Promise<typeof original[]>(resolve => { finishOldRead = resolve }),
      staleTime: 0,
    }).then(() => false, cancelled)
    const otherRead = fixture.client.fetchQuery({
      queryKey: ['workspaces', 2],
      queryFn: () => new Promise<typeof destination>(resolve => { finishOtherRead = resolve }),
      staleTime: 0,
    }).then(() => false, cancelled)
    await vi.waitFor(() => {
      expect(finishOldRead).toBeTypeOf('function')
      expect(finishOtherRead).toBeTypeOf('function')
    })
    if (operation === 'update') await fixture.update.mutateAsync(payload)
    else if (operation === 'create') await fixture.create.mutateAsync({ name: added.name })
    else await fixture[operation].mutateAsync(1)
    const expected = operation === 'create' ? [original, destination, added]
      : operation === 'update' ? [response.workspace, destination] : [destination]
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual(expected)
    const otherStillFetching = fixture.client.getQueryState(['workspaces', 2])?.fetchStatus
    finishOldRead([original, destination])
    const freshOther = { ...destination, name: 'Fresh unrelated detail' }
    finishOtherRead(freshOther)
    const [oldCancelled, otherCancelled] = await Promise.all([oldRead, otherRead])

    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual(expected)
    expect(oldCancelled).toBe(true)
    expect(otherCancelled).toBe(false)
    expect(otherStillFetching).toBe('fetching')
    expect(fixture.client.getQueryData(['workspaces', 2])).toEqual(freshOther)
  },
)

it.each(['create', 'update', 'remove', 'leave'] as const)(
  'resumes an interrupted active workspace refresh after %s so other server-side changes are retained',
  async operation => {
    const added = { ...original, id: 3, name: 'Created workspace' }
    const freshOther = { ...destination, users_count: 4 }
    const authoritative = operation === 'create' ? [original, freshOther, added]
      : operation === 'update' ? [response.workspace, freshOther] : [freshOther]
    let finishOldRead!: (data: typeof original[]) => void
    api.list.mockImplementationOnce(() => new Promise(resolve => { finishOldRead = resolve }))
      .mockResolvedValue(authoritative)
    api.create.mockResolvedValue({ ...success, workspace: added })
    const fixture = mountQueries({}, false, true)
    const refresh = fixture.list!.refetch()
    await vi.waitFor(() => expect(finishOldRead).toBeTypeOf('function'))
    expect(fixture.client.getQueryCache().find({
      queryKey: ['workspaces', 'list'], exact: true,
    })?.isActive()).toBe(true)

    if (operation === 'update') await fixture.update.mutateAsync(payload)
    else if (operation === 'create') await fixture.create.mutateAsync({ name: added.name })
    else await fixture[operation].mutateAsync(1)
    finishOldRead([original, destination])
    await refresh

    expect(api.list).toHaveBeenCalledTimes(2)
    expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual(authoritative)
  },
)

it('retains ordinary workspace creation cache updates and caller notification', async () => {
  const added = { ...original, id: 3, name: 'Created workspace' }
  const result = { ...success, workspace: added }
  const onSuccess = vi.fn()
  api.create.mockResolvedValue(result)
  const fixture = mountQueries({ onSuccess })
  await fixture.create.mutateAsync({ name: added.name })

  expect(fixture.client.getQueryData(['workspaces', 3])).toEqual(added)
  expect(fixture.client.getQueryData(['workspaces', 'list'])).toEqual([original, destination, added])
  expect(onSuccess.mock.calls[0][0]).toEqual(result)
})

it('retains the existing custom-domain mutation and cache merge', async () => {
  const domains = { custom_domains: ['forms.example.test'] }
  api.domains.mockResolvedValue(domains)
  const fixture = mountQueries()
  await fixture.domains.mutateAsync(domains)

  expect(api.domains).toHaveBeenCalledExactlyOnceWith(1, domains)
  expect(fixture.client.getQueryData(['workspaces', 1])).toEqual({ ...original, ...domains })
  expect(fixture.client.getQueryData(['workspaces', 2])).toEqual(destination)
})
