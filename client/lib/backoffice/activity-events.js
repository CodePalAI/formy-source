/**
 * How a live activity event reads.
 *
 * Every alert the console raises answers "what happened", but an operator
 * cannot act on that alone: "a response came in" is only actionable once you
 * know *which form* and *whose account*, which are the two things they will
 * look up next. So every event names both whenever the feed knows them, in a
 * fixed order, rather than each event type inventing its own phrasing.
 *
 * The pulse payload spells this out as:
 * - `label`  — the form title for form/response events, the person otherwise.
 * - `actor`  — the account behind the event, on form/response events.
 *
 * Shared with the overview ticker so a response reads the same in both places.
 */

const I18N_PREFIX = 'admin.backoffice.alerts.'

/** Events that belong to a form; everything else is about an account alone. */
const FORM_EVENT_TYPES = new Set(['form_created', 'submission_received'])

/** Reads as a separated list in both LTR and RTL, unlike a comma or a dash. */
const PART_SEPARATOR = ' · '

/** Beyond this a batch line stops being scannable and becomes a paragraph. */
const BATCH_SUBJECT_LIMIT = 3

export function isFormActivity(type) {
  return FORM_EVENT_TYPES.has(type)
}

function clean(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** The form an event happened on, or null when it is not about a form. */
export function activityFormName(event) {
  return isFormActivity(event?.type) ? clean(event?.label) : null
}

/**
 * The account behind an event: the owner for a form or a response, the person
 * themselves for a sign-up or a verification.
 */
export function activityAccountName(event) {
  return isFormActivity(event?.type)
    ? clean(event?.actor)
    : clean(event?.label) || clean(event?.actor)
}

/**
 * "Form: X · Account: Y", dropping whichever half the feed could not name.
 *
 * A form event with no title still says so — an untitled draft that just
 * collected a response is a real thing an operator may need to find — but a
 * missing account is simply left out rather than announced as "Account:
 * Unnamed", which would read as a fact about the account.
 */
export function activityDescription(t, event) {
  const parts = []

  if (isFormActivity(event?.type)) {
    parts.push(t(`${I18N_PREFIX}subject_form`, {
      form: activityFormName(event) || t(`${I18N_PREFIX}unknown_subject`),
    }))
  }

  const account = activityAccountName(event)
  if (account) {
    parts.push(t(`${I18N_PREFIX}subject_account`, { user: account }))
  }

  if (!parts.length) {
    parts.push(t(`${I18N_PREFIX}subject_account`, { user: t(`${I18N_PREFIX}unknown_subject`) }))
  }

  return parts.join(PART_SEPARATOR)
}

/** The one name a batch line leads with: the form, or the account. */
function activitySubject(t, event) {
  const name = isFormActivity(event?.type)
    ? activityFormName(event)
    : activityAccountName(event)

  return name || t(`${I18N_PREFIX}unknown_subject`)
}

/**
 * One line for a batch of same-type events.
 *
 * A batch collapses to a count so twelve sign-ups are not twelve toasts, but a
 * bare "3 events" throws away exactly the detail this module exists to keep. So
 * the count carries its subjects: the full description when they all share one
 * (three responses to the same form), otherwise the distinct form or account
 * names, capped before the toast turns into a paragraph.
 */
export function activityBatchDescription(t, events) {
  const batch = Array.isArray(events) ? events : []
  const count = batch.length

  if (count === 1) return activityDescription(t, batch[0])

  const countLabel = t(`${I18N_PREFIX}batch_count`, { count }, count)
  if (!count) return countLabel

  const descriptions = [...new Set(batch.map((event) => activityDescription(t, event)))]
  if (descriptions.length === 1) {
    return [countLabel, descriptions[0]].join(PART_SEPARATOR)
  }

  const subjects = [...new Set(batch.map((event) => activitySubject(t, event)))]
  const shown = subjects.slice(0, BATCH_SUBJECT_LIMIT)
  const rest = subjects.length - shown.length
  const list = rest > 0
    ? t(`${I18N_PREFIX}subjects_more`, { subjects: shown.join(', '), count: rest }, rest)
    : shown.join(', ')

  return [countLabel, list].join(PART_SEPARATOR)
}
