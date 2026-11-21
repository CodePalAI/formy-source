import { beforeEach, describe, expect, it } from 'vitest'
import {
  chatSigningProblem,
  editorProposals,
  normalizeChatSigningRound,
  restoreSigningRound,
  sameSigningRound,
  serializeSigningRound,
  signingRecipientText,
  signingRoundFrom,
  signingRoundHistory,
  signingRoundPayload,
} from '~/lib/forms/ai-chat-signing-round'
import { chatOutcomeHistory } from '~/lib/forms/ai-chat-result'
import { loadTranscript, saveTranscript } from '~/lib/forms/ai-chat-transcript'

/**
 * A signing round arrives from the server as a proposal. The client shows it,
 * asks, and on a yes sends it to the builder's endpoint — never a value it
 * worked out itself, never over a round that changed since, and never as
 * something done before the owner said so.
 */

const savedStep = {
  id: 11, routing_order: 1, action: 'approve', assignment_mode: 'fixed', assigned_email: 'dana@example.com',
  assigned_name: 'דנה', assigned_field_id: null, assigned_locale: null, delivery_channel: 'whatsapp',
  assigned_phone: '+972521234567', assigned_phone_field_id: null, label: null, can_request_changes: true,
  require_identity_verification: true, reminder_after_hours: 24, expires_after_hours: null,
}

const proposal = (overrides = {}) => ({
  action: 'set_signing_round',
  form_id: 42,
  basis: { revision: 7, enabled: true, notify_respondent: true, start_conditions: null, steps: [savedStep] },
  enabled: true,
  notify_respondent: true,
  start_conditions: null,
  steps: [
    { ...savedStep, action: 'sign', display: { action: 'sign', label: null, name: 'דנה', email: 'dana@example.com', field: null, me: false, respondent: false } },
    {
      id: null, routing_order: 2, action: 'cc', assignment_mode: 'fixed', assigned_email: 'owner@example.com',
      assigned_name: null, assigned_field_id: null, assigned_locale: null, delivery_channel: 'email',
      assigned_phone: null, assigned_phone_field_id: null, label: 'עותק', can_request_changes: true,
      require_identity_verification: false, reminder_after_hours: null, expires_after_hours: null,
      display: { action: 'cc', label: 'עותק', name: null, email: 'owner@example.com', field: null, me: true, respondent: false },
    },
  ],
  removed: [],
  metered: true,
  ...overrides,
})

const t = (key: string, params?: Record<string, unknown>) => `${key}${params ? JSON.stringify(params) : ''}`

