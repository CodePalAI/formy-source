import { beforeEach, describe, expect, it } from 'vitest'
import {
  alreadyConnected,
  chatRequestProblem,
  lifecycleChanges,
  normalizeChatConnection,
  normalizeChatLifecycle,
  requestHistory,
  requestsFrom,
  restoreRequest,
  serializeRequest,
} from '~/lib/forms/ai-chat-requests'
import { editorProposals } from '~/lib/forms/ai-chat-signing-round'
import { chatOutcomeHistory } from '~/lib/forms/ai-chat-result'
import { loadTranscript, saveTranscript } from '~/lib/forms/ai-chat-transcript'

/**
 * A connection from a pasted address, and whether the form is open, arrive
 * from the server as proposals. The client shows them, asks, and on a yes
 * carries them out through what the owner would use by hand — never a value
 * it made up, and never as done before the owner said so.
 */

const url = 'https://hook.eu1.make.com/formyevalabcdefghijklmnop'
const connection = (overrides = {}) => ({
  action: 'connect_integration',
  form_id: 9,
  service: 'make',
  integration_id: 'make',
  url,
  host: 'hook.eu1.make.com',
  payload: { integration_id: 'make', status: 'active', data: { webhook_url: url }, logic: null },
  ...overrides,
})
const lifecycle = (changes: Record<string, unknown>, overrides = {}) => ({
  action: 'set_form_lifecycle',
  changes,
  before: { visibility: 'public', closes_at: null, has_password: false },
  closes_at_local: null,
  ...overrides,
})
const t = (key: string, params?: Record<string, unknown>) => `${key}${params ? JSON.stringify(params) : ''}`

describe('connections and lifecycle requests in the chat contract', () => {
  beforeEach(() => localStorage.clear())

  it('keeps a well-formed connection and a lifecycle change, apart from the editor\'s own proposals', () => {
    const proposals = [{ action: 'set_presentation_style', style: 'focused' }, connection(), lifecycle({ visibility: 'draft' })]
    const requests = requestsFrom(proposals)

    expect(requests.map(request => request.action)).toEqual(['connect_integration', 'set_form_lifecycle'])
    expect(requests.every(request => request.status === 'pending')).toBe(true)
    expect(requests[0].payload).toEqual({ integration_id: 'make', status: 'active', data: { webhook_url: url }, logic: null, oauth_id: null })
    expect(editorProposals(proposals)).toEqual([{ action: 'set_presentation_style', style: 'focused' }])
  })

  it('refuses a connection whose saved address is not the one shown, or is not HTTPS', () => {
    expect(normalizeChatConnection(connection({ payload: { integration_id: 'make', data: { webhook_url: 'https://elsewhere.example/hook' } } }))).toBeNull()
    expect(normalizeChatConnection(connection({ url: 'http://hook.eu1.make.com/x' }))).toBeNull()
    expect(normalizeChatConnection(connection({ integration_id: 'google_sheets' }))).toBeNull()
    expect(normalizeChatConnection(connection({ form_id: 'nine' }))).toBeNull()
  })

  it('refuses a lifecycle change it does not know, and keeps only what it does', () => {
    expect(normalizeChatLifecycle(lifecycle({ visibility: 'archived' }))).toBeNull()
    expect(normalizeChatLifecycle(lifecycle({}))).toBeNull()
    expect(normalizeChatLifecycle(lifecycle({ password: '' }))).toBeNull()
    expect(normalizeChatLifecycle(lifecycle({ closes_at: 'tomorrow' }))).toBeNull()
    expect(normalizeChatLifecycle(lifecycle({ password: null, closes_at: '2027-12-01T18:00:00+02:00', other: 1 }))?.changes)
      .toEqual({ closes_at: '2027-12-01T18:00:00+02:00', password: null })
  })

  it('tells a repeat from a new address, whichever card holds it', () => {
    expect(alreadyConnected([{ integration_id: 'make', data: { webhook_url: `${url}/` } }], url)).toBe(true)
    expect(alreadyConnected([{ integration_id: 'webhook', data: { webhook_url: url } }], url)).toBe(true)
    expect(alreadyConnected([{ integration_id: 'slack', data: { slack_webhook_url: 'https://hooks.slack.com/services/x' } }], url)).toBe(false)
    expect(alreadyConnected([{ integration_id: 'email', data: { send_to: url } }], url)).toBe(false)
  })

  it('sets everything but a draft\'s publishing on the editor\'s form, which the publish button does', () => {
    const request = normalizeChatLifecycle(lifecycle({ visibility: 'public', password: 'Kfar-2026' }))!

    expect(lifecycleChanges(request)).toEqual({ visibility: 'public', password: 'Kfar-2026' })
    expect(lifecycleChanges(request, { withVisibility: false })).toEqual({ password: 'Kfar-2026' })
  })

  it('says why a request was refused, with the service, the plan or the date', () => {
    expect(chatRequestProblem({ action: 'connect_integration', status: 'rejected', reason: 'capability_unavailable', field: 'slack' }, t))
      .toBe('editor.ai_chat.requests.reasons.integration_plan{"service":"Slack"}')
    expect(chatRequestProblem({ action: 'set_form_lifecycle', status: 'rejected', reason: 'lifecycle_date_past', value: '2026-01-01 23:59' }, t))
      .toContain('2026-01-01 23:59')
    expect(chatRequestProblem({ action: 'set_signing_round', status: 'rejected', reason: 'lifecycle_date_past' }, t)).toBeNull()
  })

  it('tells the next turn what became of each request, never the password', () => {
    const [connect, state] = requestsFrom([connection(), lifecycle({ visibility: 'draft', password: 'Kfar-2026' })])

    expect(requestHistory(connect)).toBe('Connection requested (make to hook.eu1.make.com): waiting for the owner\'s confirmation; nothing changed yet.')
    expect(requestHistory({ ...state, status: 'applied' })).toContain('visibility draft, set a password')
    expect(chatOutcomeHistory({ role: 'assistant', requests: [connect, state] })).not.toContain('Kfar-2026')
  })

  it('survives a reload as the decision it was, without the address or the password', () => {
    const [connect, state] = requestsFrom([connection(), lifecycle({ password: 'Kfar-2026' })])
    saveTranscript(9, [
      { id: 1, role: 'user', content: 'תחבר את הטופס' },
      { id: 2, role: 'assistant', content: 'ממתין', requests: [connect, { ...state, status: 'applied' }] },
    ])

    const [, restored] = loadTranscript(9)
    expect(restored.requests.map((request: { status: string }) => request.status)).toEqual(['expired', 'applied'])
    expect(restored.requests[0].url).toBeUndefined()
    expect(restored.requests[1].changes.password).toBe(true)
    const stored = Array.from({ length: localStorage.length }, (_, index) => localStorage.getItem(localStorage.key(index) as string)).join('')
    expect(stored).not.toContain('Kfar-2026')
    expect(stored).not.toContain('formyevalabcdefghijklmnop')
    expect(serializeRequest({ ...connect, status: 'saving' })?.status).toBe('pending')
    expect(restoreRequest({ action: 'connect_integration', service: 'make', host: 'x', status: 'saving' })?.status).toBe('expired')
  })
})
