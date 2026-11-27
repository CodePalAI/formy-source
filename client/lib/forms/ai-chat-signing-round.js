/**
 * A signing round the assistant prepared and the owner has to confirm.
 *
 * The server builds the proposal from the round the form has saved — who
 * each step goes to, in order, which steps it keeps and which it removes —
 * and the client never computes one. What the client does is the part only
 * it can do: show it, ask, and on a yes send it to the endpoint the signing
 * builder saves with, so the round goes through the same validation, the same
 * plan checks and the same revision check as one built by hand.
 *
 * Nothing about a proposal is trusted beyond its shape. Every value is
 * re-validated by that endpoint; this module only refuses what could not have
 * come from the server, so a malformed card is never shown with a button on
 * it.
 */

export const SIGNING_ROUND_ACTION = 'set_signing_round'

export const SIGNING_ROUND_STATUSES = new Set(['pending', 'saving', 'applied', 'declined', 'expired', 'failed'])

const ACTIONS = new Set(['sign', 'approve', 'acknowledge', 'cc'])
const MODES = new Set(['fixed', 'from_field', 'recipient'])
const CHANNELS = new Set(['email', 'sms', 'whatsapp'])
const MAX_STEPS = 30
const PLAN_TIERS = new Set(['lite', 'basic', 'pro', 'enterprise'])

// What the builder's endpoint reads for a step, and nothing else.
const STEP_KEYS = [
  'id', 'routing_order', 'action', 'assignment_mode', 'assigned_email', 'assigned_name', 'assigned_field_id',
  'assigned_locale', 'delivery_channel', 'assigned_phone', 'assigned_phone_field_id', 'label',
  'can_request_changes', 'require_identity_verification', 'is_optional', 'stamp', 'reminder_after_hours', 'expires_after_hours',
]
const STAMP_MODES = new Set(['optional', 'required'])

/** The signing-round outcomes the server can refuse a request with. */
export const SIGNING_ROUND_REASONS = new Set([
  'signing_form_not_saved', 'signing_step_limit', 'signing_too_many_steps', 'signing_unknown_step',
  'signing_no_recipient', 'signing_invalid_email', 'unvouched_recipient', 'signing_unknown_field',
  'signing_field_not_saved', 'signing_field_not_email', 'signing_needs_actionable',
  'signing_document_unsupported', 'signing_round_parallel', 'signing_round_unchanged',
])

function text(value, max = 120) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** One row the card shows: who, and what is asked of them. */
export function normalizeSigningRoundDisplay(value) {
  if (!isPlainObject(value) || !ACTIONS.has(value.action)) return null

  return {
    action: value.action,
    label: text(value.label),
    name: text(value.name),
    email: text(value.email, 255),
    field: typeof value.field === 'string' ? value.field.slice(0, 120) : null,
    me: value.me === true,
    respondent: value.respondent === true,
    optional: value.optional === true,
    stamp: value.stamp === true,
  }
}

function normalizeStep(value, index) {
  if (!isPlainObject(value) || !ACTIONS.has(value.action) || !MODES.has(value.assignment_mode)) return null
  const display = normalizeSigningRoundDisplay(value.display)
  if (!display) return null

  const step = {}
  for (const key of STEP_KEYS) step[key] = Object.hasOwn(value, key) ? value[key] : null
  if (step.id !== null && !Number.isSafeInteger(step.id)) return null
  step.routing_order = index + 1
  step.delivery_channel = CHANNELS.has(step.delivery_channel) ? step.delivery_channel : 'email'
  step.can_request_changes = step.can_request_changes !== false
  step.require_identity_verification = step.require_identity_verification === true
  // Only a step addressed from a form answer can be skipped; a stray flag on
  // any other step must never reach the save.
  step.is_optional = step.is_optional === true && step.assignment_mode === 'from_field'
  // A company stamp is asked of a sign step only. Left out when the proposal
  // has no word on it, so the save keeps whatever the step already had.
  if (!Object.hasOwn(value, 'stamp')) delete step.stamp
  else step.stamp = step.action === 'sign' && STAMP_MODES.has(step.stamp) ? step.stamp : 'off'

  return { ...step, display }
}

