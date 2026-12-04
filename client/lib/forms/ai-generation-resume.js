/**
 * A generation the server accepted, kept for the tab that asked for it.
 *
 * Building a form takes about 45 seconds at the median and close to three
 * minutes at the 90th percentile. That is long enough to answer a message in
 * another app, and a phone browser routinely throws a backgrounded page away
 * and reloads it when its tab comes back. The job's id lived only in memory, so
 * the reload dropped a form that was already built and already counted against
 * the allowance: thirty days of production held completed generations that no
 * form ever came from, several of them belonging to people who never made one.
 *
 * So the id is written to this tab's sessionStorage the moment the server takes
 * the job, and the composer picks the run back up when it mounts again. This
 * tab only: a second tab must not open the same result into a second form. It
 * is not a history either - one record, let go of the moment the result
 * reaches the editor, the author cancels, or the run fails.
 *
 * Between the composer and the editor there can be a review of the questions
 * the generator raised, and that review holds the result in memory only. So
 * the record outlives the composer's hand-off, marked with the page load that
 * received it: a reload or a discarded tab is a new page load and gets the
 * form back, while leaving the review on purpose and opening the composer
 * again in the same page load starts fresh rather than replaying it.
 */
import { readStorageItem, writeStorageItem, removeStorageItem } from '~/lib/browser/safe-storage'

export const AI_GENERATION_RESUME_KEY = 'formy:ai-generation-in-flight'

/** Twice the job's own fifteen-minute ceiling: past this, nobody is still waiting for it. */
export const AI_GENERATION_RESUME_TTL_MS = 30 * 60 * 1000

const RECORD_VERSION = 1

// Different on every page load, including a discarded tab coming back, and the
// same across a back-forward cache restore, which keeps the page's memory too.
const PAGE_LOAD = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

const STYLES = new Set(['classic', 'focused'])
const MODES = new Set(['interactive', 'automatic'])

/** Completion ids are integers in production; the suites use short strings. */
function completionKey(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : null
  if (typeof value === 'string' && /^[\w-]{1,64}$/.test(value)) return value
  return null
}

function positiveId(value) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Keep the run the server just accepted.
 *
 * @returns {boolean} whether it was stored. Storage can be blocked or full; the
 *   run still finishes on this screen, it just cannot outlive a reload.
 */
export function rememberAiGeneration({
  completionId,
  workspaceId = null,
  prompt = '',
  linkedPrompt = '',
  presentationStyle = 'classic',
  mode = 'interactive',
  attachmentCount = 0,
  now = Date.now(),
} = {}) {
  const id = completionKey(completionId)
  if (!id) return false

  const record = {
    version: RECORD_VERSION,
    completion_id: id,
    accepted_at: now,
    workspace_id: positiveId(workspaceId),
    prompt: typeof prompt === 'string' ? prompt : '',
    presentation_style: STYLES.has(presentationStyle) ? presentationStyle : 'classic',
    mode: MODES.has(mode) ? mode : 'interactive',
    attachment_count: Number.isInteger(attachmentCount) && attachmentCount > 0 ? attachmentCount : 0,
  }
  // The `?prompt=` the page was opened with, which the author may have
  // edited before sending. A reload brings the same link back, and that is
  // this run, not a newer request.
  const linked = typeof linkedPrompt === 'string' ? linkedPrompt.trim() : ''
  if (linked) record.linked_prompt = linked

  return writeStorageItem('session', AI_GENERATION_RESUME_KEY, JSON.stringify(record))
}

export function forgetAiGeneration() {
  return removeStorageItem('session', AI_GENERATION_RESUME_KEY)
}

function parseRecord(raw) {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * The run's result has been handed to this page.
 *
 * Kept rather than forgotten, because the page may still lose it - see the
 * review, above - but no longer offered to this page load.
 */
export function markAiGenerationDelivered(completionId, { pageLoad = PAGE_LOAD } = {}) {
  const record = parseRecord(readStorageItem('session', AI_GENERATION_RESUME_KEY))
  if (!record || record.completion_id !== completionKey(completionId)) return false

  return writeStorageItem('session', AI_GENERATION_RESUME_KEY, JSON.stringify({ ...record, delivered_in: pageLoad }))
}

/**
 * The run to pick back up, or null when there is none worth resuming.
 *
 * Anything unreadable, expired, or started in another workspace is dropped on
 * the way out, so a stale record costs one read and never comes back.
 */
export function readAiGeneration({ workspaceId = null, now = Date.now(), pageLoad = PAGE_LOAD } = {}) {
  const raw = readStorageItem('session', AI_GENERATION_RESUME_KEY)
  if (!raw) return null

  const record = parseRecord(raw)

  const usable = record
    && record.version === RECORD_VERSION
    && completionKey(record.completion_id) !== null
    && Number.isFinite(record.accepted_at)
    && now - record.accepted_at <= AI_GENERATION_RESUME_TTL_MS
    // A clock that moved backwards makes the age meaningless.
    && record.accepted_at <= now + 60_000
    && typeof record.prompt === 'string'
    && STYLES.has(record.presentation_style)
    && MODES.has(record.mode)
    // The run belongs to the workspace it was started in. A form handed to
    // the editor of another one would be saved there.
    && (record.workspace_id === null || record.workspace_id === positiveId(workspaceId))
    // Handed over on this very page load: whoever is opening the composer now
    // left the result behind on purpose.
    && record.delivered_in !== pageLoad

  if (!usable) {
    forgetAiGeneration()
    return null
  }

  return record
}
