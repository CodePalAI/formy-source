// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useFolders } from '~/composables/query/useFolders'
import { useFormsList } from '~/composables/query/forms/useFormsList'
import { buildFormsListQueryKey } from '~/composables/query/forms/useFormsList.helpers'

const api = vi.hoisted(() => ({
  folders: vi.fn(), forms: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(),
}))
vi.mock('~/api/forms', () => ({
  formsApi: {
    list: api.forms,
    folders: { list: api.folders, create: api.create, update: api.update, delete: api.remove },
  },
}))

const folder = { id: 11, name: 'Source folder', color: 'brand', position: 1, forms_count: 1 }
const payload = { name: 'Updated folder', color: 'rose' }
const updateInput = { id: folder.id, data: payload }
const removeInput = { id: folder.id }
const success = { ...folder, ...payload }
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
const folderKey = (id: number) => ['folders', id]
const formKeys = (id: number) => [
  buildFormsListQueryKey(id),
  buildFormsListQueryKey(id, '', 'all', 'recent', { folder: id * 10 + 1 }),
]

function newClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, staleTime: Infinity },
      mutations: { retry: false },
    },
  })
  clients.push(client)
  return client
}

function mountQueries(options = {}, getter = false) {
  const workspaceId = ref(1)
  const client = newClient()
  for (const id of [1, 2]) {
    client.setQueryData(folderKey(id), [{ ...folder, id: id * 10 + 1 }])
    for (const key of formKeys(id)) client.setQueryData(key, { pages: [], pageParams: [] })
  }
  client.setQueryData(['forms', 'list'], { unrelated: true })
  const wrapper = mount(defineComponent({
    setup() {
      const folders = useFolders(getter ? () => workspaceId.value : workspaceId, { enabled: false })
      return {
        create: folders.create(options),
        update: folders.update(options),
        remove: folders.remove(options),
      }
    },
    template: '<div />',
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  wrappers.push(wrapper)
  return {
    client, workspaceId,
    create: wrapper.vm.create, update: wrapper.vm.update, remove: wrapper.vm.remove,
  }
}

const operations = [
  {
    name: 'create',
    run: (fixture: ReturnType<typeof mountQueries>) => fixture.create.mutateAsync(payload),
    args: (id: number) => [id, payload],
  },
  {
    name: 'update',
    run: (fixture: ReturnType<typeof mountQueries>) => fixture.update.mutateAsync(updateInput),
    args: (id: number) => [id, folder.id, payload],
  },
  {
    name: 'remove',
    run: (fixture: ReturnType<typeof mountQueries>) => fixture.remove.mutateAsync(removeInput),
    args: (id: number) => [id, folder.id],
  },
] as const

function expectInvalidated(client: QueryClient, id: number, invalidated: boolean) {
  for (const key of [folderKey(id), ...formKeys(id)]) {
    expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(invalidated)
  }
  expect(client.getQueryState(['forms', 'list'])?.isInvalidated).toBe(false)
}

function responseFor(id: number) {
  return {
    data: [{ id: id * 100, title: `Workspace ${id} form`, folder_id: id * 10 + 1 }],
    folders: [{ ...folder, id: id * 10 + 1, name: `Workspace ${id} folder` }],
    counts: { all: id, public: id, draft: 0 },
    stats: { forms: id, submissions: id, views: id },
    meta: { current_page: 1, last_page: 1 },
  }
}

function mountList(options = {}, client = newClient()) {
  const workspaceId = ref<number | null>(1)
  const search = ref('')
  const wrapper = mount(defineComponent({
    setup() {
      return {
        list: useFormsList(workspaceId, {
          search, enabled: computed(() => workspaceId.value !== null), ...options,
        }),
      }
    },
    template: '<div />',
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  wrappers.push(wrapper)
  return { client, workspaceId, search, list: wrapper.vm.list }
}

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset()
  api.folders.mockResolvedValue([folder])
  api.forms.mockImplementation(async (id: number) => responseFor(id))
  api.create.mockResolvedValue(success)
  api.update.mockResolvedValue(success)
  api.remove.mockResolvedValue({ deleted: true })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
})

describe('folder mutation ownership', () => {
  it.each(operations)('refreshes only the affected workspace after $name', async operation => {
    const fixture = mountQueries()
    await operation.run(fixture)

    expect(api[operation.name]).toHaveBeenCalledExactlyOnceWith(...operation.args(1))
    expectInvalidated(fixture.client, 1, true)
    expectInvalidated(fixture.client, 2, false)
  })

  it.each(operations)('keeps $name completion scoped after a workspace switch', async operation => {
    let finish!: (data: typeof success) => void
    api[operation.name].mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const fixture = mountQueries()
    const pending = operation.run(fixture)
    await vi.waitFor(() => expect(api[operation.name]).toHaveBeenCalledOnce())
    fixture.workspaceId.value = 2
    await flushPromises()
    finish(success)
    await pending

    expectInvalidated(fixture.client, 1, true)
    expectInvalidated(fixture.client, 2, false)
  })

  it.each(operations)('keeps the original workspace when $name is retried', async operation => {
    const fixture = mountQueries({ retry: 1, retryDelay: 0 })
    api[operation.name].mockImplementationOnce(async () => {
      fixture.workspaceId.value = 2
      throw new Error('Controlled retry')
    })
    await operation.run(fixture)

    expect(api[operation.name].mock.calls).toEqual([operation.args(1), operation.args(1)])
    expectInvalidated(fixture.client, 1, true)
    expectInvalidated(fixture.client, 2, false)
  })

  it('captures the selected workspace before an asynchronous onMutate hook', async () => {
    const onMutate = vi.fn()
    const fixture = mountQueries({ onMutate })
    onMutate.mockImplementation(async () => { fixture.workspaceId.value = 2 })
    await fixture.update.mutateAsync(updateInput)

    expect(onMutate.mock.calls[0][0]).toBe(updateInput)
    expect(api.update).toHaveBeenCalledExactlyOnceWith(1, folder.id, payload)
    expectInvalidated(fixture.client, 1, true)
    expectInvalidated(fixture.client, 2, false)
  })

  it('keeps cache refreshes and original variables when callers provide callbacks', async () => {
    const context = { caller: true }
    const onMutate = vi.fn(() => context)
    const onSuccess = vi.fn()
    const onSettled = vi.fn()
    const perCallSuccess = vi.fn()
    const fixture = mountQueries({ onMutate, onSuccess, onSettled })
    await fixture.update.mutateAsync(updateInput, { onSuccess: perCallSuccess })
    await flushPromises()

    expect(onMutate.mock.calls[0][0]).toBe(updateInput)
    expect(fixture.update.variables.value).toEqual(updateInput)
    for (const callback of [onSuccess, perCallSuccess]) {
      expect(callback.mock.calls[0].slice(0, 3)).toEqual([success, updateInput, context])
    }
    expect(onSettled.mock.calls[0].slice(0, 4)).toEqual([success, null, updateInput, context])
    expectInvalidated(fixture.client, 1, true)
    expectInvalidated(fixture.client, 2, false)
  })

  it('uses the current getter when the user switches before starting creation', async () => {
    const fixture = mountQueries({}, true)
    fixture.workspaceId.value = 2
    await fixture.create.mutateAsync(payload)

    expect(api.create).toHaveBeenCalledExactlyOnceWith(2, payload)
    expectInvalidated(fixture.client, 1, false)
    expectInvalidated(fixture.client, 2, true)
  })

  it('preserves failed mutations and their public error callbacks without invalidating caches', async () => {
    const error = new Error('Controlled folder outage')
    const onError = vi.fn()
    const perCallError = vi.fn()
    const fixture = mountQueries({ onError })
    api.remove.mockRejectedValue(error)
    await expect(fixture.remove.mutateAsync(removeInput, { onError: perCallError })).rejects.toBe(error)
    await flushPromises()

    for (const callback of [onError, perCallError]) {
      expect(callback.mock.calls[0].slice(0, 2)).toEqual([error, removeInput])
    }
    expectInvalidated(fixture.client, 1, false)
    expectInvalidated(fixture.client, 2, false)
  })
})

describe('dashboard folder and form read ownership', () => {
  it.each([2, null])('does not show previous workspace records while resolving workspace %s', async destination => {
    const fixture = mountList()
    await vi.waitFor(() => expect(fixture.list.forms.value).toEqual(responseFor(1).data))
    let finish!: (data: ReturnType<typeof responseFor>) => void
    const pending = new Promise(resolve => { finish = resolve })
    api.forms.mockReturnValueOnce(pending)

    try {
      fixture.workspaceId.value = destination
      await flushPromises()
      expect(fixture.list.forms.value).toEqual([])
      expect(fixture.list.folders.value).toEqual([])
      expect(fixture.list.counts.value.all).toBe(0)
    } finally {
      finish(responseFor(2))
      await flushPromises()
    }
  })

  it('keeps previous results while changing a filter within the same workspace', async () => {
    const fixture = mountList()
    await vi.waitFor(() => expect(fixture.list.forms.value).toEqual(responseFor(1).data))
    let finish!: (data: ReturnType<typeof responseFor>) => void
    const pending = new Promise(resolve => { finish = resolve })
    api.forms.mockReturnValueOnce(pending)

    try {
      fixture.search.value = 'another filter'
      await flushPromises()
      expect(fixture.list.isPlaceholderData.value).toBe(true)
      expect(fixture.list.forms.value).toEqual(responseFor(1).data)
      expect(fixture.list.folders.value).toEqual(responseFor(1).folders)
    } finally {
      finish({ ...responseFor(1), data: [] })
      await flushPromises()
    }
  })

  it('shows a cached destination workspace immediately rather than hiding its own records', async () => {
    const fixture = mountList()
    await vi.waitFor(() => expect(fixture.list.forms.value).toEqual(responseFor(1).data))
    fixture.client.setQueryData(buildFormsListQueryKey(2), { pages: [responseFor(2)], pageParams: [1] })
    fixture.workspaceId.value = 2
    await flushPromises()

    expect(fixture.list.forms.value).toEqual(responseFor(2).data)
    expect(fixture.list.folders.value).toEqual(responseFor(2).folders)
    expect(fixture.list.isPlaceholderData.value).toBe(false)
  })
})

type ListParams = {
  page: number
  search?: string
  status?: string
  sort?: string
  folder_id?: number
  tag?: string
  favorite?: number
}

function pagedResponse(id: number, params: ListParams) {
  const response = responseFor(id)
  return {
    ...response,
    data: [{
      ...response.data[0], id: id * 100 + params.page, title: JSON.stringify([id, params]),
    }],
    meta: { current_page: params.page, last_page: 2 },
  }
}

describe('forms list multi-page request ownership', () => {
  const changes = [
    { field: 'workspace', original: 1, next: 2, params: {} },
    { field: 'search', original: 'original search', next: 'next search', params: { search: 'original search' } },
    { field: 'status', original: 'draft', next: 'public', params: { status: 'draft' } },
    { field: 'sort', original: 'created', next: 'submissions', params: { sort: 'created' } },
    { field: 'folder', original: 11, next: 0, params: { folder_id: 11 } },
    { field: 'tag', original: 'original tag', next: 'next tag', params: { tag: 'original tag' } },
    { field: 'favorite', original: true, next: false, params: { favorite: 1 } },
  ]

  it.each(changes)('keeps a retained refetch scoped when $field changes between pages', async change => {
    api.forms.mockImplementation(async (id: number, { params }: { params: ListParams }) => pagedResponse(id, params))
    const value = ref(change.original)
    const fixture = mountList(change.field === 'workspace' ? {} : { [change.field]: value })
    await vi.waitFor(() => expect(fixture.list.forms.value).toHaveLength(1))
    await fixture.list.fetchNextPage()
    expect(fixture.list.forms.value).toHaveLength(2)
    const originalKey = fixture.list.queryKey.value
    // Retain a real observer: main cancels requests with no remaining consumer.
    mountList(change.field === 'workspace' ? {} : { [change.field]: change.original }, fixture.client)
    const first = pagedResponse(1, { page: 1, ...change.params })
    const second = pagedResponse(1, { page: 2, ...change.params })
    let finish!: (data: typeof first) => void
    const delayed = new Promise<typeof first>(resolve => { finish = resolve })
    api.forms.mockClear()
    api.forms.mockReturnValueOnce(delayed)
    const refresh = fixture.list.refetch()

    try {
      await vi.waitFor(() => expect(api.forms).toHaveBeenCalledExactlyOnceWith(1, {
        params: { page: 1, ...change.params },
        signal: expect.objectContaining({ aborted: false }),
      }))
      if (change.field === 'workspace') fixture.workspaceId.value = Number(change.next)
      else value.value = change.next
      await flushPromises()
    } finally {
      finish(first)
      await refresh
    }

    expect.soft(api.forms).toHaveBeenLastCalledWith(1, {
      params: { page: 2, ...change.params },
      signal: expect.objectContaining({ aborted: false }),
    })
    expect(fixture.client.getQueryData(originalKey)).toMatchObject({
      pages: [first, second], pageParams: [1, 2],
    })
  })

  it.each([
    { label: 'defaults', options: {}, params: {} },
    { label: 'uncategorized folder', options: { folder: 0 }, params: { folder_id: 0 } },
    {
      label: 'all normalized filters',
      options: { search: '  original  ', status: 'draft', sort: 'created', folder: '11', tag: ' tag ', favorite: true },
      params: { search: 'original', status: 'draft', sort: 'created', folder_id: 11, tag: 'tag', favorite: 1 },
    },
  ])('preserves outgoing query parameters for $label', async ({ options, params }) => {
    mountList(options)
    await vi.waitFor(() => expect(api.forms).toHaveBeenCalledExactlyOnceWith(1, {
      params: { page: 1, ...params },
      signal: expect.objectContaining({ aborted: false }),
    }))
  })
})
