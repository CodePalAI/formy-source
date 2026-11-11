import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mocks = vi.hoisted(() => ({
  apiCreate: vi.fn(),
  apiUpdate: vi.fn(),
  logEvent: vi.fn(),
  setQueryData: vi.fn(),
  getQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
  listUpdate: vi.fn(),
  listAdd: vi.fn(),
  listRemoveEverywhere: vi.fn(),
  dashboardUpdate: vi.fn(),
  mutationOptions: null as Record<string, unknown> | null,
}))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({
    setQueryData: mocks.setQueryData,
    getQueryData: mocks.getQueryData,
    invalidateQueries: mocks.invalidateQueries,
  }),
  useQuery: vi.fn(),
  useMutation: (options: Record<string, unknown>) => {
    mocks.mutationOptions = options
    return options
  },
}))

vi.mock('~/api/forms', () => ({
  formsApi: {
    create: mocks.apiCreate,
    update: mocks.apiUpdate,
    dashboard: {
      setVisibility: vi.fn(),
    },
  },
}))

vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: mocks.logEvent }),
}))

vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: ref(true) }),
}))

vi.mock('~/composables/query/forms/useFormsList', () => ({
  useFormsListCache: () => ({
    update: mocks.listUpdate,
    add: mocks.listAdd,
    removeEverywhere: mocks.listRemoveEverywhere,
  }),
}))

vi.mock('~/composables/query/forms/useDashboardForms', () => ({
  useDashboardFormsCache: () => ({
    updateForm: mocks.dashboardUpdate,
  }),
}))

vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: () => false,
  handlePlanLimitWarning: vi.fn(),
  handlePlanStripWarnings: vi.fn(),
}))

vi.mock('~/composables/useEmailVerificationRequired', () => ({
  handleEmailVerificationError: () => false,
  handleEmailVerificationWarning: vi.fn(),
}))

import { useForms } from '../../composables/query/forms/useForms.js'
import { handlePlanLimitWarning } from '~/composables/usePlanLimitUpgrade'
import { handleEmailVerificationWarning } from '~/composables/useEmailVerificationRequired'

