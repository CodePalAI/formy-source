// Whether an answer someone typed may be rendered as a link, and where to.
//
// A port of ExternalLinkSanitizer::url() and ::email() (api/app/Service/Forms/
// ExternalLinkSanitizer.php), which already decide this for notification
// emails and exports. Both read the same vectors
// (client/test/fixtures/external-link-vectors.json), so the owner's screen and
// the owner's inbox link exactly the same answers. The reasons behind each
// rule are written there; this file keeps its order.
//
// Use the result as both the href and the label: a label that differs from the
// destination is how a look-alike link works. Anything refused stays text.

export const MAX_URL_LENGTH = 2048
export const MAX_EMAIL_LENGTH = 254

const ALLOWED_SCHEMES = ['http', 'https']

// PHP's trim(): space, \t, \n, \r, \0 and \v. Not String.prototype.trim(),
// which also strips Unicode spaces the server refuses.
const PHP_TRIM_CHARACTERS = new Set([' ', '\t', '\n', '\r', '\0', '\v'])
// Controls, format characters (U+202E and the other bidi overrides), lone
// surrogates and every Unicode space.
const CONTROL_OR_SPACE = /[\p{C}\p{Z}]/u
const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/
const STARTS_LIKE_A_HOST = /^[^/?#@:]+\.[^/?#@:]+/u
const ABSOLUTE_URL = /^(?<scheme>[a-zA-Z][a-zA-Z0-9+.-]*):\/\/(?<authority>[^/?#]*)(?<path>[^?#]*)(?:\?(?<query>[^#]*))?(?:#(?<fragment>.*))?$/u
const HOST = /^[\p{L}\p{N}][\p{L}\p{N}\-._]*$/u
const PORT = /^[0-9]{1,5}$/
const NON_ASCII = /[\u0080-\uFFFF]/
// PHP's filter_var($email, FILTER_VALIDATE_EMAIL): regexp1 of
// php_filter_validate_email (php-src PHP-8.3 ext/filter/logical_filters.c),
// flags "iD". Its classes are ASCII only, so it runs here after NON_ASCII.
// Rewritten so V8, which backtracks where PCRE gives up, runs it in linear
// time on a respondent's draft (no email rule, no length limit):
// - the "{255,}" length lookahead is gone: MAX_EMAIL_LENGTH already refuses
//   anything it could match;
// - the domain labels are "(?:[a-z0-9]+(?:-+[a-z0-9]+)*\.)+", the same
//   language as "(?:(?:(?:xn--)?label\.){1,126}){1,}" with no nested
//   quantifier and no second way to read "xn--";
// - quoted and escaped local parts never reach it (see externalLinkEmail()),
//   which takes away the lookahead's two ways to place a quote.
// eslint-disable-next-line no-control-regex
const PHP_VALIDATE_EMAIL = /^(?!(?:(?:\x22?\x5C[\x00-\x7E]\x22?)|(?:\x22?[^\x5C\x22]\x22?)){65,}@)(?:(?:[\x21\x23-\x27\x2A\x2B\x2D\x2F-\x39\x3D\x3F\x5E-\x7E]+)|(?:\x22(?:[\x01-\x08\x0B\x0C\x0E-\x1F\x21\x23-\x5B\x5D-\x7F]|(?:\x5C[\x00-\x7F]))*\x22))(?:\.(?:(?:[\x21\x23-\x27\x2A\x2B\x2D\x2F-\x39\x3D\x3F\x5E-\x7E]+)|(?:\x22(?:[\x01-\x08\x0B\x0C\x0E-\x1F\x21\x23-\x5B\x5D-\x7F]|(?:\x5C[\x00-\x7F]))*\x22)))*@(?:(?:(?!.*[^.]{64,})(?:[a-z0-9]+(?:-+[a-z0-9]+)*\.)+(?:(?:[a-z][a-z0-9]*)|(?:(?:xn--)[a-z0-9]+))(?:-+[a-z0-9]+)*)|(?:\[(?:(?:IPv6:(?:(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){7})|(?:(?!(?:.*[a-f0-9][:\]]){7,})(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,5})?::(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,5})?)))|(?:(?:IPv6:(?:(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){5}:)|(?:(?!(?:.*[a-f0-9]:){5,})(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,3})?::(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,3}:)?)))?(?:(?:25[0-5])|(?:2[0-4][0-9])|(?:1[0-9]{2})|(?:[1-9]?[0-9]))(?:\.(?:(?:25[0-5])|(?:2[0-4][0-9])|(?:1[0-9]{2})|(?:[1-9]?[0-9]))){3}))\]))$/i

