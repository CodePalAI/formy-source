import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope, nextTick, ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useFormIntegrations } from '../../composables/query/forms/useFormIntegrations.js'

const { api, planError, planWarning } = vi.hoisted(() => ({
  api: {
    list: vi.fn(),
    events: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    setStatus: vi.fn(),
    delete: vi.fn(),
    googleSheets: { columnPreflight: vi.fn(), columnAction: vi.fn(), linkOptions: vi.fn() },
  },
  planError: vi.fn(() => false),
  planWarning: vi.fn(),
}))

vi.mock('~/api/forms', () => ({ formsApi: { integrations: api } }))
vi.mock('~/composables/query/useAuth.js', () => ({
  useAuth: () => ({ user: () => ({ data: ref(null) }) }),
}))
vi.mock('~/composables/useFeatureFlag.js', () => ({ useFeatureFlag: () => true }))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: planError,
  handlePlanLimitWarning: planWarning,
}))

interface IntegrationRecord {
  id: number | string
  form_id: number
  integration_id: string
  status: string
  data: Record<string, unknown>
}

function integration(id: number | string = 51, formId = 7): IntegrationRecord {
  return { id, form_id: formId, integration_id: 'google_sheets', status: 'active', data: {} }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

const cleanups: (() => void)[] = []
function setup<T>(build: (hooks: ReturnType<typeof useFormIntegrations>, client: QueryClient) => T) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  })
  const app = createApp({})
  app.use(VueQueryPlugin, { queryClient: client })
  const scope = effectScope()
  const result = app.runWithContext(() => scope.run(() => build(useFormIntegrations(), client)))!
  cleanups.push(() => { scope.stop(); client.unmount(); client.clear() })
  return { result, client }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  vi.stubGlobal('useCurrentWorkspace', () => ({ current: ref({ id: 1, features: {} }) }))
  api.list.mockImplementation((formId: number) => Promise.resolve([integration(51, formId)]))
  api.events.mockImplementation((_formId: number, id: number) => Promise.resolve([{ id }]))
  api.create.mockResolvedValue({ form_integration: integration(), message: 'Saved' })
  api.update.mockResolvedValue({ form_integration: integration(), message: 'Saved' })
  api.setStatus.mockResolvedValue({ form_integration: integration(), message: 'Saved' })
  api.delete.mockResolvedValue({ message: 'Deleted' })
  api.googleSheets.columnPreflight.mockResolvedValue({ preflight: { sheet_id: 0 } })
  api.googleSheets.columnAction.mockResolvedValue({ form_integration: integration() })
  api.googleSheets.linkOptions.mockResolvedValue({ available: false, sources: [] })
})

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  vi.unstubAllGlobals()
})

