import { PathSegmentError } from '../api/path-segment.js'

/**
 * A signing link's token, as the API mints it (ParticipantTokenSigner):
 * `<base64url(payload)>.<base64url(hmac)>`, unpadded. A real one is under 300
 * characters; the cap leaves room for a larger payload.
 *
 * The router hands the signing page a decoded token, so "x%2F..%2Fy" arrives
 * as "x/../y". Only a value of this shape is ever put in an API path: any
 * other would choose another API route, under the visitor's session.
 */
const PARTICIPANT_TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
export const PARTICIPANT_TOKEN_MAX_LENGTH = 1024

export function isParticipantToken(value) {
  return typeof value === 'string'
    && value.length <= PARTICIPANT_TOKEN_MAX_LENGTH
    && PARTICIPANT_TOKEN.test(value)
}

export function participantTokenSegment(value) {
  if (!isParticipantToken(value)) {
    throw new PathSegmentError('Not a signing link token.')
  }
  return value
}
