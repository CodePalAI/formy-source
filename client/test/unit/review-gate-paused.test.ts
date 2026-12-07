import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope, ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'

const { access } = vi.hoisted(() => ({ access: vi.fn() }))

vi.mock('~/api/review', () => ({ reviewApi: { access } }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 12 }) }),
}))

const { useReviewGate } = await import('~/composables/review/useReviewGate.js')
const { isReviewPaused } = await import('~/lib/review/paused.js')

/**
 * "עין שנייה" while Studio's power switch is off: the checker stays open
 * (the queue and every review can be read, edited and decided on) and only
 * a new check waits. Paused is neither a refusal nor read-only.
 */

const cleanups: (() => void)[] = []

function gateWith(answer: Record<string, unknown>) {
  access.mockResolvedValue(answer)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['review', 12, 'access'], answer)
  const app = createApp({})
  app.use(VueQueryPlugin, { queryClient: client })
  const scope = effectScope()
  const gate = app.runWithContext(() => scope.run(() => useReviewGate()))!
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

describe('useReviewGate and the power switch', () => {
  it('keeps the checker open while new checks are paused', () => {
    const gate = gateWith({ enabled: true, can_write: true, paused: true })

    expect(gate.enabled.value).toBe(true)
    expect(gate.denied.value).toBe(false)
    expect(gate.canWrite.value).toBe(true)
    expect(gate.paused.value).toBe(true)
    expect(gate.canCheck.value).toBe(false)
  })

  it('lets a member who may write start checks when nothing is paused', () => {
    const gate = gateWith({ enabled: true, can_write: true, paused: false })

    expect(gate.paused.value).toBe(false)
    expect(gate.canCheck.value).toBe(true)
  })

  it('reads an answer without `paused`, from an API before it, as not paused', () => {
    const gate = gateWith({ enabled: true, can_write: true })

    expect(gate.paused.value).toBe(false)
    expect(gate.canCheck.value).toBe(true)
  })

  it('never lets a read-only member start a check', () => {
    const gate = gateWith({ enabled: true, can_write: false, paused: false })

    expect(gate.canCheck.value).toBe(false)
  })

  it('says nothing about a pause where the checker is not open at all', () => {
    const gate = gateWith({ enabled: false, can_write: false, paused: true })

    expect(gate.denied.value).toBe(true)
    expect(gate.paused.value).toBe(false)
  })
})

describe('isReviewPaused', () => {
  it('tells a check refused by the power switch apart from other refusals', () => {
    expect(isReviewPaused({ status: 403, data: { message: 'מושהה', code: 'review_paused' } })).toBe(true)
    expect(isReviewPaused({ statusCode: 403, response: { _data: { code: 'review_paused' } } })).toBe(true)

    expect(isReviewPaused({ status: 403, data: { code: 'studio_paused' } })).toBe(false)
    expect(isReviewPaused({ status: 403, data: { message: 'יש לכם הרשאת צפייה בלבד' } })).toBe(false)
    expect(isReviewPaused({ status: 503, data: { code: 'review_paused' } })).toBe(false)
    expect(isReviewPaused(null)).toBe(false)
  })
})
