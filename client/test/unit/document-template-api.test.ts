import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: api }))
import { documentTemplatesApi } from '../../api/documentTemplates'
import { formsApi } from '../../api/forms'

beforeEach(() => Object.values(api).forEach(mock => mock.mockReset()))

describe('document authoring API boundaries', () => {
  it('uploads the untouched file only to the form-owned source endpoint', () => {
    const file = new File(['synthetic source'], 'document.pdf', { type: 'application/pdf' })
    documentTemplatesApi.upload(12, { file })
    const [url, body] = api.post.mock.calls[0]
    expect(url).toBe('/open/forms/12/document-template')
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('source_pdf')).toBe(file)
    expect([...body.keys()]).toEqual(['source_pdf'])
  })

  it('binds a replacement upload to the source revision being replaced', () => {
    const file = new File(['replacement'], 'document.pdf', { type: 'application/pdf' })
    documentTemplatesApi.upload(12, { file, revision_hash: 'a'.repeat(64) })
    expect(api.post.mock.calls[0][1].get('revision_hash')).toBe('a'.repeat(64))
  })

  it('sends the revision with placement updates and deletion', () => {
    const payload = { revision_hash: 'a'.repeat(64), zones: [] }
    documentTemplatesApi.update(12, payload)
    documentTemplatesApi.remove(12, { revision_hash: payload.revision_hash })
    expect(api.put).toHaveBeenCalledWith('/open/forms/12/document-template', payload)
    expect(api.delete).toHaveBeenCalledWith('/open/forms/12/document-template', { body: { revision_hash: payload.revision_hash } })
  })

  it('never round-trips server-managed source metadata through ordinary form saves', () => {
    const document = { source_url: 'signed-url', source_id: 'immutable-source' }
    const draft = { title: 'Unsaved title', properties: [], document_template: document, document_templates_available: true }
    formsApi.update(12, draft)
    formsApi.create(draft)
    // A save also carries its concurrency options; the payload is what this
    // guards, so it is matched exactly and the options are left to their own test.
    expect(api.put).toHaveBeenCalledWith('/open/forms/12', { title: draft.title, properties: [] }, expect.anything())
    expect(api.post).toHaveBeenCalledWith('/open/forms', { title: draft.title, properties: [] }, expect.anything())
    expect(draft.document_template).toBe(document)
    expect(draft.document_templates_available).toBe(true)
  })

  it('does not treat server availability as an editable form setting', () => {
    formsApi.update(12, { title: 'Draft', document_templates_available: false })
    expect(api.put).toHaveBeenCalledWith('/open/forms/12', { title: 'Draft' }, expect.anything())
  })
})
