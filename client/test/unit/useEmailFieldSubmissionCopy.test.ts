import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiUpdate: vi.fn(),
  setQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
  queryOptions: null as Record<string, unknown> | null,
  mutationOptions: null as Record<string, unknown> | null,
}))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({
    setQueryData: mocks.setQueryData,
    invalidateQueries: mocks.invalidateQueries,
  }),
  useQuery: (options: Record<string, unknown>) => {
    mocks.queryOptions = options
    return options
  },
  useMutation: (options: Record<string, unknown>) => {
    mocks.mutationOptions = options
    return options
  },
}))

vi.mock('~/api/forms', () => ({
  formsApi: {
    integrations: {
      submissionCopy: {
        get: mocks.apiGet,
        update: mocks.apiUpdate,
      },
    },
  },
}))

import { useEmailFieldSubmissionCopy } from '../../composables/query/forms/useEmailFieldSubmissionCopy.js'

describe('useEmailFieldSubmissionCopy', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.queryOptions = null
    mocks.mutationOptions = null
  })

  it('keys status by form and field and loads the field endpoint', async () => {
    const formId = ref(42)
    const fieldId = ref('email_field')
    const response = { submission_copy: { state: 'off' } }
    mocks.apiGet.mockResolvedValue(response)

    useEmailFieldSubmissionCopy().detail(formId, fieldId)
    const query = mocks.queryOptions as {
      queryKey: { value: unknown[] }
      queryFn: (context: { queryKey: unknown[] }) => Promise<typeof response>
    }

    expect(query.queryKey.value).toEqual([
      'forms',
      42,
      'email-fields',
      'email_field',
      'submission-copy',
    ])
    const requestKey = query.queryKey.value
    formId.value = 99
    fieldId.value = 'other-email'
    await expect(query.queryFn({ queryKey: requestKey })).resolves.toBe(response)
    expect(mocks.apiGet).toHaveBeenCalledWith(42, 'email_field')
  })

  it('updates form, status, and integration caches after configuration', async () => {
    const response = {
      submission_copy: { state: 'managed', enabled: true },
      form: {
        id: 42, slug: 'service-report', properties: [], pdf_settings: { enabled: true },
        definition_revision: 7, etag: '"form-42-v7"',
      },
    }
    mocks.apiUpdate.mockResolvedValue(response)

    useEmailFieldSubmissionCopy().update()
    const variables = { formId: 42, fieldId: 'email_field', data: { enabled: true, expected_revision: 6 } }
    const mutation = mocks.mutationOptions as {
      mutationFn: (data: typeof variables) => Promise<typeof response>
      onSuccess: (data: typeof response, input: typeof variables) => void
    }

    await expect(mutation.mutationFn(variables)).resolves.toBe(response)
    expect(mocks.apiUpdate).toHaveBeenCalledWith(42, 'email_field', { enabled: true, expected_revision: 6 })

    mutation.onSuccess(response, variables)
    expect(mocks.setQueryData).toHaveBeenCalledWith(
      ['forms', 42, 'email-fields', 'email_field', 'submission-copy'],
      { type: 'success', submission_copy: response.submission_copy },
    )
    expect(mocks.setQueryData).toHaveBeenCalledWith(['forms', 42], response.form)
    expect(mocks.setQueryData).toHaveBeenCalledWith(
      ['forms', 'private', 'slug', 'service-report'],
      response.form,
    )
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['forms', 42, 'integrations'],
    })
  })

  it('keeps late completions in the original field cache after the visible field changes', async () => {
    const formId = ref(42)
    const fieldId = ref('first-email')
    useEmailFieldSubmissionCopy().detail(formId, fieldId)
    useEmailFieldSubmissionCopy().update()
    const variables = { formId: formId.value, fieldId: fieldId.value, data: { paused: true, expected_revision: 7 } }
    const response = {
      submission_copy: { state: 'managed', paused: true },
      form: { id: 42, properties: [], definition_revision: 7, etag: '"form-42-v7"' },
    }
    const mutation = mocks.mutationOptions as {
      onSuccess: (result: typeof response, input: typeof variables) => void
    }
    formId.value = 99
    fieldId.value = 'different-email'
    mutation.onSuccess(response, variables)
    expect(mocks.setQueryData).toHaveBeenCalledWith(
      ['forms', 42, 'email-fields', 'first-email', 'submission-copy'],
      { type: 'success', submission_copy: response.submission_copy },
    )
    expect(mocks.setQueryData.mock.calls.some(([key]) => key.includes(99) || key.includes('different-email'))).toBe(false)
  })

  it('rejects a save acknowledgement without canonical metadata before cache promotion', async () => {
    useEmailFieldSubmissionCopy().update()
    mocks.apiUpdate.mockResolvedValue({ form: { id: 42, properties: [] } })
    const variables = { formId: 42, fieldId: 'email', data: { enabled: true, expected_revision: 1 } }
    const mutation = mocks.mutationOptions as {
      mutationFn: (input: typeof variables) => Promise<unknown>
    }
    await expect(mutation.mutationFn(variables)).rejects.toThrow('invalid_save_response')
    expect(mocks.setQueryData).not.toHaveBeenCalled()
  })
})
