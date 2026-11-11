import { describe, it, expect, vi } from 'vitest'
import {
  decodeJwtPayload,
  getTokenSecondsRemaining,
  shouldRefreshToken,
} from '../../lib/auth/jwt.js'
import { createTokenRefresher } from '../../lib/auth/token-refresh.js'

const encode = (obj) =>
  Buffer.from(JSON.stringify(obj))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const makeToken = (payload) => `header.${encode(payload)}.signature`

const SEVEN_DAYS = 7 * 24 * 60 * 60

describe('decodeJwtPayload', () => {
  it('decodes a payload', () => {
    expect(decodeJwtPayload(makeToken({ sub: 42, exp: 1 }))).toEqual({ sub: 42, exp: 1 })
  })

  it('returns null for malformed input', () => {
    expect(decodeJwtPayload(null)).toBeNull()
    expect(decodeJwtPayload('not-a-jwt')).toBeNull()
    expect(decodeJwtPayload('a.b.c')).toBeNull()
  })
})

describe('getTokenSecondsRemaining', () => {
  it('reports the remaining lifetime', () => {
    const now = 1_800_000_000_000
    const token = makeToken({ iat: now / 1000, exp: now / 1000 + 100 })

    expect(getTokenSecondsRemaining(token, now)).toBe(100)
  })

  it('goes negative once expired', () => {
    const now = 1_800_000_000_000
    const token = makeToken({ exp: now / 1000 - 10 })

    expect(getTokenSecondsRemaining(token, now)).toBe(-10)
  })

  it('returns null without an exp claim', () => {
    expect(getTokenSecondsRemaining(makeToken({ sub: 1 }))).toBeNull()
  })
})

describe('shouldRefreshToken', () => {
  const issuedAt = 1_800_000_000
  const token = makeToken({ iat: issuedAt, exp: issuedAt + SEVEN_DAYS })

  it('leaves a fresh token alone', () => {
    expect(shouldRefreshToken(token, (issuedAt + 60) * 1000)).toBe(false)
    // One second before the half-life.
    expect(shouldRefreshToken(token, (issuedAt + SEVEN_DAYS / 2 - 1) * 1000)).toBe(false)
  })

  it('renews once past the half-life', () => {
    expect(shouldRefreshToken(token, (issuedAt + SEVEN_DAYS / 2) * 1000)).toBe(true)
    expect(shouldRefreshToken(token, (issuedAt + SEVEN_DAYS - 60) * 1000)).toBe(true)
  })

  it('does not try to renew an already expired token', () => {
    // Expired tokens are the 401 handler's problem; the API would reject them.
    expect(shouldRefreshToken(token, (issuedAt + SEVEN_DAYS + 1) * 1000)).toBe(false)
  })

  it('falls back to a last-day window when iat is missing', () => {
    const noIat = makeToken({ exp: issuedAt + SEVEN_DAYS })

    expect(shouldRefreshToken(noIat, (issuedAt + SEVEN_DAYS / 2) * 1000)).toBe(false)
    expect(shouldRefreshToken(noIat, (issuedAt + SEVEN_DAYS - 3600) * 1000)).toBe(true)
  })

  it('ignores unusable tokens', () => {
    expect(shouldRefreshToken(null)).toBe(false)
    expect(shouldRefreshToken(makeToken({ sub: 1 }))).toBe(false)
  })
})

describe('createTokenRefresher', () => {
  const issuedAt = 1_800_000_000
  const staleToken = makeToken({ iat: issuedAt, exp: issuedAt + SEVEN_DAYS })
  const staleNow = (issuedAt + SEVEN_DAYS / 2 + 10) * 1000
  const freshNow = (issuedAt + 60) * 1000

  const build = (overrides = {}) => {
    const setToken = vi.fn()
    const refresh = vi.fn().mockResolvedValue({ token: 'renewed', expires_in: SEVEN_DAYS })
    const refresher = createTokenRefresher({
      getToken: () => staleToken,
      refresh,
      setToken,
      ...overrides,
    })

    return { refresher, refresh, setToken }
  }

  it('stores the renewed token', async () => {
    const { refresher, refresh, setToken } = build()

    await expect(refresher({ now: staleNow })).resolves.toMatchObject({ refreshed: true })
    expect(refresh).toHaveBeenCalledOnce()
    expect(setToken).toHaveBeenCalledWith('renewed', SEVEN_DAYS)
  })

  it('does nothing while the token is fresh', async () => {
    const { refresher, refresh } = build()

    await expect(refresher({ now: freshNow })).resolves.toMatchObject({ reason: 'fresh' })
    expect(refresh).not.toHaveBeenCalled()
  })

  it('does nothing when signed out', async () => {
    const { refresher, refresh } = build({ getToken: () => null })

    await expect(refresher({ now: staleNow })).resolves.toMatchObject({ reason: 'unauthenticated' })
    expect(refresh).not.toHaveBeenCalled()
  })

  it('does nothing in local actor mode', async () => {
    const { refresher, refresh } = build({ isLocalActorMode: () => true })

    await expect(refresher({ now: staleNow })).resolves.toMatchObject({ reason: 'local-actor' })
    expect(refresh).not.toHaveBeenCalled()
  })

  it('collapses concurrent triggers into one request', async () => {
    // Tab focus and the interval tick can fire together; minting two tokens
    // would race two cookie writes.
    const { refresher, refresh } = build()

    await Promise.all([
      refresher({ now: staleNow }),
      refresher({ now: staleNow }),
      refresher({ now: staleNow }),
    ])

    expect(refresh).toHaveBeenCalledOnce()
  })

  it('survives a failed renewal without clearing the session', async () => {
    const { refresher, setToken } = build({
      refresh: vi.fn().mockRejectedValue(new Error('offline')),
    })

    await expect(refresher({ now: staleNow })).resolves.toMatchObject({ reason: 'error' })
    expect(setToken).not.toHaveBeenCalled()
  })

  it('retries after a failure instead of latching', async () => {
    const refresh = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ token: 'renewed', expires_in: SEVEN_DAYS })
    const { refresher } = build({ refresh })

    await refresher({ now: staleNow })
    await expect(refresher({ now: staleNow })).resolves.toMatchObject({ refreshed: true })
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('can be forced regardless of the half-life', async () => {
    const { refresher, refresh } = build()

    await refresher({ now: freshNow, force: true })
    expect(refresh).toHaveBeenCalledOnce()
  })
})
