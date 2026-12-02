/**
 * One request in the library chat, as a small state machine. A turn is the
 * person's message and the studio's reply; it is drawn from its phase alone:
 *
 *   sending     the message is on its way
 *   thinking    the studio is working; `steps` say on what
 *   answered    a question was answered (documents, counts, a check to pin)
 *   document    a question about what one or two forms say, from their text,
 *               with the quotes it rests on
 *   clarify     one question back, with suggested answers
 *   unsupported what cannot be done automatically, and the nearest option
 *   plan        a change: a run whose plan is being written or ready
 *   error       the request failed; it can be sent again
 *   cancelled   the person stopped it while it was thinking
 *
 * Pure functions only: the composable owns the requests and the timers.
 */

export const TURN_PHASES = ['sending', 'thinking', 'answered', 'document', 'clarify', 'unsupported', 'plan', 'error', 'cancelled']

/** How often a turn still thinking is read back. */
export const THINKING_POLL_MS = 1200

/**
 * How long a turn is waited for before the client says it failed (408):
 * past the server's own bound on a turn (`studio.chat.budget_seconds`, 240 s,
 * in a job allowed 290 s). By then the server turn has ended, so
 * «ניסיון נוסף» never asks again, and charges again, for a turn still working.
 */
export const THINKING_MAX_SECONDS = 300
export const THINKING_MAX_POLLS = Math.ceil((THINKING_MAX_SECONDS * 1000) / THINKING_POLL_MS)

const PHASE_BY_KIND = { question: 'answered', document: 'document', change: 'plan', clarify: 'clarify', unsupported: 'unsupported' }

export function createTurn({ id, text, scope = null, scopeUnknown = false }) {
  return { id, text, scope, scopeUnknown, phase: 'sending', steps: [], message: null, error: null, turnId: null, edited: false }
}

/** The phase an assistant message puts its turn in. */
export function phaseFor(message) {
  if (!message) return 'error'
  if (message.status === 'thinking' || message.status === 'pending') return 'thinking'
  if (message.status === 'failed') return 'error'
  return PHASE_BY_KIND[message.kind] ?? 'answered'
}

export function applyMessage(turn, message) {
  const phase = phaseFor(message)
  return {
    ...turn,
    phase,
    message,
    steps: message?.steps?.length ? message.steps : turn.steps,
    error: phase === 'error' ? { message: message?.error ?? '', retryable: true } : null,
  }
}

export function applyError(turn, { message = '', retryable = true, cause = null } = {}) {
  return { ...turn, phase: 'error', error: { message, retryable, cause } }
}

/**
 * A queued turn as the server reports it: thinking with its steps, settled
 * with its result, failed, or cancelled.
 */
export function applyTurn(turn, record) {
  if (!record) return turn
  const withId = { ...turn, turnId: record.id }
  if (record.status === 'queued' || record.status === 'running') {
    return { ...withId, phase: 'thinking', steps: record.steps.length ? record.steps : turn.steps }
  }
  if (record.status === 'cancelled') return { ...withId, phase: 'cancelled', steps: record.steps.length ? record.steps : turn.steps }
  if (record.status === 'failed' || !record.result) {
    return { ...withId, phase: 'error', steps: record.steps.length ? record.steps : turn.steps, error: { message: record.error ?? '', retryable: true, cause: null } }
  }
  return applyMessage({ ...withId, steps: record.steps.length ? record.steps : turn.steps }, record.result)
}

/** A question's answer replaced by its edited reading (interpretation chips). */
export function applyRerun(turn, message) {
  return { ...applyMessage(turn, message), edited: true }
}

export function isSettled(turn) {
  return Boolean(turn) && !['sending', 'thinking'].includes(turn.phase)
}

/** The documents a settled turn lights on the map, or null for none. */
export function turnLight(turn) {
  if (!turn || !['answered', 'document'].includes(turn.phase)) return null
  return turn.message?.documentIds?.length ? new Set(turn.message.documentIds) : new Set()
}

