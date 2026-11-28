import { PathSegmentError } from '../api/path-segment.js'

/**
 * The token in an emailed link the API mints with Str::random(48): a pro
 * offer, an annual report signing request, an employee portal link.
 *
 * The router hands a page a decoded token, so "..%2Fx" arrives as "../x".
 * Only a value of this shape is ever put in an API path: any other would
 * choose another API route, under the visitor's session.
 */
const LINK_TOKEN = /^[A-Za-z0-9]{48}$/

export function isLinkToken(value) {
  return typeof value === 'string' && LINK_TOKEN.test(value)
}

export function linkTokenSegment(value) {
  if (!isLinkToken(value)) {
    throw new PathSegmentError('Not a link token.')
  }
  return value
}
