import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import {
  HEARTBEAT_STALE_MS,
  STUDIO_POWER_MODES,
  businessDays,
  capacityPair,
  changeSource,
  engineStateColor,
  engineStateKey,
  heartbeatStale,
  modeKey,
  monthlyEstimate,
  powerModes,
  reasonKey,
  taskCount,
  taskSize,
} from '../../lib/backoffice/studio-power.js'

const { studioPower, updateStudioPower } = vi.hoisted(() => ({
  studioPower: vi.fn(),
  updateStudioPower: vi.fn(),
}))

vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('~/api/backoffice', () => ({ backofficeApi: { studioPower, updateStudioPower } }))

const {
  STUDIO_POWER_POLL_INTERVAL,
  useBackofficeStudioPower,
  useBackofficeStudioPowerMutation,
} = await import('../../composables/query/useBackoffice.js')

/**
 * Document Studio's power switch, read for its admin page: counts, sizes,
 * reasons and sources become words, a late controller is flagged, and the
 * status is read again every fifteen seconds while the page is open.
 */

function lookup(messages: unknown, key: string) {
  return key.split('.').reduce<unknown>((node, part) => (
    node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined
  ), messages)
}

describe('studio power status mapping', () => {
  it('offers the modes the server lists, known ones only, in the documented order otherwise', () => {
    expect(powerModes({ modes: ['auto', 'off', 'turbo'] })).toEqual(['auto', 'off'])
    expect(powerModes({ modes: [] })).toEqual(STUDIO_POWER_MODES)
    expect(powerModes(null)).toEqual(['fixed', 'off', 'auto', 'always_on'])
  })

  it('reads ECS sizes as vCPU and GB, and counts not yet observed as unknown', () => {
    expect(taskSize({ cpu: 1024, memory: 2048 })).toEqual({ vcpu: '1', gb: '2' })
    expect(taskSize({ cpu: 512, memory: 1536 })).toEqual({ vcpu: '0.5', gb: '1.5' })
    expect(taskSize({ cpu: 4096, memory: 8192 })).toEqual({ vcpu: '4', gb: '8' })
    expect(taskSize({ cpu: null, memory: 2048 })).toBeNull()
    expect(taskSize(undefined)).toBeNull()

    expect(taskCount(0)).toBe(0)
    expect(taskCount('3')).toBe(3)
    expect(taskCount(null)).toBeNull()
    expect(taskCount(undefined)).toBeNull()
    expect(capacityPair({ engines: 1, workers: null })).toEqual({ engines: 1, workers: '—' })
  })

  it('flags a late or missing controller only where the switch manages something', () => {
    const now = Date.parse('2026-10-20T10:00:00Z')
    const at = (ms: number) => new Date(now - ms).toISOString()

    expect(heartbeatStale({ configured: true, heartbeat_at: at(60_000) }, now)).toBe(false)
    expect(heartbeatStale({ configured: true, heartbeat_at: at(HEARTBEAT_STALE_MS + 1000) }, now)).toBe(true)
    expect(heartbeatStale({ configured: true, heartbeat_at: null }, now)).toBe(true)
    expect(heartbeatStale({ configured: false, heartbeat_at: null }, now)).toBe(false)
  })

  it('names who asked for a change, keeping the job, endpoint or command', () => {
    expect(changeSource('controller')).toEqual({ key: 'admin.backoffice.studio_power.sources.controller', detail: null })
    expect(changeSource('admin')).toEqual({ key: 'admin.backoffice.studio_power.sources.admin', detail: null })
    expect(changeSource('studio:open')).toEqual({ key: 'admin.backoffice.studio_power.sources.studio_open', detail: null })
    expect(changeSource('queued:ApplyStudioRunItem')).toEqual({ key: 'admin.backoffice.studio_power.sources.queued', detail: 'ApplyStudioRunItem' })
    expect(changeSource('engine:/v1/render')).toEqual({ key: 'admin.backoffice.studio_power.sources.engine', detail: '/v1/render' })
    expect(changeSource('cli:studio:compile')).toEqual({ key: 'admin.backoffice.studio_power.sources.cli', detail: 'studio:compile' })
    expect(changeSource('something-new')).toEqual({ key: 'admin.backoffice.studio_power.sources.other', detail: 'something-new' })
    expect(changeSource('')).toBeNull()
    expect(changeSource(null)).toBeNull()
  })

  it('maps reasons and engine states to words, and leaves unknown reasons raw', () => {
    expect(reasonKey('cooling_down')).toBe('admin.backoffice.studio_power.reasons.cooling_down')
    expect(reasonKey('mystery')).toBeNull()
    expect(engineStateKey('starting')).toBe('admin.backoffice.studio_power.engine_states.starting')
    expect(engineStateKey(null)).toBe('admin.backoffice.studio_power.engine_states.unmanaged')
    expect(engineStateColor('ready')).toBe('success')
    expect(engineStateColor('starting')).toBe('warning')
    expect(engineStateColor('asleep')).toBe('neutral')
    expect(modeKey('always_on', 'hint')).toBe('admin.backoffice.studio_power.modes.always_on.hint')
    expect(modeKey('turbo', 'label')).toBeNull()
  })

  it('has Hebrew and English words for every key it can produce', () => {
    const keys = [
      ...['fixed', 'fixed_holding', 'baseline', 'busy', 'load', 'cooling_down', 'sleeping', 'asleep'].map(reasonKey),
      ...['ready', 'starting', 'asleep', null].map(engineStateKey),
      ...['controller', 'admin', 'run', 'studio:open', 'queued:Job', 'job:Job', 'engine:/x', 'cli:cmd', 'other'].map(source => changeSource(source)?.key),
      ...STUDIO_POWER_MODES.flatMap(mode => [modeKey(mode, 'label'), modeKey(mode, 'hint')]),
    ]
    for (const key of keys) {
      expect(typeof lookup(he, key as string), `he ${key}`).toBe('string')
      expect(typeof lookup(en, key as string), `en ${key}`).toBe('string')
    }
  })

  it('lists business days by name, Sunday first, and prices modes in whole dollars', () => {
    expect(businessDays([4, 0, 1, 2, 3, 3, 9], 'en')).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu'])
    expect(businessDays([0], 'he')[0]).toContain('א')
    expect(businessDays(null)).toEqual([])

    const status = { estimates_usd_month: { fixed: 412, always_on: 180, auto: 95.4, off: 0 } }
    expect(monthlyEstimate(status, 'fixed', 'en')).toBe('$412')
    expect(monthlyEstimate(status, 'auto', 'en')).toBe('$95')
    expect(monthlyEstimate(status, 'off', 'en')).toBe('$0')
    expect(monthlyEstimate({ estimates_usd_month: { fixed: null } }, 'fixed', 'en')).toBeNull()
    expect(monthlyEstimate(null, 'fixed', 'en')).toBeNull()
  })
})