/**
 * The canonical, safe form of a submitted URL, or null when it must not be a
 * link.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function externalLinkUrl(value) {
  const text = scalarText(value)
  if (text === null) {
    return null
  }

  let url = phpTrim(text)
  if (url === '' || [...url].length > MAX_URL_LENGTH) {
    return null
  }

  if (CONTROL_OR_SPACE.test(url)) {
    return null
  }

  if (!HAS_SCHEME.test(url)) {
    if (!STARTS_LIKE_A_HOST.test(url)) {
      return null
    }
    url = `https://${url}`
  }

  const parts = ABSOLUTE_URL.exec(url)?.groups
  if (!parts) {
    return null
  }

  const scheme = parts.scheme.toLowerCase()
  if (!ALLOWED_SCHEMES.includes(scheme)) {
    return null
  }

  const authority = parseAuthority(parts.authority)
  if (authority === null) {
    return null
  }

  const query = parts.query ? `?${parts.query}` : ''
  const fragment = parts.fragment ? `#${parts.fragment}` : ''

  return `${scheme}://${authority}${parts.path ?? ''}${query}${fragment}`
}

/**
 * The canonical, safe form of a submitted email address, or null when it must
 * not be a mailto link. A "?" or "&" would turn the rest of the value into
 * mailto parameters (a cc, a body) on a message the owner is about to send.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function externalLinkEmail(value) {
  const text = scalarText(value)
  if (text === null) {
    return null
  }

  const email = phpTrim(text)
  if (!email.includes('@') || [...email].length > MAX_EMAIL_LENGTH) {
    return null
  }

  if (CONTROL_OR_SPACE.test(email)) {
    return null
  }

  if (email.includes('?') || email.includes('&')) {
    return null
  }

  // Stricter than the server, which links "dana"@example.com: a quote or a
  // backslash gives the email regex more than one way to read the local part,
  // and V8 then tries them all. A respondent's address never needs either.
  if (email.includes('"') || email.includes('\\')) {
    return null
  }

  if (NON_ASCII.test(email) || !PHP_VALIDATE_EMAIL.test(email)) {
    return null
  }

  return email
}

/**
 * The mailto href for an address externalLinkEmail() returned, encoded as
 * FormSubmissionFormatter::formatEmailLink() encodes it: each side of the last
 * "@" through rawurlencode().
 *
 * @param {string} email
 * @returns {string}
 */
export function mailtoHref(email) {
  const separator = email.lastIndexOf('@')
  return `mailto:${rawUrlEncode(email.slice(0, separator))}@${rawUrlEncode(email.slice(separator + 1))}`
}

// PHP's rawurlencode(): everything but A-Z a-z 0-9 - _ . ~ is escaped.
function rawUrlEncode(text) {
  return encodeURIComponent(text).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

// PHP's trim() with its default characters, one pass from each end. A
// "[...]+$" regex would rescan the rest of the value from every position.
function phpTrim(text) {
  let start = 0
  let end = text.length
  while (start < end && PHP_TRIM_CHARACTERS.has(text[start])) start++
  while (end > start && PHP_TRIM_CHARACTERS.has(text[end - 1])) end--
  return text.slice(start, end)
}

// PHP's is_scalar() and (string) cast.
function scalarText(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? '1' : ''
  if (typeof value === 'number' || typeof value === 'bigint') return String(value)
  return null
}

function parseAuthority(authority) {
  if (authority === '' || authority.includes('@')) {
    return null
  }

  let host
  let port = null
  if (authority.startsWith('[')) {
    const close = authority.indexOf(']')
    if (close === -1) {
      return null
    }
    host = authority.slice(0, close + 1)
    const remainder = authority.slice(close + 1)
    if (remainder !== '') {
      if (!remainder.startsWith(':')) {
        return null
      }
      port = remainder.slice(1)
    }
  }
  else {
    const colon = authority.lastIndexOf(':')
    if (colon === -1) {
      host = authority
    }
    else {
      host = authority.slice(0, colon)
      port = authority.slice(colon + 1)
    }
  }

  if (!isAcceptableHost(host)) {
    return null
  }

  let result = host.toLowerCase()
  if (port !== null) {
    if (!PORT.test(port)) {
      return null
    }
    const portNumber = Number.parseInt(port, 10)
    if (portNumber < 1 || portNumber > 65535) {
      return null
    }
    result += `:${portNumber}`
  }

  return result
}

function isAcceptableHost(host) {
  if (host === '') {
    return false
  }

  if (host.startsWith('[')) {
    return host.endsWith(']') && isIpv6(host.slice(1, -1))
  }

  if (host.includes('..')
    || host.startsWith('.') || host.endsWith('.')
    || host.startsWith('-') || host.endsWith('-')) {
    return false
  }

  return HOST.test(host)
}

// filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6): hex groups of one
// to four digits, at most one "::", and an optional dotted IPv4 tail.
function isIpv6(address) {
  let groups = 8
  let rest = address
  const tail = /^(.*:)([^:]*\.[^:]*)$/.exec(rest)
  if (tail) {
    if (!isIpv4(tail[2])) {
      return false
    }
    groups -= 2
    rest = tail[1].endsWith('::') ? tail[1] : tail[1].slice(0, -1)
  }

  const halves = rest.split('::')
  if (halves.length > 2) {
    return false
  }

  const hex = part => part === '' ? [] : part.split(':')
  const valid = list => list.every(group => /^[0-9A-Fa-f]{1,4}$/.test(group))
  if (halves.length === 2) {
    const left = hex(halves[0])
    const right = hex(halves[1])
    return valid(left) && valid(right) && left.length + right.length < groups
  }

  const all = rest.split(':')
  return all.length === groups && valid(all)
}

function isIpv4(address) {
  const octets = address.split('.')
  return octets.length === 4
    && octets.every(octet => /^(0|[1-9][0-9]{0,2})$/.test(octet) && Number(octet) <= 255)
}
