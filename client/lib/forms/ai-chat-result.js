import { captureChatSettings } from '~/lib/forms/ai-chat-settings.js'
import { signingRoundHistory } from '~/lib/forms/ai-chat-signing-round.js'
import { requestHistory } from '~/lib/forms/ai-chat-requests.js'

const OUTCOME_STATUSES = new Set(['applied', 'no_change', 'rejected'])
const EXECUTION_STATUSES = new Set(['changed', 'partial', 'blocked', 'no_change', 'pending_confirmation', 'answer', 'plan', 'link_ready', 'rows_ready'])
const VALIDATION_STATUSES = new Set(['passed', 'preexisting_errors', 'rejected'])

/** The outcome action of a personal prefilled link, and of a value kept out of a field default. */
export const PREFILL_LINK_ACTION = 'prefill_link'
export const PREFILL_DEFAULT_ACTION = 'prefill_default'

// The most a turn can carry: `FormChatOperationSchemas::MAX_PREFILL_LINKS` and
// `MAX_PREFILL_FIELDS`. Anything past them did not come from this server.
const MAX_PREFILL_LINKS = 5
const MAX_PREFILL_FIELDS = 20

/** Every caveat the executor can attach to a turn's links. */
export const PREFILL_NOTICE_CODES = new Set([
  'values_visible', 'form_not_published', 'form_closed', 'form_password', 'hidden_fields',
  'sensitive_values', 'lock_after_save', 'lock_after_save_required', 'lock_for_everyone',
  'lock_for_everyone_required', 'lock_not_tamper_proof', 'lock_not_tamper_proof_no_flow',
])

// Lock notices describe the change the turn made to the form, so an undone
// turn takes them back with it; the link itself stays valid either way.
export const PREFILL_LOCK_NOTICE_CODES = new Set([
  'lock_after_save', 'lock_after_save_required', 'lock_for_everyone', 'lock_for_everyone_required',
  'lock_not_tamper_proof', 'lock_not_tamper_proof_no_flow',
])

function boundedText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function normalizeChatAnswer(answer) {
  return typeof answer === 'string' && answer.trim() ? answer.trim() : null
}

export function normalizeChatOutcomes(outcomes) {
  if (!Array.isArray(outcomes)) return []

  return outcomes.filter(outcome => outcome && OUTCOME_STATUSES.has(outcome.status)).map((outcome, index) => ({
    operation_index: Number.isInteger(outcome.operation_index) ? outcome.operation_index : index,
    action: typeof outcome.action === 'string' ? outcome.action : '',
    ref: typeof outcome.ref === 'string' ? outcome.ref : null,
    status: outcome.status,
    reason: typeof outcome.reason === 'string' ? outcome.reason : null,
    id: typeof outcome.id === 'string' || typeof outcome.id === 'number' ? outcome.id : null,
    name: typeof outcome.name === 'string' ? outcome.name : '',
    changed_keys: Array.isArray(outcome.changed_keys) ? outcome.changed_keys.filter(key => typeof key === 'string') : [],
    // What a refused personal link needs to say: the field it stopped at, the
    // value that did not fit, and the options that would have.
    ...(typeof outcome.field === 'string' && outcome.field ? { field: outcome.field.slice(0, 120) } : {}),
    ...(typeof outcome.value === 'string' && outcome.value ? { value: outcome.value.slice(0, 200) } : {}),
    ...(Array.isArray(outcome.options) && outcome.options.length
      ? { options: outcome.options.filter(option => typeof option === 'string' && option).slice(0, 30).map(option => option.slice(0, 120)) }
      : {}),
  }))
}

/**
 * The personal prefilled links a turn prepared, or an empty list.
 *
 * Built by the server from the saved form; the client only shows them. A link
 * is only kept when it is a web address — it is rendered as something to open
 * and to paste into a message, so anything else is dropped rather than shown.
 */