describe('useForms update request identity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.mutationOptions = null
  })

  describe('first persisted form analytics', () => {
    beforeEach(() => {
      vi.clearAllMocks()
    })

    const response = { users_first_form: true, form: {
      id: 101, slug: 'first-form', workspace_id: 8, properties: [], definition_revision: 1, etag: '"form-101-v1"',
    } }

    it.each([
      ['blank', {}],
      ['template', { template_source: { slug: 'contact-template' } }],
      ['ai', { ai_form_completion_ids: [71] }],
    ])('records the %s path from the shared create mutation, including autosave', (option, data) => {
      const onSuccess = vi.fn()
      const mutation = useForms().create({ onSuccess }) as unknown as {
        onSuccess: (result: typeof response, variables: Record<string, unknown>) => void
      }
      mutation.onSuccess(response, { data, suppressPlanStripWarnings: true })

      expect(mocks.logEvent).toHaveBeenCalledExactlyOnceWith('onboarding_first_draft_created', { option })
      expect(onSuccess).toHaveBeenCalledOnce()
    })

    it('leaves a kept draft to the editor publish that explains it, and toasts it anywhere else', () => {
      const kept = {
        ...response,
        users_first_form: false,
        plan_limit_warning: { type: 'plan_limit', code: 'active_forms_soft' },
        email_verification_warning: { type: 'email_verification_required', code: 'publish_forms' },
      }
      const mutation = useForms().create() as unknown as {
        onSuccess: (result: typeof kept, variables: Record<string, unknown>) => void
      }

      mutation.onSuccess(kept, { data: {}, suppressPublishGateWarnings: true })
      expect(handlePlanLimitWarning).not.toHaveBeenCalled()
      expect(handleEmailVerificationWarning).not.toHaveBeenCalled()

      mutation.onSuccess(kept, { data: {} })
      expect(handlePlanLimitWarning).toHaveBeenCalledWith(kept)
      expect(handleEmailVerificationWarning).toHaveBeenCalledWith(kept)
    })

    it('does not count subsequent forms as first drafts', () => {
      const mutation = useForms().create() as unknown as {
        onSuccess: (result: typeof response, variables: Record<string, unknown>) => void
      }
      mutation.onSuccess({ ...response, users_first_form: false }, { data: {} })

      expect(mocks.logEvent).not.toHaveBeenCalled()
    })

    it('does not record a failed create as activation', async () => {
      mocks.apiCreate.mockRejectedValueOnce(new Error('network unavailable'))
      const mutation = useForms().create() as unknown as {
        mutationFn: (variables: Record<string, unknown>) => Promise<unknown>
      }
      await expect(mutation.mutationFn({ data: {} })).rejects.toThrow('network unavailable')
      expect(mocks.logEvent).not.toHaveBeenCalled()
    })
  })

  it('writes a late response under the form id used by its request', async () => {
    const activeFormId = ref(98)
    const response = {
      form: {
        id: 98,
        slug: 'form-a',
        workspace_id: 8,
        properties: [],
        definition_revision: 2,
        etag: '"form-98-v2"',
      },
    }
    mocks.apiUpdate.mockResolvedValue(response)

    const mutation = useForms().update(activeFormId) as unknown as {
      mutationFn: (variables: { requestFormId: number, data: Record<string, unknown>, signal?: AbortSignal }) => Promise<typeof response>
      onSuccess: (data: typeof response, variables: { requestFormId: number, data: Record<string, unknown> }) => void
    }
    const data = { title: 'Saved A', definition_revision: 1 }
    // The editor's save deadline travels with the request it bounds.
    const { signal } = new AbortController()
    const variables = { requestFormId: activeFormId.value, data, signal }
    const pending = mutation.mutationFn(variables)

    activeFormId.value = 99
    await pending
    mutation.onSuccess(response, variables)

    expect(mocks.apiUpdate).toHaveBeenCalledWith(98, data, { signal })
    expect(mocks.setQueryData).toHaveBeenCalledWith(['forms', 98], response.form)
    expect(mocks.setQueryData).not.toHaveBeenCalledWith(['forms', 99], expect.anything())
  })

  it('reports the activation conversion an edit or publish of a kept draft claimed', () => {
    const track = vi.fn()
    vi.stubGlobal('useMarketingConversions', () => ({ track }))
    const marketingEvent = { name: 'ActivatedAccount', id: 'activation:7', data: { status: 'activated' } }
    const form = { id: 98, slug: 'form-a', workspace_id: 8, properties: [] }
    const mutation = useForms().update(ref(98)) as unknown as {
      onSuccess: (data: Record<string, unknown>, variables: Record<string, unknown>) => void
    }

    mutation.onSuccess({ form }, { data: {} })
    expect(track).not.toHaveBeenCalled()

    mutation.onSuccess({ form, marketing_event: marketingEvent }, { data: {} })
    expect(track).toHaveBeenCalledExactlyOnceWith(marketingEvent)
    vi.unstubAllGlobals()
  })

  it('updates the private slug detail after publishing so shared form tabs leave draft state', () => {
    const publishedForm = {
      id: 98,
      slug: 'form-a',
      workspace_id: 8,
      visibility: 'public',
    }
    const mutation = useForms().togglePublish() as unknown as {
      onSuccess: (data: typeof publishedForm, variables: { id: number, visibility: string }) => void
    }

    mutation.onSuccess(publishedForm, { id: 98, visibility: 'public' })

    expect(mocks.setQueryData).toHaveBeenCalledWith(
      ['forms', 'private', 'slug', 'form-a'],
      expect.any(Function),
    )
  })

  it('refreshes both workspace lists and activity after moving a dashboard-only form', () => {
    const movedForm = { form: { id: 98, slug: 'moved-form', workspace_id: 9, definition_revision: 2, etag: '"form-98-v2"' } }
    const mutation = useForms().updateWorkspace() as unknown as {
      onSuccess: (data: typeof movedForm, variables: { id: number; workspaceId: number }) => void
    }

    mutation.onSuccess(movedForm, { id: 98, workspaceId: 9 })

    expect(mocks.listRemoveEverywhere).toHaveBeenCalledWith(98)
    expect(mocks.listAdd).toHaveBeenCalledWith(9)
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['forms', 'list'] })
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['workspace-activity'] })
  })
})
