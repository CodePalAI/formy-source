import { describe, expect, it } from 'vitest'
import {
  canApplyChatResult,
  chatOutcomeHistory,
  normalizeChatBatchFill,
  normalizeChatExecution,
} from '~/lib/forms/ai-chat-result'
import { loadTranscript, saveTranscript } from '~/lib/forms/ai-chat-transcript'

/**
 * Rows the assistant read out of a list arrive from the server already mapped
 * to the form's fields. The client shows them on a card and keeps them across
 * a reload; it never treats them as an edit to apply, never lets a path lead
 * anywhere but the form's own batch fill tab, and never tells the next turn
 * that a response was created.
 */

const proposal = (overrides = {}) => ({
  rows: [
    { key: 'a1', values: { name: 'משה כהן', apt: '1', amount: 350 }, problems: {} },
    { key: 'a2', values: { name: 'רינה לוי', apt: '2', amount: 'שלוש מאות' }, problems: { amount: 'invalid_value' } },
  ],
  columns: ['name', 'apt', 'amount'],
  new_columns: ['amount'],
  fields: [
    { id: 'name', name: 'התקבל מאת', type: 'text' },
    { id: 'apt', name: 'מספר דירה', type: 'text' },
    { id: 'amount', name: 'סכום', type: 'number' },
  ],
  notices: [{ code: 'sensitive_values' }],
  list: { exists: true, rows: 12, version: 4, max_rows: 1000 },
  path: '/forms/committee-receipts/show/batch-fill',
  ...overrides,
})

describe('batch fill rows in the chat contract', () => {
  it('accepts a turn that prepared rows as a valid execution that applies nothing', () => {
    const execution = normalizeChatExecution({
      contract_version: 1, status: 'rows_ready', counts: { applied: 0, no_change: 0, rejected: 0 },
      reason_codes: [], persistence: 'not_observed',
    })

    expect(execution?.status).toBe('rows_ready')
    expect(canApplyChatResult({ execution })).toBe(false)
  })

  it('keeps the rows, columns and caveats the server sent, in the card shape', () => {
    const normalized = normalizeChatBatchFill(proposal())

    expect(normalized).toMatchObject({
      columns: ['name', 'apt', 'amount'],
      newColumns: ['amount'],
      list: { exists: true, rows: 12, maxRows: 1000 },
      path: '/forms/committee-receipts/show/batch-fill',
      status: null,
    })
    expect(normalized?.rows).toHaveLength(2)
    expect(normalized?.rows[1]).toEqual({
      key: 'a2', values: { name: 'רינה לוי', apt: '2', amount: 'שלוש מאות' }, problems: { amount: 'invalid_value' },
    })
    expect(normalized?.notices).toEqual([{ code: 'sensitive_values', count: null, max: null, rows: [], fields: [] }])
  })

  it('drops values for columns it was not told about, unknown caveats and unknown problems', () => {
    const normalized = normalizeChatBatchFill(proposal({
      rows: [{ key: 'a1', values: { name: 'משה', secret: 'x' }, problems: { name: 'something_new', secret: 'invalid_value' } }],
      notices: [{ code: 'sensitive_values' }, { code: 'brand_new' }, null],
    }))

    expect(normalized?.rows[0]).toEqual({ key: 'a1', values: { name: 'משה' }, problems: {} })
    expect(normalized?.notices.map(notice => notice.code)).toEqual(['sensitive_values'])
  })

  it('bounds the rows to what one turn may carry', () => {
    const rows = Array.from({ length: 250 }, (_, index) => ({ key: `k${index}`, values: { name: `דייר ${index}` }, problems: {} }))
    expect(normalizeChatBatchFill(proposal({ rows }))?.rows).toHaveLength(200)
  })

  it('only links to the form\'s own batch fill tab', () => {
    expect(normalizeChatBatchFill(proposal({ path: 'https://evil.example/forms/x/show/batch-fill' }))?.path).toBeNull()
    expect(normalizeChatBatchFill(proposal({ path: 'javascript:alert(1)' }))?.path).toBeNull()
    expect(normalizeChatBatchFill(proposal({ path: '/forms/a/show/submissions' }))?.path).toBeNull()
  })

  it('is nothing at all when no row has a value', () => {
    expect(normalizeChatBatchFill(null)).toBeNull()
    expect(normalizeChatBatchFill(proposal({ rows: [{ key: 'a', values: { other: 'x' } }] }))).toBeNull()
    expect(normalizeChatBatchFill(proposal({ columns: [] }))).toBeNull()
  })

  it('tells the next turn how many rows were prepared and whether they were saved, never the rows themselves', () => {
    const pending = chatOutcomeHistory({
      execution: { status: 'rows_ready', counts: { applied: 0, no_change: 0, rejected: 0 } },
      outcomes: [],
      batchFill: proposal(),
    })
    expect(pending).toContain('Batch fill rows prepared for the list (not saved yet): 2 rows, columns התקבל מאת, מספר דירה, סכום.')
    expect(pending).not.toContain('משה כהן')
    expect(pending).not.toMatch(/created|sent/i)

    const added = chatOutcomeHistory({
      execution: { status: 'rows_ready', counts: { applied: 0, no_change: 0, rejected: 0 } },
      outcomes: [],
      batchFill: { ...proposal(), status: 'added' },
    })
    expect(added).toContain('(the owner added them to the list)')
  })

  it('keeps prepared rows and whether they were added across a reload', () => {
    saveTranscript(77, [
      { id: 1, role: 'user', content: 'דירה 1 משה כהן 350, דירה 2 רינה לוי 300' },
      {
        id: 2, role: 'assistant', content: 'הכנתי שתי שורות לרשימה.',
        execution: { contract_version: 1, status: 'rows_ready', counts: { applied: 0, no_change: 0, rejected: 0 }, reason_codes: [], persistence: 'not_observed' },
        batchFill: { ...normalizeChatBatchFill(proposal()), status: 'added' },
      },
    ])

    const [, restored] = loadTranscript(77)
    expect(restored.batchFill?.rows).toHaveLength(2)
    expect(restored.batchFill?.status).toBe('added')
    expect(restored.batchFill?.newColumns).toEqual(['amount'])
    expect(restored.batchFill?.list).toEqual({ exists: true, rows: 12, maxRows: 1000 })
  })
})