export function normalizeChatPrefillLinks(value) {
  if (!Array.isArray(value)) return []

  return value.flatMap((link) => {
    if (!link || typeof link !== 'object' || typeof link.url !== 'string') return []
    let url
    try {
      url = new URL(link.url)
    } catch {
      return []
    }
    if (!['https:', 'http:'].includes(url.protocol)) return []

    const fields = (Array.isArray(link.fields) ? link.fields : []).slice(0, MAX_PREFILL_FIELDS).flatMap(field => (
      field && typeof field === 'object' && typeof field.name === 'string'
        ? [{
            id: typeof field.id === 'string' || typeof field.id === 'number' ? String(field.id) : '',
            name: boundedText(field.name, 120),
            type: boundedText(field.type, 40),
            value: boundedText(field.value, 500),
            locked: field.locked === true,
          }]
        : []
    ))

    return [{ recipient: boundedText(link.recipient, 80), url: link.url, fields }]
  }).slice(0, MAX_PREFILL_LINKS)
}

// The most rows and columns a turn can carry: `FormChatOperationSchemas`'s
// MAX_BATCH_FILL_ROWS and the list's column cap.
const MAX_BATCH_FILL_ROWS = 200
const MAX_BATCH_FILL_COLUMNS = 30

/** Every caveat the executor can attach to rows for the batch fill list. */
export const BATCH_FILL_NOTICE_CODES = new Set([
  'too_many_rows', 'card_numbers_removed', 'sensitive_values', 'fields_skipped', 'list_would_overflow',
])

const BATCH_FILL_CELL_PROBLEMS = new Set(['invalid_value', 'invalid_option', 'ambiguous_option', 'unsupported_field', 'too_long'])

function batchFillValue(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') return value.slice(0, 2000)
  if (Array.isArray(value)) return value.filter(item => typeof item === 'string').slice(0, 50).map(item => item.slice(0, 500))
  return null
}

/**
 * Rows a turn prepared for the form's batch fill list, or null.
 *
 * A proposal, never saved: the card under the reply adds them to the list, or
 * replaces it with them, when the owner presses one of its buttons. Only the
 * columns the server named, the values it read and the caveats it knows how
 * to say are kept.
 */
export function normalizeChatBatchFill(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.rows) || !Array.isArray(value.columns)) return null
  const columns = value.columns.filter(id => typeof id === 'string' && id).slice(0, MAX_BATCH_FILL_COLUMNS)
  if (!columns.length) return null
  const allowed = new Set(columns)
  const fields = (Array.isArray(value.fields) ? value.fields : []).flatMap(field => (
    field && typeof field === 'object' && allowed.has(field.id)
      ? [{ id: field.id, name: boundedText(field.name, 120), type: boundedText(field.type, 40) }]
      : []
  ))
  const rows = value.rows.slice(0, MAX_BATCH_FILL_ROWS).flatMap((row) => {
    if (!row || typeof row !== 'object' || !row.values || typeof row.values !== 'object') return []
    const values = {}
    for (const id of columns) {
      if (!(id in row.values)) continue
      const cell = batchFillValue(row.values[id])
      if (cell !== null && cell !== '') values[id] = cell
    }
    if (!Object.keys(values).length) return []
    const problems = {}
    for (const [id, reason] of Object.entries(row.problems && typeof row.problems === 'object' ? row.problems : {})) {
      if (allowed.has(id) && BATCH_FILL_CELL_PROBLEMS.has(reason)) problems[id] = reason
    }
    return [{ key: typeof row.key === 'string' ? row.key.slice(0, 64) : null, values, problems }]
  })
  if (!rows.length) return null
  const notices = (Array.isArray(value.notices) ? value.notices : []).flatMap(notice => (
    notice && typeof notice === 'object' && BATCH_FILL_NOTICE_CODES.has(notice.code)
      ? [{
          code: notice.code,
          count: Number.isSafeInteger(notice.count) ? notice.count : null,
          max: Number.isSafeInteger(notice.max) ? notice.max : null,
          rows: Array.isArray(notice.rows) ? notice.rows.filter(Number.isSafeInteger).slice(0, 50) : [],
          fields: Array.isArray(notice.fields) ? notice.fields.filter(field => typeof field === 'string').slice(0, 30).map(field => field.slice(0, 120)) : [],
        }]
      : []
  ))
  const list = value.list && typeof value.list === 'object' ? value.list : {}
  // The server's names, or the card's own when a transcript is restored.
  const newColumns = Array.isArray(value.new_columns) ? value.new_columns : value.newColumns
  const maxRows = list.max_rows ?? list.maxRows
  const path = typeof value.path === 'string' && /^\/forms\/[^/?#]+\/show\/batch-fill$/.test(value.path) ? value.path : null
  return {
    rows,
    columns,
    newColumns: (Array.isArray(newColumns) ? newColumns : []).filter(id => allowed.has(id)),
    fields,
    notices,
    list: {
      exists: list.exists === true,
      rows: Number.isSafeInteger(list.rows) ? list.rows : 0,
      maxRows: Number.isSafeInteger(maxRows) ? maxRows : 1000,
    },
    path,
    status: ['added', 'replaced'].includes(value.status) ? value.status : null,
  }
}

