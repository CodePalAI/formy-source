/**
 * Reading a run and its rows for the tab.
 */
export const ACTIVE_STATUSES = ['queued', 'running', 'paused']

export function isRunActive(run) {
  return !!run && ACTIVE_STATUSES.includes(run.status)
}

/** The run's items keyed by the list row they came from. */
export function itemsByRow(run) {
  const map = new Map()
  for (const item of run?.items ?? []) map.set(item.row_key, item)
  return map
}

/**
 * How far a run has got, for the bar and the polite announcement.
 *
 * @returns {{ total: number, created: number, failed: number, skipped: number, pending: number, done: number }}
 */
export function runProgress(run) {
  const items = run?.items ?? []
  const count = status => items.filter(item => item.status === status).length
  const total = run?.total ?? items.length
  const created = items.length ? count('created') : (run?.created_count ?? 0)
  const failed = items.length ? count('failed') : (run?.failed_count ?? 0)
  const skipped = count('skipped')
  return {
    total,
    created,
    failed,
    skipped,
    pending: Math.max(0, total - created - failed - skipped),
    done: created + failed + skipped,
  }
}

/** The created rows' response ids, in list order, for the PDF archive. */
export function createdSubmissionIds(run) {
  return (run?.items ?? [])
    .filter(item => item.status === 'created' && item.submission_id)
    .sort((a, b) => a.position - b.position)
    .map(item => item.submission_id)
}

/** First and last running number the run gave out, in list order. */
export function numberRange(run) {
  const numbers = (run?.items ?? [])
    .filter(item => item.status === 'created' && item.number)
    .sort((a, b) => a.position - b.position)
    .map(item => item.number)
  if (numbers.length === 0) return null
  return { from: numbers[0], to: numbers[numbers.length - 1], count: numbers.length }
}
