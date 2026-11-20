/**
 * Formy PDF feature — Nuxt-side verifier for the signed payload contract.
 *
 * Mirror of `api/app/Services/Pdf/PdfPayloadSigner.php`. Any change to the
 * wire format MUST be applied to BOTH files; see the PHP class doc for
 * the canonical schema. Tests in
 * `client/test/unit/pdf-token-symmetry.test.ts` lock symmetry by
 * decoding fixture tokens minted by the PHP signer.
 *
 * The runtime uses Node's WebCrypto via Nitro (already available in the
 * server runtime that consumes this module), so no extra deps.
 */

import { Buffer } from 'node:buffer'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const PDF_TOKEN_KIND_SUBMISSION = 'submission'
export const PDF_TOKEN_KIND_PREVIEW = 'preview'

export type PdfTokenKind =
  | typeof PDF_TOKEN_KIND_SUBMISSION
  | typeof PDF_TOKEN_KIND_PREVIEW

export interface PdfTokenPayload {
  form_id: number
  submission_id: number | null
  kind: PdfTokenKind
  iat: number
  exp: number
}

export class InvalidPdfTokenError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidPdfTokenError'
  }
}

const base64UrlEncode = (value: Uint8Array): string =>
  Buffer.from(value).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')

const base64UrlDecode = (value: string): Buffer | null => {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    return null
  }

  // Restore padding stripped during base64url encoding.
  const padded = value.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = padded.length % 4
  const full = padLen === 0 ? padded : padded + '='.repeat(4 - padLen)
  try {
    const decoded = Buffer.from(full, 'base64')
    return base64UrlEncode(decoded) === value ? decoded : null
  } catch {
    return null
  }
}

export const verifyPdfToken = (
  token: string,
  options: { secret: string; now?: number },
): PdfTokenPayload => {
  if (!options.secret) {
    throw new InvalidPdfTokenError('Missing PDF signing secret.')
  }
  const now = options.now ?? Math.floor(Date.now() / 1000)

  const parts = token.split('.')
  if (parts.length !== 2) {
    throw new InvalidPdfTokenError('Token must have exactly one separator.')
  }
  const [encodedPayload, encodedSignature] = parts as [string, string]

  const rawPayload = base64UrlDecode(encodedPayload)
  const rawSignature = base64UrlDecode(encodedSignature)
  if (!rawPayload || !rawSignature) {
    throw new InvalidPdfTokenError('Token contains invalid base64.')
  }

  const expectedSignature = createHmac('sha256', options.secret).update(rawPayload).digest()
  if (
    rawSignature.length !== expectedSignature.length ||
    !timingSafeEqual(rawSignature, expectedSignature)
  ) {
    throw new InvalidPdfTokenError('Token signature does not verify.')
  }

  let decoded: unknown
  try {
    decoded = JSON.parse(rawPayload.toString('utf8'))
  } catch {
    throw new InvalidPdfTokenError('Token payload is not valid JSON.')
  }

  if (!decoded || typeof decoded !== 'object') {
    throw new InvalidPdfTokenError('Token payload must be an object.')
  }
  const candidate = decoded as Record<string, unknown>

  for (const key of ['form_id', 'submission_id', 'kind', 'iat', 'exp'] as const) {
    if (!(key in candidate)) {
      throw new InvalidPdfTokenError(`Token payload missing key: ${key}.`)
    }
  }
  if (typeof candidate.form_id !== 'number' || candidate.form_id <= 0 || !Number.isInteger(candidate.form_id)) {
    throw new InvalidPdfTokenError('Token form_id must be a positive integer.')
  }
  if (
    candidate.submission_id !== null
    && (typeof candidate.submission_id !== 'number' || candidate.submission_id <= 0 || !Number.isInteger(candidate.submission_id))
  ) {
    throw new InvalidPdfTokenError('Token submission_id must be null or a positive integer.')
  }
  if (candidate.kind !== PDF_TOKEN_KIND_SUBMISSION && candidate.kind !== PDF_TOKEN_KIND_PREVIEW) {
    throw new InvalidPdfTokenError('Token kind is not recognised.')
  }
  if (typeof candidate.iat !== 'number' || !Number.isInteger(candidate.iat)) {
    throw new InvalidPdfTokenError('Token iat must be an integer.')
  }
  if (typeof candidate.exp !== 'number' || !Number.isInteger(candidate.exp)) {
    throw new InvalidPdfTokenError('Token exp must be an integer.')
  }
  if (candidate.exp <= now) {
    throw new InvalidPdfTokenError('Token has expired.')
  }
  if (candidate.kind === PDF_TOKEN_KIND_SUBMISSION && candidate.submission_id === null) {
    throw new InvalidPdfTokenError('Submission tokens must include a submission_id.')
  }

  return {
    form_id: candidate.form_id,
    submission_id: (candidate.submission_id as number | null),
    kind: candidate.kind as PdfTokenKind,
    iat: candidate.iat,
    exp: candidate.exp,
  }
}