/** The caveats that go with a turn's links, each one the server knows how to say. */
export function normalizeChatPrefillNotices(value) {
  if (!Array.isArray(value)) return []

  return value.flatMap(notice => (
    notice && typeof notice === 'object' && PREFILL_NOTICE_CODES.has(notice.code)
      ? [{
          code: notice.code,
          fields: Array.isArray(notice.fields)
            ? notice.fields.filter(field => typeof field === 'string' && field).slice(0, MAX_PREFILL_FIELDS).map(field => field.slice(0, 120))
            : [],
        }]
      : []
  ))
}

export function normalizeChatExecution(execution) {
  const counts = execution?.counts
  if (!execution || typeof execution !== 'object' || Array.isArray(execution)
    || execution.contract_version !== 1
    || !EXECUTION_STATUSES.has(execution.status)
    || !counts || typeof counts !== 'object' || Array.isArray(counts)
    || ![...OUTCOME_STATUSES].every(status => Number.isSafeInteger(counts[status]) && counts[status] >= 0)
    || (Object.hasOwn(execution, 'validation') && !VALIDATION_STATUSES.has(execution.validation))) {
    return null
  }

  return {
    contract_version: 1,
    status: execution.status,
    counts: Object.fromEntries([...OUTCOME_STATUSES].map(status => [status, counts[status]])),
    reason_codes: Array.isArray(execution.reason_codes) ? execution.reason_codes.filter(reason => typeof reason === 'string') : [],
    ...(VALIDATION_STATUSES.has(execution.validation) ? { validation: execution.validation } : {}),
    // Completion describes generation, never a successful form save.
    persistence: 'not_observed',
  }
}

export function normalizeChatLimitations(limitations) {
  return Array.isArray(limitations)
    ? [...new Set(limitations.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))]
    : []
}

/**
 * What a whole-file import brought in, or null when the turn imported nothing.
 *
 * An import copies the owner's own form, so it is applied even when it lands
 * above the plan's field cap; the cap is enforced where the form is saved.
 * `over_limit` is the server's count at the time, which the editor rechecks
 * against the form as it stands before saying anything about it.
 */
export function normalizeChatDocumentImport(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const count = key => (Number.isSafeInteger(value[key]) && value[key] >= 0 ? value[key] : null)
  const imported = count('imported')
  if (imported === null) return null
  const fields = count('fields') ?? 0
  const limit = count('limit')

  return {
    imported,
    fields,
    limit,
    over_limit: value.over_limit === true && imported > 0 && limit !== null && fields > limit,
    pages_read: count('pages_read'),
    pages_total: count('pages_total'),
  }
}

export function canApplyChatResult(result) {
  return !result.execution || ['changed', 'partial', 'pending_confirmation'].includes(result.execution.status)
}

/** Only state that a chat turn can replace; first-save identity changes are not edits. */
export function captureChatFormState(form) {
  return JSON.parse(JSON.stringify({
    title: form?.title || '',
    properties: Array.isArray(form?.properties) ? form.properties : [],
    presentation_style: form?.presentation_style || 'classic',
    size: form?.size ?? null,
    settings: form?.settings ?? null,
    // The form-level settings the assistant can change. Without them a turn
    // that only recoloured the form compares equal to the form before it, so
    // `applyTurn` reports "nothing changed" and an open confirmation never
    // notices the edit underneath it.
    form_settings: captureChatSettings(form),
  }))
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])]))
  }
  return value
}

