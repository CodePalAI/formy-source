import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useMcpApproval } from '~/composables/mcp/useMcpApproval'
import { APPROVAL_DECISION, APPROVAL_HANDOFF, APPROVAL_ID, approvalFixture, operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import { ISSUER, RESOURCE, jwt } from '../utils/mcp-fixtures'
import { TRASH_OPERATION, trashApprovalFixture } from '../utils/mcp-trash-fixtures'
import { EXPORT_OPERATION, exportApprovalFixture } from '../utils/mcp-export-fixtures'
import { UNPUBLISH_OPERATION, unpublishApprovalFixture } from '../utils/mcp-unpublish-fixtures'
import { PUBLISH_OPERATION, publishApprovalFixture } from '../utils/mcp-publish-fixtures'
import { CANCELLATION_OPERATION, cancellationApprovalFixture, cancellationReceiptFixture } from '../utils/mcp-cancellation-fixtures'

const LIFECYCLE_CASES = [
  { name: 'trash', fixture: trashApprovalFixture, operation: TRASH_OPERATION },
  { name: 'draft-unpublish', fixture: unpublishApprovalFixture, operation: UNPUBLISH_OPERATION },
  { name: 'publish', fixture: publishApprovalFixture, operation: PUBLISH_OPERATION },
]

const { state, config } = vi.hoisted(() => ({
  state: { actor: null, auth: { isImpersonating: false } },
  config: { public: { mcp: { enabled: true, approvalsEnabled: true, issuer: '', resource: '' }, apiBase: '', appUrl: '' } },
}))
vi.mock('~/composables/useCurrentActor', () => ({ useCurrentActor: () => state.actor }))
mockNuxtImport('useRuntimeConfig', () => () => config)

const fetch = vi.fn()
const mounted = []
let queryClient: QueryClient
function harness(id = APPROVAL_ID) {
  const routeId = ref(id)
  let flow: ReturnType<typeof useMcpApproval>
  const wrapper = mount(defineComponent({
    setup() {
      flow = useMcpApproval(routeId)
      return () => h('div')
    },
  }), { global: { plugins: [[VueQueryPlugin, { queryClient, enableDevtoolsV6Plugin: false }]] } })
  mounted.push(wrapper)
  return { get flow() { return flow! }, wrapper, routeId }
}
beforeEach(() => {
  vi.clearAllMocks()
  fetch.mockReset()
  state.actor = {
    token: ref(jwt()), user: ref({ id: 7, name: 'Owner' }), isAuthenticated: ref(true),
    isLocalActorMode: ref(false), providerName: 'auth',
  }
  state.auth.isImpersonating = false
  config.public.mcp = { enabled: true, approvalsEnabled: true, issuer: ISSUER, resource: RESOURCE }
  config.public.appUrl = window.location.origin
  config.public.apiBase = `${window.location.origin}/api`
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('useAuthStore', () => state.auth)
  vi.stubGlobal('$fetch', fetch)
  Object.defineProperty(window, '__formyMcpHandoff', { configurable: true, value: { take: vi.fn(() => APPROVAL_HANDOFF) } })
})

describe('Exact operation decisions and fresh verification', () => {
  async function bound(mfa = false) {
    const response = approvalFixture()
    response.verification.two_factor_required = mfa
    fetch.mockResolvedValueOnce(response)
    const current = harness()
    await current.flow.bind()
    expect(current.flow.error.value).toBeNull()
    return current
  }

  it('binds a frozen export under the existing current-MFA flow without caching literals, proof or verification', async () => {
    const response = exportApprovalFixture()
    response.verification.two_factor_required = true
    response.preview.selection.filters[0].value = { kind: 'text', value: 'SENTINEL_PRIVATE_FILTER' }
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value).toBeNull()
    expect(flow.approval.value?.preview.selection.filters[0].value.value).toBe('SENTINEL_PRIVATE_FILTER')
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.error.value?.code).toBe('verification_input_required')
    expect(fetch).toHaveBeenCalledTimes(1)
    let sent
    fetch.mockImplementationOnce((_path, request) => {
      sent = structuredClone(request.body)
      return Promise.resolve({ ...operationReceiptFixture('queued'), ...EXPORT_OPERATION, total: 1 })
    })
    await flow.decide('approve', { password: 'current-password', two_factor_code: '001234' })
    expect(sent).toEqual({
      decision: 'approve', decision_token: APPROVAL_DECISION, password: 'current-password', two_factor_code: '001234',
    })
    expect(flow.receipt.value).toMatchObject({ ...EXPORT_OPERATION, state: 'queued', total: 1, completed: 0 })
    expect(flow.receipt.value).not.toHaveProperty('result')
    expect(fetch.mock.calls[1][1].body).toEqual({ decision: 'approve' })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(fetch.mock.calls[1][1].headers.Authorization)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
  })

  it.each([60, 3600])('expires export review at the earlier decision or %s-second snapshot bound', async retention => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    const response = exportApprovalFixture(retention)
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    await flow.bind()
    const duration = Math.min(retention, 300) * 1000
    expect(flow.decisionDeadline.value).toBe(new Date(Date.now() + duration).toISOString())
    await vi.advanceTimersByTimeAsync(duration - 1)
    expect(flow.canDecide.value).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(flow.error.value?.code).toBe('approval_expired')
    expect(flow.approval.value).toBeNull()
    await flow.decide('approve', { password: 'must-not-send' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects an export bind whose frozen snapshot already expired even if its decision token remains current', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    const response = exportApprovalFixture(60)
    response.preview.captured_at = '2029-12-31T23:58:00Z'
    response.preview.expires_no_later_than = '2029-12-31T23:59:00Z'
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('approval_expired')
    expect(flow.canDecide.value).toBe(false)
    expect(response.decision_token).toBeUndefined()
  })

  it('treats an export decision crossing the snapshot bound as uncertain and never polls or resubmits', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    fetch.mockResolvedValueOnce(exportApprovalFixture(60))
    const { flow } = harness()
    await flow.bind()
    let resolve
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const deciding = flow.decide('approve', { password: 'current-password' })
    await vi.advanceTimersByTimeAsync(60000)
    resolve({ ...operationReceiptFixture('succeeded'), ...EXPORT_OPERATION, total: 1, completed: 1 })
    await deciding
    expect(flow.error.value?.code).toBe('decision_uncertain')
    expect(flow.receipt.value).toBeNull()
    await flow.decide('approve', { password: 'must-not-repeat' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each(LIFECYCLE_CASES)('reviews native $name through the existing proof and current-MFA flow without inventing a committed result', async ({ fixture, operation }) => {
    const response = fixture()
    response.verification.two_factor_required = true
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value).toBeNull()
    expect(flow.approval.value?.preview.kind).toBe('form_lifecycle')
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.error.value?.code).toBe('verification_input_required')
    expect(fetch).toHaveBeenCalledTimes(1)
    let sent
    fetch.mockImplementationOnce((_path, request) => {
      sent = structuredClone(request.body)
      return Promise.resolve({ ...operationReceiptFixture('queued'), ...operation, total: 1 })
    })
    await flow.decide('approve', { password: 'current-password', two_factor_code: '001234' })
    expect(sent).toEqual({
      decision: 'approve', decision_token: APPROVAL_DECISION, password: 'current-password', two_factor_code: '001234',
    })
    expect(flow.receipt.value).toMatchObject({ ...operation, state: 'queued', total: 1, completed: 0 })
    expect(flow.receipt.value).not.toHaveProperty('result')
    expect(fetch.mock.calls[1][1].body).toEqual({ decision: 'approve' })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(fetch.mock.calls[1][1].headers.Authorization)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
  })

  it.each(LIFECYCLE_CASES)('does not reuse a native $name proof after the same actor rotates their JWT', async ({ fixture }) => {
    fetch.mockResolvedValueOnce(fixture())
    const { flow } = harness()
    await flow.bind()
    state.actor.token.value = jwt(7, 'refreshed-lifecycle-session')
    await flow.decide('approve', { password: 'must-not-send' })
    expect(flow.canDecide.value).toBe(false)
    expect(flow.approval.value).toBeNull()
    expect(flow.receipt.value).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps proof and credentials out of reactive state and both TanStack caches', async () => {
    const { flow } = await bound()
    const body = vi.fn()
    fetch.mockImplementationOnce((_path, request) => {
      body(structuredClone(request.body))
      return Promise.resolve(operationReceiptFixture('succeeded'))
    })
    await flow.decide('approve', { password: '  exact password  ', two_factor_code: 'should-not-send' })
    expect(body).toHaveBeenCalledWith({
      decision: 'approve', decision_token: APPROVAL_DECISION, password: '  exact password  ',
    })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(fetch.mock.calls[1][1].headers.Authorization)
    expect(flow.receipt.value?.state).toBe('succeeded')
    expect(JSON.stringify(flow.approval.value)).not.toContain(APPROVAL_DECISION)
    expect(JSON.stringify(flow.receipt.value)).not.toContain('password')
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
    expect(fetch.mock.calls[1][1].body).toEqual({ decision: 'approve' })
    await flow.decide('approve', { password: 'must-not-repeat' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each(['001234', 'aB12CD34'])('sends the current canonical MFA/recovery value verbatim: %s', async code => {
    const { flow } = await bound(true)
    let sent
    fetch.mockImplementationOnce((_path, request) => { sent = structuredClone(request.body); return Promise.resolve(operationReceiptFixture()) })
    await flow.decide('approve', { password: 'password', two_factor_code: code })
    expect(sent.two_factor_code).toBe(code)
    expect(flow.receipt.value?.state).toBe('queued')
    expect(flow.receipt.value?.completed).toBe(0)
  })

  it.each([
    {}, { password: '' }, { password: 'א'.repeat(513) },
    { password: 'valid', two_factor_code: '12345' }, { password: 'valid', two_factor_code: '123456 ' },
    { password: 'valid', two_factor_code: '123456\r\n' },
  ])('requires current bounded credentials, never a JWT-age or local confirmation shortcut: %j', async credentials => {
    const { flow } = await bound(true)
    await flow.decide('approve', credentials)
    expect(flow.error.value?.code).toBe('verification_input_required')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(flow.canDecide.value).toBe(true)
  })

  it('allows only explicit verification retries, caps five failures and still allows denial', async () => {
    const { flow } = await bound(true)
    const bodies = []
    fetch.mockImplementation((_path, request) => {
      bodies.push(structuredClone(request.body))
      return request.body.decision === 'deny'
        ? Promise.resolve(operationReceiptFixture('denied'))
        : Promise.reject({ data: { error: 'reauthentication_required', retryable: false }, response: { status: 403 } })
    })
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await flow.decide('approve', { password: 'incorrect', two_factor_code: '123456' })
      expect(flow.failedAttempts.value).toBe(attempt)
      expect(fetch).toHaveBeenCalledTimes(attempt + 1)
      expect(flow.receipt.value).toBeNull()
    }
    expect(flow.error.value?.code).toBe('too_many_attempts')
    expect(flow.canApprove.value).toBe(false)
    expect(flow.canDecide.value).toBe(true)
    await flow.decide('approve', { password: 'do-not-send', two_factor_code: '123456' })
    expect(fetch).toHaveBeenCalledTimes(6)
    await flow.decide('deny', { password: 'never-denial-input', two_factor_code: '123456' })
    expect(bodies.at(-1)).toEqual({ decision: 'deny', decision_token: APPROVAL_DECISION })
    expect(bodies.every(body => body.decision_token === APPROVAL_DECISION)).toBe(true)
    expect(flow.receipt.value?.state).toBe('denied')
    expect(fetch.mock.calls.filter(([path]) => path.endsWith('/bind'))).toHaveLength(1)
  })

  it('honors persisted attempts from other tabs without assuming an exact remaining count', async () => {
    const { flow } = await bound()
    fetch.mockRejectedValueOnce({ data: { error: 'too_many_attempts' }, response: { status: 429 } })
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.failedAttempts.value).toBe(0)
    expect(flow.attemptsExhausted.value).toBe(true)
    expect(flow.canApprove.value).toBe(false)
    expect(flow.canDecide.value).toBe(true)
  })

  it.each([
    ['approval_expired', 410], ['approval_consumed', 409], ['invalid_approval', 403],
    ['stale_proposal', 409], ['revoked', 403], ['not_found', 404],
  ])('discards the frozen operation on %s instead of changing scope or silently retrying', async (code, status) => {
    const { flow } = await bound()
    fetch.mockRejectedValueOnce({
      data: { error: code, error_description: 'SENTINEL_INTERNAL', retryable: false }, response: { status },
    })
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.error.value).toMatchObject({ code, status })
    expect(flow.approval.value).toBeNull()
    expect(flow.receipt.value).toBeNull()
    expect(JSON.stringify(flow.error.value)).not.toContain('SENTINEL')
    await flow.decide('approve', { password: 'must-not-send' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    {}, { data: { error: 'server_error' }, response: { status: 503 } },
    { data: { error: 'internal_failure' }, response: { status: 500 } },
    { data: { error: 'queue_unavailable' }, response: { status: 503 } },
    { data: { error: 'provider_uncertain' }, response: { status: 409 } },
  ])('treats ambiguous outcomes as unknown, not failed approval or safe resubmission: %j', async cause => {
    const { flow } = await bound()
    fetch.mockRejectedValueOnce(cause)
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.error.value?.code).toBe('decision_uncertain')
    expect(flow.canDecide.value).toBe(false)
    expect(flow.receipt.value).toBeNull()
    await flow.decide('deny')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not accept a malformed or substituted receipt as success', async () => {
    const { flow } = await bound()
    fetch.mockResolvedValueOnce({ ...operationReceiptFixture(), operation_id: APPROVAL_ID })
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.error.value?.code).toBe('decision_uncertain')
    expect(flow.receipt.value).toBeNull()
  })

  it('invalidates a bound review after same-user token refresh before a decision', async () => {
    const { flow } = await bound()
    state.actor.token.value = jwt(7, 'refreshed')
    await flow.decide('approve', { password: 'must-not-send' })
    expect(flow.error.value?.code).toBe('session_changed')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('does not double-submit and reports uncertainty if the actor changes in flight', async () => {
    const { flow } = await bound()
    let resolve
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const decision = flow.decide('approve', { password: 'current-password' })
    await flow.decide('approve', { password: 'must-not-repeat' })
    await flushPromises()
    state.actor.token.value = jwt(8)
    state.actor.user.value = { id: 8, name: 'Different owner' }
    resolve(operationReceiptFixture('succeeded'))
    await decision
    expect(flow.error.value?.code).toBe('decision_uncertain')
    expect(flow.receipt.value).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('expires the bound decision without extending the server deadline or rebinding', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const { flow } = await bound()
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1)
    expect(flow.error.value?.code).toBe('approval_expired')
    expect(flow.approval.value).toBeNull()
    await flow.decide('deny')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('treats a deadline reached while a decision is in flight as uncertain', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const { flow } = await bound()
    let resolve
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const decision = flow.decide('approve', { password: 'current-password' })
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1)
    resolve(operationReceiptFixture('succeeded'))
    await decision
    expect(flow.error.value?.code).toBe('decision_uncertain')
    expect(flow.receipt.value).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('clears decision proof on page leave and never allows a disposed component to send it', async () => {
    const { flow, wrapper } = await bound()
    window.dispatchEvent(new Event('pagehide'))
    wrapper.unmount()
    await flow.decide('approve', { password: 'must-not-send' })
    expect(flow.approval.value).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
afterEach(() => {
  mounted.splice(0).forEach(wrapper => { if (wrapper.exists()) wrapper.unmount() })
  queryClient.clear()
  delete window.__formyMcpHandoff
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Exact cancellation command decisions', () => {
  it('requires current password and MFA, uses the bound JWT, and retains only the zero-effect command receipt', async () => {
    const response = cancellationApprovalFixture()
    response.verification.two_factor_required = true
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    expect(fetch).not.toHaveBeenCalled()
    await flow.bind()
    expect(flow.error.value).toBeNull()
    expect(response.decision_token).toBeUndefined()
    expect(flow.approval.value?.preview.kind).toBe('operation_cancellation')
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.error.value?.code).toBe('verification_input_required')
    expect(fetch).toHaveBeenCalledTimes(1)
    let sent
    fetch.mockImplementationOnce((_path, request) => {
      sent = structuredClone(request.body)
      return Promise.resolve(cancellationReceiptFixture())
    })
    await flow.decide('approve', { password: '  exact password  ', two_factor_code: '001234' })
    expect(sent).toEqual({
      decision: 'approve', decision_token: APPROVAL_DECISION, password: '  exact password  ', two_factor_code: '001234',
    })
    expect(flow.receipt.value).toEqual(cancellationReceiptFixture())
    expect(flow.receipt.value).not.toHaveProperty('result')
    expect(flow.receipt.value).not.toHaveProperty('target_receipt_at_commit')
    expect(fetch.mock.calls[1][1].body).toEqual({ decision: 'approve' })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(fetch.mock.calls[1][1].headers.Authorization)
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      `/mcp/approvals/${APPROVAL_ID}/bind`, `/mcp/approvals/${APPROVAL_ID}/decision`,
    ])
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
    await flow.decide('approve', { password: 'must-not-repeat', two_factor_code: '001234' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    { source: 60, approval: 900, decision: 300 },
    { source: 600, approval: 180, decision: 180 },
    { source: 600, approval: 900, decision: 120 },
  ])('displays and enforces the minimum source/approval/decision deadline: %j', async ({ source, approval, decision }) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    const response = cancellationApprovalFixture(source)
    response.expires_at = new Date(Date.now() + approval * 1000).toISOString()
    response.decision_expires_at = new Date(Date.now() + decision * 1000).toISOString()
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    expect(flow.decisionDeadline.value).toBeNull()
    await flow.bind()
    const duration = Math.min(source, approval, decision) * 1000
    expect(flow.decisionDeadline.value).toBe(new Date(Date.now() + duration).toISOString())
    await vi.advanceTimersByTimeAsync(duration - 1)
    expect(flow.canDecide.value).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(flow.error.value?.code).toBe('approval_expired')
    expect(flow.approval.value).toBeNull()
    expect(flow.decisionDeadline.value).toBeNull()
    await flow.decide('deny')
    await flow.bind()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects a cancellation source horizon already reached at bind and discards the proof', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    const response = cancellationApprovalFixture(0)
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('approval_expired')
    expect(flow.approval.value).toBeNull()
    expect(flow.decisionDeadline.value).toBeNull()
    expect(response.decision_token).toBeUndefined()
  })

  it('does not reuse cancellation proof after same-actor JWT rotation', async () => {
    fetch.mockResolvedValueOnce(cancellationApprovalFixture())
    const { flow } = harness()
    await flow.bind()
    state.actor.token.value = jwt(7, 'refreshed-cancellation-session')
    await flow.decide('approve', { password: 'must-not-send' })
    expect(flow.error.value?.code).toBe('session_changed')
    expect(flow.approval.value).toBeNull()
    expect(flow.decisionDeadline.value).toBeNull()
    expect(flow.receipt.value).toBeNull()
    await flow.bind()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('denies this command without credentials, target mutation claims or automatic reads', async () => {
    fetch.mockResolvedValueOnce(cancellationApprovalFixture())
    const { flow } = harness()
    await flow.bind()
    let sent
    fetch.mockImplementationOnce((_path, request) => {
      sent = structuredClone(request.body)
      return Promise.resolve(cancellationReceiptFixture('denied'))
    })
    await flow.decide('deny', { password: 'must-not-send', two_factor_code: '123456' })
    expect(sent).toEqual({ decision: 'deny', decision_token: APPROVAL_DECISION })
    expect(flow.receipt.value).toEqual(cancellationReceiptFixture('denied'))
    expect(flow.approval.value?.preview.observed_state).toBe('queued')
    expect(flow.receipt.value?.operation_id).toBe(CANCELLATION_OPERATION.operation_id)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['stale_proposal', 409], ['revoked', 403], ['approval_expired', 410],
    ['approval_consumed', 409], ['invalid_approval', 403], ['not_found', 404],
  ])('discards a refused cancellation on %s instead of promoting its proof or reporting target changes', async (code, status) => {
    fetch.mockResolvedValueOnce(cancellationApprovalFixture())
    const { flow } = harness()
    await flow.bind()
    fetch.mockRejectedValueOnce({ data: { error: code, error_description: 'SENTINEL_PRIVATE' }, response: { status } })
    await flow.decide('approve', { password: 'current-password' })
    expect(flow.error.value).toMatchObject({ code, status })
    expect(flow.approval.value).toBeNull()
    expect(flow.receipt.value).toBeNull()
    expect(JSON.stringify(flow.error.value)).not.toContain('SENTINEL')
    await flow.decide('approve', { password: 'must-not-repeat' })
    await flow.bind()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('treats a decision crossing the source horizon as uncertain, even if a success receipt later arrives', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    fetch.mockResolvedValueOnce(cancellationApprovalFixture(60))
    const { flow } = harness()
    await flow.bind()
    let resolve
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const deciding = flow.decide('approve', { password: 'current-password' })
    await vi.advanceTimersByTimeAsync(60000)
    resolve(cancellationReceiptFixture())
    await deciding
    expect(flow.error.value?.code).toBe('decision_uncertain')
    expect(flow.receipt.value).toBeNull()
    await flow.decide('approve', { password: 'must-not-repeat' })
    await vi.advanceTimersByTimeAsync(3600000)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    () => Promise.reject(new Error('SENTINEL_PRIVATE_NETWORK')),
    () => Promise.resolve({ ...cancellationReceiptFixture(), result: { outcome: 'all_work_stopped' } }),
    () => Promise.resolve({ ...cancellationReceiptFixture(), total: 1, completed: 1 }),
  ])('does not turn an ambiguous or invalid cancellation response into success: %j', respond => {
    fetch.mockResolvedValueOnce(cancellationApprovalFixture())
    const { flow } = harness()
    return flow.bind().then(() => {
      fetch.mockImplementationOnce(respond)
      return flow.decide('approve', { password: 'current-password' })
    }).then(async () => {
      expect(flow.error.value?.code).toBe('decision_uncertain')
      expect(flow.receipt.value).toBeNull()
      expect(flow.canDecide.value).toBe(false)
      expect(JSON.stringify(flow.error.value)).not.toContain('SENTINEL')
      await flow.decide('deny')
      expect(fetch).toHaveBeenCalledTimes(2)
    })
  })
})

describe('Private operation review binding', () => {
  it('does not fetch, bind, verify or execute anything merely by mounting the page', () => {
    const { flow } = harness()
    expect(flow.ready.value).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    expect(window.__formyMcpHandoff.take).toHaveBeenCalledWith(APPROVAL_ID, 'approval')
  })

  it.each(['enabled', 'approvalsEnabled'])('requires the explicit %s rollout switch before any bind', async flag => {
    config.public.mcp[flag] = false
    const { flow } = harness()
    await flow.bind()
    expect(fetch).not.toHaveBeenCalled()
    expect(flow.error.value?.code).toBe('unavailable')
  })

  it('requires a fresh handoff after a full reload instead of loading one from storage', async () => {
    delete window.__formyMcpHandoff
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('invalid_link')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['local', 'impersonation', 'subject'])('refuses a noncanonical current actor: %s', async mode => {
    if (mode === 'local') state.actor.isLocalActorMode.value = true
    if (mode === 'impersonation') state.auth.isImpersonating = true
    if (mode === 'subject') state.actor.user.value.id = 8
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('access_denied')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not retain raw or unsupported previews in Vue state or either query cache', async () => {
    const response = approvalFixture({ recipient_ids: [11], private_setting: 'SENTINEL_PROVIDER_SECRET' })
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('unsupported_preview')
    expect(flow.approval.value).toBeNull()
    expect(response.decision_token).toBeUndefined()
    expect(JSON.stringify(flow.error.value)).not.toContain('SENTINEL')
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
    await flow.decide('approve', { password: 'not to be sent' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('validates the bound actor against the exact captured real-JWT actor', async () => {
    fetch.mockResolvedValueOnce({ ...approvalFixture(), actor: { id: 8, name: 'Different actor' } })
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('invalid_response')
    expect(flow.approval.value).toBeNull()
  })

  it('rejects an already-expired bind and erases its decision proof', async () => {
    const response = approvalFixture()
    response.expires_at = new Date(Date.now() - 1000).toISOString()
    response.decision_expires_at = response.expires_at
    fetch.mockResolvedValueOnce(response)
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('approval_expired')
    expect(flow.approval.value).toBeNull()
    expect(response.decision_token).toBeUndefined()
    expect(flow.canDecide.value).toBe(false)
  })

  it('discards an in-flight bind after same-user JWT rotation, without automatic rebind', async () => {
    let resolve
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const { flow } = harness()
    const binding = flow.bind()
    await flushPromises()
    state.actor.token.value = jwt(7, 'refreshed')
    await nextTick()
    resolve(approvalFixture())
    await binding
    expect(flow.error.value?.code).toBe('session_changed')
    expect(flow.approval.value).toBeNull()
    await flow.bind()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('exposes only fixed machine errors after wrong-user or network failures, with no retry loop', async () => {
    fetch.mockRejectedValueOnce({
      data: { error: 'not_found', error_description: 'SENTINEL_PRIVATE' },
      response: { status: 404 }, options: { body: { handoff: APPROVAL_HANDOFF } },
    })
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value).toMatchObject({ code: 'not_found', status: 404 })
    expect(JSON.stringify(flow.error.value)).not.toMatch(/SENTINEL|a1a1a1/)
    await flow.bind()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
