// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'

/**
 * The chat composable's job is to keep one turn's bookkeeping from touching
 * another's. `cancel()` can only settle a turn that has reached the polling
 * stage — until the POST returns there is nothing to reject — so a stopped
 * turn's handlers routinely run after the author has already sent the next
 * message. Everything asserted here is about that window.
 */

const chatMock = vi.fn()
const getMock = vi.fn()

const usage = vi.fn()
const applyQuota = vi.fn()
const refreshQuota = vi.fn()

vi.mock('~/api/forms', () => ({
  formsApi: {
    ai: {
      chat: (...args: unknown[]) => chatMock(...args),
      get: (...args: unknown[]) => getMock(...args),
      usage: (...args: unknown[]) => usage(...args),
    },
  },
}))

vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({ apply: applyQuota, refresh: refreshQuota }),
}))

import {
  AI_CHAT_MAX_ATTEMPTS,
  AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS,
  AI_CHAT_POLL_INTERVAL_MS,
  useAiFormChat,
} from '~/composables/forms/useAiFormChat'

/**
 * The composable registers `onBeforeUnmount`, so it is exercised inside a host
 * component rather than called bare — same harness as `use-ai-generation-job`.
 * Calling it outside a component would still work but would warn on every test,
 * which is how a real lifecycle mistake goes unnoticed.
 */
function mountChat() {
  return mount(defineComponent({
    setup: () => useAiFormChat(),
    render: () => h('div'),
  }))
}

