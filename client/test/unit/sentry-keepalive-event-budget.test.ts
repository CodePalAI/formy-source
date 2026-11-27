import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  MAX_BROWSER_EVENT_BYTES,
  MAX_EVENT_BYTES,
  serializedByteLength,
  trimOversizedEvent,
} from '~/lib/sentry/eventSize'

// The transport only sets fetch's `keepalive` while the in-flight envelope body
// stays under this many bytes; without `keepalive` a send racing page-unload is
// cancelled and lost as a `network_error`. See lib/sentry/keepaliveTransport.js.
const KEEPALIVE_BUDGET = 60_000

const clientConfig = readFileSync(
  resolve(__dirname, '../../sentry.client.config.ts'),
  'utf8',
)

const buildEvent = (breadcrumbBytes: number, filler = 'x') => ({
  event_id: 'a'.repeat(32),
  level: 'error',
  exception: {
    values: [
      {
        type: 'TypeError',
        value: 'Cannot read properties of undefined',
        stacktrace: { frames: [{ filename: 'app.js', lineno: 1, function: 'boom' }] },
      },
    ],
  },
  breadcrumbs: Array.from({ length: 40 }, (_, index) => ({
    category: 'fetch',
    message: `request ${index}`,
    data: { body: filler.repeat(Math.ceil(breadcrumbBytes / 40)) },
  })),
})

describe('browser event budget is the keepalive budget, not the ingest budget', () => {
  it('leaves headroom under the transport keepalive gate', () => {
    expect(MAX_BROWSER_EVENT_BYTES).toBeLessThan(KEEPALIVE_BUDGET)
    // The budget covers the event only; the envelope adds header lines on top.
    expect(KEEPALIVE_BUDGET - MAX_BROWSER_EVENT_BYTES).toBeGreaterThanOrEqual(1_000)
  })

  it('is far tighter than the ingest budget that used to be the only guard', () => {
    expect(MAX_BROWSER_EVENT_BYTES).toBeLessThan(MAX_EVENT_BYTES)
  })

  it('trims an event that would have been sent without keepalive', () => {
    const event = buildEvent(200_000)

    // The regression: comfortably inside the 700 KB ingest budget, so the old
    // guard passed it through, yet way over the keepalive gate — so the browser
    // cancelled it at unload and it never arrived.
    expect(serializedByteLength(event)).toBeLessThan(MAX_EVENT_BYTES)
    expect(serializedByteLength(event)).toBeGreaterThan(KEEPALIVE_BUDGET)

    trimOversizedEvent(event, MAX_BROWSER_EVENT_BYTES)

    expect(serializedByteLength(event)).toBeLessThanOrEqual(MAX_BROWSER_EVENT_BYTES)
  })

  it('measures Hebrew content in bytes, which is where the SDK gate under-counts', () => {
    // The SDK gates on `request.body.length` (characters). Hebrew is two bytes
    // per character, so a Hebrew event can pass that check and still blow the
    // browser's real 64 KiB keepalive quota. Our budget is byte-measured.
    const event = buildEvent(120_000, 'ש')

    trimOversizedEvent(event, MAX_BROWSER_EVENT_BYTES)

    const bytes = serializedByteLength(event)
    expect(bytes).toBeLessThanOrEqual(MAX_BROWSER_EVENT_BYTES)
    expect(bytes).toBeLessThan(64 * 1024)
  })

  it('keeps the stack trace, which is the whole point of reporting', () => {
    const event = buildEvent(300_000)

    const trimmed: any = trimOversizedEvent(event, MAX_BROWSER_EVENT_BYTES)

    expect(trimmed.exception.values[0].stacktrace.frames).toHaveLength(1)
    expect(trimmed.exception.values[0].type).toBe('TypeError')
  })

  it('leaves an already-small event untouched and unmarked', () => {
    const event: any = buildEvent(100)
    const before = serializedByteLength(event)

    trimOversizedEvent(event, MAX_BROWSER_EVENT_BYTES)

    expect(serializedByteLength(event)).toBe(before)
    expect(event.tags?.event_trimmed).toBeUndefined()
  })

  it('is the budget the browser config actually applies', () => {
    expect(clientConfig).toMatch(/trimOversizedEvent\(event,\s*MAX_BROWSER_EVENT_BYTES\)/)
  })
})
