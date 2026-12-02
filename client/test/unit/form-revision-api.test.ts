import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formsApi } from '~/api/forms'
import { signingApi } from '~/api/signing'
import { classifyFormSaveFailure } from '~/lib/forms/form-save-errors.js'
import { reconcileCreatedFormData } from '~/lib/forms/createFlow.js'

const requests = vi.hoisted(() => ({ put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: requests }))

beforeEach(() => {
  Object.values(requests).forEach(request => request.mockReset().mockResolvedValue({}))
})

describe('form-definition preconditions', () => {
  it('pins a replacement to the submitted revision without changing the body or enabling retries', async () => {
    const data = { id: 42, definition_revision: 7, title: 'Local' }
    await formsApi.update(42, data)
    expect(requests.put).toHaveBeenCalledWith('/open/forms/42', data, {
      retry: 0, headers: { 'If-Match': '"form-42-v7"' },
    })
    expect(data.definition_revision).toBe(7)
  })

  it('does not fabricate a revision for a caller missing its base', async () => {
    await formsApi.update(42, { id: 42, title: 'Unknown base' })
    expect(requests.put.mock.calls[0][2].headers).toEqual({})
  })

  it('carries explicit revisions on lifecycle, history and related-definition writes', async () => {
    await formsApi.delete(42, 7)
    await formsApi.duplicate(42, 7)
    await formsApi.restore('form', 7)
    await formsApi.forceDelete('form', 7)
    await formsApi.dashboard.rename(42, 'Name', 7)
    await formsApi.dashboard.setVisibility(42, 'public', 7)
    await formsApi.regenerateLink(42, 'random', 7)
    await formsApi.restoreVersion(8, 42, 91, 7)
    await formsApi.integrations.delete(42, 4, 7)
    await formsApi.pdfTemplates.delete(8, 42, 4, 7)
    await formsApi.updateWorkspace(42, 8, { expected_revision: 7 })
    await formsApi.integrations.submissionCopy.update(42, 'email', { expected_revision: 7, enabled: true })
    await signingApi.steps.update(42, { expected_revision: 7, steps: [] })
    for (const call of [...requests.post.mock.calls, ...requests.put.mock.calls, ...requests.patch.mock.calls]) {
      expect(call[1].expected_revision).toBe(7)
      expect(call[2].retry).toBe(0)
    }
    for (const call of requests.delete.mock.calls) {
      expect(call[1].body.expected_revision).toBe(7)
      expect(call[1].retry).toBe(0)
    }
  })

  it('keeps the reviewed bulk selection instead of fetching current bases', async () => {
    const reviewed = { 42: 7, 43: 4 }
    await formsApi.bulkRestore(8, 'all', reviewed)
    await formsApi.bulkForceDelete(8, ['one', 'two'], reviewed)
    expect(requests.post.mock.calls.map(call => call[1].expected_revisions)).toEqual([reviewed, reviewed])
  })

  it('promotes create responses with the canonical revision while retaining in-flight edits', () => {
    const submitted = { title: 'Draft', properties: [] }
    const serverForm = { ...submitted, id: 42, slug: 'draft', definition_revision: 1, etag: '"form-42-v1"' }
    const reconciled = reconcileCreatedFormData({
      submittedData: submitted, serverForm, currentData: { ...submitted, title: 'Typed while creating' },
    })
    expect(reconciled.nextFormData).toMatchObject({
      title: 'Typed while creating', definition_revision: 1, etag: '"form-42-v1"',
    })
  })

  it('never treats a confirmed conflict as retryable even if connectivity subsequently drops', () => {
    expect(classifyFormSaveFailure({ status: 412 }, { isOnline: false })).toMatchObject({
      kind: 'conflict', canRetry: false, action: 'review_latest',
    })
  })

  it('does not automatically retry an unverified successful response that might already have created or saved a form', () => {
    expect(classifyFormSaveFailure(new Error('invalid_save_response'), { isOnline: false })).toMatchObject({
      kind: 'unconfirmed', canRetry: false, action: 'review_saved',
    })
  })
})
