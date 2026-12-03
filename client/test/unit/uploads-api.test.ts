import { beforeEach, expect, it, vi } from 'vitest'
import { uploadsApi } from '../../api/uploads.js'

const post = vi.hoisted(() => vi.fn())
vi.mock('../../api/base', () => ({ apiService: { post } }))

beforeEach(() => post.mockClear())

it.each([
  ['uploadFormFile', 'upload-file'],
  ['getFormSignedStorageUrl', 'signed-storage-url'],
  ['completeFormUpload', 'uploads/complete'],
] as const)('keeps %s respondent and authenticated edit routes distinct', (method, suffix) => {
  const data = { field_id: 'attachment' }
  const options = { headers: { 'X-Test': 'context' } }
  uploadsApi[method]('form slug', data, options)
  expect(post).toHaveBeenLastCalledWith(`/forms/form%20slug/${suffix}`, data, options)
  uploadsApi[method]('form slug', data, options, 17)
  expect(post).toHaveBeenLastCalledWith(`/open/forms/form%20slug/submissions/17/${suffix}`, data, options)
})
