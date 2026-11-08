// A request path that starts with two slashes is not a path to WHATWG URL
// parsing but the start of a host: `new URL('//', base)` throws "Invalid URL",
// and `new URL('//evil.example/x', base)` is another site. Nuxt's renderer
// parses the request path that way to build a cached (swr) route's payload URL,
// so `GET //` answered 500 (Sentry FORMY-PHP-59). In http(s) URLs a backslash
// counts as a slash, and dot segments reach the same start once they are
// resolved: `/blog/../..//x` is the path `//x`.

const SEPARATORS_RE = /^[/\\]+/
const TWO_SEPARATORS_RE = /^[/\\]{2}/
// What a URL parser would drop from a path or read as a delimiter: it strips
// tab, CR and LF anywhere and trims C0 controls and spaces from the end, and
// "?" and "#" end the path.
// eslint-disable-next-line no-control-regex
const PATH_DATA_RE = /[\x00-\x20\x7F?#]/g
// A run of percent-encoded bytes, except "%25" and "%2F", which h3 keeps encoded.
const ENCODED_RUN_RE = /(?:%(?!2[5Ff])[0-9A-Fa-f]{2})+/g
const NOT_VISIBLE_ASCII_RE = /[^\x21-\x7E]/gu

// Encoded or not, those characters are path data here: "%09" stays "%09".
// Dropping one could turn "/<TAB>/x" into "//x", and the location would then
// differ from the path it was checked as.
function asPathData(path) {
  return path.replace(PATH_DATA_RE, encodeURIComponent)
}

// h3 decodes the path before later handlers see it, all of it at once, and
// decodes nothing when one sequence is malformed. Decoding each run on its own
// decodes at least as much, so it covers what h3 hands on either way.
function decodePathData(path) {
  return path.replace(ENCODED_RUN_RE, (run) => {
    try {
      return decodeURIComponent(run)
    } catch {
      return run
    }
  })
}

function startsWithHost(path) {
  if (TWO_SEPARATORS_RE.test(path)) return true
  // After "http://localhost/" the host is settled, whatever the path holds.
  return new URL(`http://localhost/${asPathData(path.slice(1))}`).pathname.startsWith('//')
}

/**
 * Where to send a request whose path would parse as a host, or null when it
 * would not. `target` is the request target as sent: path and query.
 *
 * The path is read both as sent and decoded, the way h3 hands it to later
 * handlers. The location is the decoded path with its leading slashes and
 * backslashes collapsed to one "/" and its dot segments resolved, as a URL
 * parser would serialize it, then the query as sent. It starts with "/"
 * followed by neither "/" nor "\", so it can only resolve on the host the
 * browser asked, and it is never redirected again. Encoded slashes ("%2F") and
 * control characters ("%09") are path data, not separators, and stay encoded.
 *
 * @param {string} target
 * @returns {string|null}
 */
export function leadingSlashesLocation(target) {
  if (typeof target !== 'string' || !/^[/\\]/.test(target)) return null

  const queryStart = target.indexOf('?')
  const query = queryStart === -1 ? '' : target.slice(queryStart)
  const path = target.slice(0, target.length - query.length)
  const decodedPath = decodePathData(path)

  if (!startsWithHost(path) && !startsWithHost(decodedPath)) return null

  const { pathname } = new URL(`http://localhost/${asPathData(decodedPath.replace(SEPARATORS_RE, ''))}`)
  // The parser has encoded the path; the query goes out as sent, and only
  // reaches here as visible ASCII, but never lets anything else into a header.
  return `/${pathname.replace(SEPARATORS_RE, '')}${query.toWellFormed().replace(NOT_VISIBLE_ASCII_RE, encodeURIComponent)}`
}
