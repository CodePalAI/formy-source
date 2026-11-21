import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

import {
  MAX_BREADCRUMBS,
  MAX_CONSOLE_MESSAGE_LENGTH,
  trimBreadcrumb,
} from '../../lib/sentry/breadcrumbBudget.js'

const clientRoot = path.resolve(__dirname, '../..')

// @sentry/browser's makeFetchTransport:
//   keepalive: pendingBodySize <= 60000 && pendingCount < 15
// Anything at or above this loses keepalive and dies on navigation.
const KEEPALIVE_BUDGET_BYTES = 60000

describe('trimBreadcrumb', () => {
  it('drops breadcrumbs that merely echo a captured Sentry event', () => {
    expect(trimBreadcrumb({ category: 'sentry.event', message: 'x' })).toBeNull()
    expect(trimBreadcrumb({ category: 'sentry.transaction', message: 'x' })).toBeNull()
  })

  it('keeps the breadcrumbs that carry real context', () => {
    for (const category of ['console', 'fetch', 'navigation', 'ui.click', 'xhr']) {
      expect(trimBreadcrumb({ category, message: 'short' })).not.toBeNull()
    }
  })

  it('truncates only oversized console messages', () => {
    const long = 'א'.repeat(2000)
    const out = trimBreadcrumb({ category: 'console', message: long })
    expect(out.message).toHaveLength(MAX_CONSOLE_MESSAGE_LENGTH + 1) // + ellipsis
    expect(out.message.endsWith('…')).toBe(true)

    const short = { category: 'console', message: 'שלום' }
    expect(trimBreadcrumb(short).message).toBe('שלום')
  })

  it('does not truncate non-console categories', () => {
    const long = 'x'.repeat(2000)
    expect(trimBreadcrumb({ category: 'fetch', message: long }).message).toHaveLength(2000)
  })

  it('never mutates the breadcrumb it is given', () => {
    // The SDK reuses breadcrumb objects internally.
    const original = { category: 'console', message: 'y'.repeat(2000) }
    trimBreadcrumb(original)
    expect(original.message).toHaveLength(2000)
  })

  it('tolerates malformed input', () => {
    expect(trimBreadcrumb(null)).toBeNull()
    expect(trimBreadcrumb(undefined)).toBeNull()
    expect(trimBreadcrumb({ category: 'console' })).toEqual({ category: 'console' })
  })
})

describe('sentry.client.config.ts wiring', () => {
  const source = fs.readFileSync(path.join(clientRoot, 'sentry.client.config.ts'), 'utf8')

  it('applies the breadcrumb budget to the browser SDK', () => {
    expect(source).toContain('maxBreadcrumbs: MAX_BREADCRUMBS')
    // MCP telemetry suppression wraps the budget rather than replacing it, so the
    // hook still has to end in trimBreadcrumb for the cap to apply at all.
    expect(source).toMatch(/beforeBreadcrumb[\s\S]{0,240}return trimBreadcrumb\(breadcrumb\)/)
    expect(source).toContain('./lib/sentry/breadcrumbBudget')
  })

  it('keeps the cap meaningfully below the SDK default of 100', () => {
    expect(MAX_BREADCRUMBS).toBeLessThanOrEqual(40)
    expect(MAX_BREADCRUMBS).toBeGreaterThanOrEqual(15)
  })
})

// Regression guard against the payload shape that was actually losing events in
// production: 84 breadcrumbs, 39 of them console entries repeating a stack
// trace, totalling 63.4 KB — over the keepalive budget on breadcrumbs alone.
describe('the measured production payload now fits the keepalive budget', () => {
  const buildTrail = () => {
    const trail = []
    for (let i = 0; i < 39; i++) {
      trail.push({
        category: 'console',
        level: 'error',
        message: `SecurityError: The operation is insecure.\n${'    at Object.<anonymous> (https://formy.co.il/_nuxt/entry.js:1:1)\n'.repeat(24)}`,
      })
    }
    for (let i = 0; i < 25; i++) {
      trail.push({ category: 'sentry.event', message: 'SecurityError', event_id: `${i}`.padStart(32, '0') })
    }
    for (let i = 0; i < 14; i++) {
      trail.push({ category: 'fetch', data: { url: `https://formy.co.il/api/open/forms/${i}`, method: 'GET', status_code: 200 } })
    }
    for (let i = 0; i < 5; i++) trail.push({ category: 'navigation', data: { from: `/a${i}`, to: `/b${i}` } })
    trail.push({ category: 'ui.click', message: 'button.submit' })
    return trail
  }

  const sizeOf = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8')

  it('reproduces an over-budget trail before trimming', () => {
    const raw = buildTrail()
    expect(raw).toHaveLength(84)
    expect(sizeOf(raw)).toBeGreaterThan(KEEPALIVE_BUDGET_BYTES)
  })

  it('brings the trail under budget with room for the rest of the event', () => {
    const trimmed = buildTrail()
      .map(trimBreadcrumb)
      .filter(Boolean)
      .slice(-MAX_BREADCRUMBS)

    expect(trimmed.length).toBeLessThanOrEqual(MAX_BREADCRUMBS)
    expect(trimmed.every((b) => b.category !== 'sentry.event')).toBe(true)

    // Half the budget, so the exception, request, tags and contexts still fit.
    expect(sizeOf(trimmed)).toBeLessThan(KEEPALIVE_BUDGET_BYTES / 2)
  })
})
