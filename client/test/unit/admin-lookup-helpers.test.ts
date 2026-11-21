import { describe, expect, it } from 'vitest'
import {
  LOOKUP_LEGACY_PARAMS,
  LOOKUP_MIN_TERM_LENGTH,
  LOOKUP_USER_PARAM,
  createRequestSequence,
  isActionUnavailable,
  isDirectIdentifier,
  isMissingBillingCustomer,
  isMissingUser,
  isPermissionError,
  isSearchableTerm,
  lookupErrorMessage,
  lookupErrorStatus,
  normalizeLookupTerm,
  readLookupTarget,
} from '../../lib/backoffice/lookup.js'

describe('lookup term handling', () => {
  it('trims what an operator pasted out of a ticket', () => {
    expect(normalizeLookupTerm('  dana@example.test \n')).toBe('dana@example.test')
    expect(normalizeLookupTerm(null)).toBe('')
    expect(normalizeLookupTerm(42)).toBe('42')
  })

  it('refuses a term too short to be worth a round trip', () => {
    expect(isSearchableTerm('')).toBe(false)
    expect(isSearchableTerm('   ')).toBe(false)
    expect(isSearchableTerm('a')).toBe(false)
    expect(isSearchableTerm('ab')).toBe(true)
    expect(LOOKUP_MIN_TERM_LENGTH).toBe(2)
  })

  it('still searches a single-digit id, which is an exact match', () => {
    expect(isSearchableTerm('7')).toBe(true)
  })

  it('treats SQL wildcards as ordinary characters, not as searchable terms', () => {
    // `%` alone is one character: too short. The point is that it is never
    // treated as "match everything" on the way in either.
    expect(isSearchableTerm('%')).toBe(false)
    expect(isSearchableTerm('%%')).toBe(true)
    expect(isDirectIdentifier('%')).toBe(false)
    expect(isDirectIdentifier('_')).toBe(false)
  })

  it('recognises the identifiers fetch-user can resolve without a chooser', () => {
    expect(isDirectIdentifier('12')).toBe(true)
    expect(isDirectIdentifier('dana@example.test')).toBe(true)
    expect(isDirectIdentifier('dana')).toBe(false)
    expect(isDirectIdentifier('dana@example')).toBe(false)
    expect(isDirectIdentifier('דנה בן-דוד')).toBe(false)
  })
})

describe('deep-link target', () => {
  it('prefers the canonical parameter', () => {
    expect(readLookupTarget({ user: '9', identifier: 'dana@example.test' })).toBe('9')
    expect(LOOKUP_USER_PARAM).toBe('user')
  })

  it('keeps every historic parameter working', () => {
    for (const key of LOOKUP_LEGACY_PARAMS) {
      expect(readLookupTarget({ [key]: 'dana@example.test' })).toBe('dana@example.test')
    }
  })

  it('takes the first value when the router hands back an array', () => {
    expect(readLookupTarget({ user: ['9', '11'] })).toBe('9')
  })

  it('returns null for a link that carries no account', () => {
    expect(readLookupTarget({})).toBeNull()
    expect(readLookupTarget({ user: '  ' })).toBeNull()
    expect(readLookupTarget()).toBeNull()
  })
})

describe('request sequence', () => {
  it('only lets the newest request write', () => {
    const sequence = createRequestSequence()
    const first = sequence.next()
    const second = sequence.next()

    // "dan" resolving after "dana" must not repaint the results.
    expect(sequence.isCurrent(first)).toBe(false)
    expect(sequence.isCurrent(second)).toBe(true)
  })

  it('invalidates everything in flight when the operator starts over', () => {
    const sequence = createRequestSequence()
    const ticket = sequence.next()
    sequence.cancel()
    expect(sequence.isCurrent(ticket)).toBe(false)
  })
})

describe('error interpretation', () => {
  it('finds the message wherever the transport put it', () => {
    expect(lookupErrorMessage({ data: { message: 'a' } })).toBe('a')
    expect(lookupErrorMessage({ response: { _data: { message: 'b' } } })).toBe('b')
    expect(lookupErrorMessage({ message: 'c' })).toBe('c')
  })

  it('falls back instead of throwing on a network failure with no body', () => {
    expect(lookupErrorMessage(undefined, 'fallback')).toBe('fallback')
    expect(lookupErrorMessage(null, 'fallback')).toBe('fallback')
  })

  it('reads the status the transport exposed', () => {
    expect(lookupErrorStatus({ statusCode: 403 })).toBe(403)
    expect(lookupErrorStatus({ response: { status: 500 } })).toBe(500)
    expect(lookupErrorStatus({})).toBeNull()
  })

  it('separates a permission denial from a retryable fault', () => {
    expect(isPermissionError({ statusCode: 403 })).toBe(true)
    expect(isPermissionError({ statusCode: 401 })).toBe(true)
    expect(isPermissionError({ statusCode: 500 })).toBe(false)
    // 404 means "no such user", which is a different message entirely.
    expect(isPermissionError({ statusCode: 404 })).toBe(false)
  })

  it('reads the billing endpoints 400 as an empty state, not a fault', () => {
    expect(isMissingBillingCustomer({ statusCode: 400 })).toBe(true)
    expect(isMissingBillingCustomer({ statusCode: 500 })).toBe(false)
  })

  it('separates "no such account" from a genuine failure', () => {
    // `fetch-user` answers 400 for a missing user, an admin account and any
    // other refusal alike, so the status alone cannot be trusted; the API tags
    // the two knowable cases with a `reason`.
    for (const shape of [
      { data: { reason: 'not_found' } },
      { response: { _data: { reason: 'not_found' } } },
      { response: { data: { reason: 'not_found' } } },
    ]) {
      expect(isMissingUser({ statusCode: 400, ...shape })).toBe(true)
    }

    expect(isMissingUser({ statusCode: 400, data: { reason: 'is_admin' } })).toBe(false)
    expect(isMissingUser({ statusCode: 400 })).toBe(false)
    expect(isMissingUser({ statusCode: 500 })).toBe(false)
    expect(isMissingUser(new Error('network down'))).toBe(false)
  })
})

describe('unavailable actions', () => {
  it('names billing actions that still cannot run from the lookup', () => {
    expect(isActionUnavailable('discount')).toBe(false)
    expect(isActionUnavailable('extend_trial')).toBe(true)
    expect(isActionUnavailable('refund')).toBe(true)
    expect(isActionUnavailable('block')).toBe(false)
  })
})