describe('form integration query identity', () => {
  it('wires pending delivery refreshes without polling background tabs', async () => {
    const { result, client } = setup(hooks => hooks.list(7))
    await vi.waitFor(() => expect(result.data.value).toBeDefined())
    const query = client.getQueryCache().find({ queryKey: ['forms', 7, 'integrations'], exact: true })!
    const refreshInterval = Reflect.get(query.options, 'refetchInterval')
    expect(Reflect.get(query.options, 'refetchIntervalInBackground')).toBe(false)
    expect(typeof refreshInterval).toBe('function')
    client.setQueryData(query.queryKey, [{
      ...integration(), data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      sheets_delivery_summary: { drive_waiting: 1 },
    }])
    expect(refreshInterval(query)).toBe(15000)
    client.setQueryData(query.queryKey, [{ ...integration(), data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' } }])
    expect(refreshInterval(query)).toBe(false)
  })

  it('scopes the read-only Drive source inventory to the current form without retries', async () => {
    const formId = ref<number | null>(null)
    const { result } = setup(hooks => hooks.sheetsLinkOptions(formId))
    await nextTick()
    expect(api.googleSheets.linkOptions).not.toHaveBeenCalled()
    formId.value = 7
    await vi.waitFor(() => expect(result.data.value).toEqual({ available: false, sources: [] }))
    api.googleSheets.linkOptions.mockRejectedValue(new Error('Synthetic inventory failure'))
    formId.value = 8
    await vi.waitFor(() => expect(result.isError.value).toBe(true))
    expect(api.googleSheets.linkOptions).toHaveBeenCalledTimes(2)
    expect(api.googleSheets.linkOptions).toHaveBeenLastCalledWith(8)
  })
  it('waits for a form ID and switches the list when the current form changes', async () => {
    const formId = ref<number | null>(null)
    const { result, client } = setup(hooks => hooks.list(formId, { enabled: true }))
    await nextTick()
    expect(api.list).not.toHaveBeenCalled()

    formId.value = 7
    await vi.waitFor(() => expect(result.data.value?.[0].form_id).toBe(7))
    formId.value = 8
    await vi.waitFor(() => expect(result.data.value?.[0].form_id).toBe(8))

    expect(client.getQueryData(['forms', 7, 'integrations'])).toEqual([integration(51, 7)])
    expect(client.getQueryData(['forms', 8, 'integrations'])).toEqual([integration(51, 8)])
  })

  it('tracks event IDs and a reactive modal-open condition', async () => {
    const formId = ref(7)
    const integrationId = ref(51)
    const enabled = ref(false)
    const { result } = setup(hooks => hooks.integrationEvents(formId, integrationId, { enabled }))
    await nextTick()
    expect(api.events).not.toHaveBeenCalled()

    enabled.value = true
    await vi.waitFor(() => expect(result.data.value).toEqual([{ id: 51 }]))
    integrationId.value = 52
    await vi.waitFor(() => expect(result.data.value).toEqual([{ id: 52 }]))

    expect(api.events).toHaveBeenLastCalledWith(7, 52, expect.any(Object))
  })

  it('can resolve an individual record from the list cache', () => {
    const { result } = setup((hooks, client) => {
      client.setQueryData(['forms', 7, 'integrations'], [integration()])
      return hooks.getIntegrationById(7, '51')
    })
    expect(result).toEqual(integration())
  })

  it('prefers a refreshed list over an older mutation detail, including an empty list', () => {
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(['forms', 7, 'integrations', 51], integration())
      queryClient.setQueryData(['forms', 7, 'integrations'], [{ ...integration(), status: 'inactive' }])
      return hooks
    })
    expect(result.getIntegrationById(7, 51)?.status).toBe('inactive')
    client.setQueryData(['forms', 7, 'integrations'], [])
    expect(result.getIntegrationById(7, 51)).toBeUndefined()
  })
})

describe('integration mutation cache coherence', () => {
  it('does not retry destructive Sheets actions even when a caller requests retries', async () => {
    api.googleSheets.columnAction.mockRejectedValue(new Error('Synthetic lost response'))
    const { result } = setup(hooks => hooks.sheetsColumnAction(7, 51, 'remove', { retry: 3 }))
    await expect(result.mutateAsync({ confirmation: 'opaque' })).rejects.toThrow('Synthetic lost response')
    expect(api.googleSheets.columnAction).toHaveBeenCalledOnce()
  })

  it('keeps Sheets preflight read-only and applies canonical removal to its original form after navigation', async () => {
    const formId = ref(7)
    const integrationId = ref(51)
    const response = deferred<{ form_integration: IntegrationRecord }>()
    api.googleSheets.columnAction.mockReturnValue(response.promise)
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(['forms', 7, 'integrations'], [integration()])
      return {
        preflight: hooks.sheetsColumnAction(formId, integrationId, 'preflight'),
        remove: hooks.sheetsColumnAction(formId, integrationId, 'remove'),
      }
    })
    await result.preflight.mutateAsync()
    expect(api.googleSheets.columnPreflight).toHaveBeenCalledExactlyOnceWith(7, 51)
    expect(api.googleSheets.columnAction).not.toHaveBeenCalled()
    const pending = result.remove.mutateAsync({ sheet_id: 0 })
    await vi.waitFor(() => expect(api.googleSheets.columnAction).toHaveBeenCalledOnce())
    formId.value = 8
    integrationId.value = 52
    const canonical = { ...integration(), data: { technical_columns_removed: true } }
    response.resolve({ form_integration: canonical })
    await pending
    expect(client.getQueryData(['forms', 7, 'integrations'])).toEqual([canonical])
    expect(client.getQueryData(['forms', 8, 'integrations'])).toBeUndefined()
  })

  it.each(['create', 'update', 'status'])('preserves internal cache updates with a custom %s callback', async (operation) => {
    const callback = vi.fn()
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(['forms', 7, 'integrations'], operation === 'create'
        ? []
        : [{ ...integration(), status: 'inactive' }])
      queryClient.setQueryData(['forms', 7, 'email-fields'], [])
      if (operation === 'create') return hooks.createIntegration(7, { onSuccess: callback })
      if (operation === 'update') return hooks.updateIntegration(7, 51, { onSuccess: callback })
      return hooks.setIntegrationStatus({ onSuccess: callback })
    })

    await result.mutateAsync(operation === 'status'
      ? { formId: 7, integrationId: 51, status: 'active' }
      : { integration_id: 'google_sheets' })

    expect(client.getQueryData(['forms', 7, 'integrations'])).toEqual([integration()])
    expect(client.getQueryData(['forms', 7, 'integrations', 51])).toEqual(integration())
    expect(client.getQueryState(['forms', 7, 'email-fields'])?.isInvalidated).toBe(true)
    expect(callback).toHaveBeenCalledOnce()
  })

  it('does not add a duplicate when a refreshed list already contains the newly created row', async () => {
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(['forms', 7, 'integrations'], [integration()])
      return hooks.createIntegration(7)
    })

    await result.mutateAsync({})

    expect(client.getQueryData(['forms', 7, 'integrations'])).toEqual([integration()])
  })

  it.each(['create', 'update'])('writes a completed %s to its original form after navigation', async (operation) => {
    const formId = ref(7)
    const integrationId = ref(51)
    const response = deferred<{ form_integration: IntegrationRecord }>()
    api[operation as 'create' | 'update'].mockReturnValue(response.promise)
    const { result, client } = setup((hooks, queryClient) => {
      if (operation === 'update') {
        queryClient.setQueryData(['forms', 7, 'integrations'], [{ ...integration(), status: 'inactive' }])
      }
      return operation === 'create'
        ? hooks.createIntegration(formId)
        : hooks.updateIntegration(formId, integrationId)
    })

    const saved = result.mutateAsync({})
    await vi.waitFor(() => expect(api[operation as 'create' | 'update']).toHaveBeenCalledOnce())
    formId.value = 8
    integrationId.value = 52
    response.resolve({ form_integration: integration() })
    await saved

    expect(client.getQueryData(['forms', 7, 'integrations'])).toEqual([integration()])
    expect(client.getQueryData(['forms', 8, 'integrations'])).toBeUndefined()
  })

  it('removes deleted rows even with string IDs and custom success callbacks', async () => {
    const callback = vi.fn()
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(['forms', 7, 'integrations'], [integration('51'), integration(52)])
      queryClient.setQueryData(['forms', 7, 'integrations', 51], integration())
      queryClient.setQueryData(['forms', 7, 'integrations', 51, 'events'], [])
      return hooks.deleteIntegration({ onSuccess: callback })
    })

    await result.mutateAsync({ formId: 7, integrationId: 51 })

    expect(client.getQueryData(['forms', 7, 'integrations'])).toEqual([integration(52)])
    expect(client.getQueryData(['forms', 7, 'integrations', 51])).toBeUndefined()
    expect(client.getQueryData(['forms', 7, 'integrations', 51, 'events'])).toBeUndefined()
    expect(callback).toHaveBeenCalledOnce()
  })

  it('prevents an older list response from resurrecting a deleted integration', async () => {
    const staleResponse = deferred<IntegrationRecord[]>()
    const key = ['forms', 7, 'integrations']
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(key, [integration()])
      return hooks.deleteIntegration()
    })
    const staleRequest = client.fetchQuery({ queryKey: key, queryFn: () => staleResponse.promise })
      .then(() => 'completed', () => 'cancelled')

    await result.mutateAsync({ formId: 7, integrationId: 51 })
    staleResponse.resolve([integration()])
    expect(await staleRequest).toBe('cancelled')
    expect(client.getQueryData(key)).toEqual([])
  })

  it.each(['update', 'status'])('ignores a delayed %s response after deletion across composable instances', async (operation) => {
    const staleResponse = deferred<{ form_integration: IntegrationRecord }>()
    const callback = vi.fn()
    const key = ['forms', 7, 'integrations']
    const request = operation === 'update' ? api.update : api.setStatus
    request.mockReturnValue(staleResponse.promise)
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(key, [integration('51'), integration(52)])
      for (const id of [51, '51']) {
        queryClient.setQueryData([...key, id], integration(id))
        queryClient.setQueryData([...key, id, 'events'], [])
      }
      return {
        write: operation === 'update'
          ? hooks.updateIntegration(7, 51, { onSuccess: callback })
          : hooks.setIntegrationStatus({ onSuccess: callback }),
        remove: useFormIntegrations().deleteIntegration(),
      }
    })
    const pendingWrite = result.write.mutateAsync(operation === 'status'
      ? { formId: 7, integrationId: 51, status: 'inactive' }
      : {})
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
    await result.remove.mutateAsync({ formId: 7, integrationId: '51' })
    expect(client.getQueryData(key)).toEqual([integration(52)])

    staleResponse.resolve({ form_integration: { ...integration(), status: 'inactive' } })
    await pendingWrite
    expect(client.getQueryData(key)).toEqual([integration(52)])
    for (const id of [51, '51']) {
      expect(client.getQueryData([...key, id])).toBeUndefined()
      expect(client.getQueryData([...key, id, 'events'])).toBeUndefined()
    }
    expect(callback).toHaveBeenCalledOnce()
  })

  it.each(['update', 'status'])('does not seed a missing list with a %s response', async (operation) => {
    const { result, client } = setup(hooks => operation === 'update'
      ? hooks.updateIntegration(7, 51)
      : hooks.setIntegrationStatus())
    await result.mutateAsync(operation === 'status'
      ? { formId: 7, integrationId: 51, status: 'inactive' }
      : {})
    expect(client.getQueryData(['forms', 7, 'integrations'])).toBeUndefined()
    expect(client.getQueryData(['forms', 7, 'integrations', 51])).toBeUndefined()
  })

  it('keeps existing settings on mutation failure and forwards the failure callback', async () => {
    const callback = vi.fn()
    const failure = new Error('Connection failed')
    api.delete.mockRejectedValue(failure)
    const { result, client } = setup((hooks, queryClient) => {
      queryClient.setQueryData(['forms', 7, 'integrations'], [integration()])
      return hooks.deleteIntegration({ onError: callback })
    })

    await expect(result.mutateAsync({ formId: 7, integrationId: 51 })).rejects.toBe(failure)

    expect(client.getQueryData(['forms', 7, 'integrations'])).toEqual([integration()])
    expect(callback).toHaveBeenCalledWith(failure, { formId: 7, integrationId: 51 }, undefined)
  })
})
