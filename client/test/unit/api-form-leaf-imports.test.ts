import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { apiService } from '~/api/base'
import Form from '~/composables/lib/vForm/Form'

const transport = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  transport.mockReset()
  vi.stubGlobal('opnFetch', transport)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('Form and API base leaf imports', () => {
  it.each(['post', 'put', 'patch', 'delete'] as const)(
    'keeps instanceof dispatch to a reactive Form for %s mutations',
    async (method) => {
      const form = reactive(new Form({ title: 'Draft' }))
      const response = { id: 12 }
      const submit = vi.spyOn(form, method).mockResolvedValue(response)
      const options = { method: method.toUpperCase(), body: form, headers: { 'X-Request-ID': 'request-1' } }

      expect(form).toBeInstanceOf(Form)
      await expect(apiService.mutate('/forms/12', options)).resolves.toBe(response)

      expect(submit).toHaveBeenCalledWith('/forms/12', options)
      expect(transport).not.toHaveBeenCalled()
    },
  )

  it('keeps ordinary payloads on the HTTP transport rather than duck-typing Forms', async () => {
    const body = { title: 'Draft', post: vi.fn() }
    const response = { id: 12 }
    const signal = new AbortController().signal
    transport.mockResolvedValue(response)

    await expect(apiService.post('/forms', body, { signal })).resolves.toBe(response)

    expect(transport).toHaveBeenCalledWith('/forms', { method: 'POST', body, signal })
    expect(body.post).not.toHaveBeenCalled()
  })

  it('submits a real Form through the same API base and preserves its success state', async () => {
    const form = new Form({ title: 'Draft' })
    const response = { id: 12 }
    const headers = { 'X-Request-ID': 'request-1' }
    transport.mockResolvedValue(response)

    const submission = form.post('/forms', { headers })
    expect(form.busy).toBe(true)
    await expect(submission).resolves.toBe(response)

    expect(transport).toHaveBeenCalledOnce()
    expect(transport).toHaveBeenCalledWith('/forms', {
      body: { title: 'Draft' },
      params: {},
      url: '/forms',
      method: 'post',
      headers,
    })
    expect(form.busy).toBe(false)
    expect(form.successful).toBe(true)
    expect(form.recentlySuccessful).toBe(true)
    vi.advanceTimersByTime(Form.recentlySuccessfulTimeout)
    expect(form.recentlySuccessful).toBe(false)
  })

  it('preserves Form validation errors when the leaf transport rejects', async () => {
    const form = new Form({ email: 'invalid' })
    const error = { data: { errors: { email: ['Enter a valid email address.'] } } }
    transport.mockRejectedValue(error)

    await expect(form.post('/forms')).rejects.toBe(error)

    expect(form.busy).toBe(false)
    expect(form.successful).toBe(false)
    expect(form.errors.get('email')).toBe('Enter a valid email address.')
  })
})