/** A promise plus the handles to settle it from the test. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (reason?: unknown) => void = () => {}
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const TURN = {
  prompt: 'הוסיפו שדה טלפון',
  formStructure: { title: 'טופס', properties: [] },
  formId: 12,
}

const EXECUTION = {
  contract_version: 1,
  status: 'changed',
  counts: { applied: 1, no_change: 0, rejected: 0 },
  persistence: 'not_observed',
}

beforeEach(() => {
  chatMock.mockReset()
  getMock.mockReset()
  usage.mockReset()
  applyQuota.mockReset()
  refreshQuota.mockReset()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useAiFormChat', () => {
  it('reports the turn as running until its result lands', async () => {
    const post = deferred<{ ai_form_completion_id: number }>()
    chatMock.mockReturnValueOnce(post.promise)
    getMock.mockResolvedValue({
      ai_form_completion: { status: 'completed', result: '{"summary":"בוצע","properties":[],"changes":[]}' },
    })

    const chat = mountChat().vm
    const running = chat.send(TURN)

    expect(chat.isRunning).toBe(true)

    post.resolve({ ai_form_completion_id: 7 })
    await vi.advanceTimersByTimeAsync(2500)

    await expect(running).resolves.toMatchObject({
      summary: 'בוצע',
      properties: [],
      changes: [],
      completionId: 7,
    })
    expect(chatMock).toHaveBeenCalledWith(expect.objectContaining({ form_id: 12 }))
    expect(chat.isRunning).toBe(false)
  })

  it('keeps a stopped turn from reporting idle over the turn that replaced it', async () => {
    // The stale chain used to write `status = 'idle'` and clear the *new*
    // turn's poll timer, which killed the polling loop: the replacement turn
    // never settled at all, after the author had already been charged for it.
    const first = deferred<{ ai_form_completion_id: number }>()
    const second = deferred<{ ai_form_completion_id: number }>()
    chatMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    getMock.mockResolvedValue({
      ai_form_completion: { status: 'completed', result: '{"summary":"בוצע","properties":[],"changes":[]}' },
    })

    const chat = mountChat().vm
    const stale = chat.send(TURN)
    stale.catch(() => {})

    chat.cancel()
    expect(chat.isRunning).toBe(false)

    const current = chat.send({ ...TURN, prompt: 'מחקו את שדה האימייל' })
    current.catch(() => {})

    // The stopped turn's request finally comes back, long after it mattered.
    first.resolve({ ai_form_completion_id: 1 })
    await Promise.resolve()
    await Promise.resolve()

    expect(chat.isRunning).toBe(true)

    second.resolve({ ai_form_completion_id: 2 })
    await vi.advanceTimersByTimeAsync(2500)

    await expect(current).resolves.toMatchObject({ summary: 'בוצע' })
    expect(chat.isRunning).toBe(false)
  })

  it('records the charge when the turn is accepted, not when it finishes', async () => {
    // The allowance is spent the moment the server takes the turn. Recording it
    // only on success would leave the counter a message too high for anyone who
    // stops a turn mid-flight — the charge stands either way, and a counter
    // that overstates what is left is the one that ends in a refused request.
    const post = deferred<{ ai_form_completion_id: number, ai_usage: unknown }>()
    chatMock.mockReturnValueOnce(post.promise)

    const chat = mountChat().vm
    const turn = chat.send(TURN)
    turn.catch(() => {})

    post.resolve({ ai_form_completion_id: 9, ai_usage: { used: 30, limit: 30, remaining: 0 } })
    await Promise.resolve()
    await Promise.resolve()

    expect(applyQuota).toHaveBeenCalledWith({ used: 30, limit: 30, remaining: 0 })

    chat.cancel()
  })

  it('refuses a second turn while one is genuinely in flight', async () => {
    chatMock.mockReturnValueOnce(deferred<unknown>().promise)

    const chat = mountChat().vm
    chat.send(TURN).catch(() => {})

    await expect(chat.send(TURN)).rejects.toThrow('chat_busy')
  })

  it('refuses an empty message without spending a request', async () => {
    const chat = mountChat().vm

    await expect(chat.send({ ...TURN, prompt: '   ' })).rejects.toThrow('chat_prompt_required')
    expect(chatMock).not.toHaveBeenCalled()
  })

  it('surfaces a failed completion rather than polling forever', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 3 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'failed' } })

    const chat = mountChat().vm
    // The handler is attached before the timers run: advancing them first would
    // settle the rejection a tick before anything observes it, which Node
    // reports as an unhandled rejection even though the test then asserts on it.
    const outcome = chat.send(TURN).then(() => 'resolved', (error) => error.message)

    await vi.advanceTimersByTimeAsync(2500)

    await expect(outcome).resolves.toBe('chat_failed')
    expect(chat.isRunning).toBe(false)
  })

  it('carries the server\'s sentence and the kept files with a failed turn', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 4 })
    getMock.mockResolvedValue({
      ai_form_completion: {
        status: 'failed',
        error: 'AI creation is not available right now.',
        error_code: 'ai_unavailable',
        context: { attachments_returned: true },
      },
    })

    const chat = mountChat().vm
    const outcome = chat.send(TURN).then(() => null, error => error)
    await vi.advanceTimersByTimeAsync(2500)

    const error = await outcome
    expect(error.message).toBe('chat_failed')
    expect(error.data).toEqual({
      message: 'AI creation is not available right now.',
      code: 'ai_unavailable',
      attachmentsKept: true,
    })
  })

  // The allowance is charged when the server accepts the turn, and refunded
  // server-side when that turn then fails. Without this re-read the counter
  // keeps the charge the refund gave back, and tells the user they have fewer
  // messages left than they actually do.
  it('re-reads the allowance after a failed turn, because the server refunds it', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 31 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'failed' } })

    const chat = mountChat().vm
    const outcome = chat.send(TURN).then(() => 'resolved', (error) => error.message)
    await vi.advanceTimersByTimeAsync(2500)
    await expect(outcome).resolves.toBe('chat_failed')

    expect(refreshQuota).toHaveBeenCalledTimes(1)
  })

  // A cancelled turn is not refunded — the charge stands — so re-reading would
  // spend a request to confirm a number that did not move. Worse, a late read
  // from the abandoned turn could overwrite the charge a newer turn just made.
  // `cancel()` bumps the turn counter, and the turn gate in the error handler
  // is what keeps the re-read out; this pins that, so a future refactor that
  // moves the refresh outside the gate fails here.
  it('does not re-read the allowance when the user cancels, because a cancelled turn keeps its charge', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 32 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'pending' } })

    const chat = mountChat().vm
    const outcome = chat.send(TURN).then(() => 'resolved', (error) => error.message)
    await vi.advanceTimersByTimeAsync(2500)
    chat.cancel()

    await expect(outcome).resolves.toBe('chat_cancelled')
    expect(refreshQuota).not.toHaveBeenCalled()
  })

  it('rides out an isolated polling failure instead of discarding a paid turn', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 4 })
    getMock
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue({
        ai_form_completion: { status: 'completed', result: '{"summary":"בוצע","properties":null,"changes":[]}' },
      })

    const chat = mountChat().vm
    const turn = chat.send(TURN)

    await vi.advanceTimersByTimeAsync(5000)

    await expect(turn).resolves.toMatchObject({ summary: 'בוצע', properties: null })
  })

  it.each([
    { label: 'a missing status record', error: Object.assign(new Error('Not Found'), { statusCode: 404 }) },
    { label: 'a server error', error: Object.assign(new Error('Server Error'), { response: { status: 500 } }) },
  ])('reports an uncertain result after $label, not an authoritative job failure', async ({ error }) => {
    const charge = { used: 30, limit: 30, remaining: 0 }
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 4, ai_usage: charge })
    getMock.mockRejectedValue(error)
    const wrapper = mountChat()
    const outcome = wrapper.vm.send(TURN).then(() => 'resolved', turnError => turnError)

    await vi.advanceTimersByTimeAsync(AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS * AI_CHAT_POLL_INTERVAL_MS)

    await expect(outcome).resolves.toMatchObject({ message: 'chat_poll_error', cause: error })
    expect(wrapper.vm.isRunning).toBe(false)
    expect(applyQuota).toHaveBeenCalledExactlyOnceWith(charge)
    expect(refreshQuota).toHaveBeenCalledOnce()
    const elapsed = wrapper.vm.elapsedSeconds
    await vi.advanceTimersByTimeAsync(10000)
    expect(wrapper.vm.elapsedSeconds).toBe(elapsed)
    expect(getMock).toHaveBeenCalledTimes(AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS)
    expect(chatMock).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  // A turn is charged when it is accepted and finishes on the server whether
  // or not this tab can reach it. A phone switched to another app for twenty
  // seconds used to end the turn after three unanswered reads.
  it.each([
    { label: '503 responses', error: () => Object.assign(new Error('Service Unavailable'), { response: { status: 503 } }) },
    { label: 'transport failures', error: () => new TypeError('Failed to fetch') },
    { label: 'read timeouts', error: () => Object.assign(new Error('Request timed out'), { name: 'TimeoutError' }) },
    { label: 'ofetch network errors', error: () => Object.assign(new Error('[GET] "/forms/ai/4": <no response> Load failed'), { name: 'FetchError' }) },
  ])('keeps reading through $label and lands the turn when the connection returns', async ({ error }) => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 4 })
    const outage = AI_CHAT_MAX_CONSECUTIVE_POLL_ERRORS * 5
    for (let i = 0; i < outage; i += 1) getMock.mockRejectedValueOnce(error())
    getMock.mockResolvedValue({
      ai_form_completion: { status: 'completed', result: '{"summary":"בוצע","properties":null,"changes":[]}' },
    })
    const wrapper = mountChat()
    const turn = wrapper.vm.send(TURN)

    await vi.advanceTimersByTimeAsync(AI_CHAT_POLL_INTERVAL_MS * (outage + 1))

    await expect(turn).resolves.toMatchObject({ summary: 'בוצע', properties: null })
    expect(getMock).toHaveBeenCalledTimes(outage + 1)
    expect(refreshQuota).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('ends an unreachable turn at its polling budget, not after three unanswered reads', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 4 })
    getMock.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    const wrapper = mountChat()
    const outcome = wrapper.vm.send(TURN).then(() => 'resolved', error => error.message)

    await vi.advanceTimersByTimeAsync(AI_CHAT_MAX_ATTEMPTS * AI_CHAT_POLL_INTERVAL_MS)

    await expect(outcome).resolves.toBe('chat_timeout')
    expect(getMock).toHaveBeenCalledTimes(AI_CHAT_MAX_ATTEMPTS)
    expect(chatMock).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('ends a still-pending turn at its polling budget without asserting failure or resending', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 4 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'pending' } })
    const wrapper = mountChat()
    const outcome = wrapper.vm.send(TURN).then(() => 'resolved', error => error.message)

    await vi.advanceTimersByTimeAsync(AI_CHAT_MAX_ATTEMPTS * AI_CHAT_POLL_INTERVAL_MS)

    await expect(outcome).resolves.toBe('chat_timeout')
    expect(wrapper.vm.isRunning).toBe(false)
    expect(refreshQuota).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(10000)
    expect(getMock).toHaveBeenCalledTimes(AI_CHAT_MAX_ATTEMPTS)
    expect(chatMock).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('accepts a result the API returned already parsed', async () => {
    chatMock.mockResolvedValueOnce({ ai_form_completion_id: 5 })
    getMock.mockResolvedValue({
      ai_form_completion: {
        status: 'completed',
        result: { summary: 'בוצע', properties: [{ id: 'a' }], changes: [{ type: 'added' }] },
      },
    })

    const chat = mountChat().vm
    const turn = chat.send(TURN)

    await vi.advanceTimersByTimeAsync(2500)

    await expect(turn).resolves.toMatchObject({
      summary: 'בוצע',
      properties: [{ id: 'a' }],
      changes: [{ type: 'added' }],
      execution: null,
    })
  })

  it.each([true, false])('preserves the execution ledger and form title (JSON string: %s)', async (asString) => {
    const result = {
      summary: 'הוכנו חלק מהשינויים.',
      answer: 'אפשר ליצור קישור עם שדות ממולאים מראש.',
      properties: null,
      form_title: 'דיווח חופשה',
      changes: [{ type: 'renamed', name: 'דיווח חופשה' }],
      outcomes: [
        { operation_index: 0, action: 'rename_form', ref: null, status: 'applied', reason: null, id: null, name: 'דיווח חופשה', changed_keys: ['title'] },
        { operation_index: 1, action: 'add_field', ref: null, status: 'rejected', reason: 'capability_unavailable', id: null, name: 'תאריכי חופשה', changed_keys: [] },
      ],
      execution: { contract_version: 1, status: 'partial', counts: { applied: 1, no_change: 0, rejected: 1 }, reason_codes: ['capability_unavailable'], persistence: 'not_observed', validation: 'passed' },
      limitations: ['קבוצה חוזרת אינה זמינה במסלול.'],
    }
    chatMock.mockResolvedValue({ ai_form_completion_id: 17 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'completed', result: asString ? JSON.stringify(result) : result } })
    const wrapper = mountChat()
    const running = wrapper.vm.send(TURN)

    await vi.advanceTimersByTimeAsync(2500)

    await expect(running).resolves.toMatchObject(result)
    wrapper.unmount()
  })

  it('hands the modal the receipt of a copied form, and nothing else from it', async () => {
    const result = {
      summary: 'העתקתי את הטופס מהקובץ.',
      properties: [{ id: 'a' }],
      changes: [{ type: 'added' }],
      document_import: { imported: 42, fields: 44, limit: 30, over_limit: true, pages_read: 6, pages_total: 6, blocks: ['x'] },
    }
    chatMock.mockResolvedValue({ ai_form_completion_id: 18 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'completed', result: JSON.stringify(result) } })
    const wrapper = mountChat()
    const running = wrapper.vm.send(TURN)

    await vi.advanceTimersByTimeAsync(2500)

    const turn = await running
    expect(turn.documentImport).toEqual({
      imported: 42, fields: 44, limit: 30, over_limit: true, pages_read: 6, pages_total: 6,
    })
    wrapper.unmount()
  })

  it('reads an ordinary turn as no import at all', async () => {
    chatMock.mockResolvedValue({ ai_form_completion_id: 19 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'completed', result: { summary: 'בוצע', properties: [], changes: [] } } })
    const wrapper = mountChat()
    const running = wrapper.vm.send(TURN)

    await vi.advanceTimersByTimeAsync(2500)

    expect((await running).documentImport).toBeNull()
    wrapper.unmount()
  })

  it.each([null, {}, [], 42, '{"summary":'].map(result => ({ result })))('rejects an invalid completed payload: $result', async ({ result }) => {
    chatMock.mockResolvedValue({ ai_form_completion_id: 17 })
    getMock.mockResolvedValue({ ai_form_completion: { status: 'completed', result } })
    const wrapper = mountChat()
    const outcome = wrapper.vm.send(TURN).then(() => 'resolved', error => error.message)

    await vi.advanceTimersByTimeAsync(2500)

    await expect(outcome).resolves.toBe('chat_invalid_result')
    expect(wrapper.vm.isRunning).toBe(false)
    expect(getMock).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  describe.each([false, true])('execution contract validation (JSON string: %s)', (asString) => {
    it.each([
      { label: 'version 2', execution: { ...EXECUTION, contract_version: 2 } },
      { label: 'missing version', execution: { status: 'changed', counts: EXECUTION.counts } },
      { label: 'string version', execution: { ...EXECUTION, contract_version: '1' } },
      { label: 'missing counts', execution: { contract_version: 1, status: 'changed' } },
      { label: 'null counts', execution: { ...EXECUTION, counts: null } },
      { label: 'array counts', execution: { ...EXECUTION, counts: [] } },
      { label: 'missing applied count', execution: { ...EXECUTION, counts: { no_change: 0, rejected: 0 } } },
      { label: 'missing no-change count', execution: { ...EXECUTION, counts: { applied: 1, rejected: 0 } } },
      { label: 'missing rejected count', execution: { ...EXECUTION, counts: { applied: 1, no_change: 0 } } },
      { label: 'string applied count', execution: { ...EXECUTION, counts: { ...EXECUTION.counts, applied: '1' } } },
      { label: 'negative no-change count', execution: { ...EXECUTION, counts: { ...EXECUTION.counts, no_change: -1 } } },
      { label: 'fractional rejected count', execution: { ...EXECUTION, counts: { ...EXECUTION.counts, rejected: 0.5 } } },
      { label: 'unsafe integer count', execution: { ...EXECUTION, counts: { ...EXECUTION.counts, applied: Number.MAX_SAFE_INTEGER + 1 } } },
      { label: 'unknown status', execution: { ...EXECUTION, status: 'completed' } },
      { label: 'missing status', execution: { contract_version: 1, counts: EXECUTION.counts } },
      { label: 'invalid validation', execution: { ...EXECUTION, validation: 'unchecked' } },
      { label: 'null validation', execution: { ...EXECUTION, validation: null } },
      { label: 'null execution', execution: null },
      { label: 'false execution', execution: false },
      { label: 'array execution', execution: [] },
    ])('rejects $label at the actual poll/parse boundary', async ({ execution }) => {
      const result = {
        summary: 'הוכן שינוי.', properties: [{ id: 'a', type: 'text', name: 'שדה חדש' }],
        changes: [{ type: 'added', id: 'a' }], execution,
      }
      chatMock.mockResolvedValue({ ai_form_completion_id: 17 })
      getMock.mockResolvedValue({ ai_form_completion: { status: 'completed', result: asString ? JSON.stringify(result) : result } })
      const wrapper = mountChat()
      const outcome = wrapper.vm.send(TURN).then(() => 'resolved', error => error.message)

      await vi.advanceTimersByTimeAsync(2500)

      await expect(outcome).resolves.toBe('chat_invalid_result')
      expect(getMock).toHaveBeenCalledTimes(1)
      expect(wrapper.vm.isRunning).toBe(false)
      wrapper.unmount()
    })

    it('keeps an omitted execution legacy-compatible', async () => {
      const result = { summary: 'תשובה ללא שינוי.', properties: null, changes: [] }
      chatMock.mockResolvedValue({ ai_form_completion_id: 17 })
      getMock.mockResolvedValue({ ai_form_completion: { status: 'completed', result: asString ? JSON.stringify(result) : result } })
      const wrapper = mountChat()
      const outcome = wrapper.vm.send(TURN)

      await vi.advanceTimersByTimeAsync(2500)

      await expect(outcome).resolves.toMatchObject({ ...result, execution: null })
      wrapper.unmount()
    })
  })

  it('sends the workspace for an unsaved draft but keeps saved forms scoped by form id', async () => {
    chatMock.mockResolvedValue({ ai_form_completion_id: 17 })
    const wrapper = mountChat()

    wrapper.vm.send({ ...TURN, formId: null, workspaceId: 9 }).catch(() => {})
    await Promise.resolve()
    expect(chatMock).toHaveBeenLastCalledWith(expect.objectContaining({ workspace_id: 9 }))
    expect(chatMock.mock.calls[0][0]).not.toHaveProperty('form_id')

    wrapper.vm.cancel()
    wrapper.vm.send({ ...TURN, workspaceId: 9 }).catch(() => {})
    await Promise.resolve()
    expect(chatMock).toHaveBeenLastCalledWith(expect.objectContaining({ form_id: 12 }))
    expect(chatMock.mock.calls[1][0]).not.toHaveProperty('workspace_id')
    wrapper.unmount()
  })
})

/**
 * The editor's upload path has the same shape as the composer's: the read is
 * charged, and the turn built from it rides on that charge rather than taking
 * its own.
 */
describe('useAiFormChat document import', () => {
  it('names the document read the turn is acting on', async () => {
    chatMock.mockResolvedValue({ ai_form_completion_id: 'chat-1' })
    const wrapper = mountChat()

    wrapper.vm.send({
      prompt: 'Build this from the scan',
      formStructure: { title: 'Form', properties: [] },
      sourceCompletionId: 91,
    })
    await Promise.resolve()

    expect(chatMock).toHaveBeenCalledWith(expect.objectContaining({ source_completion_id: 91 }))
    wrapper.unmount()
  })

  it('omits the key entirely for an ordinary turn', async () => {
    chatMock.mockResolvedValue({ ai_form_completion_id: 'chat-1' })
    const wrapper = mountChat()

    wrapper.vm.send({
      prompt: 'Add a phone field',
      formStructure: { title: 'Form', properties: [] },
    })
    await Promise.resolve()

    expect(chatMock.mock.calls[0][0]).not.toHaveProperty('source_completion_id')
    wrapper.unmount()
  })
})
