import { httpStatusOf } from '~/lib/sentry/httpStatus.js'

/**
 * Answers that describe the connection or the API's availability, not the AI
 * job being read: asked too soon or too often, or the gateway in front of a
 * deploy. A plain 500 is not here — Laravel ran and threw, and asking again
 * gets the same answer.
 */
const TRANSIENT_STATUSES = new Set([408, 425, 429, 502, 503, 504])

const NETWORK_ERROR_NAMES = new Set(['FetchError', 'TimeoutError', 'AbortError', 'NetworkError'])

// What `fetch` itself rejects with when nothing came back: Chrome, Safari,
// Firefox and React Native's wording respectively.
const NETWORK_TYPE_ERROR = /failed to fetch|load failed|networkerror|network request failed/i

/**
 * Whether a failed status read says nothing about the AI job it was reading.
 *
 * The job runs on the server whether or not this browser can reach it. A
 * phone that locks or switches apps mid-generation, a network change, a 502
 * while a deploy swaps the API: the read fails and the job carries on.
 *
 * In production an Android author who switched away while the form was being
 * built lost two finished generations this way. Three reads failed in twelve
 * seconds, the composer reported a failure and cleared the attached file, and
 * both forms completed, and were charged, seconds later with nobody reading
 * them. The author left without a form.
 *
 * So these are retried until the job's own deadline. Only an answer from the
 * server (the record is missing, the session ended, Laravel threw) counts
 * towards giving up early.
 *
 * @param {unknown} error what the status read rejected with
 * @returns {boolean}
 */
export function isTransientPollError(error) {
  if (!error || typeof error !== 'object') return false

  const status = httpStatusOf(error)
  if (status !== null) return TRANSIENT_STATUSES.has(status)

  // No status: the request never got an answer. ofetch wraps that in a
  // FetchError; a bare fetch rejection is a TypeError with the browser's own
  // wording, which is the only thing that tells it apart from a code defect.
  if (NETWORK_ERROR_NAMES.has(error.name)) return true

  return error.name === 'TypeError' && NETWORK_TYPE_ERROR.test(String(error.message || ''))
}
