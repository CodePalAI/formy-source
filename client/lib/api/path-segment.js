/**
 * One value as one segment of an API path.
 *
 * Every request carries the visitor's session, so a value that could leave
 * its segment ("../x", "x?y", "x#y") would choose another API route under that
 * session. Encoded, nothing can leave its segment except "." and "..", which
 * every URL parser reads as "this" and "up", and "/", which the API decodes
 * from "%2F" before it routes; those are refused, as is anything that is not
 * a string or a safe integer.
 *
 * A refusal is a PathSegmentError: a TypeError that also reads as the 404 the
 * API would have answered for such a path, so a handler that branches on
 * `error.status` sees "not found", as it would have after a request.
 */
export class PathSegmentError extends TypeError {
  constructor(message = 'Not an API path segment.') {
    super(message)
    this.name = 'PathSegmentError'
    this.status = 404
    this.statusCode = 404
    this.data = null
  }
}

export function isPathSegment(value) {
  return (typeof value === 'string' || Number.isSafeInteger(value))
    && !['', '.', '..'].includes(String(value))
    && !String(value).includes('/')
}

export function pathSegment(value, message) {
  if (!isPathSegment(value)) {
    throw new PathSegmentError(message)
  }
  try {
    return encodeURIComponent(String(value))
  } catch {
    // A lone surrogate, which no id, slug or token holds: the same refusal.
    throw new PathSegmentError(message)
  }
}

/**
 * The API methods in `api`, nested namespaces included, answering a rejected
 * promise where they would throw. A refused path segment then reaches the
 * caller's catch like a failed request rather than throwing where it was
 * called.
 */
export function rejectingThrows(api) {
  return Object.fromEntries(Object.entries(api).map(([name, value]) => [
    name,
    typeof value === 'function'
      ? (...args) => {
          try {
            return value(...args)
          } catch (error) {
            return Promise.reject(error)
          }
        }
      : value && Object.getPrototypeOf(value) === Object.prototype ? rejectingThrows(value) : value,
  ]))
}
