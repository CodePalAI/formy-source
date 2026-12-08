/**
 * Keeping an assistant conversation across reloads.
 *
 * The transcript used to live only in the modal's `setup`, so it survived
 * closing and reopening but not a refresh — and refreshing the editor is
 * ordinary. Authors came back to an empty panel and no sign that the
 * conversation they had just held ever happened.
 *
 * What is persisted is deliberately narrower than what is held in memory:
 *
 *   kept     the words on both sides, the list of what each turn changed, and
 *            the personal links a turn prepared for the owner to send
 *   dropped  snapshots, and therefore the ability to roll a turn back
 *
 * Snapshots are whole copies of `properties`, so keeping them would put a form
 * into localStorage — several, once a conversation runs long — for a quota
 * measured in a few megabytes. But size is the lesser reason. A snapshot is an
 * instruction to overwrite the form with an older version of itself, and after
 * a reload there is no way to know what else has happened to the form in the
 * meantime: the author may have spent an hour editing, or restored a version,
 * or had a collaborator change it. Replaying a stale snapshot over that is not
 * an undo, it is data loss wearing an undo's label. Restored turns therefore
 * come back as a record of what was said and done, and the way back to a
 * version is the editor's own history, which does track the form.
 */
import { readStorageItem, writeStorageItem, removeStorageItem } from '~/lib/browser/safe-storage'
import { normalizeChatAnswer, normalizeChatDocumentImport, normalizeChatExecution, normalizeChatLimitations, normalizeChatOutcomes, normalizeChatPrefillLinks, normalizeChatPrefillNotices, normalizeChatBatchFill } from '~/lib/forms/ai-chat-result'
import { restoreSigningRound, serializeSigningRound } from '~/lib/forms/ai-chat-signing-round'
import { restoreRequest, serializeRequest, requestSecrets } from '~/lib/forms/ai-chat-requests'

const KEY_PREFIX = 'formy:ai-chat:'

/**
 * How much of one conversation is worth carrying.
 *
 * Well below the ~5MB localStorage budget, which this shares with every other
 * preference the app keeps. Older turns are dropped first: a transcript is read
 * from the bottom, and the last thing said is the thing that still has context.
 */
export const MAX_PERSISTED_MESSAGES = 40
export const MAX_PERSISTED_CHARS = 120_000

/** Storage key for one form's conversation, or null when there is nothing stable to key on. */
export function transcriptKey(formId) {
  // A form that has never been saved has no id. Keying such a conversation on
  // anything else would make it reappear inside a *different* unsaved form,
  // which is worse than not restoring it at all.
  if (formId === null || formId === undefined || formId === '') return null
  return `${KEY_PREFIX}${formId}`
}

/**
 * The persistable shape of one message.
 *
 * An allow-list rather than a delete-list: a field added to a message later
 * should have to be opted in to storage, not silently start being written to
 * every author's browser.
 */
