import { describe, expect, it } from 'vitest'
import { chatOutcomeReasonKey, visibleChatChanges } from '~/lib/forms/ai-chat-result'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/*
 * The client's half of the emails a form sends.
 *
 * Every other change a chat turn produces is a patch this client applies and
 * can take back. A notification is not: the server wrote it before the reply
 * was assembled. So the only two things the client owes the owner here are
 * telling them it happened, and never telling them it happened when it did not.
 */

const NOTIFICATION = { type: 'notifications', id: '12', name: 'set_owner_notification', changed_keys: ['subject'] }
const BLOCK = { type: 'added', id: 'b1', name: 'טלפון' }
const REFUSED = { type: 'refused', id: 'b2', name: 'שדה נעול' }

describe('notification changes in the transcript', () => {
  it('shows a saved notification even when the block edits are waiting on a confirmation', () => {
    // The turn is asking permission for something destructive, so none of its
    // block edits have landed. The email has — and an owner who refuses the
    // confirmation would otherwise never learn that.
    const visible = visibleChatChanges(
      { changes: [BLOCK, NOTIFICATION] },
      { snapshot: null, confirmation: { properties: [] }, canApply: true },
    )

    expect(visible).toEqual([NOTIFICATION])
  })

  it('shows a saved notification even when the result arrived against a form that moved on', () => {
    const visible = visibleChatChanges(
      { changes: [BLOCK, NOTIFICATION] },
      { snapshot: null, confirmation: null, canApply: false },
    )

    expect(visible).toEqual([NOTIFICATION])
  })

  it('shows a notification-only turn, which applies nothing to the form at all', () => {
    // No blocks changed, so there is no undo snapshot and the old filter kept
    // only refusals — which for this turn is nothing. The owner asked for a
    // notification, got one, and would have been shown an empty receipt.
    const visible = visibleChatChanges(
      { changes: [NOTIFICATION] },
      { snapshot: null, confirmation: null, canApply: true },
    )

    expect(visible).toEqual([NOTIFICATION])
  })

  it('still lists everything when the turn applied normally', () => {
    const visible = visibleChatChanges(
      { changes: [BLOCK, NOTIFICATION] },
      { snapshot: {}, confirmation: null, canApply: true },
    )

    expect(visible).toEqual([BLOCK, NOTIFICATION])
  })

  it('does not start showing block edits that never landed', () => {
    const visible = visibleChatChanges(
      { changes: [BLOCK, REFUSED] },
      { snapshot: null, confirmation: null, canApply: true },
    )

    expect(visible).toEqual([REFUSED])
  })
})

describe('notification refusals the owner has to be able to act on', () => {
  it('tells an owner an address was not invented, rather than calling it invalid', () => {
    // This is the message that turns a refusal into a next step. "That setting
    // was invalid" reads as a defect in the product; "give me the address"
    // reads as the one thing standing between them and what they asked for.
    expect(chatOutcomeReasonKey({ reason: 'unvouched_recipient', status: 'rejected' }))
      .toBe('unvouched_recipient')
  })

  it.each([
    'unvouched_recipient',
    'form_not_saved',
    'incomplete_notification',
    'notification_missing',
    'missing_setting',
  ])('has a written reason in both languages for %s', (reason) => {
    const key = chatOutcomeReasonKey({ reason, status: 'rejected' })

    expect(he.editor.ai_chat.outcomes.reasons[key]).toBeTruthy()
    expect(en.editor.ai_chat.outcomes.reasons[key]).toBeTruthy()
  })
})

describe('notification labels', () => {
  it('names every action the server can report, in both languages', () => {
    // The server sends the action identifier; the Hebrew for it lives here. A
    // missing entry falls back to a generic phrase, so the failure is a change
    // row that says nothing rather than an error anyone would notice.
    const actions = [
      'set_owner_notification',
      'set_respondent_confirmation',
      'pause_notifications',
      'resume_notifications',
      'fallback',
    ]

    for (const action of actions) {
      expect(he.editor.ai_chat.notification_groups[action]).toBeTruthy()
      expect(en.editor.ai_chat.notification_groups[action]).toBeTruthy()
    }
  })

  it('has a line for a notification change and for saying it is already saved', () => {
    for (const lang of [he, en]) {
      expect(lang.editor.ai_chat.changes.notifications).toContain('{name}')
      expect(lang.editor.ai_chat.changes.notification_saved).toBeTruthy()
    }
  })
})
