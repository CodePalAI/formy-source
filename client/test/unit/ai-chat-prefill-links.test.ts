import { describe, expect, it } from 'vitest'
import {
  canApplyChatResult,
  chatOutcomeHistory,
  chatPrefillProblem,
  normalizeChatExecution,
  normalizeChatOutcomes,
  normalizeChatPrefillLinks,
  normalizeChatPrefillNotices,
} from '~/lib/forms/ai-chat-result'
import { loadTranscript, saveTranscript } from '~/lib/forms/ai-chat-transcript'

/**
 * Personal prefilled links arrive from the server already built; the client
 * shows them, keeps them across a reload, and says why one was not built.
 * What it must never do is show something that is not a web address as a link
 * to open, or let the next turn believe a link was sent.
 */

const link = (overrides = {}) => ({
  recipient: 'דנה כהן',
  url: 'https://formy.co.il/forms/intake?package=%D7%97%D7%91%D7%99%D7%9C%D7%94+2&price=13000',
  fields: [
    { id: 'package', name: 'חבילה', type: 'select', value: 'חבילה 2', locked: true },
    { id: 'price', name: 'מחיר', type: 'number', value: '13000', locked: false },
  ],
  ...overrides,
})

const t = (key: string, params?: Record<string, unknown>) => `${key}${params ? JSON.stringify(params) : ''}`

describe('personal prefilled links in the chat contract', () => {
  it('accepts a turn that prepared a link as a valid execution that applies nothing', () => {
    const execution = normalizeChatExecution({
      contract_version: 1, status: 'link_ready', counts: { applied: 1, no_change: 0, rejected: 0 },
      reason_codes: [], persistence: 'not_observed',
    })

    expect(execution?.status).toBe('link_ready')
    expect(canApplyChatResult({ execution })).toBe(false)
  })

  it('keeps only web addresses, within the bounds the server sends', () => {
    const links = normalizeChatPrefillLinks([
      link(),
      link({ url: 'javascript:alert(1)' }),
      link({ url: 'not a url' }),
      { recipient: 'בלי כתובת' },
      ...Array.from({ length: 6 }, (_, index) => link({ recipient: `לקוח ${index}` })),
    ])

    expect(links).toHaveLength(5)
    expect(links[0]).toEqual(link())
    expect(links.every(entry => entry.url.startsWith('https://'))).toBe(true)
  })

  it('keeps only caveats it knows how to say', () => {
    expect(normalizeChatPrefillNotices([
      { code: 'values_visible' },
      { code: 'lock_for_everyone_required', fields: ['חבילה', 'מחיר', 7] },
      { code: 'something_new' },
      null,
    ])).toEqual([
      { code: 'values_visible', fields: [] },
      { code: 'lock_for_everyone_required', fields: ['חבילה', 'מחיר'] },
    ])
  })

  it('carries what a refused link needs to say, and says it with the recipient and the field', () => {
    const [outcome] = normalizeChatOutcomes([{
      operation_index: 0, action: 'prefill_link', ref: 'b2', status: 'rejected', reason: 'link_invalid_option',
      id: 'package', name: 'יוסי לוי', changed_keys: [], field: 'חבילה', value: 'חבילה 5',
      options: ['חבילה 1', 'חבילה 2', 'חבילה 3'],
    }])

    expect(outcome).toMatchObject({ field: 'חבילה', value: 'חבילה 5', options: ['חבילה 1', 'חבילה 2', 'חבילה 3'] })
    expect(chatPrefillProblem(outcome, t)).toBe(
      'editor.ai_chat.prefill_links.reasons.link_invalid_option'
      + JSON.stringify({ recipient: 'יוסי לוי', field: 'חבילה', value: 'חבילה 5', options: 'חבילה 1, חבילה 2, חבילה 3' }),
    )
  })

  it('says why a value was kept out of a default, and why a field was not locked', () => {
    expect(chatPrefillProblem({ action: 'prefill_default', status: 'rejected', reason: 'recipient_value_not_default', name: 'מחיר' }, t))
      .toBe('editor.ai_chat.prefill_links.reasons.recipient_value_not_default{"field":"מחיר"}')
    expect(chatPrefillProblem({ action: 'update', status: 'rejected', reason: 'lock_conflicts_logic', name: 'מחיר' }, t))
      .toBe('editor.ai_chat.prefill_links.reasons.lock_conflicts_logic{"field":"מחיר"}')
    expect(chatPrefillProblem({ action: 'update', status: 'rejected', reason: 'locked', name: 'מחיר' }, t)).toBeNull()
    expect(chatPrefillProblem({ action: 'prefill_link', status: 'applied', reason: null, name: 'דנה' }, t)).toBeNull()
  })

  it('falls back to a plain sentence for a refusal it has no words for yet', () => {
    const untranslated = (key: string) => key
    expect(chatPrefillProblem({ action: 'prefill_link', status: 'rejected', reason: 'link_new_reason', name: 'דנה' }, untranslated))
      .toBe('editor.ai_chat.prefill_links.reasons.generic')
  })

  it('tells the next turn who the links were for and that the owner sends them, never the address', () => {
    const history = chatOutcomeHistory({
      execution: { status: 'link_ready', counts: { applied: 1, no_change: 0, rejected: 0 } },
      outcomes: [],
      prefillLinks: [link()],
    })

    expect(history).toContain('Personal links prepared, not sent (the owner copies and sends them): דנה כהן: חבילה=חבילה 2 (locked), מחיר=13000.')
    expect(history).not.toContain('https://')
  })

  it('does not report an undone lock to the next turn', () => {
    const history = chatOutcomeHistory({
      execution: { status: 'changed', counts: { applied: 2, no_change: 0, rejected: 0 } },
      outcomes: [],
      rolledBack: true,
      prefillLinks: [link()],
    })

    expect(history).not.toContain('(locked)')
  })

  it('keeps a prepared link across a reload, for an owner who had not copied it yet', () => {
    saveTranscript(42, [
      { id: 1, role: 'user', content: 'תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000' },
      {
        id: 2, role: 'assistant', content: 'הוכן קישור אישי.',
        execution: { contract_version: 1, status: 'link_ready', counts: { applied: 1, no_change: 0, rejected: 0 }, reason_codes: [], persistence: 'not_observed' },
        prefillLinks: [link(), link({ url: 'javascript:void(0)' })],
        prefillNotices: [{ code: 'values_visible' }, { code: 'unknown' }],
      },
    ])

    const [, restored] = loadTranscript(42)
    expect(restored.prefillLinks).toEqual([link()])
    expect(restored.prefillNotices).toEqual([{ code: 'values_visible', fields: [] }])
    expect(restored.restored).toBe(true)
  })
})
