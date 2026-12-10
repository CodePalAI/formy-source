/**
 * Safe Web Storage access.
 *
 * Reading `window.localStorage` is not a safe operation. Per the spec the
 * *property getter itself* throws `SecurityError` when "the request violates a
 * policy decision" — which is what browsers do once the user blocks cookies.
 * On iOS Safari with "Block All Cookies" (and in Lockdown Mode) that surfaces
 * as `SecurityError: The operation is insecure.`, and it is raised before any
 * `getItem`/`setItem` call ever runs.
 *
 * That is why the usual defensive spellings are not defences at all:
 *
 *   if (!window.sessionStorage) return          // the read itself throws
 *   window.sessionStorage?.removeItem(key)      // optional chaining is too late
 *   if (typeof localStorage !== 'undefined')    // `typeof` still invokes the getter
 *
 * All three evaluate the getter, so each one throws at exactly the point it was
 * meant to protect. Production proved it: `SecurityError: The operation is
 * insecure.` was thrown from a bare `window.localStorage.getItem(...)`
 * debug-flag probe on iOS Safari 18.2 and took the page render down with it.
 *
 * Every helper here treats storage as strictly best-effort: the read happens
 * inside the try, and an unreachable store degrades to "no stored value"
 * instead of to an exception. Callers get the same answer for "storage is
 * blocked" and "nothing was ever stored", which is the right behaviour for the
 * preferences and debug flags this backs.
 */

const AREA_PROPERTIES = {
  local: 'localStorage',
  session: 'sessionStorage',
}

/**
 * The requested `Storage`, or `undefined` when it cannot be reached.
 *
 * `undefined` rather than `null` so the result can be handed straight to
 * VueUse's `useStorage`, which falls back to an in-memory ref when its storage
 * argument is falsy.
 *
 * @param {'local' | 'session'} area
 * @returns {Storage | undefined}
 */
export function getStorageArea(area) {
  const property = AREA_PROPERTIES[area]

  if (!property) return undefined

  try {
    // Reading this property is the operation that throws, so it has to sit
    // inside the try rather than behind a check in front of it.
    return globalThis[property] || undefined
  } catch {
    return undefined
  }
}

/**
 * @param {'local' | 'session'} area
 * @param {string} key
 * @returns {string | null} the stored value, or `null` when unavailable.
 */
export function readStorageItem(area, key) {
  try {
    return getStorageArea(area)?.getItem(key) ?? null
  } catch {
    return null
  }
}

/**
 * @returns {boolean} whether the value was actually persisted.
 */
export function writeStorageItem(area, key, value) {
  try {
    const storage = getStorageArea(area)

    if (!storage) return false

    storage.setItem(key, value)

    return true
  } catch {
    // Also covers QuotaExceededError, which Safari raises for any write in
    // private browsing even when the store itself is readable.
    return false
  }
}

/**
 * @returns {boolean} whether the key was actually removed.
 */
export function removeStorageItem(area, key) {
  try {
    const storage = getStorageArea(area)

    if (!storage) return false

    storage.removeItem(key)

    return true
  } catch {
    return false
  }
}

/**
 * Reads an opt-in flag. Used by the `formy:*-debug` probes, which run during
 * render and so must never be able to throw.
 *
 * @returns {boolean}
 */
export function isStorageFlagEnabled(area, key, enabledValue = '1') {
  return readStorageItem(area, key) === enabledValue
}
