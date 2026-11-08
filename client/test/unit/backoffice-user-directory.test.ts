import { describe, expect, it } from 'vitest'
import {
  USER_DIRECTORY_DEFAULTS,
  USER_COLUMN_PRESETS,
  activeUserFilterKeys,
  matchesUserView,
  readUserDetail,
  readUserDirectorySummary,
  readUserVerification,
  userRoleKey,
  userOperationError,
  verificationExclusion,
} from '../../lib/backoffice/user-directory.js'

describe('user directory scope', () => {
  it('does not confuse sorting, paging or whitespace with filtering', () => {
    expect(activeUserFilterKeys({ ...USER_DIRECTORY_DEFAULTS, q: '  ', sort: 'name', page: 7 })).toEqual([])
    expect(activeUserFilterKeys({ ...USER_DIRECTORY_DEFAULTS, role: 'staff', two_factor: 'disabled', q: '  Dana  ' }))
      .toEqual(['q', 'role', 'two_factor'])
  })

  it('only highlights a global snapshot cohort when its entire scope matches', () => {
    expect(matchesUserView({ ...USER_DIRECTORY_DEFAULTS, status: 'blocked' }, { status: 'blocked' })).toBe(true)
    expect(matchesUserView({ ...USER_DIRECTORY_DEFAULTS, status: 'blocked', plan: 'pro' }, { status: 'blocked' })).toBe(false)
    expect(matchesUserView({ ...USER_DIRECTORY_DEFAULTS, q: 'dana' }, {})).toBe(false)
    expect(matchesUserView({ ...USER_DIRECTORY_DEFAULTS, sort: 'name', page: 3 }, {})).toBe(true)
  })

  it('keeps the familiar operational columns and makes security an explicit lens', () => {
    expect(USER_COLUMN_PRESETS.operations).toContain('channel')
    expect(USER_COLUMN_PRESETS.security).toContain('two_factor_enabled')
    expect(USER_COLUMN_PRESETS.security).toContain('role')
    expect(USER_COLUMN_PRESETS.acquisition).toContain('campaign')
  })

  it('does not mislabel an administrator as a moderator when both flags are set', () => {
    expect(userRoleKey({ admin: true, moderator: true })).toBe('admin')
    expect(userRoleKey({ admin: false, moderator: true })).toBe('moderator')
    expect(userRoleKey({ admin: false, moderator: false })).toBe('user')
  })

  it('explains why selected accounts are excluded from verification', () => {
    expect(verificationExclusion({ is_blocked: true, email_verified_at: null })).toBe('blocked')
    expect(verificationExclusion({ is_blocked: false, email_verified_at: '2026-09-11T10:00:00Z' })).toBe('verified')
    expect(verificationExclusion({ is_blocked: false, email_verified_at: null })).toBeNull()
  })
})

describe('user directory response integrity', () => {
  const summary = {
    total: 204, new_7d: 12, unverified: 6, without_forms: 31, trials: 3, paying: 4,
    available_feature_flags: ['morning_integration'], generated_at: '2026-09-11T09:00:00Z',
  }

  it('accepts real zero counts without using page length as a fallback', () => {
    expect(readUserDirectorySummary({ ...summary, unverified: 0 }).unverified).toBe(0)
  })

  it.each([
    null,
    { ...summary, total: '204' },
    { ...summary, paying: -1 },
    { ...summary, trials: undefined },
    { ...summary, new_7d: null },
    { ...summary, generated_at: 'not-a-date' },
    { ...summary, generated_at: 1 },
    { ...summary, available_feature_flags: [null] },
  ])('rejects malformed snapshots instead of presenting invented counts', (value) => {
    expect(() => readUserDirectorySummary(value)).toThrow('Invalid user directory summary')
  })

  it('requires a real verification timestamp for the correct account', () => {
    const user = { id: 42 }
    expect(() => readUserVerification({ changed: true }, user)).toThrow()
    expect(() => readUserVerification({ user: { id: 43, email_verified_at: '2026-09-11T09:00:00Z' } }, user)).toThrow()
    expect(() => readUserVerification({ user: { id: 42, email_verified_at: 'not-a-date' } }, user)).toThrow()
    expect(() => readUserVerification({ changed: 'false', user: { id: 42, email_verified_at: '2026-09-11T09:00:00Z' } }, user)).toThrow()
    expect(readUserVerification({ changed: false, user: { id: 42, email_verified_at: '2026-09-11T09:00:00Z' } }, user).changed).toBe(false)
  })

  it('rejects incomplete or wrong-account inspector responses before enabling actions', () => {
    const user = {
      id: 42, email: 'dana@example.test', email_verified_at: null,
      is_blocked: false, admin: false, moderator: false, two_factor_enabled: false,
    }
    expect(readUserDetail({ data: user }, 42)).toEqual(user)
    expect(() => readUserDetail({ data: { ...user, id: 43 } }, 42)).toThrow()
    expect(() => readUserDetail({ data: { ...user, is_blocked: undefined } }, 42)).toThrow()
    expect(() => readUserDetail({ data: { ...user, email_verified_at: 'invalid' } }, 42)).toThrow()
    expect(() => readUserDetail({ data: null }, 42)).toThrow()
  })

  it('supports the older timestamp-only response without a success-shaped fallback', () => {
    expect(readUserVerification({ email_verified_at: '2026-09-11T09:00:00Z' }, { id: 42 }).updated)
      .toEqual({ id: 42, email_verified_at: '2026-09-11T09:00:00Z' })
  })

  it('shows the API explanation but does not expose transport URLs', () => {
    expect(userOperationError({ data: { message: 'Account blocked' } }, 'Retry')).toBe('Account blocked')
    expect(userOperationError({ message: 'GET http://private-api/users failed' }, 'Retry')).toBe('Retry')
  })
})