/**
 * The proposal a turn carried, or null when it carried none worth showing.
 *
 * @param {object} proposal one entry of the turn's `proposals`
 * @returns {object|null}
 */
export function normalizeChatSigningRound(proposal) {
  if (!isPlainObject(proposal) || proposal.action !== SIGNING_ROUND_ACTION) return null
  if (!Number.isSafeInteger(proposal.form_id) || proposal.form_id < 1) return null
  const basis = proposal.basis
  if (!isPlainObject(basis) || !Number.isSafeInteger(basis.revision) || basis.revision < 1
    || !Array.isArray(basis.steps) || !Array.isArray(proposal.steps) || proposal.steps.length > MAX_STEPS) {
    return null
  }

  const steps = proposal.steps.map(normalizeStep)
  if (steps.some(step => step === null)) return null

  return {
    action: SIGNING_ROUND_ACTION,
    formId: proposal.form_id,
    basis: {
      revision: basis.revision,
      enabled: basis.enabled === true,
      notify_respondent: basis.notify_respondent !== false,
      start_conditions: isPlainObject(basis.start_conditions) ? basis.start_conditions : null,
      steps: basis.steps.filter(isPlainObject),
    },
    enabled: proposal.enabled === true && steps.length > 0,
    notifyRespondent: proposal.notify_respondent !== false,
    startConditions: isPlainObject(proposal.start_conditions) ? proposal.start_conditions : null,
    steps,
    removed: (Array.isArray(proposal.removed) ? proposal.removed : [])
      .map(normalizeSigningRoundDisplay)
      .filter(Boolean)
      .slice(0, MAX_STEPS),
    metered: proposal.metered === true,
  }
}

/** The turn's signing-round proposal, if it has one. */
export function signingRoundFrom(proposals) {
  const proposal = (Array.isArray(proposals) ? proposals : []).find(entry => entry?.action === SIGNING_ROUND_ACTION)

  return proposal ? normalizeChatSigningRound(proposal) : null
}

// Requests the owner confirms in a card of their own rather than through the
// editor's confirmation: a round, a connection, the form's lifecycle.
const REQUEST_ACTIONS = new Set([SIGNING_ROUND_ACTION, 'connect_integration', 'set_form_lifecycle'])

/** What the turn asked the editor to apply, the requests with cards of their own aside. */
export function editorProposals(proposals) {
  return (Array.isArray(proposals) ? proposals : []).filter(entry => !REQUEST_ACTIONS.has(entry?.action))
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
  }
  return value
}

function sameValue(left, right) {
  return JSON.stringify(stable(left ?? null)) === JSON.stringify(stable(right ?? null))
}

/**
 * Whether the round the builder's endpoint returns now is still the one the
 * proposal was prepared against. A form saved in between moves the revision
 * without touching the round, so the round is compared, not the number.
 *
 * @param {object} current the `GET /open/forms/{id}/signing-steps` payload
 * @param {object} basis   the proposal's `basis`
 */
export function sameSigningRound(current, basis) {
  if (!isPlainObject(current) || !isPlainObject(basis) || !Array.isArray(current.steps)) return false

  return current.signing_flow_enabled === basis.enabled
    && (current.notify_respondent !== false) === (basis.notify_respondent !== false)
    && sameValue(current.start_conditions, basis.start_conditions)
    && sameValue(current.steps, basis.steps)
}

/** The body the builder's endpoint saves the confirmed round from. */
export function signingRoundPayload(round, revision) {
  return {
    expected_revision: revision,
    signing_flow_enabled: round.enabled,
    notify_respondent: round.notifyRespondent,
    start_conditions: round.startConditions,
    steps: round.steps.map((step) => {
      const payload = {}
      for (const key of STEP_KEYS) {
        // A new step has no id; sending `id: null` would read as one that
        // was looked up and not found.
        if (key === 'id' && step.id === null) continue
        payload[key] = step[key]
      }
      return payload
    }),
  }
}

