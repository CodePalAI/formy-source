import { readStorageItem, removeStorageItem, writeStorageItem } from '../browser/safe-storage.js'

/**
 * What the no-signup converter keeps in the browser, and for how long.
 *
 * The capability is the only thing that reads a guest's conversion back and
 * claims it into an account, so it lives in sessionStorage: this tab only,
 * gone when the tab closes, never in a URL, a cookie or localStorage. It
 * survives signing up or logging in in the same tab, Google included, which is
 * the one trip it has to make.
 *
 * The device id is a random value the browser keeps (localStorage) so the
 * converter can count a browser's conversions a day. It identifies nothing
 * but that browser, and the server only ever stores a keyed hash of it.
 */
export const GUEST_AI_CAPABILITY_KEY = 'formy:guest-ai-capability'
export const GUEST_AI_DEVICE_KEY = 'formy:guest-ai-device'

/** Where an account lands to claim the conversion. */
export const GUEST_AI_CLAIM_PATH = '/forms/create?from=guest-ai'

const TOKEN_PATTERN = /^fgc_[A-Za-z0-9_-]{43}$/
const DEVICE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

export function isGuestCapability(value) {
  return typeof value === 'string' && TOKEN_PATTERN.test(value)
}

export function rememberGuestCapability({ token, claimableUntil = null } = {}) {
  if (!isGuestCapability(token)) return false

  return writeStorageItem('session', GUEST_AI_CAPABILITY_KEY, JSON.stringify({
    v: 1,
    token,
    claimable_until: typeof claimableUntil === 'string' ? claimableUntil : null,
  }))
}

function readStashed() {
  const raw = readStorageItem('session', GUEST_AI_CAPABILITY_KEY)
  if (!raw) return null

  try {
    const stashed = JSON.parse(raw)
    return stashed && isGuestCapability(stashed.token) ? stashed : null
  } catch {
    return null
  }
}

function isOpen(stashed, now) {
  if (!stashed.claimable_until) return true
  const until = Date.parse(stashed.claimable_until)
  return Number.isNaN(until) || until > now
}

/** The capability, while its claim window is open, without using it up. */
export function peekGuestCapability(now = Date.now()) {
  const stashed = readStashed()
  return stashed && isOpen(stashed, now) ? stashed.token : null
}

/**
 * The capability, once: read and cleared together, so a reload or a later
 * visit to the create screen cannot claim it a second time.
 */
export function takeGuestCapability(now = Date.now()) {
  const stashed = readStashed()
  removeStorageItem('session', GUEST_AI_CAPABILITY_KEY)

  return stashed && isOpen(stashed, now) ? stashed.token : null
}

export function forgetGuestCapability() {
  removeStorageItem('session', GUEST_AI_CAPABILITY_KEY)
}

function randomDeviceId() {
  const cryptoApi = globalThis.crypto
  if (!cryptoApi?.getRandomValues) return null

  const bytes = new Uint8Array(18)
  cryptoApi.getRandomValues(bytes)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)

  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * This browser's id for the daily limit, made once. Null when storage is
 * blocked: the converter then counts by network alone, which is stricter.
 */
export function guestDeviceId() {
  const existing = readStorageItem('local', GUEST_AI_DEVICE_KEY)
  if (typeof existing === 'string' && DEVICE_PATTERN.test(existing)) return existing

  const created = randomDeviceId()
  if (!created || !writeStorageItem('local', GUEST_AI_DEVICE_KEY, created)) return null

  return created
}
