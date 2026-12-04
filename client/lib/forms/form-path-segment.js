import { isPathSegment, pathSegment, rejectingThrows } from '../api/path-segment.js'

export { rejectingThrows }

/**
 * A form slug or id from a URL, as one segment of an API path.
 *
 * On the server a form page's API calls carry the API secret and the
 * visitor's session, and the router hands the page a decoded slug, so a slug
 * used as written could choose another API route. Encoded, nothing in it can
 * leave its segment except "." and "..", which every URL parser reads as
 * "this" and "up", and "/", which the API decodes from "%2F" before it
 * routes; those are refused. No form's slug contains a "/": the API never
 * routed one to its form.
 *
 * The rule itself is pathSegment's, for every API path segment.
 */
export function isFormPathSegment(value) {
  return isPathSegment(value)
}

export function formPathSegment(value) {
  return pathSegment(value, 'Not a form slug or id.')
}

const SUBMISSION_PUBLIC_ID = /^[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}$/

/**
 * A response's public id, as the API accepts one in `?submission_id=`: what
 * Laravel's Str::isUuid accepts, a string of 8-4-4-4-12 hex digits in either
 * case, any version. Anything else names no response the API would return.
 */
export function isSubmissionPublicId(value) {
  return typeof value === 'string' && SUBMISSION_PUBLIC_ID.test(value)
}