describe('studio power queries', () => {
  const cleanups: (() => void)[] = []

  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: 1, retryDelay: 0 } } })
    const app = createApp({})
    app.use(VueQueryPlugin, { queryClient: client })
    const scope = effectScope()
    const hooks = app.runWithContext(() => scope.run(() => ({
      status: useBackofficeStudioPower(),
      mutation: useBackofficeStudioPowerMutation(),
    })))!
    cleanups.push(() => {
      scope.stop()
      client.clear()
    })
    return { ...hooks, client }
  }

  afterEach(() => {
    cleanups.splice(0).forEach(cleanup => cleanup())
    studioPower.mockReset()
    updateStudioPower.mockReset()
  })

  it('reads the status every fifteen seconds while the page is open', async () => {
    studioPower.mockResolvedValue({ data: { mode: 'auto' } })
    const { client, status } = setup()
    await vi.waitFor(() => expect(status.data.value).toEqual({ mode: 'auto' }))

    const query = client.getQueryCache().find({ queryKey: ['backoffice', 'studio-power'] })!
    expect(STUDIO_POWER_POLL_INTERVAL).toBe(15_000)
    expect(query.observers[0].options.refetchInterval).toBe(STUDIO_POWER_POLL_INTERVAL)
    expect(query.observers[0].options.refetchIntervalInBackground).toBe(false)
  })

  it('never replays a switch, and shows the answer at once when it lands', async () => {
    studioPower.mockResolvedValue({ data: { mode: 'fixed' } })
    const { client, mutation } = setup()
    const setData = vi.spyOn(client, 'setQueryData')
    const invalidate = vi.spyOn(client, 'invalidateQueries')

    updateStudioPower.mockRejectedValueOnce({ status: 503, data: { code: 'settings_unreadable' } })
    await expect(mutation.mutateAsync({ mode: 'off' })).rejects.toMatchObject({ status: 503 })
    expect(updateStudioPower).toHaveBeenCalledTimes(1)

    const answer = { data: { mode: 'off', applied: null, apply_error: null } }
    updateStudioPower.mockResolvedValueOnce(answer)
    await mutation.mutateAsync({ mode: 'off', note: 'סוף שבוע' })
    expect(updateStudioPower).toHaveBeenCalledTimes(2)
    expect(updateStudioPower).toHaveBeenLastCalledWith({ mode: 'off', note: 'סוף שבוע' })
    expect(setData).toHaveBeenCalledWith(['backoffice', 'studio-power'], answer)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['backoffice', 'studio-power'] })
  })
})
