/**
 * @fileoverview Whether a production deployment switch is on: read from the
 * public feature flags (`/api/content/feature-flags`) through
 * `DEPLOYMENT_FLAG_PATHS`, and otherwise from `VERIFIED_DEPLOYMENT_STATE`
 * (data/seo/capability-directory.js).
 *
 * Shared by the /features directory (lib/seo/capability-directory.js) and the
 * page-provenance drift report (scripts/seo/provenance-drift-report.mjs). It
 * imports nothing but data, so the report can run in plain Node without the
 * app's dependencies installed.
 */

import { DEPLOYMENT_FLAG_PATHS, VERIFIED_DEPLOYMENT_STATE } from '../../data/seo/capability-directory.js'

/** Read a dotted path from the feature-flags payload: true, false or undefined. */
export function readFlag(flags, path) {
  const value = String(path).split('.').reduce(
    (node, key) => (node && typeof node === 'object' ? node[key] : undefined),
    flags,
  )
  return typeof value === 'boolean' ? value : undefined
}

/**
 * Whether a deployment switch is on. A published flag decides when it can be
 * read; otherwise the verified production state does, and an unknown switch is
 * treated as off.
 */
export function deploymentEnabled(name, flags = {}) {
  const paths = DEPLOYMENT_FLAG_PATHS[name]
  if (paths) {
    const values = (Array.isArray(paths) ? paths : [paths]).map((path) => readFlag(flags, path))
    if (values.some((value) => value === false)) return false
    if (values.every((value) => value === true)) return true
  }
  return VERIFIED_DEPLOYMENT_STATE[name] === true
}

/** Where a switch's state is read from for these flags: the live flags, or the verified state. */
export function deploymentSource(name, flags = {}) {
  const paths = DEPLOYMENT_FLAG_PATHS[name]
  const published = paths && (Array.isArray(paths) ? paths : [paths]).every((path) => readFlag(flags, path) !== undefined)
  if (published) return 'live flags'
  return Object.prototype.hasOwnProperty.call(VERIFIED_DEPLOYMENT_STATE, name) ? 'verified state' : 'unknown (off)'
}
