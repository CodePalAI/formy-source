import { beforeEach, describe, expect, it, vi } from 'vitest'
import { storeFile } from '../../lib/file-uploads.js'

const api = vi.hoisted(() => ({
  uploadFile: vi.fn(),
  uploadFormFile: vi.fn(),
  getSignedStorageUrl: vi.fn(),
  getFormSignedStorageUrl: vi.fn(),
  completeUpload: vi.fn(),
  completeFormUpload: vi.fn(),
}))
vi.mock('~/api/uploads', () => ({ uploadsApi: api }))

const file = () => new File(['%PDF-1.4\nexample'], 'document.pdf', { type: 'application/pdf' })
const context = () => ({ formSlug: 'original-form', fieldId: 'attachment', answers: { region: ['north'] } })
const policy = () => ({
  uuid: 'pending-uuid',
  url: 'https://objects.example.test/',
  inputs: { key: 'tmp/pending/pending-uuid', Policy: 'signed-policy', 'Content-Type': 'application/pdf' },
  upload_token: 'server-token',
})

describe('upload transport and immutable form context', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('useFeatureFlag', () => true)
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(''))
    api.uploadFile.mockResolvedValue({ uuid: 'unbound', key: 'tmp/unbound' })
    api.uploadFormFile.mockResolvedValue({ uuid: 'contextual', key: 'tmp/scoped/contextual' })
    api.getSignedStorageUrl.mockResolvedValue(policy())
    api.getFormSignedStorageUrl.mockResolvedValue(policy())
    api.completeUpload.mockResolvedValue({ uuid: 'approved', key: 'tmp/approved' })
    api.completeFormUpload.mockResolvedValue({ uuid: 'approved', key: 'tmp/scoped/approved' })
  })

  it('keeps an unbound API upload unbound', async () => {
    const upload = file()
    const result = await storeFile(upload)
    expect(api.uploadFormFile).not.toHaveBeenCalled()
    expect(api.uploadFile.mock.calls[0][0].get('file')).toBe(upload)
    expect(api.uploadFile.mock.calls[0][0].has('field_id')).toBe(false)
    expect(result).toEqual({ uuid: 'unbound', key: 'tmp/unbound', extension: 'pdf' })
  })

  it('sends only form-scoped context to the multipart endpoint', async () => {
    const current = context()
    const upload = file()
    await storeFile(upload, { context: current })
    const [slug, body] = api.uploadFormFile.mock.calls[0]
    expect(slug).toBe('original-form')
    expect(body.get('file')).toBe(upload)
    expect(body.get('field_id')).toBe('attachment')
    expect(JSON.parse(body.get('answers'))).toEqual({ region: ['north'] })
    expect(body.has('workspace_id')).toBe(false)
    expect(api.uploadFile).not.toHaveBeenCalled()
  })

  it('does not silently downgrade a malformed context to an unbound upload', async () => {
    await expect(storeFile(file(), { context: { fieldId: 'attachment' } })).rejects.toThrow('form slug')
    expect(api.uploadFile).not.toHaveBeenCalled()
    expect(api.getSignedStorageUrl).not.toHaveBeenCalled()
  })

  it('posts the signed fields before the file and awaits unbound inspection', async () => {
    vi.stubGlobal('useFeatureFlag', () => false)
    const upload = file()
    const result = await storeFile(upload)
    expect(api.getSignedStorageUrl).toHaveBeenCalledWith(expect.objectContaining({
      file_name: 'document.pdf', file_size: upload.size, visibility: 'private',
    }), expect.any(Object))
    const [url, options] = vi.mocked($fetch).mock.calls[0]
    expect(url).toBe('https://objects.example.test/')
    expect(options.method).toBe('POST')
    expect([...options.body.keys()]).toEqual(['key', 'Policy', 'Content-Type', 'file'])
    expect(options.body.get('file')).toBe(upload)
    expect(options.headers).toBeUndefined()
    expect(api.completeUpload).toHaveBeenCalledWith({
      uuid: 'pending-uuid', file_name: 'document.pdf', upload_token: 'server-token',
    }, expect.any(Object))
    expect(result.uuid).toBe('approved')
    expect(result.extension).toBe('pdf')
  })

  it('carries upload cancellation through signing, object storage, and inspection', async () => {
    vi.stubGlobal('useFeatureFlag', () => false)
    const controller = new AbortController()
    await storeFile(file(), { options: { signal: controller.signal } })
    const options = expect.objectContaining({ signal: controller.signal })
    expect(api.getSignedStorageUrl).toHaveBeenCalledWith(expect.any(Object), options)
    expect($fetch).toHaveBeenCalledWith('https://objects.example.test/', options)
    expect(api.completeUpload).toHaveBeenCalledWith(expect.any(Object), options)
  })

  it('snapshots form field answers and filename before asynchronous S3 work', async () => {
    vi.stubGlobal('useFeatureFlag', () => false)
    let finishPut: () => void = () => {}
    vi.stubGlobal('$fetch', vi.fn().mockReturnValue(new Promise<void>(resolve => { finishPut = resolve })))
    const current = context()
    const uploading = storeFile(file(), { context: current })
    current.formSlug = 'different-form'
    current.fieldId = 'different-field'
    current.answers.region[0] = 'south'
    await Promise.resolve()
    expect(api.completeFormUpload).not.toHaveBeenCalled()
    finishPut()
    const result = await uploading
    expect(api.getFormSignedStorageUrl).toHaveBeenCalledWith('original-form', expect.objectContaining({
      field_id: 'attachment', answers: { region: ['north'] },
    }), expect.any(Object), null)
    expect(api.completeFormUpload).toHaveBeenCalledWith('original-form', {
      uuid: 'pending-uuid',
      file_name: 'document.pdf',
      upload_token: 'server-token',
      field_id: 'attachment',
      answers: { region: ['north'] },
    }, expect.any(Object), null)
    expect(result.uuid).toBe('approved')
    expect(api.completeUpload).not.toHaveBeenCalled()
  })

  it('snapshots the owner submission ID before asynchronous signing and completion', async () => {
    vi.stubGlobal('useFeatureFlag', () => false)
    let finishUpload: () => void = () => {}
    vi.stubGlobal('$fetch', vi.fn().mockReturnValue(new Promise<void>(resolve => { finishUpload = resolve })))
    const current = { ...context(), submissionId: 17 }
    const uploading = storeFile(file(), { context: current })
    current.submissionId = 18
    current.formSlug = 'different-form'
    await Promise.resolve()
    finishUpload()
    await uploading
    expect(api.getFormSignedStorageUrl).toHaveBeenCalledWith(
      'original-form', expect.objectContaining({ field_id: 'attachment' }), expect.any(Object), 17,
    )
    expect(api.completeFormUpload).toHaveBeenCalledWith(
      'original-form', expect.objectContaining({ field_id: 'attachment' }), expect.any(Object), 17,
    )
    expect(api.completeUpload).not.toHaveBeenCalled()
  })

  it.each([null, '', 0, '../1', 'not-an-id'])('rejects an invalid owner submission ID rather than using respondent ingress (%s)', async (submissionId) => {
    await expect(storeFile(file(), { context: { ...context(), submissionId } })).rejects.toThrow('submission ID')
    expect(api.uploadFile).not.toHaveBeenCalled()
    expect(api.uploadFormFile).not.toHaveBeenCalled()
    expect(api.getSignedStorageUrl).not.toHaveBeenCalled()
    expect(api.getFormSignedStorageUrl).not.toHaveBeenCalled()
  })

  it('does not complete a failed object upload or return an uninspected reference', async () => {
    vi.stubGlobal('useFeatureFlag', () => false)
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(new Error('S3 rejected the policy')))
    await expect(storeFile(file(), { context: context() })).rejects.toThrow('S3 rejected')
    expect(api.completeFormUpload).not.toHaveBeenCalled()
  })

  it('propagates actual-byte completion rejection instead of accepting the presigned UUID', async () => {
    vi.stubGlobal('useFeatureFlag', () => false)
    api.completeFormUpload.mockRejectedValueOnce(new Error('actual file type rejected'))
    await expect(storeFile(file(), { context: context() })).rejects.toThrow('actual file type rejected')
  })
})