/**
 * The wordings answer said as every answer is, its own count first: «517
 * טפסים מזכירים "מספר זהות" ב-6 ניסוחים; 383 מהם משתמשים ביותר מניסוח אחד.»
 * Its subject is the reading's family (its first wording), its wordings those
 * found in a form. `count` formats a number (and may mark it). Null when there
 * is nothing to count: the API's own sentence says so.
 */
export function wordingsHeadline(message, { t, count: format = value => String(value) }) {
  const wordings = (message?.variants ?? []).filter(variant => Number(variant.documents) > 0)
  // The API's own count: its forms' list is cut at a run's limit (2,001)
  const forms = Number(message?.count) || message?.documentIds?.length || 0
  const family = message?.query?.variants_of
  const phrase = String((Array.isArray(family) && family[0]) || wordings[0]?.text || '').trim()
  if (!forms || !wordings.length || !phrase) return null
  const found = t('studio.answer.wordings_found', { count: format(forms), phrase: `\u2068${phrase}\u2069` }, forms)
  const inWordings = t('studio.answer.wordings_in', { count: format(wordings.length) }, wordings.length)
  // One form, or one wording: nothing can mix them, and the sentence ends there
  if (forms === 1 || wordings.length === 1) return `${found} ${inWordings}.`
  const mixed = Number(message?.mixed?.count) || 0
  const mixing = mixed ? t('studio.answer.wordings_mixed', { count: format(mixed) }, mixed) : t('studio.answer.wordings_mixed_none')
  return `${found} ${inWordings}; ${mixing}`
}

/** The run a change opened, once there is one. */
/**
 * What "שמירת השאלה" sends: the turn that asked the question, or, once its
 * reading was edited, the edited reading itself, named with the one folder it
 * was narrowed to (`folderLabel`, e.g. "בתיקייה אבטלה"), so "השאלות שלי" says
 * why its count is not the library's.
 */
export function pinBody(turn, { folderLabel = null } = {}) {
  const check = turn?.message?.check
  if (!check) return null
  if (turn.edited || !(turn.turnId || turn.message?.id)) {
    const folders = check.params?.query?.filters?.folders ?? []
    const label = String(check.label ?? '')
    const named = folders.length === 1 && folderLabel && !label.includes(folders[0])
      ? `${label} · ${folderLabel(folders[0])}`
      : check.label
    return { kind: check.kind, params: check.params, label_he: named }
  }
  return { message_id: turn.turnId ?? turn.message.id }
}

export function turnRunId(turn) {
  return turn?.phase === 'plan' ? (turn.message?.run?.id ?? null) : null
}

/**
 * Turns from a stored conversation: each person's message with the studio's
 * reply that follows it.
 */
export function turnsFromMessages(messages = []) {
  const turns = []
  messages.forEach((message) => {
    if (message.role === 'user') {
      const asked = scopeFromMessage(message)
      turns.push(createTurn({ id: message.id, text: message.text, scope: asked.scope, scopeUnknown: !asked.known }))
      return
    }
    const last = turns[turns.length - 1]
    if (last && !last.message) turns[turns.length - 1] = applyMessage(last, message)
    // A reply with no message of its own before it: what it was asked about is not known, never the library
    else turns.push(applyMessage(createTurn({ id: `${message.id}-turn`, text: '', scopeUnknown: true }), message))
  })
  return turns
}

// --- Scope: what the next message is about --------------------------------------

/**
 * `{ kind: 'all' }`, the library's selection or filter, or the documents an
 * answer found ("בחירת המסמכים האלה"). The answer's scope names the answer it
 * came from, so the chat can say "12 המסמכים מהתשובה".
 */
export function scopeFromAnswer(message) {
  if (!message?.documentIds?.length) return null
  return {
    kind: 'answer',
    documentIds: [...message.documentIds],
    count: message.documentIds.length,
    messageId: message.id,
    label: message.answer || '',
  }
}