function serializeMessage(message, secrets = []) {
  const entry = {
    id: message.id,
    role: message.role,
    content: redact(String(message.content ?? ''), secrets),
  }

  // Names only, and capped: what the turn was given is part of what was said,
  // and a restored conversation that shows the sentence without the three
  // scans it was about reads as a non-sequitur.
  if (Array.isArray(message.attachments) && message.attachments.length) {
    entry.attachments = message.attachments.slice(0, 20).map(name => String(name).slice(0, 120))
  }
  if (message.failed) entry.failed = true
  if (message.rolledBack) entry.rolledBack = true
  const answer = normalizeChatAnswer(message.answer)
  if (answer) entry.answer = redact(answer, secrets)
  if (['applied', 'not_applied', 'pending_confirmation', 'stale'].includes(message.applicationStatus)) {
    entry.applicationStatus = message.applicationStatus
  }
  if (typeof message.completionId === 'string' || typeof message.completionId === 'number') {
    entry.completionId = message.completionId
  }
  if (message.execution) entry.execution = normalizeChatExecution(message.execution)
  if (Array.isArray(message.outcomes)) entry.outcomes = normalizeChatOutcomes(message.outcomes)
  if (Array.isArray(message.limitations)) entry.limitations = normalizeChatLimitations(message.limitations)
  // Counts only. It is the receipt an owner checks a copied form against, and
  // the one fact that still explains, after a reload, why the form is over
  // its field cap.
  const documentImport = normalizeChatDocumentImport(message.documentImport)
  if (documentImport) entry.documentImport = documentImport
  // A personal link is the one thing a turn hands over rather than applies,
  // and the owner may not have copied it before the page went away. It holds
  // nothing their own message did not already say: who it is for and the
  // values they gave.
  const prefillLinks = normalizeChatPrefillLinks(message.prefillLinks)
  if (prefillLinks.length) {
    entry.prefillLinks = prefillLinks
    entry.prefillNotices = normalizeChatPrefillNotices(message.prefillNotices)
  }
  // Rows for the batch fill list, kept like a link: they were read out of the
  // owner's own message, and the card may not have been used before a reload.
  const batchFill = normalizeChatBatchFill(message.batchFill)
  if (batchFill) entry.batchFill = batchFill
  if (Array.isArray(message.changes) && message.changes.length) {
    entry.changes = message.changes.map(change => ({
      type: change?.type ?? '',
      id: change?.id ?? null,
      name: change?.name ?? '',
      title: change?.title ?? '',
      // The kind of block, so a restored receipt can still tell two entries
      // with the same name apart. The live form cannot answer for a block that
      // has since been deleted, and a reload is exactly when that has happened.
      field_type: change?.field_type ?? '',
    }))
  }
  // Only the outcome, never the payload: `properties` on a confirmation is a
  // form-sized blob and, like a snapshot, must not outlive the session.
  if (message.confirmation?.status) {
    entry.confirmation = { status: message.confirmation.status }
  }
  // Who a proposed signing round was about and what the owner decided —
  // never what would carry it out, so a reload cannot offer to save it.
  const signingRound = serializeSigningRound(message.signingRound)
  if (signingRound) entry.signingRound = signingRound
  const requests = (message.requests || []).map(serializeRequest).filter(Boolean)
  if (requests.length) entry.requests = requests

  // `followUps` are deliberately absent. A suggestion is about the form as it
  // stood when the turn ran, and by the time a transcript is restored the form
  // has usually moved on — a restored chip would offer a change that no longer
  // makes sense, or one that has already been made.

  return entry
}

/**
 * The text with every secret a request carried masked: a webhook address is
 * a credential and a form password is a password, and a transcript sits in
 * the browser with no expiry. The owner pastes them again after a reload.
 */
