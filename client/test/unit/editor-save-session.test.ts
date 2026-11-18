import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import cloneDeep from 'clone-deep'
import { reconcileCreatedFormData, reconcileSavedFormData, resolveCreateWorkspaceId, withAutoKeep } from '~/lib/forms/createFlow.js'
import { classifyFormSaveFailure, isFormRevisionFailure } from '~/lib/forms/form-save-errors.js'
import { savedFormFromResponse } from '~/lib/forms/definition-revision.js'
import { SAVE_REQUEST_DEADLINE_MS, createSaveDeadline } from '~/lib/forms/saveDeadline.js'
import { resendLeftSaveUnanswered, saveMayHaveLanded } from '~/lib/forms/unansweredSave.js'

const source = readFileSync(
  new URL('../../components/open/forms/components/FormEditor.vue', import.meta.url),
  'utf8',
)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

// Exercise the actual save pipelines without mounting the unrelated editor UI.
function saveFunction(name: string) {
  const match = source.match(new RegExp(`const ${name} = (?:async )?[\\s\\S]*?\\n\\}`))
  if (!match) throw new Error(`Missing save pipeline: ${name}`)
  return match[0]
}

function makeForm(data: Record<string, unknown>) {
  return {
    ...cloneDeep(data),
    busy: false,
    data() {
      return Object.fromEntries(Object.entries(this).filter(([key, value]) => key !== 'busy' && typeof value !== 'function'))
    },
    update(updates: Record<string, unknown>) {
      Object.assign(this, cloneDeep(updates))
    },
    mutate(mutation, options) {
      this.busy = true
      return mutation.mutateAsync(options.data)
    },
  }
}