export function sameChatFormState(form, snapshot) {
  return sameCapturedChatState(captureChatFormState(form), snapshot)
}

/**
 * Compare two already-captured states.
 *
 * Separate from `sameChatFormState` because a caller that is predicting the
 * result of an edit holds a *state*, not a form, and re-capturing one would
 * read form keys off a shape that does not have them — which reads as "every
 * setting is unset" and makes an unrelated change look like a reset.
 */
export function sameCapturedChatState(state, snapshot) {
  return Boolean(state) && Boolean(snapshot)
    && JSON.stringify(stableValue(state)) === JSON.stringify(stableValue(snapshot))
}

const REASON_KEYS = {
  field_locked: 'locked',
  locked: 'locked',
  field_not_found: 'missing_field',
  target_not_found: 'missing_field',
  unknown_ref: 'missing_field',
  unsupported_action: 'unsupported',
  unsupported_field_type: 'unsupported',
  unsupported_setting: 'unsupported',
  unsupported_date_granularity: 'unsupported',
  unsupported_date_mode: 'unsupported',
  plan_feature_unavailable: 'plan',
  feature_not_available: 'plan',
  plan_feature_disabled: 'plan',
  repeatable_groups_disabled: 'plan',
  no_effective_change: 'no_change',
  identical_value: 'unchanged',
  already_matches: 'unchanged',
  title_too_long: 'title_too_long',
  rename_too_long: 'title_too_long',
  invalid_operation: 'invalid',
  invalid_value: 'invalid',
  unknown_action: 'unsupported',
  invalid_anchor: 'missing_field',
  invalid_block: 'invalid',
  conflicting_operations: 'conflict',
  unsupported_type: 'unsupported',
  invalid_setting: 'invalid',
  otp_explicit_request_required: 'otp_explicit_request_required',
  unvouched_url: 'unvouched_url',
  capability_unavailable: 'plan',
  setting_not_applied: 'no_change',
  invalid_formula: 'invalid_formula',
  field_limit: 'field_limit',
  protected_value: 'protected_value',
  conditional_logic_failed: 'conditional_logic',
  conditional_logic_not_applied: 'conditional_logic',
  invalid_logic: 'conditional_logic',
  intent_conflict: 'conflict',
  invalid_form: 'invalid_form',
  unsupported_nested_edit: 'nested_edit',
  invalid_selection_limits: 'selection_limits',
  // Field settings only the chat writes: the field cannot remember a value as
  // it stands (hidden, disabled, multi-line…), or the mask is not a pattern.
  remember_not_eligible: 'remember_not_eligible',
  invalid_input_mask: 'invalid_input_mask',
  field_setting_not_applicable: 'field_setting_not_applicable',

  // A signing round the owner confirms. Each is said in full, with the
  // address, the question or the plan's cap, by `chatSigningProblem`; these
  // are the shorter lines for anywhere that reads a reason code alone.
  signing_form_not_saved: 'signing_round',
  signing_step_limit: 'plan',
  signing_too_many_steps: 'signing_round',
  signing_unknown_step: 'signing_round',
  signing_no_recipient: 'signing_round',
  signing_invalid_email: 'signing_round',
  signing_unknown_field: 'missing_field',
  signing_field_not_saved: 'signing_round',
  signing_field_not_email: 'signing_round',
  signing_needs_actionable: 'signing_round',
  signing_document_unsupported: 'signing_round',
  signing_round_parallel: 'signing_round',
  signing_round_unchanged: 'unchanged',

  // A connection from a pasted address, and whether the form is open. Said
  // in full by `chatRequestProblem`; these are the short lines.
  integration_form_not_saved: 'form_not_saved',
  integration_unvouched_url: 'invalid',
  integration_invalid_url: 'invalid',
  integration_wrong_service: 'invalid',
  integration_exists: 'unchanged',
  lifecycle_unvouched_password: 'invalid',
  lifecycle_invalid_date: 'invalid',
  lifecycle_date_past: 'invalid',
  lifecycle_unchanged: 'unchanged',
  numbering_unknown_field: 'missing_field',
  numbering_invalid_value: 'invalid',
  numbering_unchanged: 'unchanged',
  numbering_requires_confirmation: 'numbering_requires_confirmation',

  // The emails a form sends. Each of these is its own line rather than folded
  // into `invalid`, because every one of them is something the owner can act
  // on and none of them is a defect: an address they still have to give us, a
  // form they still have to save, a notification that was never there to stop.
  unvouched_recipient: 'unvouched_recipient',
  form_not_saved: 'form_not_saved',
  incomplete_notification: 'incomplete_notification',
  notification_missing: 'notification_missing',
  duplicate_notification: 'conflict',
  missing_setting: 'missing_setting',

  // Personal prefilled links. Each refused link is said in full, with the
  // recipient and the field, by `chatPrefillProblem`; these are the shorter
  // lines for anywhere that reads a reason code alone.
  link_form_not_saved: 'prefill_link',
  link_field_not_saved: 'prefill_link',
  link_unknown_field: 'prefill_link',
  link_unsupported_field: 'prefill_link',
  link_invalid_value: 'prefill_link',
  link_invalid_option: 'prefill_link',
  link_ambiguous_option: 'prefill_link',
  link_card_number: 'prefill_link',
  link_no_values: 'prefill_link',
  link_conflicting_values: 'prefill_link',
  link_too_long: 'prefill_link',
  link_too_many_recipients: 'prefill_link',
  lock_conflicts_logic: 'lock_conflicts_logic',
  recipient_value_not_default: 'recipient_value_not_default',
}

