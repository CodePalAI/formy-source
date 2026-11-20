import { describe, expect, it } from 'vitest'
import {
  QUIET_REASONS,
  defaultSelection,
  isQuietEntry,
  sendBlockers,
  templateItems,
} from '../../lib/backoffice/user-email'

const t = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key

const reasonText = (reason: string) => `reason:${reason}`

describe('sendBlockers', () => {
  it('passes the server\'s reasons through untouched', () => {
    expect(sendBlockers({ blockers: ['not_contactable', 'consent_withheld'] }, null))
      .toEqual(['not_contactable', 'consent_withheld'])
  })

  it('blocks a form-shaped message until a form is picked', () => {
    expect(sendBlockers({ requires_form: true, blockers: [] }, null))
      .toEqual(['form_unavailable'])

    expect(sendBlockers({ requires_form: true, blockers: [] }, 42))
      .toEqual([])
  })

  it('does not repeat a reason the server already gave', () => {
    expect(sendBlockers({ requires_form: true, blockers: ['form_unavailable'] }, null))
      .toEqual(['form_unavailable'])
  })

  it('leaves form-free messages alone', () => {
    expect(sendBlockers({ requires_form: false, blockers: [] }, null)).toEqual([])
  })

  it('never mutates the template it was handed', () => {
    const template = { requires_form: true, blockers: [] as string[] }
    sendBlockers(template, null)
    expect(template.blockers).toEqual([])
  })

  it('has nothing to say about no template', () => {
    expect(sendBlockers(null, null)).toEqual([])
  })
})

describe('defaultSelection', () => {
  const options = {
    recommended_template_key: 'recovery-no-responses-1',
    templates: [
      { key: 'recovery-verify-1', blockers: ['already_verified'] },
      { key: 'recovery-no-responses-1', blockers: [] },
    ],
    forms: [{ id: 7 }, { id: 9 }],
    state: { form_id: 9 },
  }

  it('opens on the stage\'s own next message', () => {
    expect(defaultSelection(options).templateKey).toBe('recovery-no-responses-1')
  })

  it('prefers the form the stage is actually about', () => {
    expect(defaultSelection(options).formId).toBe(9)
  })

  it('falls back to the first sendable message, not the first message', () => {
    const selection = defaultSelection({
      ...options,
      recommended_template_key: null,
    })

    expect(selection.templateKey).toBe('recovery-no-responses-1')
  })

  it('ignores a recommendation that is not on the list', () => {
    const selection = defaultSelection({
      ...options,
      recommended_template_key: 'recovery-draft-2',
    })

    expect(selection.templateKey).toBe('recovery-no-responses-1')
  })

  it('falls back to the first owned form when the stage names none', () => {
    expect(defaultSelection({ ...options, state: {} }).formId).toBe(7)
  })

  it('selects nothing when there is nothing to select', () => {
    expect(defaultSelection({ templates: [], forms: [] }))
      .toEqual({ templateKey: null, formId: null })
    expect(defaultSelection(null)).toEqual({ templateKey: null, formId: null })
  })
})

describe('templateItems', () => {
  const templates = [
    { key: 'a', name: 'Verify', group: 'recovery', recommended: true, blockers: [] },
    { key: 'b', name: 'Draft', group: 'recovery', blockers: ['form_unavailable'] },
    { key: 'c', name: 'Newsletter', group: 'other', blockers: [] },
  ]

  it('groups recovery\'s own messages ahead of everything else', () => {
    const items = templateItems(templates, { t, reasonText })

    expect(items.map((item) => item.value ?? item.label)).toEqual([
      'admin.backoffice.user_email.group_recovery',
      'a',
      'b',
      'admin.backoffice.user_email.group_other',
      'c',
    ])
  })

  it('marks the recommended message', () => {
    const [, recommended] = templateItems(templates, { t, reasonText })

    expect(recommended.label).toContain('template_recommended')
    expect(recommended.label).toContain('Verify')
  })

  it('keeps blocked messages listed, disabled, and explained', () => {
    const blocked = templateItems(templates, { t, reasonText })
      .find((item) => item.value === 'b')

    expect(blocked).toMatchObject({
      disabled: true,
      suffix: 'reason:form_unavailable',
    })
  })

  it('leaves sendable messages without a reason attached', () => {
    const sendable = templateItems(templates, { t, reasonText })
      .find((item) => item.value === 'a')

    expect(sendable.disabled).toBe(false)
    expect(sendable).not.toHaveProperty('suffix')
  })

  it('omits a heading for a group with no messages', () => {
    const items = templateItems(
      [{ key: 'c', name: 'Newsletter', group: 'other', blockers: [] }],
      { t, reasonText },
    )

    expect(items.map((item) => item.label)).not.toContain(
      'admin.backoffice.user_email.group_recovery',
    )
  })

  it('treats an unlabelled group as "other"', () => {
    const items = templateItems([{ key: 'x', name: 'X' }], { t, reasonText })

    expect(items[0].label).toBe('admin.backoffice.user_email.group_other')
  })

  it('renders nothing from nothing', () => {
    expect(templateItems([], { t, reasonText })).toEqual([])
    expect(templateItems(undefined, { t, reasonText })).toEqual([])
  })
})

describe('isQuietEntry', () => {
  it('folds away the ordinary waits', () => {
    for (const reason of QUIET_REASONS) {
      expect(isQuietEntry({ kind: 'decision', decision: 'defer', reason })).toBe(true)
    }
  })

  it('keeps a wait that has a real cause', () => {
    expect(isQuietEntry({ kind: 'decision', decision: 'defer', reason: 'manual_hold' })).toBe(false)
    expect(isQuietEntry({ kind: 'decision', decision: 'defer', reason: 'contact_limit' })).toBe(false)
    expect(isQuietEntry({ kind: 'decision', decision: 'defer', reason: 'deliverability_paused' }))
      .toBe(false)
  })

  it('never folds a decision that ended something', () => {
    // Same reason, different verdict. A skip is not a wait.
    expect(isQuietEntry({ kind: 'decision', decision: 'skip', reason: 'not_due' })).toBe(false)
    expect(isQuietEntry({ kind: 'decision', decision: 'exit', reason: 'not_due' })).toBe(false)
    expect(isQuietEntry({ kind: 'decision', decision: 'send', reason: null })).toBe(false)
  })

  it('never folds a milestone or a real email', () => {
    expect(isQuietEntry({ kind: 'milestone', milestone: 'verified' })).toBe(false)
    expect(isQuietEntry({ kind: 'message', message: { subject: 'x' } })).toBe(false)
  })

  it('survives nothing at all', () => {
    expect(isQuietEntry(null)).toBe(false)
    expect(isQuietEntry({})).toBe(false)
  })
})
