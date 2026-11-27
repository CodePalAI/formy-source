/**
 * A form slug or id from a URL, as one segment of an API path.
 *
 * On the server a form page's API calls carry the API secret and the
 * visitor's session, and the router hands the page a decoded slug, so a slug
 * used as written could choose another API route. Encoded, nothing in it can
 * leave its segment except "." and "..", which every URL parser reads as
 * "this" and "up"; those are refused.
 */
export function isFormPathSegment(value) {
  return (typeof value === 'string' || Number.isSafeInteger(value))
    && !['', '.', '..'].includes(String(value))
}

export function formPathSegment(value) {
  if (!isFormPathSegment(value)) {
    throw new TypeError('Not a form slug or id.')
  }
  return encodeURIComponent(String(value))
}