/**
 * The full sentence for a refused personal link, or a value kept out of a
 * field's default: which recipient, which field, and what would fix it.
 *
 * Returns null for every other outcome, which the generic reason line covers.
 *
 * @param {object} outcome a normalized outcome
 * @param {Function} t the i18n translator
 * @returns {string|null}
 */
export function chatPrefillProblem(outcome, t) {
  if (outcome?.status !== 'rejected') return null

  if (outcome.action === PREFILL_DEFAULT_ACTION) {
    return t('editor.ai_chat.prefill_links.reasons.recipient_value_not_default', { field: outcome.name || '' })
  }
  if (outcome.reason === 'lock_conflicts_logic') {
    return t('editor.ai_chat.prefill_links.reasons.lock_conflicts_logic', { field: outcome.name || '' })
  }
  if (outcome.action !== PREFILL_LINK_ACTION || !outcome.reason) return null

  const key = `editor.ai_chat.prefill_links.reasons.${outcome.reason}`
  const params = {
    recipient: outcome.name || t('editor.ai_chat.prefill_links.recipient_fallback'),
    field: outcome.field || '',
    value: outcome.value || '',
    options: (outcome.options || []).join(', '),
  }
  const sentence = t(key, params)

  return sentence === key ? t('editor.ai_chat.prefill_links.reasons.generic', params) : sentence
}

/**
 * Which of a turn's change entries the transcript may show.
 *
 * Almost all of them describe an edit the client is about to apply, so a turn
 * that held its edits back for a confirmation, or whose result arrived against
 * a form that has since moved on, must not list them: the owner would read a
 * receipt for work that never landed.
 *
 * Notifications are the exception, and the only one. They were written to the
 * database before this reply was assembled — no confirmation gates them and no
 * staleness undoes them — so withholding them would be the same lie in the
 * other direction: an email the form now sends, with nothing anywhere saying
 * so.
 */
export function visibleChatChanges(result, { snapshot, confirmation, canApply }) {
  const saved = result.changes.filter(change => change.type === 'notifications')

  if (confirmation?.properties || !canApply) return saved
  if (snapshot) return result.changes

  return [...saved, ...result.changes.filter(change => ['refused', 'rename_too_long'].includes(change.type))]
}