function harness(create = false, failureKind = 'network') {
  const form = { value: makeForm({
    ...(create ? {} : { id: 98, slug: 'contact', definition_revision: 3, etag: '"form-98-v3"' }),
    title: 'Contact',
    workspace_id: 5,
    visibility: 'draft',
    properties: [{ id: 'name', type: 'text', name: 'Name', secret_input: true }],
  }) }
  const store = {
    historySessionId: 1,
    pendingAiCompletionIds: [],
    isSaving: false,
    saveError: null as string | null,
    lastSavedAt: null as Date | null,
    markSaveStarted: vi.fn(() => { store.isSaving = true; store.saveError = null }),
    markSaveSucceeded: vi.fn(() => {
      store.isSaving = false
      store.saveError = null
      store.lastSavedAt = new Date()
    }),
    markSaveFailed: vi.fn((error: string) => { store.isSaving = false; store.saveError = error }),
    setPublishInFlight: vi.fn(),
    set: vi.fn(next => { form.value = next }),
    forgetAiCompletions: vi.fn(),
    pendingAutoNumberNext: null as number | null,
    setPendingAutoNumberNext: vi.fn((next: number | null) => { store.pendingAutoNumberNext = next }),
    flushHistory: vi.fn(),
    syncHistory: vi.fn(),
  }
  const router = { replace: vi.fn().mockResolvedValue(undefined), push: vi.fn().mockResolvedValue(undefined) }
  const dependencies = {
    form,
    workingFormStore: store,
    props: { isEdit: !create, isGuest: false },
    workspace: { value: { id: 5 } },
    formHasFields: { value: true },
    savingMode: { value: null as string | null },
    validationErrorResponse: { value: null },
    showValidationErrors: vi.fn(),
    guideToAddFirstField: vi.fn(() => false),
    isFormRevisionFailure,
    currentEditorSessionId: () => store.historySessionId,
    isCurrentEditorSession: (session: number) => store.historySessionId === session,
    blockSaveForPreflightIssues: vi.fn(() => false),
    setFormDefaults: vi.fn(data => data),
    useFormLogic: () => ({ getLogicErrors: () => [], validatePropertiesLogic: properties => properties }),
    logicErrors: { value: [] },
    pendingSaveIntent: { value: null },
    showLogicConfirmationModal: { value: false },
    clonedeep: cloneDeep,
    withPendingAiCompletions: data => data,
    withPendingAutoNumberNext: data => (store.pendingAutoNumberNext ? { ...data, auto_increment_next: store.pendingAutoNumberNext } : data),
    reconcileSavedFormData,
    reconcileCreatedFormData,
    savedFormFromResponse,
    resolveCreateWorkspaceId,
    withAutoKeep,
    updateMutation: { mutateAsync: vi.fn() },
    createMutation: { mutateAsync: vi.fn() },
    useForm: makeForm,
    useRouter: () => router,
    createdFormSlug: { value: null },
    displayFormModificationAlert: vi.fn(),
    crisp: { pushEvent: vi.fn() },
    manualSave: vi.fn(),
    publishBlockedReason: vi.fn(() => 'email_verification'),
    explainBlockedPublish: vi.fn(),
    t: (key: string) => key,
    nextTick: () => Promise.resolve(),
    provisionAiNotifications: vi.fn(),
    logEditorEvent: vi.fn(),
    emit: vi.fn(),
    emitFormSaved: vi.fn(),
    amplitude: { logEvent: vi.fn() },
    scheduleAutosave: vi.fn(),
    satisfyPendingAutosave: vi.fn(),
    isPlanLimitError: () => false,
    isEmailVerificationRequiredError: () => false,
    isFormMissingError: () => false,
    presentSaveFailure: vi.fn(error => {
      store.markSaveFailed(error.message)
      return { kind: failureKind }
    }),
    isExpectedSaveVerdict: (failure: { kind?: string } | null) => ['permission', 'conflict'].includes(failure?.kind),
    captureException: vi.fn(),
    // A Free draft over the question cap is explained, not published; this
    // harness's forms fit, so the dialog never opens.
    fieldCapOverage: { value: null },
    showFieldCapDialog: { value: false },
    // A verified author unless a test says otherwise. publishForm asks an
    // unverified one for a code before it sends anything.
    needsEmailVerification: vi.fn(() => false),
    askForPublishVerification: vi.fn(),
    showPublishVerification: { value: false },
    // The signed-document balance check before publishing. Publishes unless a
    // test says the author chose otherwise.
    confirmSignedPublish: vi.fn(() => Promise.resolve('publish')),
    formPlanWorkspace: (_form: unknown, workspace: unknown) => workspace,
    applySignedAllowanceToCache: vi.fn(),
    editorQueryClient: {},
    noteSignedPublish: vi.fn(),
    noteLiveSignatureForm: vi.fn(),
    expectTrial: vi.fn(),
    createSaveDeadline,
    saveMayHaveLanded,
    resendLeftSaveUnanswered,
    document: { visibilityState: 'visible' },
  }
  const {
    runSilentSaveOrCreate: save,
    saveFormCreate: legacyCreate,
    publishForm,
    retrySaveAfterReconnect,
    currentSaveDeadline,
  } = new Function('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    let autosaveBlockedByPlanLimit = false
    let autosaveBlockedByTerminalFailure = false
    let publishingDraft = false
    let signedPublishCheckPending = false
    let autosavePendingTimer = null
    let autosaveDirtySinceLastSave = false
    let autoKeepPending = false
    let activeSaveDeadline = null
    let unansweredSave = null
    let editorSessionActive = true
    ${source.match(/const CONNECTION_SAVE_FAILURES = .*\n/)?.[0]}
    ${saveFunction('runSilentSave')}
    ${saveFunction('runSilentSaveOrCreate')}
    ${saveFunction('publishForm')}
    ${saveFunction('saveFormCreate')}
    ${saveFunction('retrySaveAfterReconnect')}
    return {
      runSilentSaveOrCreate,
      saveFormCreate,
      publishForm,
      retrySaveAfterReconnect,
      currentSaveDeadline: () => activeSaveDeadline,
    }
  `)(dependencies)

  return {
    ...dependencies,
    store,
    save,
    legacyCreate,
    publishForm,
    router,
    retrySaveAfterReconnect,
    currentSaveDeadline,
  }
}

describe('editor update reconciliation', () => {
  it('queues and submits a newer slug after a deferred response without losing server normalization', async () => {
    const editor = harness()
    const response = deferred<unknown>()
    editor.updateMutation.mutateAsync.mockReturnValueOnce(response.promise)
    const saving = editor.save()
    const submitted = cloneDeep(editor.updateMutation.mutateAsync.mock.calls[0][0].data)
    editor.form.value.slug = 'contact-sales'
    const serverForm = {
      ...submitted,
      definition_revision: 4,
      etag: '"form-98-v4"',
      properties: [{ ...submitted.properties[0], secret_input: false }],
      updated_at: 'server-time',
    }

    response.resolve({ form: serverForm })
    await saving

    expect(editor.form.value.slug).toBe('contact-sales')
    expect(editor.form.value.properties).toEqual(serverForm.properties)
    expect(editor.form.value.updated_at).toBe('server-time')
    expect(editor.form.value.definition_revision).toBe(4)
    expect(editor.form.value.etag).toBe('"form-98-v4"')
    expect(editor.emit).toHaveBeenCalledWith('on-save', serverForm)
    expect(editor.scheduleAutosave).toHaveBeenCalledOnce()
    expect(editor.satisfyPendingAutosave).not.toHaveBeenCalled()
    expect(editor.store.isSaving).toBe(false)

    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({ form: data }))
    await editor.save()

    expect(editor.updateMutation.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({
      requestFormId: 98,
      data: expect.objectContaining({ slug: 'contact-sales', definition_revision: 4 }),
    }))
    expect(editor.satisfyPendingAutosave).toHaveBeenCalledOnce()
  })

  it.each([412, 428, 422])('retains local edits and never rebases or retries after revision rejection %s', async (status) => {
    const editor = harness()
    const conflict = { status, data: { code: 'form_revision_invalid', definition_revision: 10, etag: '"form-98-v10"' } }
    editor.presentSaveFailure.mockImplementation(error => {
      const failure = classifyFormSaveFailure(error)
      editor.validationErrorResponse.value = { failure }
      editor.store.markSaveFailed(failure.kind)
      return failure
    })
    editor.updateMutation.mutateAsync.mockRejectedValueOnce(conflict)
    editor.form.value.title = 'My unsaved title'

    await expect(editor.save()).rejects.toBe(conflict)
    expect(editor.form.value.title).toBe('My unsaved title')
    expect(editor.form.value.definition_revision).toBe(3)
    expect(editor.form.value.etag).toBe('"form-98-v3"')
    expect(editor.store.markSaveSucceeded).not.toHaveBeenCalled()
    expect(editor.captureException).not.toHaveBeenCalled()

    await expect(editor.save('manual')).resolves.toBeNull()
    expect(editor.showValidationErrors).toHaveBeenCalledOnce()
    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.form.value.title).toBe('My unsaved title')
  })
})

describe.each(['update', 'create'])('editor %s session cleanup', (kind) => {
  it.each([
    { name: 'missing version', patch: { definition_revision: undefined } },
    { name: 'wrong ETag', patch: { etag: '"form-99-v1"' } },
    { name: 'missing definition', patch: { properties: undefined } },
  ])('keeps the local draft and blocks another write after an unconfirmed $name response', async ({ patch }) => {
    const editor = harness(kind === 'create')
    const mutation = editor[`${kind}Mutation`].mutateAsync
    const response = deferred<unknown>()
    mutation.mockReturnValueOnce(response.promise)
    editor.presentSaveFailure.mockImplementation(error => {
      const failure = classifyFormSaveFailure(error)
      editor.validationErrorResponse.value = { failure }
      editor.store.markSaveFailed(failure.kind)
      return failure
    })
    const original = editor.form.value
    const saving = editor.save()
    const submitted = cloneDeep(original.data())
    original.title = 'Keep this local draft'
    response.resolve({
      form: {
        ...submitted, id: 98, slug: 'contact', definition_revision: kind === 'create' ? 1 : 4,
        etag: kind === 'create' ? '"form-98-v1"' : '"form-98-v4"', ...patch,
      },
    })

    await expect(saving).rejects.toThrow('invalid_save_response')
    expect(editor.form.value).toBe(original)
    expect(original.title).toBe('Keep this local draft')
    expect(original.id).toBe(kind === 'create' ? undefined : 98)
    expect(original.definition_revision).toBe(kind === 'create' ? undefined : 3)
    expect(editor.store.markSaveSucceeded).not.toHaveBeenCalled()
    expect(editor.scheduleAutosave).not.toHaveBeenCalled()
    expect(editor.validationErrorResponse.value.failure.kind).toBe('unconfirmed')
    await expect(editor.save('manual')).resolves.toBeNull()
    expect(editor.showValidationErrors).toHaveBeenCalledOnce()
    expect(mutation).toHaveBeenCalledOnce()
  })

  it.each(['success', 'rejection'])('does not finalize a replacement session after stale %s', async (outcome) => {
    const editor = harness(kind === 'create')
    const original = editor.form.value
    const staleResponse = deferred<unknown>()
    editor[`${kind}Mutation`].mutateAsync.mockReturnValueOnce(staleResponse.promise)
    const staleSave = editor.save('silent')
    const originalData = cloneDeep(original.data())

    editor.store.historySessionId += 1
    editor.form.value = makeForm({
      id: 99, slug: 'replacement', title: 'Replacement', workspace_id: 5, visibility: 'draft', properties: [],
      definition_revision: 1, etag: '"form-99-v1"',
    })
    const replacement = editor.form.value
    const replacementResponse = deferred<unknown>()
    editor.updateMutation.mutateAsync.mockReturnValueOnce(replacementResponse.promise)
    const replacementSave = editor.save('manual')
    const logCount = editor.logEditorEvent.mock.calls.length

    expect(editor.store.isSaving).toBe(true)
    expect(replacement.busy).toBe(true)
    if (outcome === 'success') {
      staleResponse.resolve({ form: { ...originalData, id: 98, slug: 'contact' } })
    } else {
      staleResponse.reject(new Error('offline'))
    }
    await expect(staleSave).resolves.toBeNull()

    expect(original.busy).toBe(false)
    expect(editor.form.value).toBe(replacement)
    expect(replacement.busy).toBe(true)
    expect(replacement.title).toBe('Replacement')
    expect(editor.store.isSaving).toBe(true)
    expect(editor.store.saveError).toBeNull()
    expect(editor.store.lastSavedAt).toBeNull()
    expect(editor.savingMode.value).toBe('manual')
    expect(editor.store.markSaveFailed).not.toHaveBeenCalled()
    expect(editor.store.set).not.toHaveBeenCalled()
    expect(editor.emit).not.toHaveBeenCalled()
    expect(editor.logEditorEvent).toHaveBeenCalledTimes(logCount)
    expect(editor.scheduleAutosave).not.toHaveBeenCalled()
    expect(editor.satisfyPendingAutosave).toHaveBeenCalledOnce()

    replacementResponse.resolve({ form: replacement.data() })
    await replacementSave

    expect(replacement.busy).toBe(false)
    expect(editor.store.isSaving).toBe(false)
    expect(editor.store.saveError).toBeNull()
    expect(editor.savingMode.value).toBeNull()
    expect(editor.store.markSaveSucceeded).toHaveBeenCalledOnce()
  })

  it('cleans up the originating form on a same-session failure without swallowing it', async () => {
    const editor = harness(kind === 'create')
    const error = new Error('offline')
    editor[`${kind}Mutation`].mutateAsync.mockRejectedValueOnce(error)

    await expect(editor.save()).rejects.toBe(error)

    expect(editor.form.value.busy).toBe(false)
    expect(editor.store.isSaving).toBe(false)
    expect(editor.store.saveError).toBe('offline')
    expect(editor.savingMode.value).toBeNull()
    expect(editor.store.markSaveFailed).toHaveBeenCalledExactlyOnceWith('offline')
    // A failure we cannot explain still has to reach Sentry.
    expect(editor.captureException).toHaveBeenCalledExactlyOnceWith(error)
  })

  it('does not report a permission refusal as an application error', async () => {
    // A 403 means authorization worked. The user is told and autosave stops,
    // so raising it as an exception only puts a bug on the board that no code
    // change can clear.
    const editor = harness(kind === 'create', 'permission')
    const error = new Error('permission')
    editor[`${kind}Mutation`].mutateAsync.mockRejectedValueOnce(error)

    await expect(editor.save()).rejects.toBe(error)

    expect(editor.captureException).not.toHaveBeenCalled()
    // Still surfaced to the author and still a terminal save state.
    expect(editor.presentSaveFailure).toHaveBeenCalledOnce()
    expect(editor.store.isSaving).toBe(false)
    expect(editor.form.value.busy).toBe(false)
    expect(editor.savingMode.value).toBeNull()
  })
})

it('clears busy state after a synchronous vForm mutation failure', async () => {
  const editor = harness()
  const error = new Error('payload_failure')
  editor.updateMutation.mutateAsync.mockImplementationOnce(() => { throw error })

  await expect(editor.save()).rejects.toBe(error)

  expect(editor.form.value.busy).toBe(false)
  expect(editor.store.isSaving).toBe(false)
  expect(editor.store.saveError).toBe('payload_failure')
})

describe('publishing from an unverified address', () => {
  it('asks for the code instead of sending a publish the server would refuse', async () => {
    const editor = harness()
    editor.needsEmailVerification.mockReturnValueOnce(true)

    await editor.publishForm()

    expect(editor.askForPublishVerification).toHaveBeenCalledWith('preflight')
    expect(editor.updateMutation.mutateAsync).not.toHaveBeenCalled()
    expect(editor.form.value.visibility).toBe('draft')
    expect(editor.store.saveError).toBeNull()
  })

  it('publishes once the code is accepted, without asking again', async () => {
    const editor = harness()
    editor.needsEmailVerification.mockReturnValue(true)
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({
      form: { ...data, visibility: 'public', definition_revision: 4, etag: '"form-98-v4"' },
    }))

    await editor.publishForm({ verified: true })

    expect(editor.askForPublishVerification).not.toHaveBeenCalled()
    expect(editor.updateMutation.mutateAsync.mock.calls[0][0].data.visibility).toBe('public')
  })
})

describe('a publish the server keeps as a draft', () => {
  it('explains every kept draft and leaves the gate warnings to that explanation', async () => {
    const editor = harness(true)
    const response = {
      form: {
        ...editor.form.value.data(),
        id: 98, slug: 'created', visibility: 'draft', definition_revision: 1, etag: '"form-98-v1"',
      },
      plan_limit_warning: { type: 'plan_limit', code: 'active_forms_soft', limit: 5, current: 5 },
    }
    editor.createMutation.mutateAsync.mockResolvedValueOnce(response)
    editor.publishBlockedReason.mockReturnValueOnce('active_form_limit')

    await editor.publishForm()

    expect(editor.createMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      suppressPublishGateWarnings: true,
    }))
    expect(editor.explainBlockedPublish).toHaveBeenCalledWith(response)
    expect(editor.amplitude.logEvent).toHaveBeenCalledWith('form_publish_blocked', expect.objectContaining({
      blocked_reason: 'active_form_limit',
    }))
    expect(editor.router.push).not.toHaveBeenCalled()
  })

  it('keeps the gate warnings for saves that are not a publish', async () => {
    const editor = harness()
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({
      form: { ...data, definition_revision: 4, etag: '"form-98-v4"' },
    }))

    await editor.save('manual')

    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      suppressPublishGateWarnings: false,
    }))
  })
})

describe('publishing a signature form while the balance is low', () => {
  it('asks first, and keeps the draft when the author does not publish', async () => {
    const editor = harness()
    editor.confirmSignedPublish.mockResolvedValueOnce('cancel')

    await editor.publishForm()

    expect(editor.confirmSignedPublish).toHaveBeenCalledWith(expect.objectContaining({
      form: editor.form.value,
      workspace: { id: 5 },
      surface: 'editor',
    }))
    expect(editor.updateMutation.mutateAsync).not.toHaveBeenCalled()
    expect(editor.form.value.visibility).toBe('draft')
    expect(editor.store.setPublishInFlight).not.toHaveBeenCalled()
  })

  it('publishes anyway when asked, and hands the fresh balance to the page it lands on', async () => {
    const editor = harness()
    const allowance = { limit: 5, used: 5, remaining: 0, state: 'exhausted' }
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({
      form: { ...data, visibility: 'public', definition_revision: 4, etag: '"form-98-v4"' },
      signed_allowance: allowance,
    }))

    await editor.publishForm()

    expect(editor.updateMutation.mutateAsync.mock.calls[0][0].data.visibility).toBe('public')
    expect(editor.applySignedAllowanceToCache).toHaveBeenCalledWith(editor.editorQueryClient, 5, allowance)
    expect(editor.noteSignedPublish).toHaveBeenCalledWith(98)
  })

  it('does not ask again for a publish the author already confirmed', async () => {
    const editor = harness()
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({ form: { ...data, visibility: 'public' } }))

    await editor.publishForm({ signedAllowanceConfirmed: true })

    expect(editor.confirmSignedPublish).not.toHaveBeenCalled()
    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledOnce()
  })
})

describe('a live form that starts collecting signatures', () => {
  const allowance = { limit: 25, used: 3, remaining: 22, state: 'ok' }

  it('points out the balance after the autosave that added the signature, without holding the save', async () => {
    const editor = harness()
    editor.form.value.visibility = 'public'
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({
      form: { ...data, definition_revision: 4, etag: '"form-98-v4"' },
      signed_allowance: allowance,
    }))

    await editor.save()

    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.confirmSignedPublish).not.toHaveBeenCalled()
    expect(editor.applySignedAllowanceToCache).toHaveBeenCalledWith(editor.editorQueryClient, 5, allowance)
    expect(editor.noteLiveSignatureForm).toHaveBeenCalledWith(98)
    expect(editor.store.isSaving).toBe(false)
  })

  it('says nothing for a draft or a save that carries no balance', async () => {
    const editor = harness()
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({
      form: data,
      signed_allowance: allowance,
    }))
    await editor.save()

    editor.form.value.visibility = 'public'
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => Promise.resolve({ form: data }))
    await editor.save()

    expect(editor.noteLiveSignatureForm).not.toHaveBeenCalled()
  })
})

describe('legacy guest-to-owner creation boundary', () => {
  it('keeps a soft-blocked publish create bound to the saved id on an immediate Publish retry', async () => {
    const editor = harness(true)
    const saved = {
      ...editor.form.value.data(),
      id: 98,
      slug: 'created',
      visibility: 'draft',
      definition_revision: 1,
      etag: '"form-98-v1"',
    }
    editor.createMutation.mutateAsync.mockResolvedValueOnce({
      form: saved,
      email_verification_warning: { type: 'email_verification_required', code: 'publish_forms' },
    })

    await editor.publishForm()

    expect(editor.form.value).toMatchObject(saved)

    editor.updateMutation.mutateAsync.mockResolvedValueOnce({ form: {
      ...saved,
      definition_revision: 2,
      etag: '"form-98-v2"',
    } })
    await editor.publishForm()

    expect(editor.createMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      requestFormId: 98,
    }))
  })

  it('promotes a soft-blocked publish create to edit before the next publish attempt', async () => {
    const editor = harness(true)
    const saved = {
      ...editor.form.value.data(),
      id: 98,
      slug: 'created',
      visibility: 'draft',
      definition_revision: 1,
      etag: '"form-98-v1"',
    }
    editor.createMutation.mutateAsync.mockResolvedValueOnce({
      form: saved,
      email_verification_warning: { type: 'email_verification_required', code: 'publish_forms' },
    })

    await editor.save('publish', { publish: true })

    expect(editor.form.value).toMatchObject(saved)
    expect(editor.router.replace).toHaveBeenCalledWith({
      name: 'forms-slug-edit',
      params: { slug: 'created' },
    })

    editor.updateMutation.mutateAsync.mockResolvedValueOnce({ form: {
      ...saved,
      definition_revision: 2,
      etag: '"form-98-v2"',
    } })
    await editor.save('publish', { publish: true })

    expect(editor.createMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      requestFormId: 98,
    }))
  })

  it('promotes a confirmed identity and revision without discarding edits made during creation', async () => {
    const editor = harness(true)
    const pending = deferred<unknown>()
    editor.createMutation.mutateAsync.mockReturnValue(pending.promise)
    const creating = editor.legacyCreate()
    const submitted = cloneDeep(editor.createMutation.mutateAsync.mock.calls[0][0].data)
    editor.form.value.title = 'Edited while creating'
    pending.resolve({ form: { ...submitted, id: 98, slug: 'created', definition_revision: 1, etag: '"form-98-v1"' } })
    await creating
    expect(editor.form.value).toMatchObject({
      id: 98, definition_revision: 1, etag: '"form-98-v1"', title: 'Edited while creating',
    })
    expect(editor.router.push).toHaveBeenCalledWith({ name: 'forms-slug-edit', params: { slug: 'created' } })
    expect(editor.scheduleAutosave).toHaveBeenCalledOnce()
    editor.legacyCreate()
    expect(editor.createMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.manualSave).toHaveBeenCalledOnce()
  })

  it('keeps the existing share-page handoff when no local edits need saving', async () => {
    const editor = harness(true)
    const saved = { ...editor.form.value.data(), id: 98, slug: 'created', definition_revision: 1, etag: '"form-98-v1"' }
    editor.createMutation.mutateAsync.mockResolvedValue({ form: saved })
    await editor.legacyCreate()
    expect(editor.form.value).toMatchObject(saved)
    expect(editor.router.push).toHaveBeenCalledWith({
      name: 'forms-slug-show-share', params: { slug: 'created', new_form: false },
    })
    expect(editor.scheduleAutosave).not.toHaveBeenCalled()
  })

  it('sends the complete create contract from an explicit save, as the silent one does (FORMY-PHP-4Z)', async () => {
    const editor = harness(true)
    editor.setFormDefaults.mockImplementation(data => ({ ...data, language: 'he', presentation_style: 'classic', theme: 'default' }))
    const saved = { ...editor.form.value.data(), language: 'he', presentation_style: 'classic', theme: 'default', id: 98, slug: 'created', definition_revision: 1, etag: '"form-98-v1"' }
    editor.createMutation.mutateAsync.mockResolvedValue({ form: saved })

    await editor.legacyCreate()

    expect(editor.setFormDefaults).toHaveBeenCalledOnce()
    expect(editor.createMutation.mutateAsync.mock.calls[0][0].data).toMatchObject({
      title: 'Contact', language: 'he', presentation_style: 'classic', theme: 'default',
    })
    expect(editor.form.value).toMatchObject({ id: 98, language: 'he', presentation_style: 'classic' })
  })

  it('sends a start number chosen before the first save, then forgets it', async () => {
    const editor = harness(true)
    editor.store.pendingAutoNumberNext = 1044
    const saved = { ...editor.form.value.data(), id: 98, slug: 'created', definition_revision: 1, etag: '"form-98-v1"' }
    editor.createMutation.mutateAsync.mockResolvedValue({ form: saved })
    await editor.legacyCreate()
    expect(editor.createMutation.mutateAsync.mock.calls[0][0].data).toMatchObject({ auto_increment_next: 1044 })
    expect(editor.store.setPendingAutoNumberNext).toHaveBeenCalledWith(null)
    expect(editor.form.value).not.toHaveProperty('auto_increment_next')
  })

  it('does not blindly repeat a creation whose acknowledgement lacks its revision', async () => {
    const editor = harness(true)
    editor.createMutation.mutateAsync.mockResolvedValue({ form: { id: 98, slug: 'created', properties: [] } })
    editor.presentSaveFailure.mockImplementation(error => {
      const failure = classifyFormSaveFailure(error)
      editor.validationErrorResponse.value = { failure }
      return failure
    })
    await editor.legacyCreate()
    expect(editor.form.value.id).toBeUndefined()
    expect(editor.validationErrorResponse.value.failure.kind).toBe('unconfirmed')
    editor.legacyCreate()
    expect(editor.showValidationErrors).toHaveBeenCalledOnce()
    expect(editor.createMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(editor.router.push).not.toHaveBeenCalled()
    expect(editor.store.markSaveSucceeded).not.toHaveBeenCalled()
  })
})

describe('publishing a Free draft over the question cap', () => {
  const overage = { type: 'plan_limit', code: 'fields_per_form', current: 34, limit: 30, target_plan: 'lite' }

  it('saves a form that was never written before saying it is saved', async () => {
    const editor = harness(true)
    editor.fieldCapOverage.value = overage
    const saved = {
      ...editor.form.value.data(),
      id: 98, slug: 'long-intake', visibility: 'draft', definition_revision: 1, etag: '"form-98-v1"',
    }
    editor.createMutation.mutateAsync.mockResolvedValueOnce({ form: saved })

    await editor.publishForm()

    expect(editor.createMutation.mutateAsync).toHaveBeenCalledOnce()
    expect(JSON.stringify(editor.createMutation.mutateAsync.mock.calls[0][0])).toContain('"visibility":"draft"')
    expect(editor.updateMutation.mutateAsync).not.toHaveBeenCalled()
    expect(editor.showFieldCapDialog.value).toBe(true)
  })

  it('does not open the dialog when that save fails', async () => {
    const editor = harness(true)
    editor.fieldCapOverage.value = overage
    editor.createMutation.mutateAsync.mockRejectedValueOnce(new Error('network'))

    await editor.publishForm().catch(() => {})

    expect(editor.showFieldCapDialog.value).toBe(false)
  })

  it('explains a saved draft straight away, without publishing it', async () => {
    const editor = harness()
    editor.fieldCapOverage.value = overage

    await editor.publishForm()

    expect(editor.updateMutation.mutateAsync).not.toHaveBeenCalled()
    expect(editor.form.value.visibility).toBe('draft')
    expect(editor.showFieldCapDialog.value).toBe(true)
  })
})

// FORMY-PHP-2T: an owner's iPhone lost its connection mid-edit. The save that
// followed never answered, so the pill said "saving" until the watchdog, and
// the form stayed busy, skipping every later autosave, until the connection
// came back minutes later.
describe('a save the network never answers', () => {
  function offlineHarness() {
    const editor = harness()
    editor.presentSaveFailure.mockImplementation((error) => {
      const failure = classifyFormSaveFailure(error, { isOnline: true })
      editor.store.markSaveFailed(failure.kind)
      return failure
    })
    // Like fetch on a dead connection: it ends only when its signal aborts.
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('<no response>'), {
        name: 'FetchError',
        cause: signal.reason,
      })))
    }))
    return editor
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('ends at its deadline, frees the form for the next save and is not reported as a bug', async () => {
    vi.useFakeTimers()
    const editor = offlineHarness()

    const saving = editor.save().catch(error => error)
    await vi.advanceTimersByTimeAsync(0)

    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      signal: expect.any(AbortSignal),
    }))
    expect(editor.store.isSaving).toBe(true)
    expect(editor.form.value.busy).toBe(true)

    await vi.advanceTimersByTimeAsync(SAVE_REQUEST_DEADLINE_MS)
    await saving

    expect(editor.form.value.busy).toBe(false)
    expect(editor.store.isSaving).toBe(false)
    expect(editor.store.saveError).toBe('network')
    expect(editor.captureException).not.toHaveBeenCalled()
    expect(editor.currentSaveDeadline()).toBeNull()

    // The lost save goes again, as it was, before the next one.
    editor.updateMutation.mutateAsync.mockImplementation(({ data }) => Promise.resolve({ form: data }))
    await editor.save()

    expect(editor.updateMutation.mutateAsync).toHaveBeenCalledTimes(3)
    expect(editor.store.saveError).toBeNull()
  })

  it('lets the watchdog end the request it found stuck, not just the pill', async () => {
    const editor = offlineHarness()

    const saving = editor.save().catch(error => error)
    await Promise.resolve()
    editor.currentSaveDeadline().expire()
    await saving

    expect(editor.form.value.busy).toBe(false)
    expect(editor.captureException).not.toHaveBeenCalled()
  })

  it('still reports a save that failed for any other reason', async () => {
    const editor = harness()
    editor.updateMutation.mutateAsync.mockRejectedValueOnce(new Error('boom'))

    await editor.save().catch(() => {})

    expect(editor.captureException).toHaveBeenCalledOnce()
  })

  it('does not end a save that answered in time', async () => {
    vi.useFakeTimers()
    const editor = harness()
    let signal: AbortSignal | undefined
    editor.updateMutation.mutateAsync.mockImplementationOnce((variables) => {
      signal = variables.signal
      return Promise.resolve({ form: variables.data })
    })

    await editor.save()
    await vi.advanceTimersByTimeAsync(SAVE_REQUEST_DEADLINE_MS * 2)

    expect(signal?.aborted).toBe(false)
  })
})

describe('a save whose answer was lost', () => {
  const calls = (editor: ReturnType<typeof harness>) => editor.updateMutation.mutateAsync.mock.calls.map(([variables]) => variables)
  const answer = (data: Record<string, unknown>, revision: number, status = 'updated') => Promise.resolve({
    status,
    form: { ...cloneDeep(data), definition_revision: revision, etag: `"form-98-v${revision}"` },
  })
  const failed = (statusCode?: number) => Object.assign(new Error('Request failed'), statusCode ? { statusCode } : {})

  // A save the server may have written, whose answer the deadline gave up on.
  async function loseSave(editor: ReturnType<typeof harness>) {
    editor.presentSaveFailure.mockImplementation((error) => {
      const failure = classifyFormSaveFailure(error, { isOnline: true })
      editor.store.markSaveFailed(failure.kind)
      return failure
    })
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('<no response>'), {
        name: 'FetchError',
        cause: signal.reason,
      })))
    }))
    const saving = editor.save().catch(error => error)
    await vi.waitFor(() => expect(editor.currentSaveDeadline()).not.toBeNull())
    editor.currentSaveDeadline().expire()
    await saving
    expect(editor.store.saveError).toBe('network')
    return calls(editor)[0].data
  }

  it('sends it again as it was before the next save, and carries on from where it landed', async () => {
    const editor = harness()
    editor.store.pendingAiCompletionIds = [7]
    const lost = await loseSave(editor)
    editor.form.value.title = 'Contact us'
    // It had landed: the server, now at revision 4, answers the resend as unchanged.
    editor.updateMutation.mutateAsync
      .mockImplementationOnce(({ data }) => answer(data, 4, 'no_op'))
      .mockImplementationOnce(({ data }) => answer(data, 5))

    await editor.save()

    const [, resend, next] = calls(editor)
    expect(resend.data).toBe(lost)
    expect(resend.data).toMatchObject({ title: 'Contact', definition_revision: 3 })
    expect(next.data).toMatchObject({ title: 'Contact us', definition_revision: 4, etag: '"form-98-v4"' })
    expect(editor.form.value).toMatchObject({ title: 'Contact us', definition_revision: 5 })
    expect(editor.store.forgetAiCompletions).toHaveBeenNthCalledWith(1, [7])
    expect(editor.store.saveError).toBeNull()
    expect(editor.captureException).not.toHaveBeenCalled()
  })

  it('keeps it through a resend that is lost too, and lets go once the server answers', async () => {
    const editor = harness()
    const lost = await loseSave(editor)

    editor.updateMutation.mutateAsync.mockRejectedValueOnce(new TypeError('Load failed'))
    await editor.save().catch(() => {})
    expect(calls(editor)).toHaveLength(2)
    expect(calls(editor)[1].data).toBe(lost)

    // Someone else changed the form in between: a real conflict, said once.
    editor.updateMutation.mutateAsync.mockRejectedValueOnce(failed(412))
    await editor.save().catch(() => {})
    expect(calls(editor)[2].data).toBe(lost)
    expect(editor.store.saveError).toBe('conflict')

    // (The editor stops at a conflict; this harness does not, to show it is not sent again.)
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => answer(data, 4))
    await editor.save()
    expect(calls(editor)).toHaveLength(4)
    expect(calls(editor)[3].data).not.toBe(lost)
  })

  it('keeps a save the server failed on, and not one it refused', async () => {
    for (const [statusCode, kept] of [[503, true], [500, true], [412, false], [403, false], [429, false]] as const) {
      const editor = harness()
      editor.updateMutation.mutateAsync.mockRejectedValueOnce(failed(statusCode))
      await editor.save().catch(() => {})
      editor.updateMutation.mutateAsync.mockImplementation(({ data }) => answer(data, 4))

      await editor.save()

      expect(calls(editor), `after a ${statusCode}`).toHaveLength(kept ? 3 : 2)
    }
  })

  it('is not sent into a form opened afresh', async () => {
    const editor = harness()
    await loseSave(editor)
    editor.store.historySessionId = 2
    editor.updateMutation.mutateAsync.mockImplementationOnce(({ data }) => answer(data, 4))

    await editor.save()

    expect(calls(editor)).toHaveLength(2)
  })

  it('tells an answer that never came from a refusal', () => {
    expect(saveMayHaveLanded(new TypeError('Load failed'))).toBe(true)
    expect(saveMayHaveLanded(failed(), { deadlineExpired: true })).toBe(true)
    expect(saveMayHaveLanded({ response: { status: 504 } })).toBe(true)
    expect(saveMayHaveLanded(failed(500))).toBe(true)
    for (const status of [401, 403, 412, 422, 429]) expect(saveMayHaveLanded(failed(status))).toBe(false)

    // A resend turned away unread leaves the first save as unknown as it was.
    for (const status of [401, 429, 502]) expect(resendLeftSaveUnanswered(failed(status))).toBe(true)
    for (const status of [403, 404, 412, 422]) expect(resendLeftSaveUnanswered(failed(status))).toBe(false)
  })
})

describe('retrying a save once the connection is back', () => {
  it('retries a save the connection lost', () => {
    for (const failure of ['offline', 'network', 'timeout']) {
      const editor = harness()
      editor.store.saveError = failure

      editor.retrySaveAfterReconnect()

      expect(editor.scheduleAutosave).toHaveBeenCalledOnce()
      expect(editor.logEditorEvent).toHaveBeenCalledWith('autosave:retryAfterReconnect', { failure })
    }
  })

  it('leaves alone a save that did not fail, failed for another reason, or is still running', () => {
    for (const saveError of [null, 'conflict', 'permission', 'plan_limit']) {
      const editor = harness()
      editor.store.saveError = saveError

      editor.retrySaveAfterReconnect()

      expect(editor.scheduleAutosave).not.toHaveBeenCalled()
    }

    const running = harness()
    running.store.saveError = 'network'
    running.store.isSaving = true
    running.retrySaveAfterReconnect()
    expect(running.scheduleAutosave).not.toHaveBeenCalled()
  })

  it('waits for the author to come back to the tab', () => {
    const editor = harness()
    editor.store.saveError = 'network'
    editor.document.visibilityState = 'hidden'

    editor.retrySaveAfterReconnect()

    expect(editor.scheduleAutosave).not.toHaveBeenCalled()
  })

  it('never resends a create whose answer was lost', () => {
    const editor = harness(true)
    editor.store.saveError = 'network'

    editor.retrySaveAfterReconnect()

    expect(editor.scheduleAutosave).not.toHaveBeenCalled()
  })
})
