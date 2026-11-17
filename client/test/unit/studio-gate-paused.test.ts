import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope, ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'

const { access } = vi.hoisted(() => ({ access: vi.fn() }))

vi.mock('~/api/studio', () => ({ studioApi: { access } }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 12 }) }),
}))
vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))

const { useStudioGate } = await import('~/composables/studio/useStudioGate.js')

/**
 * The studio's gate tells three answers apart: open, refused (this workspace
 * does not have it) and paused (the power switch closed it for now). Paused
 * is not a refusal: the pages show a calm "closed for now" rather than "no
 * access", and the menu keeps its entry.
 */

const cleanups: (() => void)[] = []

function gateWith(answer: Record<string, unknown>) {
  access.mockResolvedValue(answer)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['studio', 12, 'access'], answer)
  const app = createApp({})
  app.use(VueQueryPlugin, { queryClient: client })
  const scope = effectScope()
  const gate = app.runWithContext(() => scope.run(() => useStudioGate()))!
  cleanups.push(() => {
    scope.stop()
    client.clear()
  })
  return gate
}

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  access.mockReset()
})

describe('useStudioGate', () => {
  it('reads a studio closed by the power switch as paused, not refused', () => {
    const gate = gateWith({ enabled: false, can_write: false, reason: 'paused' })

    expect(gate.ready.value).toBe(true)
    expect(gate.paused.value).toBe(true)
    expect(gate.enabled.value).toBe(false)
    expect(gate.denied.value).toBe(false)
    expect(gate.failed.value).toBe(false)
  })

  it('still refuses a workspace that does not have the studio', () => {
    const gate = gateWith({ enabled: false, can_write: false })

    expect(gate.paused.value).toBe(false)
    expect(gate.denied.value).toBe(true)
  })

  it('opens the studio when it is enabled', () => {
    const gate = gateWith({ enabled: true, can_write: true })

    expect(gate.enabled.value).toBe(true)
    expect(gate.paused.value).toBe(false)
    expect(gate.denied.value).toBe(false)
  })
})
