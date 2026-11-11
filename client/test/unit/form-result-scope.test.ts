import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Form from '../../composables/lib/vForm/Form.js'

const mocks = vi.hoisted(() => ({ mutate: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: { mutate: mocks.mutate } }))

function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (error: unknown) => void
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('vForm result scope', () => {
  beforeEach(() => { mocks.mutate.mockReset() })
  afterEach(() => { vi.restoreAllMocks() })

  it('does not send its result guard over the transport', async () => {
    mocks.mutate.mockResolvedValue({ saved: true })
    const form = new Form({ name: 'Reviewed' })
    await form.post('/scope', { shouldApplyResult: () => true })
    expect(mocks.mutate.mock.calls[0][1]).not.toHaveProperty('shouldApplyResult')
    expect(form.successful).toBe(true)
    form.clear()
  })

  it('does not finish another form context when an old response arrives', async () => {
    const response = deferred()
    mocks.mutate.mockReturnValue(response.promise)
    let current = true
    const form = new Form({ name: 'Old' })
    const request = form.post('/scope', { shouldApplyResult: () => current })
    current = false
    form.resetAndFill({ name: 'New draft' })
    form.busy = true
    response.resolve({ saved: true })
    await request
    expect(form.successful).toBe(false)
    expect(form.busy).toBe(true)
    expect(form.data()).toEqual({ name: 'New draft' })
  })

  it('does not attach an old validation failure to another draft', async () => {
    const response = deferred()
    mocks.mutate.mockReturnValue(response.promise)
    let current = true
    const form = new Form({ name: 'Old' })
    const request = form.post('/scope', { shouldApplyResult: () => current })
    current = false
    form.resetAndFill({ name: 'New draft' })
    response.reject({ data: { errors: { name: ['Old error'] } } })
    await expect(request).rejects.toMatchObject({ data: { errors: { name: ['Old error'] } } })
    expect(form.errors.has('name')).toBe(false)
    expect(form.data()).toEqual({ name: 'New draft' })
  })

  it('rejects an invalid acknowledgement before marking the form successful', async () => {
    mocks.mutate.mockResolvedValue({ saved: 'not the expected contract' })
    const form = new Form({ name: 'Keep draft' })
    await expect(form.post('/scope', {
      shouldApplyResult: (_response: unknown, error: unknown) => {
        if (error === null) throw new Error('Unconfirmed save')
        return true
      },
    })).rejects.toThrow('Unconfirmed save')
    expect(form.successful).toBe(false)
    expect(form.busy).toBe(false)
    expect(form.data()).toEqual({ name: 'Keep draft' })
  })
})
