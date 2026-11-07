/**
 * The vocabulary of employee onboarding, shared by the console and the portal:
 * case statuses in pipeline order, item states and their tones. Labels come
 * from i18n (`employees.status.*`, `employees.item_state.*`).
 */

export const CASE_STATUSES = ['draft', 'sent', 'in_progress', 'waiting', 'review', 'returned', 'completed']

/** Statuses the overview strip shows as segments, in order. */
export const PIPELINE = ['sent', 'in_progress', 'waiting', 'review', 'returned', 'completed']

export const ITEM_STATES = ['missing', 'submitted', 'review', 'approved', 'rejected']

/** Tone of a case status: ink for quiet, brand for moving, amber for HR's turn, red for the hire's fix, green for done. */
export const CASE_TONE = {
  draft: 'quiet',
  sent: 'quiet',
  in_progress: 'moving',
  waiting: 'moving',
  review: 'attention',
  returned: 'danger',
  completed: 'done',
}

export const ITEM_TONE = {
  missing: 'quiet',
  submitted: 'moving',
  review: 'attention',
  approved: 'done',
  rejected: 'danger',
}

/** An item counts as done for the hire: approved, or submitted where no review is needed. */
export function isItemDone(state) {
  return state === 'approved' || state === 'submitted'
}

/** Has the hire handed it in (whatever HR decided since)? */
export function isItemHandedIn(state) {
  return state && state !== 'missing'
}

export const KIND_ICON = {
  fill: 'i-heroicons-pencil-square',
  upload: 'i-heroicons-arrow-up-tray',
  pension: 'i-heroicons-banknotes',
  contract: 'i-heroicons-document-text',
}

export function routeProgress(stations = []) {
  const required = stations.filter((s) => s.required !== false)
  const done = required.filter((s) => isItemDone(s.state)).length
  return { done, total: required.length }
}
