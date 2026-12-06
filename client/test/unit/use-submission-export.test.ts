// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer'
import { effectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ exportDownload: vi.fn(), exportStatus: vi.fn() }))
vi.mock('~/api/forms', () => ({ formsApi: { submissions: api } }))
vi.mock('~/composables/usePdfExport', () => ({ usePdfExport: vi.fn() }))

import { useSubmissionExport } from '~/composables/useSubmissionExport'

const context = { form: { id: 3, slug: 'sample' }, submission: null }
const scopes = []
const clicks = []
let createObjectURL
let revokeObjectURL

function setup() {
  const scope = effectScope()
  scopes.push(scope)
  const downloadPdf = vi.fn().mockResolvedValue('download')
  return { ...scope.run(() => useSubmissionExport({ downloadPdf })), scope, downloadPdf }
}

function jobEnvelope() {
  return {
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    body: new Blob([JSON.stringify({ is_async: true, job_id: 'job-1' })]),
  }
}

function request(format = 'xlsx') {
  return { context, format, count: 10, payload: { format, columns: { name: true } } }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('Blob', NodeBlob)
  api.exportDownload.mockReset()
  api.exportStatus.mockReset()
  createObjectURL = vi.fn().mockReturnValue('blob:download')
  revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    clicks.push({ href: this.href, download: this.download, target: this.target })
  })
  clicks.length = 0
})

afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('export generation lifecycle', () => {
  it('uses the existing individual PDF service without the bulk API', async () => {
    const job = setup()
    const single = { ...context, submission: { id: 8, name: 'Ada' } }
    await job.start({ context: single, format: 'pdf', count: 1 })
    expect(job.downloadPdf).toHaveBeenCalledWith(single.form, single.submission)
    expect(api.exportDownload).not.toHaveBeenCalled()
    expect(job.state.value).toBe('pdf')
    expect(job.download.value).toBeNull()
  })

  it('keeps a print fallback distinct and shows terminal PDF failures', async () => {
    const job = setup()
    job.downloadPdf.mockResolvedValueOnce('print')
    await job.start({ context: { ...context, submission: { id: 8 } }, format: 'pdf' })
    expect(job.state.value).toBe('print')
    job.downloadPdf.mockRejectedValueOnce(new Error('print failed'))
    await job.start()
    expect(job.state.value).toBe('failed')
  })

  it('downloads binary data and retains an explicit link until reset or disposal', async () => {
    const job = setup()
    api.exportDownload.mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename=sheet.xlsx' }),
      body: new Blob([new Uint8Array([0x50, 0x4b, 0xff])]),
    })
    await job.start(request())
    expect(job.state.value).toBe('completed')
    expect(job.download.value).toEqual({ url: 'blob:download', filename: 'sheet.xlsx' })
    expect(clicks).toEqual([{ href: 'blob:download', download: 'sheet.xlsx', target: '_blank' }])
    expect(revokeObjectURL).not.toHaveBeenCalled()
    job.reset()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:download')
  })

  it('shows real progress without inventing movement, then exposes the signed archive', async () => {
    const job = setup()
    api.exportDownload.mockResolvedValue(jobEnvelope())
    api.exportStatus.mockResolvedValueOnce({ status: 'processing', progress: 27 })
      .mockResolvedValueOnce({ status: 'completed', file_url: 'https://example.test/signed.zip', content_type: 'application/zip' })
    await job.start(request('pdf_zip'))
    expect(job.progress.value).toBe(27)
    await vi.advanceTimersByTimeAsync(2000)
    expect(job.progress.value).toBe(27)
    await vi.advanceTimersByTimeAsync(1000)
    expect(job.state.value).toBe('completed')
    expect(job.download.value.url).toBe('https://example.test/signed.zip')
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(api.exportStatus).toHaveBeenCalledTimes(2)
  })

  it('never overlaps polls or changes a running request when source data changes', async () => {
    const job = setup()
    let resolvePoll
    api.exportDownload.mockResolvedValue(jobEnvelope())
    api.exportStatus.mockImplementation(() => new Promise(resolve => { resolvePoll = resolve }))
    const input = request('json')
    input.context = structuredClone(context)
    const running = job.start(input)
    await vi.advanceTimersByTimeAsync(0)
    input.context.form.id = 999
    input.payload.columns.name = false
    await job.start(request('csv'))
    await vi.advanceTimersByTimeAsync(20000)
    expect(api.exportDownload).toHaveBeenCalledOnce()
    expect(api.exportStatus).toHaveBeenCalledOnce()
    expect(job.request.value.context.form.id).toBe(3)
    expect(job.request.value.payload.columns.name).toBe(true)
    resolvePoll({ status: 'processing', progress: 8 })
    await running
    await vi.advanceTimersByTimeAsync(3000)
    expect(api.exportStatus.mock.calls[1][0]).toBe(3)
  })

  it('turns polling network errors into visible failures and retries the same job', async () => {
    const job = setup()
    api.exportDownload.mockResolvedValue(jobEnvelope())
    api.exportStatus.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ status: 'processing', progress: 40 })
    await job.start(request())
    expect(job.state.value).toBe('failed')
    expect(job.busy.value).toBe(false)
    await job.retry()
    expect(api.exportDownload).toHaveBeenCalledOnce()
    expect(api.exportStatus).toHaveBeenCalledTimes(2)
    expect(job.state.value).toBe('processing')
  })

  it('retries server-side generation failures with the same frozen scope', async () => {
    const job = setup()
    api.exportDownload.mockResolvedValue(jobEnvelope())
    api.exportStatus.mockResolvedValueOnce({ status: 'failed', error_message: 'Please try again' })
      .mockResolvedValueOnce({ status: 'queued', progress: 0 })
    await job.start(request('pdf_zip'))
    expect(job.state.value).toBe('failed')
    expect(job.error.value.data.message).toBe('Please try again')
    await job.retry()
    expect(api.exportDownload).toHaveBeenCalledTimes(2)
    expect(api.exportDownload.mock.calls[1][1]).toEqual(api.exportDownload.mock.calls[0][1])
    expect(job.state.value).toBe('queued')
  })

  it('rejects completed jobs missing a download URL and wrong direct MIME', async () => {
    const job = setup()
    api.exportDownload.mockResolvedValueOnce(jobEnvelope())
    api.exportStatus.mockResolvedValueOnce({ status: 'completed' })
    await job.start(request())
    expect(job.state.value).toBe('failed')
    expect(job.download.value).toBeNull()
    api.exportDownload.mockResolvedValueOnce({
      ok: true, headers: new Headers({ 'content-type': 'text/html' }), body: new Blob(['login']),
    })
    await job.start(request())
    expect(job.state.value).toBe('failed')
    expect(clicks).toHaveLength(0)
  })

  it('preserves an actionable server error from a rejected streamed export', async () => {
    const job = setup()
    api.exportDownload.mockRejectedValue({
      status: 422,
      data: new Blob([JSON.stringify({ message: 'Use fewer responses, or choose CSV or JSON.' })], { type: 'application/json' }),
    })
    await job.start(request())
    expect(job.state.value).toBe('failed')
    expect(job.error.value.status).toBe(422)
    expect(job.error.value.data.message).toContain('CSV or JSON')
    expect(job.download.value).toBeNull()
  })

  it('retains the manual download when browser auto-download is blocked', async () => {
    const job = setup()
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(() => { throw new Error('blocked') })
    api.exportDownload.mockResolvedValue(jobEnvelope())
    api.exportStatus.mockResolvedValue({ status: 'completed', file_url: 'https://example.test/file.zip' })
    await job.start(request('pdf_zip'))
    expect(job.state.value).toBe('completed')
    expect(job.download.value.url).toBe('https://example.test/file.zip')
  })

  it('aborts in-flight requests and prevents late callbacks or further polling after disposal', async () => {
    const job = setup()
    let resolvePoll
    api.exportDownload.mockResolvedValue(jobEnvelope())
    api.exportStatus.mockImplementation(() => new Promise(resolve => { resolvePoll = resolve }))
    const running = job.start(request())
    await vi.advanceTimersByTimeAsync(0)
    const signal = api.exportStatus.mock.calls[0][2].signal
    job.scope.stop()
    expect(signal.aborted).toBe(true)
    resolvePoll({ status: 'completed', file_url: 'https://example.test/late' })
    await running
    await vi.advanceTimersByTimeAsync(9000)
    expect(api.exportStatus).toHaveBeenCalledOnce()
    expect(job.download.value).toBeNull()
    expect(clicks).toHaveLength(0)
  })
})