export function chatOutcomeReasonKey(outcome) {
  return Object.hasOwn(REASON_KEYS, outcome?.reason)
    ? REASON_KEYS[outcome.reason]
    : (outcome?.status === 'no_change' ? 'no_change' : 'rejected')
}

/** Generated operations and local application are separate facts, including after reload. */
export function chatOutcomeHistory(message) {
  if (!message.execution && !message.outcomes?.length && !message.applicationStatus && !message.signingRound && !message.requests?.length) return ''

  const application = message.rolledBack ? 'reverted' : message.applicationStatus || 'unknown'
  const lines = [
    `Generation: ${message.execution?.status || 'unknown'}; editor application: ${application}; confirmation: ${message.confirmation?.status || 'none'}; save: unverified${message.restored ? '; restored history, current form is authoritative' : ''}.`,
  ]
  if (VALIDATION_STATUSES.has(message.execution?.validation)) {
    lines.push(`Field validation: ${message.execution.validation}.`)
  }
  if (message.execution?.counts) {
    const counts = message.execution.counts
    lines.push(`Generated operations: prepared=${counts.applied}, no_change=${counts.no_change}, rejected=${counts.rejected}.`)
  }
  // Ahead of the operations, which are cut first: a copied form is one
  // operation per question, and forty of them would otherwise push out the
  // pages that were never read.
  const documentImport = normalizeChatDocumentImport(message.documentImport)
  if (documentImport) {
    lines.push(`Document import: questions=${documentImport.imported}; form fields=${documentImport.fields}; plan field cap=${documentImport.limit ?? 'none'}${documentImport.over_limit ? ' (over the cap: the form cannot be saved until the owner upgrades or removes fields)' : ''}; pages read=${documentImport.pages_read ?? 'unknown'} of ${documentImport.pages_total ?? 'unknown'}.`)
  }
  for (const limitation of normalizeChatLimitations(message.limitations)) {
    lines.push(`Limitation: ${limitation}`)
  }
  // Who each personal link was for and what it carries, so the next turn can
  // answer "and the same for Yossi" — never the address itself, which is the
  // card's to hold, and never a claim that it was sent: the owner sends it.
  const links = normalizeChatPrefillLinks(message.prefillLinks)
  if (links.length) {
    const described = links.map((link) => {
      const fields = link.fields.map(field => `${field.name}=${field.value}${field.locked && !message.rolledBack ? ' (locked)' : ''}`)
      return `${link.recipient || 'recipient'}: ${fields.join(', ')}`
    })
    lines.push(`Personal links prepared, not sent (the owner copies and sends them): ${described.join('; ')}.`)
  }
  // Rows for the batch fill list, and whether the owner added them — never
  // the rows themselves, which the card holds, and never a claim that a
  // response was created: batch fill does that on its own tab.
  const batchFill = normalizeChatBatchFill(message.batchFill)
  if (batchFill) {
    const outcome = batchFill.status === 'added'
      ? 'the owner added them to the list'
      : batchFill.status === 'replaced' ? 'the owner replaced the list with them' : 'not saved yet'
    lines.push(`Batch fill rows prepared for the list (${outcome}): ${batchFill.rows.length} rows, columns ${batchFill.fields.map(field => field.name).join(', ')}.`)
  }
  // What became of a proposed signing round, so a later "and add Yossi too"
  // builds on the round that exists, not on one that was never saved.
  const signing = signingRoundHistory(message.signingRound)
  if (signing) lines.push(signing)
  for (const request of message.requests || []) lines.push(requestHistory(request))
  const outcomes = normalizeChatOutcomes(message.outcomes)
    .sort((a, b) => Number(a.status === 'applied') - Number(b.status === 'applied'))
  for (const outcome of outcomes) {
    lines.push(`Operation ${outcome.operation_index}: ${outcome.action} ${outcome.name || outcome.ref || outcome.id || ''}; generated=${outcome.status}; reason=${outcome.reason || 'none'}; changed_keys=${outcome.changed_keys.join(',')}`)
  }
  return lines.join('\n').slice(0, 1500)
}
