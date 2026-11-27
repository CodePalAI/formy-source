import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPrivateDocumentSource } from '../../lib/forms/document-source'
import { documentFixture } from '../utils/document-template'

let worker: {
  postMessage: ReturnType<typeof vi.fn>
  terminate: ReturnType<typeof vi.fn>
  onmessage?: (event: { data: object }) => void
  onerror?: () => void
}
beforeEach(() => {
  worker = { postMessage: vi.fn(), terminate: vi.fn() }
  vi.stubGlobal('Worker', vi.fn().mockImplementation(() => worker))
  vi.stubGlobal('fetch', vi.fn())
})
afterEach(() => vi.unstubAllGlobals())

// The worker module is imported on demand, so it starts a tick after the call.
const workerStarted = () => vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce())

describe('private source-loading worker', () => {
  it('transfers verified bytes without exposing the request to window-level network analytics', async () => {
    const { template, bytes } = await documentFixture()
    const loaded = loadPrivateDocumentSource({ ...template, answers: { private: 'Never sent to a worker' } })
    await workerStarted()
    expect(worker.postMessage).toHaveBeenCalledWith({
      version: 1, source_id: template.source_id, source_url: template.source_url,
      sha256: template.sha256, revision_hash: template.revision_hash,
      byte_length: bytes.length, pages: template.pages, zones: [],
    })
    expect(worker.postMessage.mock.calls[0][0]).not.toHaveProperty('file_name')
    worker.onmessage?.({ data: { bytes } })
    expect(await loaded).toBe(bytes)
    expect(fetch).not.toHaveBeenCalled()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('terminates source work when the viewer changes source or unmounts', async () => {
    const { template } = await documentFixture()
    const controller = new AbortController()
    const loaded = loadPrivateDocumentSource(template, { signal: controller.signal })
    await workerStarted()
    controller.abort()
    await expect(loaded).rejects.toMatchObject({ name: 'AbortError' })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('never starts a worker when the viewer moves on before the worker has loaded', async () => {
    const { template } = await documentFixture()
    const controller = new AbortController()
    const loaded = loadPrivateDocumentSource(template, { signal: controller.signal })
    controller.abort()
    await expect(loaded).rejects.toMatchObject({ name: 'AbortError' })
    expect(Worker).not.toHaveBeenCalled()
  })

  it('propagates checksum failures without a fallback request from the instrumented window', async () => {
    const { template } = await documentFixture()
    const loaded = loadPrivateDocumentSource(template)
    await workerStarted()
    worker.onmessage?.({ data: { error: 'hash_mismatch' } })
    await expect(loaded).rejects.toMatchObject({ code: 'hash_mismatch' })
    expect(fetch).not.toHaveBeenCalled()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('hands the inlined worker an absolute URL, since a blob location cannot resolve a relative one', async () => {
    const { template } = await documentFixture()
    vi.stubGlobal('location', { href: 'https://formy.example.test/forms/contract' })
    loadPrivateDocumentSource({ ...template, source_url: '/forms/contract/source?signature=fixture' })
    await workerStarted()
    expect(worker.postMessage.mock.calls[0][0]).toMatchObject({
      source_url: 'https://formy.example.test/forms/contract/source?signature=fixture',
    })
  })

  it('fails closed without starting a worker when the source URL cannot be resolved', async () => {
    const { template } = await documentFixture()
    await expect(loadPrivateDocumentSource({ ...template, source_url: 'http://[' }))
      .rejects.toMatchObject({ code: 'load_failed' })
    expect(Worker).not.toHaveBeenCalled()
  })
})