describe('a signing round in the chat contract', () => {
  beforeEach(() => localStorage.clear())

  it('keeps a well-formed proposal, and tells it apart from the editor\'s own proposals', () => {
    const proposals = [{ action: 'set_presentation_style', style: 'focused' }, proposal()]
    const round = signingRoundFrom(proposals)

    expect(round?.formId).toBe(42)
    expect(round?.steps.map(step => step.action)).toEqual(['sign', 'cc'])
    expect(round?.metered).toBe(true)
    expect(editorProposals(proposals)).toEqual([{ action: 'set_presentation_style', style: 'focused' }])
  })

  it('refuses a proposal that could not have come from the server, so no card offers it', () => {
    expect(normalizeChatSigningRound(proposal({ form_id: 'x' }))).toBeNull()
    expect(normalizeChatSigningRound(proposal({ basis: { revision: 0, steps: [] } }))).toBeNull()
    expect(normalizeChatSigningRound(proposal({ steps: [{ action: 'delete', assignment_mode: 'fixed', display: {} }] }))).toBeNull()
    expect(normalizeChatSigningRound(proposal({ steps: [{ ...savedStep, display: null }] }))).toBeNull()
    expect(normalizeChatSigningRound(proposal({ steps: [{ ...savedStep, id: 'eleven', display: { action: 'approve' } }] }))).toBeNull()
  })

  it('sends the builder exactly the proposed round, without the card\'s own words', () => {
    const payload = signingRoundPayload(normalizeChatSigningRound(proposal()), 9)

    expect(payload.expected_revision).toBe(9)
    expect(payload.signing_flow_enabled).toBe(true)
    expect(payload.steps).toHaveLength(2)
    expect(payload.steps[0]).toMatchObject({ id: 11, routing_order: 1, action: 'sign', delivery_channel: 'whatsapp', reminder_after_hours: 24 })
    // A new step carries no id at all, and no step carries what the card shows.
    expect(Object.hasOwn(payload.steps[1], 'id')).toBe(false)
    expect(payload.steps.some(step => Object.hasOwn(step, 'display'))).toBe(false)
  })

  it('keeps a step optional only where a blank answer can skip it, and shows it on the card', () => {
    const fromField = {
      ...savedStep, id: 12, routing_order: 2, action: 'sign', assignment_mode: 'from_field', assigned_email: null,
      assigned_field_id: 'partner-email', delivery_channel: 'email', assigned_phone: null, is_optional: true,
      display: { action: 'sign', label: null, name: null, email: null, field: 'מייל השותף', me: false, respondent: false, optional: true },
    }
    const round = normalizeChatSigningRound(proposal({
      steps: [{ ...proposal().steps[0], is_optional: true }, fromField],
    }))

    expect(round?.steps.map(step => step.is_optional)).toEqual([false, true])
    expect(round?.steps.map(step => step.display.optional)).toEqual([false, true])
    expect(signingRoundPayload(round, 9).steps.map(step => step.is_optional)).toEqual([false, true])
  })

  it('saves only over the round it was prepared against, whatever the revision now says', () => {
    const round = normalizeChatSigningRound(proposal())
    const current = { definition_revision: 12, signing_flow_enabled: true, notify_respondent: true, start_conditions: null, steps: [{ ...savedStep }] }

    expect(sameSigningRound(current, round?.basis)).toBe(true)
    expect(sameSigningRound({ ...current, steps: [{ ...savedStep, assigned_email: 'yossi@example.com' }] }, round?.basis)).toBe(false)
    expect(sameSigningRound({ ...current, signing_flow_enabled: false }, round?.basis)).toBe(false)
    expect(sameSigningRound({ ...current, steps: [] }, round?.basis)).toBe(false)
  })

  it('says why a requested round was refused, with the address, the question or the cap', () => {
    const problem = (reason: string, extra = {}) => chatSigningProblem({ action: 'set_signing_round', status: 'rejected', reason, ...extra }, t)

    expect(problem('signing_step_limit', { value: '3' })).toBe('editor.ai_chat.signing_round.reasons.signing_step_limit{"field":"","value":"3","limit":"3"}')
    // With the plan that would take the round, by its name on the pricing page.
    expect(problem('signing_step_limit', { value: '3', field: 'lite' }))
      .toBe('editor.ai_chat.signing_round.reasons.signing_step_limit_plan{"limit":"3","plan":"dashboard.workspace.plan_badge.lite"}')
    expect(problem('unvouched_recipient', { value: 'ohad@example.com' })).toContain('ohad@example.com')
    expect(problem('signing_field_not_saved', { field: 'אימייל המנהל' })).toContain('אימייל המנהל')
    // Other actions keep their own lines.
    expect(chatSigningProblem({ action: 'set_owner_notification', status: 'rejected', reason: 'unvouched_recipient' }, t)).toBeNull()
  })

  it('names each person the way the owner knows them', () => {
    expect(signingRecipientText({ action: 'cc', email: 'owner@example.com', me: true, field: null }, t))
      .toBe('editor.ai_chat.signing_round.recipient_me{"email":"owner@example.com"}')
    expect(signingRecipientText({ action: 'approve', email: null, field: 'אימייל המנהל', me: false }, t))
      .toBe('editor.ai_chat.signing_round.recipient_field{"field":"אימייל המנהל"}')
    expect(signingRecipientText({ action: 'sign', name: 'דנה', email: 'dana@example.com', field: null, me: false }, t))
      .toBe('editor.ai_chat.signing_round.recipient_named{"name":"דנה","email":"dana@example.com"}')
  })

  it('tells the next turn what became of the round, and never that it was saved before it was', () => {
    const round = { ...normalizeChatSigningRound(proposal()), status: 'pending' }

    expect(signingRoundHistory(round)).toContain('waiting for the owner\'s confirmation; nothing saved yet')
    expect(signingRoundHistory({ ...round, status: 'applied' })).toContain('the owner confirmed it and it is saved')
    expect(signingRoundHistory({ ...round, status: 'declined' })).toContain('the round did not change')
    expect(chatOutcomeHistory({ role: 'assistant', signingRound: round })).toContain('1 sign dana@example.com, 2 cc the owner')
  })

  it('survives a reload as the decision it was, and a question left open comes back closed', () => {
    const round = normalizeChatSigningRound(proposal())
    saveTranscript(42, [
      { id: 1, role: 'user', content: 'אני חותם אחרי הלקוח' },
      { id: 2, role: 'assistant', content: 'ממתין לאישור', signingRound: { ...round, status: 'pending' } },
      { id: 3, role: 'assistant', content: 'נשמר', signingRound: { ...round, status: 'applied' } },
    ])

    const [, pending, applied] = loadTranscript(42)
    expect(pending.signingRound.status).toBe('expired')
    expect(pending.signingRound.restored).toBe(true)
    expect(pending.signingRound.basis).toBeNull()
    expect(applied.signingRound.status).toBe('applied')
    expect(applied.signingRound.steps.map((step: { display: { action: string } }) => step.display.action)).toEqual(['sign', 'cc'])
    // Nothing that would carry it out is stored.
    expect(JSON.stringify(serializeSigningRound({ ...round, status: 'pending' }))).not.toContain('expected_revision')
    expect(restoreSigningRound({ status: 'saving', steps: [] })?.status).toBe('expired')
  })
})
