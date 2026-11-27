import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, ref } from 'vue'
import { usePartialSubmission } from '../../composables/forms/usePartialSubmission'
import { usePendingSubmission } from '../../lib/forms/composables/usePendingSubmission'

const mocks = vi.hoisted(() => ({ answer: vi.fn() }))
vi.mock('~/api/forms', () => ({ formsApi: { submissions: { answer: mocks.answer } } }))

const HASH = '471c4238-2bac-4f5b-bcd1-46345f580378'
const wrappers: VueWrapper[] = []
const saved = (revision: number) => ({
  type: 'success', processing_status: 'saved', submission_target: 'explicit',
  submission_status: 'partial', form_revision: 1, submission_revision: revision,
  submission_hash: HASH, submission_id: HASH, etag: `"response-${HASH}-v${revision}"`,
})

function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (error: unknown) => void
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function setup() {
  const config = ref({
    id: 42, definition_revision: 1, slug: 'partial',
    auto_save: true, enable_partial_submissions: true,
    form_pending_submission_key: 'partial-boundary', properties: [],
  })
  const answers = ref({ name: 'First' })
  let pending!: ReturnType<typeof usePendingSubmission>
  let sync!: ReturnType<typeof usePartialSubmission>
  const wrapper = mount(defineComponent({
    setup() {
      const data = computed(() => answers.value)
      pending = usePendingSubmission(config, data)
      sync = usePartialSubmission(config, data, pending)
      pending.beginVersion()
      pending.finishRestore()
      return () => h('div')
    },
  }))
  wrappers.push(wrapper)
  return { config, answers, pending, sync, wrapper }
}

describe('versioned partial submission flights', () => {
  beforeEach(() => {
    mocks.answer.mockReset()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/forms/partial-boundary')
  })
  afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount())
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('coalesces edits and uses the preceding acknowledgement instead of racing its base', async () => {
    const first = deferred()
    const second = deferred()
    mocks.answer.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { sync, answers, pending } = setup()
    sync.startSync()
    const original = sync.syncImmediately()
    await flushPromises()
    answers.value = { name: 'Latest edit' }
    await nextTick()
    expect(sync.syncImmediately()).toBe(original)
    expect(mocks.answer).toHaveBeenCalledTimes(1)
    expect(mocks.answer.mock.calls[0][1]).toMatchObject({
      name: 'First', expected_form_revision: 1, expected_submission_revision: null,
    })
    first.resolve(saved(1))
    await flushPromises()
    expect(mocks.answer).toHaveBeenCalledTimes(2)
    expect(mocks.answer.mock.calls[1]).toEqual([
      'partial', expect.objectContaining({
        name: 'Latest edit', submission_id: HASH, expected_submission_revision: 1,
      }), { retry: 0, headers: { 'If-Match': `"response-${HASH}-v1"` } },
    ])
    second.resolve(saved(2))
    await original
    expect(pending.getSubmissionVersion().revision).toBe(2)
    await sync.stopSync()
  })

  it('drains the current flight before final submission without sending a queued partial afterwards', async () => {
    const response = deferred()
    mocks.answer.mockReturnValue(response.promise)
    const { sync, answers, pending } = setup()
    sync.startSync()
    const request = sync.syncImmediately()
    await flushPromises()
    answers.value = { name: 'Final input' }
    sync.syncImmediately()
    const drained = sync.stopSync()
    response.resolve(saved(4))
    await Promise.all([request, drained])
    expect(mocks.answer).toHaveBeenCalledTimes(1)
    expect(pending.getSubmissionVersion().revision).toBe(4)
    expect(answers.value.name).toBe('Final input')
  })

  it.each([
    { response: null, error: { status: 412 }, issue: 'conflict' },
    { response: { type: 'success' }, error: null, issue: 'unconfirmed' },
  ])('stops after $issue and retains the draft and its original base', async ({ response, error, issue }) => {
    const { sync, answers, pending } = setup()
    answers.value = { name: 'Keep this local work' }
    await nextTick()
    if (error) mocks.answer.mockRejectedValue(error)
    else mocks.answer.mockResolvedValue(response)
    sync.startSync()
    await expect(sync.syncImmediately()).rejects.toBeDefined()
    expect(pending.versionIssue.value).toBe(issue)
    expect(pending.get().submission_version.submissionHash).toBeNull()
    expect(answers.value.name).toBe('Keep this local work')
    await expect(sync.syncImmediately()).rejects.toBeDefined()
    expect(mocks.answer).toHaveBeenCalledTimes(1)
  })

  it('does not attach a late acknowledgement after an A-B-A context change and explicit fresh review', async () => {
    const response = deferred()
    mocks.answer.mockReturnValue(response.promise)
    const { sync, config, pending } = setup()
    sync.startSync()
    const request = sync.syncImmediately()
    const outcome = request.catch(error => error)
    await flushPromises()
    config.value = { ...config.value, id: 84 }
    pending.beginVersion()
    pending.finishRestore()
    config.value = { ...config.value, id: 42 }
    pending.beginVersion()
    pending.finishRestore()
    pending.reviewAsNewResponse()
    response.resolve(saved(9))
    expect(await outcome).toMatchObject({ code: 'submission_version_conflict' })
    expect(pending.getSubmissionVersion().submissionHash).toBeNull()
    expect(pending.versionIssue.value).toBeNull()
  })

  it('does not write an old component result into a replacement component using the same key', async () => {
    const response = deferred()
    mocks.answer.mockReturnValue(response.promise)
    const first = setup()
    first.sync.startSync()
    const outcome = first.sync.syncImmediately().catch(error => error)
    await flushPromises()
    first.wrapper.unmount()
    wrappers.splice(wrappers.indexOf(first.wrapper), 1)
    const replacement = setup()
    replacement.pending.reviewAsNewResponse()
    response.resolve(saved(8))
    expect(await outcome).toMatchObject({ code: 'submission_version_conflict' })
    expect(replacement.pending.getSubmissionVersion().submissionHash).toBeNull()
    expect(replacement.pending.get().submission_version.revision).toBeNull()
  })

  it('never starts a final unacknowledgeable unload write', async () => {
    const { sync } = setup()
    sync.startSync()
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))
    await nextTick()
    expect(mocks.answer).not.toHaveBeenCalled()
    await sync.stopSync()
  })
})