export function scopeFromSelection({ documentIds = [], filter = null, count = 0 } = {}) {
  if (documentIds.length) return { kind: 'selection', documentIds: [...documentIds], count: documentIds.length }
  if (filter && Object.keys(filter).length) return { kind: 'filter', filter: { ...filter }, count }
  return null
}

/**
 * How the request behind a run was asked, as a request's scope, to ask it
 * again over the same forms. The API says it in `scope.request`, in POST
 * /chat's own shape: null is the whole library (asked of it on purpose),
 * `{document_ids}` the forms it named, `{filter}` the filter it was asked
 * under. Null here also when that is not known (no forms named, or an older
 * API that only gives the run's filter and none): asked again, the request
 * then covers the whole library, and the page says so.
 */
export function scopeFromRun(run) {
  const scope = run?.scope
  if (!scope || typeof scope !== 'object') return null
  const asked = 'request' in scope ? scope.request : { filter: scope.filter }
  if (!asked || typeof asked !== 'object') return null
  const documentIds = Array.isArray(asked.document_ids) ? asked.document_ids.map(String) : []
  const filter = asked.filter && typeof asked.filter === 'object' && !Array.isArray(asked.filter) ? asked.filter : null
  return scopeFromSelection({ documentIds, filter, count: Number(scope.document_count) || 0 })
}

/**
 * The forms a request was asked about, as the export takes them: its forms,
 * else its filter. Null for a request about the whole library.
 */
export function exportScopeFromRequest(scope) {
  if (scope?.documentIds?.length) {
    return { kind: scope.kind === 'answer' ? 'answer' : 'selected', count: scope.documentIds.length, documentIds: [...scope.documentIds] }
  }
  if (scope?.filter && Object.keys(scope.filter).length) return { kind: 'filtered', count: Number(scope.count) || null, filter: { ...scope.filter } }
  return null
}

/**
 * The scope a person's stored message was asked with, as a turn keeps it, so
 * a reopened conversation asks again over the same forms. The API gives it in
 * POST /chat's own shape: null is the whole library (asked of it on purpose),
 * `{document_ids}` the forms, `{filter}` the filter. A message without it was
 * asked before selections were kept: `known` is false, and that is never read
 * as the library (no forms named is not known either).
 */
export function scopeFromMessage(message) {
  if (!message || !Object.prototype.hasOwnProperty.call(message, 'scope')) return { known: false, scope: null }
  const asked = message.scope
  if (!asked || typeof asked !== 'object') return { known: true, scope: null }
  const documentIds = Array.isArray(asked.document_ids) ? asked.document_ids.map(String) : []
  const filter = asked.filter && typeof asked.filter === 'object' && !Array.isArray(asked.filter) ? asked.filter : null
  const scope = scopeFromSelection({ documentIds, filter })
  return scope ? { known: true, scope } : { known: false, scope: null }
}

/** The `scope` the chat endpoint takes, or null for the whole library. */
export function scopeBody(scope) {
  if (!scope) return null
  if (scope.documentIds?.length) return { document_ids: scope.documentIds }
  if (scope.filter && Object.keys(scope.filter).length) return { filter: scope.filter }
  return null
}

/**
 * The forms an answer's actions take: those pinned (a folder or a wording kept
 * lit), else every form the answer found. An empty pin is no pin, so it can
 * never stand for «no scope», which would be the whole library.
 */
export function answerActionIds(pinned, answerIds) {
  if (Array.isArray(pinned) && pinned.length) return pinned
  return Array.isArray(answerIds) ? answerIds : []
}

/** The answer's forms as an export takes them, or null with none: never the library instead. */
export function answerScope(pinned, answerIds) {
  const ids = answerActionIds(pinned, answerIds)
  return ids.length ? { kind: 'answer', count: ids.length, documentIds: [...ids] } : null
}

/** A change written about an answer's forms is sent only with forms in it. */
export function sendableChangeScope(scope) {
  return !scope || (Number(scope.count) > 0 && scopeBody(scope) !== null)
}
