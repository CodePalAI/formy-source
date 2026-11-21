/**
 * The nonprofit / student discount, as the buyer sees it.
 *
 * Eligibility is decided by the server; nothing here can grant anything. These
 * helpers only turn the status the API returns
 * (`GET /subscription/discount-request`) into what a screen should say, check
 * a form before it is sent, and work out the discounted price shown until
 * Paddle's own totals arrive.
 *
 * Pure functions only (no Vue, no network), so the rules a buyer meets are
 * unit-testable on their own.
 */

export const DISCOUNT_REQUEST_TYPES = ['nonprofit', 'student']

/** The default; the server sends the configured value in `limits`. */
export const DEFAULT_MAX_PROOF_KB = 10240

/** Matches the server's sniffed allowlist (DiscountProofStore::ALLOWED_MIME_TYPES). */
export const PROOF_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]

const PROOF_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']

/** The `accept` attribute for the proof input. */
export const PROOF_ACCEPT = [...PROOF_MIME_TYPES, ...PROOF_EXTENSIONS.map((ext) => `.${ext}`)].join(',')

/**
 * "58-0123456", "580 123 456" and "58־0123456" (Hebrew maqaf) all mean the
 * same number. Only the digits are kept; anything else is left for the
 * validity check to refuse.
 */
export function normalizeRegistrationNumber(value) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[\s\-\u2010-\u2015\u05BE]+/g, '')
}

/** A registered nonprofit's number (מספר עמותה) has nine digits. */
export function isValidRegistrationNumber(value) {
  return /^\d{9}$/.test(normalizeRegistrationNumber(value))
}

function extensionOf(name) {
  const match = /\.([a-z0-9]+)$/i.exec(String(name || ''))
  return match ? match[1].toLowerCase() : ''
}

/**
 * Why a picked file would be refused, or null when it is fine. The server
 * checks again, on the file's contents; this only spares a 10MB upload that
 * was never going to be accepted.
 *
 * @returns {null|'missing'|'type'|'size'}
 */
export function proofFileProblem(file, { maxKb = DEFAULT_MAX_PROOF_KB } = {}) {
  if (!file) return 'missing'

  const type = String(file.type || '').toLowerCase()
  const typeKnown = PROOF_MIME_TYPES.includes(type)
  // Phones often report HEIC photos with an empty type.
  if (!typeKnown && !(type === '' && PROOF_EXTENSIONS.includes(extensionOf(file.name)))) {
    return 'type'
  }

  const size = Number(file.size)
  if (Number.isFinite(size) && size > maxKb * 1024) return 'size'

  return null
}

/**
 * What a screen should show, from the API's status payload.
 *
 * `hidden` when the deployment offers no discount (or the payload is missing),
 * so callers can render nothing at all. A withdrawn request reads as no
 * request: the user took it back and may simply ask again.
 *
 * @param {object|null} eligibility the `eligibility` object from the API
 * @returns {{
 *   state: 'hidden'|'none'|'pending'|'approved'|'rejected'|'expired',
 *   canSubmit: boolean,
 *   percent: number,
 *   type: string|null,
 *   organization: string|null,
 *   reason: string|null,
 *   submittedAt: string|null,
 *   decidedAt: string|null,
 *   subscriptionState: string,
 *   subscriptionDiscounted: boolean,
 * }}
 */
export function discountStatusView(eligibility) {
  const percent = Number(eligibility?.percent) > 0 ? Number(eligibility.percent) : 50
  const base = {
    state: 'hidden',
    canSubmit: false,
    percent,
    type: null,
    organization: null,
    reason: null,
    submittedAt: null,
    decidedAt: null,
    subscriptionState: eligibility?.subscription?.state || 'none',
    subscriptionDiscounted: Boolean(eligibility?.subscription?.discounted),
  }
  if (!eligibility || eligibility.offered !== true) return base

  const request = eligibility.request || null
  const status = request?.status
  const state = ['pending', 'approved', 'rejected', 'expired'].includes(status) ? status : 'none'

  return {
    ...base,
    state,
    canSubmit: Boolean(eligibility.can_submit),
    type: DISCOUNT_REQUEST_TYPES.includes(request?.type) ? request.type : null,
    organization: request?.organization_name || null,
    reason: state === 'rejected' ? request?.reason || null : null,
    submittedAt: request?.submitted_at || null,
    decidedAt: request?.decided_at || null,
  }
}

/** The price after the discount, to the agora. */
export function discountedAmount(amount, percent) {
  const value = Number(amount)
  const off = Number(percent)
  if (!Number.isFinite(value)) return null
  if (!Number.isFinite(off) || off <= 0 || off >= 100) return value

  return Math.round(value * (100 - off)) / 100
}

/**
 * The multipart body the API takes. Empty optional fields are left out
 * rather than sent as empty strings, and the registration number only
 * travels with a nonprofit request.
 */
export function buildDiscountRequestFormData(fields, file, FormDataImpl = globalThis.FormData) {
  const body = new FormDataImpl()
  body.append('type', fields.type)
  body.append('organization_name', String(fields.organization_name || '').trim())
  if (fields.type === 'nonprofit') {
    body.append('registration_number', normalizeRegistrationNumber(fields.registration_number))
  }
  const note = String(fields.note || '').trim()
  if (note) body.append('note', note)
  for (const key of ['plan_family', 'plan_interval', 'source_surface']) {
    if (fields[key]) body.append(key, fields[key])
  }
  if (file) body.append('proof', file, file.name)

  return body
}
