/**
 * A run's life, in the terms the run page is built from.
 *
 * The server's status list is long because it records everything that can
 * happen; the page only needs to know which of four screens to show, and how
 * firmly each result is known.
 */

export const GRADE_KEYS = ['green', 'yellow', 'red', 'unchanged']

/**
 * The QA grade of a finished document. Each grade gets its own icon shape as
 * well as its own colour, so the three stay distinguishable with the colour
 * taken away (and with the label covered).
 */
export const GRADE_META = {
  green: { icon: 'i-heroicons-check-badge-solid', color: 'success' },
  yellow: { icon: 'i-heroicons-eye-solid', color: 'warning' },
  red: { icon: 'i-heroicons-x-circle-solid', color: 'error' },
  unchanged: { icon: 'i-heroicons-minus-circle', color: 'neutral' },
}

const PLANNING = new Set(['draft', 'planning'])
const REVIEW = new Set(['planned', 'previewing', 'ready'])
const FINISHED = new Set(['completed', 'completed_with_issues', 'failed', 'cancelled', 'rolled_back'])

/**
 * `planning` — the plan is being written; `plan_failed` — it could not be;
 * `review` — waiting for the user; `running`; `finished`.
 */
export function runPhase(run) {
  if (!run) return 'loading'
  const status = run.status

  if (run.planStatus === 'failed' || run.plan_status === 'failed') return 'plan_failed'
  if (status === 'failed' && !run.started_at) return 'plan_failed'
  if (PLANNING.has(status) || run.planStatus === 'compiling') return 'planning'
  if (REVIEW.has(status)) return 'review'
  if (status === 'running') return 'running'
  if (FINISHED.has(status)) return 'finished'
  return 'review'
}

export function isFinishedStatus(status) {
  return FINISHED.has(status)
}

/**
 * A run's item as the run lens paints it on the map: the grade QA gave it
 * (kept through approval, rejection and undo), ⚪ for a document left as it
 * was, grey while it is still worked on, nothing for one never reached.
 */
export function lensGrade(item) {
  if (!item) return null
  if (item.status === 'pending' || item.status === 'processing') return 'processing'
  if (['green', 'yellow', 'red', 'unchanged'].includes(item.grade)) return item.grade
  return null
}

/** A run's items as the lens shows them: each document's colour, and how many of each. */
export function lensSummary(items = []) {
  const grades = new Map()
  const counts = { green: 0, yellow: 0, red: 0, unchanged: 0 }
  ;(items ?? []).forEach((item) => {
    const grade = lensGrade(item)
    const id = String(item?.document_id ?? item?.document?.id ?? '')
    if (!id || !grade || grades.has(id)) return
    grades.set(id, grade)
    if (grade in counts) counts[grade] += 1
  })
  return { grades, counts }
}

/** Decided by a person after QA, separately from the grade QA gave. */
export function itemDecision(item) {
  if (!item) return null
  if (['approved', 'rejected', 'rolled_back', 'skipped'].includes(item.status)) return item.status
  return null
}

/**
 * Waiting for a person: the server takes approve/reject only while an item's
 * status is still its green or yellow grade. An unchanged document, or one
 * already decided, is not offered the choice.
 */
export function itemReviewable(item) {
  return ['green', 'yellow'].includes(item?.status)
}

export function itemIsPending(item) {
  return item?.status === 'pending' || item?.status === 'processing'
}

/** Whole percentage of the run that has finished. */
export function runProgress(counts) {
  const total = Number(counts?.total) || 0
  const done = Number(counts?.done) || 0
  if (total === 0) return 0
  return Math.min(100, Math.round((done / total) * 100))
}

/**
 * Seconds left. The server's own estimate wins; otherwise the run's average
 * pace so far, once there is enough of it to mean something.
 */
export function estimateRemaining({ total, done, startedAt, serverEta = null, now = Date.now() }) {
  if (Number.isFinite(Number(serverEta)) && serverEta !== null) return Math.max(0, Math.round(Number(serverEta)))

  const remaining = (Number(total) || 0) - (Number(done) || 0)
  if (remaining <= 0) return 0
  if (!startedAt || (Number(done) || 0) < 3) return null

  const started = new Date(startedAt).getTime()
  const elapsed = (now - started) / 1000
  if (!Number.isFinite(elapsed) || elapsed < 5) return null

  return Math.round((elapsed / done) * remaining)
}

/**
 * "כ-4 דקות" rather than "4:12": the number is an estimate, and a precise
 * clock invites someone to wait for it.
 */
export function etaParts(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) return null
  const value = Math.max(0, Number(seconds))
  if (value < 60) return { unit: 'under_minute' }
  const minutes = Math.round(value / 60)
  if (minutes < 60) return { unit: 'minutes', minutes }
  const hours = Math.floor(minutes / 60)
  return { unit: 'hours', hours, minutes: minutes % 60 }
}

/**
 * The forms an approval or an undo left as they were (`conflicts`), because a
 * later change had changed them: a list from the API, or a bare count.
 */
export function conflictCount(response) {
  if (Array.isArray(response?.conflicts)) return response.conflicts.length
  return Math.max(0, Number(response?.conflicts) || 0)
}

/** A past change's forms graded «לבדיקה» (the 🟡 count the wide row shows), none once it was undone. */
export function reviewCount(run) {
  if (run?.status === 'rolled_back') return 0
  return Number(run?.counts?.yellow) || 0
}
