/**
 * @fileoverview Native campaign attribution for public form submissions.
 *
 * The public form reads campaign parameters off its own URL and — when
 * embedded — off the host page via the trusted SDK handshake. They travel to
 * the API as `tracking_parameters` and are stored under `meta.attribution`,
 * never inside `data`, so they can never collide with a form field id.
 *
 * This module is deliberately free of i18n: the parameter list is a protocol
 * shared with `api/app/Service/Forms/SubmissionAttribution.php` and must stay
 * byte-identical to it. Human-readable Hebrew labels live in the locale files
 * under `forms.submissions.attribution.*` and are resolved at the render site.
 */

export const ATTRIBUTION_MAX_VALUE_LENGTH = 2048

/**
 * Closed allowlist, mirroring `SubmissionAttribution::PARAMETERS`. Kept closed
 * rather than matching a `utm_*` prefix so a visitor cannot write arbitrary
 * keys of arbitrary size into a submission's meta.
 */
export const ATTRIBUTION_PARAMETERS = Object.freeze([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_id',
  'utm_term',
  'utm_content',
  'utm_source_platform',
  'utm_creative_format',
  'utm_marketing_tactic',
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'fbclid',
  'ttclid',
  'msclkid',
])

/** Namespaced column id, e.g. `meta.attribution.utm_source`. */
export function attributionColumnId(parameter) {
  return `meta.attribution.${parameter}`
}

/**
 * Literal-key accessor. The column id contains dots, and TanStack would read
 * an `accessorKey` with dots as a nested path — which does not exist on the
 * flattened row — so the lookup has to be spelled out.
 */
export function attributionColumnAccessor(parameter) {
  return row => row?.[attributionColumnId(parameter)]
}

export function attributionParameterFromColumnId(columnId) {
  const prefix = 'meta.attribution.'
  if (typeof columnId !== 'string' || !columnId.startsWith(prefix)) return null

  const parameter = columnId.slice(prefix.length)
  return ATTRIBUTION_PARAMETERS.includes(parameter) ? parameter : null
}

/**
 * Which parameters actually carry a value across the given rows. Used to keep
 * the column picker showing only campaigns this form has really seen, instead
 * of all sixteen every time.
 */
export function detectedAttributionParameters(rows) {
  if (!Array.isArray(rows)) return []

  return ATTRIBUTION_PARAMETERS.filter(parameter => rows.some((row) => {
    const value = row?.[attributionColumnId(parameter)]
    return value !== undefined && value !== null && value !== ''
  }))
}

/** Drop anything unrecognised, blank, non-string or over the length cap. */
export function sanitizeAttribution(parameters) {
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) return {}

  return ATTRIBUTION_PARAMETERS.reduce((attribution, parameter) => {
    const value = parameters[parameter]
    if (typeof value !== 'string' || value.trim() === '' || value.length > ATTRIBUTION_MAX_VALUE_LENGTH) {
      return attribution
    }

    attribution[parameter] = value
    return attribution
  }, {})
}

/**
 * Read attribution from a query string or `URLSearchParams`.
 *
 * A repeated parameter (`?utm_source=&utm_source=newsletter`) takes the first
 * *usable* value rather than the first value, so a stray empty duplicate does
 * not silently erase a real campaign.
 */
export function extractAttribution(searchParams) {
  let params
  try {
    params = searchParams instanceof URLSearchParams
      ? searchParams
      : new URLSearchParams(searchParams || '')
  } catch {
    return {}
  }

  return ATTRIBUTION_PARAMETERS.reduce((attribution, parameter) => {
    const value = params.getAll(parameter).find(candidate => (
      candidate.trim() !== '' && candidate.length <= ATTRIBUTION_MAX_VALUE_LENGTH
    ))

    if (value !== undefined) attribution[parameter] = value

    return attribution
  }, {})
}

/**
 * The form's own URL wins over the host page's.
 *
 * When a form is embedded, the campaign parameters on the iframe src were put
 * there deliberately by whoever built the embed, whereas the parent URL is
 * whatever the visitor happened to arrive on. Deliberate beats incidental.
 */
export function mergeAttribution(iframeAttribution, parentAttribution) {
  return {
    ...sanitizeAttribution(parentAttribution),
    ...sanitizeAttribution(iframeAttribution),
  }
}
