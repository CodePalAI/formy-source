import { toDate } from './time.js'

export const USER_DIRECTORY_DEFAULTS = Object.freeze({
  q: '',
  status: 'all',
  plan: 'all',
  partner: 'all',
  role: 'all',
  two_factor: 'all',
  feature_flag: 'all',
  channel: 'all',
  activity: 'all',
  source: '',
  medium: '',
  campaign: '',
  referrer: '',
  landing: '',
  self_source: 'all',
  signup: 'all',
  usage: 'all',
  sort: 'newest',
  page: 1,
  per_page: 25,
})

export const USER_ATTRIBUTION_KEYS = ['source', 'medium', 'campaign', 'referrer', 'landing']
const CONTROL_KEYS = new Set(['sort', 'page', 'per_page'])

export const USER_COLUMN_PRESETS = {
  operations: ['name', 'phone', 'account', 'forms_count', 'submissions_count', 'email_engagement', 'channel', 'last_seen_at', 'created_at'],
  security: ['name', 'account', 'role', 'two_factor_enabled', 'email_verified_at', 'last_seen_at'],
  acquisition: ['name', 'account', 'channel', 'source', 'campaign', 'signup_source', 'created_at'],
}

export function activeUserFilterKeys(filters) {
  return Object.keys(USER_DIRECTORY_DEFAULTS).filter((key) => {
    if (CONTROL_KEYS.has(key)) return false
    const value = typeof filters[key] === 'string' ? filters[key].trim() : filters[key]
    return value !== undefined && value !== USER_DIRECTORY_DEFAULTS[key]
  })
}

export function matchesUserView(filters, patch) {
  const active = activeUserFilterKeys(filters)
  const keys = Object.keys(patch).filter((key) => !CONTROL_KEYS.has(key))
  return active.length === keys.length && keys.every((key) => filters[key] === patch[key])
}

export function userRoleKey(user) {
  return user?.admin ? 'admin' : user?.moderator ? 'moderator' : 'user'
}

export function verificationExclusion(user) {
  if (user.is_blocked) return 'blocked'
  if (user.email_verified_at) return 'verified'
  return null
}

export function readUserDirectorySummary(response) {
  const keys = ['total', 'new_7d', 'unverified', 'without_forms', 'trials', 'paying']
  if (!response || keys.some((key) => !Number.isSafeInteger(response[key]) || response[key] < 0)
    || typeof response.generated_at !== 'string' || !toDate(response.generated_at) || !Array.isArray(response.available_feature_flags)
    || response.available_feature_flags.some((flag) => typeof flag !== 'string')) {
    throw new Error('Invalid user directory summary')
  }
  return response
}

export function readUserDetail(response, userId) {
  const user = response?.data
  if (!user || user.id !== userId || typeof user.email !== 'string' || !user.email
    || ['is_blocked', 'admin', 'moderator', 'two_factor_enabled'].some((key) => typeof user[key] !== 'boolean')
    || (user.email_verified_at !== null && !toDate(user.email_verified_at))) {
    throw new Error('Invalid user detail response')
  }
  return user
}

export function readUserVerification(response, user) {
  const updated = response?.user || { id: user.id, email_verified_at: response?.email_verified_at }
  if (updated.id !== user.id || typeof updated.email_verified_at !== 'string' || !toDate(updated.email_verified_at)
    || (response?.changed !== undefined && typeof response.changed !== 'boolean')) {
    throw new Error('Invalid email verification response')
  }
  return { updated, changed: response?.changed !== false }
}

export function userOperationError(error, fallback) {
  return error?.data?.message || error?.response?.data?.message || fallback
}