/**
 * The full sentence for a refused round, or null for any other outcome.
 *
 * @param {object} outcome a normalized outcome
 * @param {Function} t the i18n translator
 */
export function chatSigningProblem(outcome, t) {
  if (outcome?.action !== SIGNING_ROUND_ACTION || outcome.status === 'applied') return null
  if (!SIGNING_ROUND_REASONS.has(outcome.reason)) return null

  // The plan's cap names the first plan that would take the round, when the
  // server knows one.
  if (outcome.reason === 'signing_step_limit' && PLAN_TIERS.has(outcome.field)) {
    return t('editor.ai_chat.signing_round.reasons.signing_step_limit_plan', {
      limit: outcome.value || '',
      plan: t(`dashboard.workspace.plan_badge.${outcome.field}`),
    })
  }

  return t(`editor.ai_chat.signing_round.reasons.${outcome.reason}`, {
    field: outcome.field || '',
    value: outcome.value || '',
    limit: outcome.value || '',
  })
}

/** Who one row goes to, as the card and the transcript say it. */
export function signingRecipientText(row, t) {
  if (!row) return ''
  if (row.respondent) return t('editor.ai_chat.signing_round.recipient_sent_to')
  if (row.field !== null && row.field !== undefined) {
    return t('editor.ai_chat.signing_round.recipient_field', { field: row.field || t('editor.ai_chat.untitled_block') })
  }
  if (row.me) return t('editor.ai_chat.signing_round.recipient_me', { email: row.email || '' })
  if (row.name && row.email) return t('editor.ai_chat.signing_round.recipient_named', { name: row.name, email: row.email })

  return row.email || row.name || ''
}

/**
 * The round as a transcript keeps it: the decision and who it was about,
 * never the payload that would carry it out. A restored question that was
 * still open comes back expired — there is nothing behind it to confirm.
 */
export function serializeSigningRound(round) {
  if (!round || !SIGNING_ROUND_STATUSES.has(round.status)) return null

  return {
    status: round.status === 'saving' ? 'pending' : round.status,
    enabled: round.enabled === true,
    steps: round.steps.map(step => step.display).slice(0, MAX_STEPS),
    removed: round.removed.slice(0, MAX_STEPS),
  }
}

export function restoreSigningRound(entry) {
  if (!isPlainObject(entry) || !SIGNING_ROUND_STATUSES.has(entry.status)) return null
  const rows = value => (Array.isArray(value) ? value : []).map(normalizeSigningRoundDisplay).filter(Boolean).slice(0, MAX_STEPS)

  return {
    action: SIGNING_ROUND_ACTION,
    formId: null,
    basis: null,
    enabled: entry.enabled === true,
    steps: rows(entry.steps).map(display => ({ display })),
    removed: rows(entry.removed),
    metered: false,
    status: ['pending', 'saving'].includes(entry.status) ? 'expired' : entry.status,
    restored: true,
    error: null,
  }
}

/**
 * The line a later turn reads about this one: what was proposed and what the
 * owner did with it, so "and add Yossi too" builds on the round that exists
 * rather than on one that was never saved.
 */
export function signingRoundHistory(round) {
  if (!round) return ''
  const status = round.status === 'saving' ? 'pending' : round.status
  const steps = (round.steps || []).map((step, index) => {
    const row = step.display || {}
    const who = row.respondent ? 'the recipient' : row.field !== null && row.field !== undefined
      ? `the answer to "${row.field}"`
      : row.me ? 'the owner' : row.email || row.name || 'someone'
    return `${index + 1} ${row.action} ${who}`
  })
  const decided = {
    pending: 'waiting for the owner\'s confirmation; nothing saved yet',
    applied: 'the owner confirmed it and it is saved',
    declined: 'the owner declined it; the round did not change',
    expired: 'not confirmed and no longer current; the round did not change',
    failed: 'the owner confirmed it but saving failed; the round did not change',
  }[status] || 'unknown'

  return `Signing round proposed (${round.enabled ? 'on' : 'off'}${steps.length ? `: ${steps.join(', ')}` : ', no steps'}): ${decided}.`
}
