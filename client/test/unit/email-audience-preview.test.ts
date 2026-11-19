import { describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useEmailAudiencePreview } from '../../composables/useEmailAudiencePreview.js'

function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('email audience previews', () => {
  it('clears stale counts immediately and ignores an old audience response', async () => {
    const scope = effectScope()
    const pending = deferred()
    const audience = ref({ filter: { all: [{ key: 'locale', value: ['he'] }] } })
    const mutation = { mutateAsync: vi.fn().mockReturnValue(pending.promise) }
    const state = scope.run(() => useEmailAudiencePreview(audience, mutation, 'Preview failed'))!
    state.preview.count = 50
    const request = state.runPreview()

    audience.value.filter.all[0].value = ['en']
    expect(state.preview.count).toBeNull()
    expect(state.preview.sample).toEqual([])
    expect(mutation.mutateAsync.mock.calls[0][0].filter.all[0].value).toEqual(['he'])
    pending.resolve({ count: 50, sample: [{ email: 'old@example.test' }] })
    await request
    expect(state.preview.count).toBeNull()
    expect(state.previewing.value).toBe(false)
    scope.stop()
  })

  it('keeps the latest refresh even when an earlier request fails later', async () => {
    const scope = effectScope()
    const first = deferred()
    const second = deferred()
    const mutation = { mutateAsync: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise) }
    const state = scope.run(() => useEmailAudiencePreview(ref({ filter: { all: [] } }), mutation, 'Preview failed'))!
    const earlier = state.runPreview()
    const latest = state.runPreview()
    second.resolve({ count: 0, sample: [] })
    await latest
    first.reject({ data: { message: 'An obsolete error' } })
    await earlier
    expect(state.preview.count).toBe(0)
    expect(state.previewError.value).toBe('')
    scope.stop()
  })

  it('surfaces a current failure instead of claiming an empty audience', async () => {
    const scope = effectScope()
    const mutation = { mutateAsync: vi.fn().mockRejectedValue({ data: { message: 'Invalid filter' } }) }
    const state = scope.run(() => useEmailAudiencePreview(ref({ filter: { all: [] } }), mutation, 'Preview failed'))!
    await state.runPreview()
    expect(state.preview.count).toBeNull()
    expect(state.previewError.value).toBe('Invalid filter')
    expect(state.previewing.value).toBe(false)
    scope.stop()
  })
})
