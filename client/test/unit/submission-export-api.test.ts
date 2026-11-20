import { beforeEach, describe, expect, it, vi } from 'vitest'

const service = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: service }))

import { formsApi } from '~/api/forms'

beforeEach(() => {
  service.post.mockReset()
  service.get.mockReset()
})

describe('submissions export API compatibility', () => {
  it('preserves the existing export signature and response for legacy CSV callers', async () => {
    service.post.mockResolvedValue('Name\nAda')
    const data = { columns: { name: true } }
    expect(await formsApi.submissions.export(3, data)).toBe('Name\nAda')
    expect(service.post).toHaveBeenCalledWith('/open/forms/3/submissions/export', data)
  })

  it('passes a raw response stream with MIME/disposition and cancellation to the chooser', async () => {
    const stream = new ReadableStream()
    const headers = new Headers({ 'content-type': 'application/zip', 'content-disposition': 'attachment; filename=files.zip' })
    const signal = new AbortController().signal
    service.post.mockImplementation((url, data, options) => {
      options.onResponse({ response: { headers, status: 200, ok: true } })
      return Promise.resolve(stream)
    })
    const result = await formsApi.submissions.exportDownload(3, { format: 'pdf_zip' }, { signal })
    expect(result).toEqual({ body: stream, headers, status: 200, ok: true })
    expect(service.post.mock.calls[0][2]).toMatchObject({ responseType: 'stream', signal })
  })

  it('supports abortable status polling while preserving its existing caller shape', async () => {
    const signal = new AbortController().signal
    service.get.mockResolvedValue({ status: 'queued' })
    await formsApi.submissions.exportStatus(3, 'job')
    expect(service.get).toHaveBeenLastCalledWith('/open/forms/3/submissions/export/status/job', undefined)
    await formsApi.submissions.exportStatus(3, 'job', { signal })
    expect(service.get).toHaveBeenLastCalledWith('/open/forms/3/submissions/export/status/job', { signal })
  })
})
