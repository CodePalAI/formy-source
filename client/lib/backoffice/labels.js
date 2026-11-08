/**
 * Labels for values that arrive from the API rather than from a closed set the
 * client controls — subscription statuses, plan families, acquisition channels,
 * audit outcomes.
 *
 * These are all rendered by interpolating the value into an i18n key. That is
 * fine until the backend grows a value the translations do not know about, at
 * which point vue-i18n hands back the key itself and the operator sees
 * `admin.backoffice.audit.status_failed` in the middle of a table. A console is
 * exactly where that is least acceptable: the row is still meaningful, and
 * hiding it behind a broken key makes the tool look unreliable.
 *
 * So an unknown value degrades to a readable rendering of the value itself.
 */

export function humanizeToken(value) {
  const raw = value === null || value === undefined ? '' : String(value).trim()
  if (!raw) return ''

  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (character) => character.toUpperCase())
}

/**
 * @param {(key: string) => string} t  vue-i18n's translate function.
 * @param {string} prefix  Key prefix, including its trailing separator.
 * @param {unknown} value  The server-supplied token.
 * @param {string} fallback  Rendered when the value is absent entirely.
 */
export function translateEnum(t, prefix, value, fallback = '—') {
  const raw = value === null || value === undefined ? '' : String(value).trim()
  if (!raw) return fallback

  const key = `${prefix}${raw}`
  // vue-i18n returns the key unchanged when nothing resolves, in every locale.
  const translated = t(key)

  return !translated || translated === key ? humanizeToken(raw) : translated
}