function redact(text, secrets) {
  return secrets.reduce((value, [secret, mask, whole]) => (whole
    // A password is masked where it stands as a word, as it was vouched for,
    // so "1234" does not eat the digits of every price in the conversation.
    ? value.replace(new RegExp(`(^|[\\s"'\u05F3\u05F4\u201C\u201D:])${escapeRegExp(secret)}(?=$|[\\s"'\u05F3\u05F4\u201C\u201D.,;!?])`, 'gu'), `$1${mask}`)
    : value.split(secret).join(mask)), text)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Trim to the newest messages that fit both budgets. */
function withinBudget(entries) {
  const capped = entries.slice(-MAX_PERSISTED_MESSAGES)

  let serialized = JSON.stringify(capped)
  // Drop from the front — the oldest turn is the least useful one to keep.
  while (capped.length > 1 && serialized.length > MAX_PERSISTED_CHARS) {
    capped.shift()
    serialized = JSON.stringify(capped)
  }

  return capped
}

/**
 * Write a conversation. A transcript that has become empty removes its entry
 * rather than storing `[]`, so abandoned forms do not each leave a key behind.
 */
export function saveTranscript(formId, messages) {
  const key = transcriptKey(formId)
  if (!key) return

  const secrets = requestSecrets(messages)
  const entries = (Array.isArray(messages) ? messages : [])
    // A failed turn is an error notice, not a conversation. Restoring one would
    // reopen the panel showing a failure the author has already moved past.
    //
    // The founding request is skipped too: it is the server's record of how
    // the form came to exist, re-read on every open, so storing a copy here
    // would only create a second one that can go stale or be edited.
    .filter(message => message && !message.failed && !message.origin && (message.content || message.attachments?.length))
    .map(message => serializeMessage(message, secrets))

  if (!entries.length) {
    removeStorageItem('local', key)
    return
  }

  writeStorageItem('local', key, JSON.stringify(withinBudget(entries)))
}

/**
 * Read a conversation back.
 *
 * Every restored message is marked `restored`, which is what suppresses its
 * rollback affordance: there is no snapshot behind it, and the caller must be
 * able to tell "this turn cannot be undone" from "this turn changed nothing".
 */
export function loadTranscript(formId) {
  const key = transcriptKey(formId)
  if (!key) return []

  const raw = readStorageItem('local', key)
  if (!raw) return []

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    // Corrupt or half-written entry. Clear it so the failure is not permanent.
    removeStorageItem('local', key)
    return []
  }

  if (!Array.isArray(parsed)) {
    removeStorageItem('local', key)
    return []
  }

  return parsed
    .filter(entry => entry && typeof entry === 'object'
      && (entry.role === 'user' || entry.role === 'assistant')
      && typeof entry.content === 'string'
      && (entry.content !== '' || Array.isArray(entry.attachments) && entry.attachments.length > 0))
    .map(entry => ({
      role: entry.role,
      content: entry.content,
      attachments: Array.isArray(entry.attachments)
        ? entry.attachments.filter(name => typeof name === 'string' && name !== '')
        : [],
      answer: normalizeChatAnswer(entry.answer),
      changes: Array.isArray(entry.changes) ? entry.changes : [],
      rolledBack: Boolean(entry.rolledBack),
      applicationStatus: ['applied', 'not_applied', 'pending_confirmation', 'stale'].includes(entry.applicationStatus)
        ? (entry.applicationStatus === 'pending_confirmation' ? 'not_applied' : entry.applicationStatus)
        : null,
      completionId: typeof entry.completionId === 'string' || typeof entry.completionId === 'number' ? entry.completionId : null,
      outcomes: normalizeChatOutcomes(entry.outcomes),
      execution: normalizeChatExecution(entry.execution),
      limitations: normalizeChatLimitations(entry.limitations),
      documentImport: normalizeChatDocumentImport(entry.documentImport),
      prefillLinks: normalizeChatPrefillLinks(entry.prefillLinks),
      prefillNotices: normalizeChatPrefillNotices(entry.prefillNotices),
      batchFill: normalizeChatBatchFill(entry.batchFill),
      // A question that was still open when the page went away comes back
      // answered "expired", never "pending". The payload that would carry it
      // out is deliberately not persisted, so a restored pending card would
      // offer a Confirm button that applies nothing and then reports success —
      // precisely the false "I did that" this whole mechanism exists to stop.
      // Expired is already how the UI says "this was asked and is no longer
      // actionable", so it is what a reload leaves behind.
      confirmation: entry.confirmation?.status
        ? {
            status: entry.confirmation.status === 'pending' ? 'expired' : entry.confirmation.status,
            properties: null,
            removes: [],
            style: null,
          }
        : null,
      signingRound: restoreSigningRound(entry.signingRound),
      requests: (Array.isArray(entry.requests) ? entry.requests : []).map(restoreRequest).filter(Boolean),
      snapshot: null,
      restored: true,
    }))
}

/** Forget a conversation (the form was deleted, or the author cleared it). */
export function clearTranscript(formId) {
  const key = transcriptKey(formId)
  if (key) removeStorageItem('local', key)
}
