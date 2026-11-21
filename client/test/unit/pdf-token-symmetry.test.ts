/**
 * Formy PDF feature — symmetry test between PHP's `PdfPayloadSigner` and
 * the Nuxt-side `verifyPdfToken`. Tokens in this fixture are minted by
 * the PHP class with a fixed secret + iat=1700000000; if either side
 * drifts (algo, JSON key order, padding), this test fails loudly.
 *
 * To regenerate the fixtures:
 *   docker exec opnform-api php -r "..."  (see the test helper below)
 */

import { describe, expect, it } from 'vitest'
import { Buffer } from 'node:buffer'

import { InvalidPdfTokenError, verifyPdfToken } from '../../server/utils/pdfToken'

const SECRET = 'shared-test-secret-key-for-fixtures'
const PHP_IAT = 1_700_000_000
const PHP_EXP = 1_700_000_600

// Verbatim outputs from the PHP signer (TTL = 600s, iat = PHP_IAT).
const SUBMISSION_TOKEN
  = 'eyJmb3JtX2lkIjo0Miwic3VibWlzc2lvbl9pZCI6OTksImtpbmQiOiJzdWJtaXNzaW9uIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjE3MDAwMDA2MDB9._9e0Qa2UWjov1kC7G2zdznCjixe_vBLMiPrAFRM3LG0'

const PREVIEW_TOKEN
  = 'eyJmb3JtX2lkIjo3LCJzdWJtaXNzaW9uX2lkIjpudWxsLCJraW5kIjoicHJldmlldyIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxNzAwMDAwNjAwfQ.LVlccOPHcwOBt2-f4ZQnSUktuKICjabQjhQ5mkghIX4'

describe('verifyPdfToken (PHP -> TS symmetry)', () => {
  it('decodes a submission token minted by PHP', () => {
    const payload = verifyPdfToken(SUBMISSION_TOKEN, { secret: SECRET, now: PHP_IAT + 1 })
    expect(payload).toEqual({
      form_id: 42,
      submission_id: 99,
      kind: 'submission',
      iat: PHP_IAT,
      exp: PHP_EXP,
    })
  })

  it('decodes a preview token minted by PHP', () => {
    const payload = verifyPdfToken(PREVIEW_TOKEN, { secret: SECRET, now: PHP_IAT + 1 })
    expect(payload).toEqual({
      form_id: 7,
      submission_id: null,
      kind: 'preview',
      iat: PHP_IAT,
      exp: PHP_EXP,
    })
  })

  it('rejects a PHP token after expiry', () => {
    expect(() => verifyPdfToken(SUBMISSION_TOKEN, { secret: SECRET, now: PHP_EXP + 1 }))
      .toThrowError(InvalidPdfTokenError)
  })

  it('rejects a PHP token under a different secret', () => {
    expect(() => verifyPdfToken(SUBMISSION_TOKEN, { secret: 'other-secret', now: PHP_IAT + 1 }))
      .toThrowError(InvalidPdfTokenError)
  })

  it('rejects a tampered payload segment', () => {
    const [body, sig] = SUBMISSION_TOKEN.split('.')
    const flipped = body.slice(0, -1) + (body.slice(-1) === 'A' ? 'B' : 'A')
    const tampered = `${flipped}.${sig}`
    expect(() => verifyPdfToken(tampered, { secret: SECRET, now: PHP_IAT + 1 }))
      .toThrowError(InvalidPdfTokenError)
  })

  it('rejects a non-canonical signature encoding', () => {
    const [payload, signature] = SUBMISSION_TOKEN.split('.')
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const lastIndex = alphabet.indexOf(signature.slice(-1))
    expect(lastIndex % 4).toBe(0)

    const aliasSignature = signature.slice(0, -1) + alphabet[lastIndex + 1]
    const decode = (value: string): Buffer => Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/') + '=', 'base64')
    expect(decode(aliasSignature).equals(decode(signature))).toBe(true)

    expect(() => verifyPdfToken(`${payload}.${aliasSignature}`, { secret: SECRET, now: PHP_IAT + 1 }))
      .toThrowError(InvalidPdfTokenError)
  })

  it.each([
    ['no-dot', 'this-has-no-separator'],
    ['two-dots', 'a.b.c'],
    ['empty', ''],
    ['invalid-base64', '!@#.$%^'],
  ])('rejects malformed tokens (%s)', (_label, bad) => {
    expect(() => verifyPdfToken(bad, { secret: SECRET, now: PHP_IAT + 1 }))
      .toThrowError(InvalidPdfTokenError)
  })

  it('rejects an empty secret', () => {
    expect(() => verifyPdfToken(SUBMISSION_TOKEN, { secret: '', now: PHP_IAT + 1 }))
      .toThrowError(InvalidPdfTokenError)
  })
})
