import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  MAX_EVENT_BYTES,
  serializedByteLength,
  trimOversizedEvent,
} from '../../lib/sentry/eventSize.js'

/**
 * Sentry rejects an event over 1 MiB outright (`invalid` / `too_large:event`)
 * and the crash it described is never seen. That was invisible while oversized
 * events were failing in the browser and being counted as `network_error`
 * client-discards instead; once failed sends began being retried from
 * IndexedDB they started reaching Sentry and being rejected, going from zero
 * across a fortnight to a steady trickle within a day.
 *
 * These tests pin that we shed bulk rather than lose the report, and — more
 * importantly — that we never shed the parts that make an issue actionable.
 */

/** A single string that serialises to roughly `bytes` in UTF-8. */
function bulk (bytes) {
  return 'x'.repeat(bytes)
}

/**
 * Bulk made of many strings that are each individually *under* the truncation
 * threshold, so it can only be shed by dropping a whole section. This is what
 * forces the later trim steps to run.
 */
function spreadBulk (bytes, chunk = 2000) {
  return Object.fromEntries(
    Array.from({ length: Math.ceil(bytes / chunk) }, (_, i) => [`k${i}`, 'x'.repeat(chunk)]),
  )
}

/** A minimal event carrying the parts we must never drop. */
function event (overrides = {}) {
  return {
    event_id: 'abc123',
    level: 'error',
    message: 'boom',
    fingerprint: ['my-group'],
    tags: { 'api.status': '500' },
    user: { id: 7, email: 'user@example.test' },
    exception: {
      values: [{
        type: 'TypeError',
        value: 'undefined is not a function',
        stacktrace: { frames: [{ filename: 'app.js', lineno: 12 }] },
      }],
    },
    ...overrides,
  }
}

describe('serializedByteLength', () => {
  it('measures UTF-8 bytes, not string length', () => {
    // Hebrew is two bytes per character and this product is Hebrew-first, so
    // measuring `.length` would under-report a Hebrew event by nearly half and
    // let it past the budget straight into a Sentry rejection.
    const hebrew = 'שלום'

    expect(serializedByteLength(hebrew)).toBeGreaterThan(JSON.stringify(hebrew).length)
    expect(serializedByteLength(hebrew)).toBe(Buffer.byteLength(JSON.stringify(hebrew), 'utf8'))
  })

  it('treats an unserialisable value as oversized rather than empty', () => {
    const circular = {}
    circular.self = circular

    // Failing "small" would ship an event that Sentry then rejects; failing
    // "large" merely trims more than strictly necessary.
    expect(serializedByteLength(circular)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('SDK normalization assumptions', () => {
  // The whole design rests on these two facts. If an SDK upgrade changes
  // either, the trim order is wrong and this should fail loudly rather than
  // quietly stop working.
  it('collapses bulky nested structures, so they cannot breach the cap', async () => {
    const { normalize } = await import('@sentry/core')
    const nested = { vue: { propsData: { rows: Array.from({ length: 400 }, () => ({ a: bulk(2000) })) } } }

    expect(serializedByteLength(nested)).toBeGreaterThan(MAX_EVENT_BYTES)
    // normalizeDepth defaults to 3, which is what the SDK applies before
    // beforeSend runs.
    expect(serializedByteLength(normalize(nested, 3, 1000))).toBeLessThan(1000)
  })

  it('does not truncate long strings at any depth, which is why we must', async () => {
    const { normalize } = await import('@sentry/core')
    const stringy = { vue: { propsData: { signature: bulk(900_000) } } }

    // Nothing in the SDK bounds a context string -- `maxValueLength` does not
    // reach here -- so this arrives whole.
    expect(serializedByteLength(normalize(stringy, 3, 1000))).toBeGreaterThan(MAX_EVENT_BYTES)
  })

  it('does not bound event.message or exception values via maxValueLength', () => {
    // The option's name suggests it caps every value on the event. It does not:
    // in @sentry/core 9.39.0 the only event field it truncates is `request.url`.
    // That is precisely why this module has to shorten the message and the
    // exception value itself. If an upgrade starts bounding them, this fails and
    // the last two trim steps can be reconsidered.
    const source = readFileSync(
      resolve(__dirname, '../../node_modules/@sentry/core/build/esm/utils/prepareEvent.js'),
      'utf8',
    )
    const truncated = [...source.matchAll(/truncate\(([^,]+),\s*maxValueLength\)/g)].map((m) => m[1].trim())

    expect(truncated).toEqual(['request.url'])
  })
})

describe('trimOversizedEvent', () => {
  it('leaves an event within budget completely untouched', () => {
    const e = event({ extra: { a: 1 }, breadcrumbs: [{ message: 'nav', data: { to: '/' } }] })

    const result = trimOversizedEvent(e)

    expect(result.extra).toEqual({ a: 1 })
    expect(result.breadcrumbs[0].data).toEqual({ to: '/' })
    // An untouched event must not be marked, or every event looks trimmed.
    expect(result.tags.event_trimmed).toBeUndefined()
    expect(result.contexts?.event_size).toBeUndefined()
  })

  it('truncates the oversized string but keeps the prop it came from', () => {
    // The real cause is a single long string -- a base64 `data:` URL from an
    // upload or signature field. Keeping its head is what tells the next
    // investigator what the prop actually held.
    const e = event({
      contexts: {
        vue: {
          componentName: 'FormEditor',
          lifecycleHook: 'render',
          propsData: { signature: `data:image/png;base64,${bulk(900_000)}` },
        },
      },
    })

    const result = trimOversizedEvent(e)

    expect(result.contexts.vue.propsData.signature).toMatch(/^data:image\/png;base64,/)
    expect(result.contexts.vue.propsData.signature).toMatch(/\[truncated, \d+ bytes\]$/)
    expect(result.contexts.vue.componentName).toBe('FormEditor')
    expect(result.contexts.event_size.removed).toEqual(['long_strings'])
  })

  it('drops Vue propsData when truncating strings is not enough', () => {
    const e = event({
      contexts: {
        vue: {
          componentName: 'FormEditor',
          trace: '<FormEditor> at FormEditor.vue',
          propsData: spreadBulk(900_000),
        },
      },
    })

    const result = trimOversizedEvent(e)

    expect(result.contexts.vue.propsData).toBeUndefined()
    // The parts that actually localise the bug are small and must survive.
    expect(result.contexts.vue.componentName).toBe('FormEditor')
    expect(result.contexts.vue.trace).toBe('<FormEditor> at FormEditor.vue')
    expect(result.contexts.event_size.removed).toContain('vue.propsData')
  })

  it('never sheds the exception, stack trace, message, tags, user or fingerprint', () => {
    const e = event({
      extra: { huge: bulk(400_000) },
      contexts: { vue: { propsData: { huge: bulk(400_000) } } },
      breadcrumbs: [{ message: 'nav', data: { huge: bulk(400_000) } }],
    })

    const result = trimOversizedEvent(e)

    expect(result.exception.values[0].type).toBe('TypeError')
    expect(result.exception.values[0].value).toBe('undefined is not a function')
    expect(result.exception.values[0].stacktrace.frames).toHaveLength(1)
    expect(result.message).toBe('boom')
    expect(result.user).toEqual({ id: 7, email: 'user@example.test' })
    expect(result.fingerprint).toEqual(['my-group'])
    expect(result.level).toBe('error')
    // Pre-existing tags must survive alongside the trim marker.
    expect(result.tags['api.status']).toBe('500')
  })

  it('stops as soon as the event fits instead of stripping everything', () => {
    const e = event({
      contexts: { vue: { propsData: spreadBulk(900_000) } },
      extra: { keep: 'me' },
      breadcrumbs: [{ message: 'nav', data: { keep: 'me' } }],
    })

    const result = trimOversizedEvent(e)

    expect(result.extra).toEqual({ keep: 'me' })
    expect(result.breadcrumbs[0].data).toEqual({ keep: 'me' })
    expect(result.contexts.event_size.removed).toEqual(['vue.propsData'])
  })

  it('escalates through the cheaper-first steps when one is not enough', () => {
    const e = event({
      contexts: { vue: { propsData: spreadBulk(500_000) } },
      breadcrumbs: [{ message: 'nav', data: spreadBulk(500_000) }],
      extra: spreadBulk(500_000),
    })

    const result = trimOversizedEvent(e)

    const removed = result.contexts.event_size.removed
    expect(removed).toContain('vue.propsData')
    expect(removed).toContain('breadcrumbs.data')
    // Order matters: propsData is the least valuable, so it must go first.
    expect(removed[0]).toBe('vue.propsData')
    expect(result.contexts.event_size.within_budget).toBe(true)
  })

  it('preserves the breadcrumb trail while dropping only each step payload', () => {
    const e = event({
      breadcrumbs: [
        { message: 'nav', category: 'navigation', level: 'info', data: spreadBulk(900_000) },
      ],
    })

    const result = trimOversizedEvent(e)

    expect(result.breadcrumbs[0].data).toBeUndefined()
    expect(result.breadcrumbs[0].message).toBe('nav')
    expect(result.breadcrumbs[0].category).toBe('navigation')
    expect(result.breadcrumbs[0].level).toBe('info')
  })

  it('keeps the trace context so the event stays tied to its transaction', () => {
    const e = event({
      contexts: {
        trace: { trace_id: 'tid', span_id: 'sid' },
        bulky: spreadBulk(900_000),
      },
    })

    const result = trimOversizedEvent(e)

    expect(result.contexts.trace).toEqual({ trace_id: 'tid', span_id: 'sid' })
    expect(result.contexts.bulky).toBeUndefined()
  })

  it('does not report a step that had nothing to remove', () => {
    const e = event({ contexts: { vue: { componentName: 'X' } }, extra: spreadBulk(900_000) })

    const result = trimOversizedEvent(e)

    // There was no propsData, so claiming we removed it would be a lie that
    // sends the next investigator looking in the wrong place.
    expect(result.contexts.event_size.removed).not.toContain('vue.propsData')
    expect(result.contexts.event_size.removed).toContain('extra')
  })

  it('marks an event it could not get under budget, rather than failing quietly', () => {
    // Tags are deliberately never trimmed -- they are how issues are searched
    // and alerted on -- so an event whose bulk lives there cannot be rescued and
    // will still be rejected. A known gap beats a silent one.
    const e = event({ tags: { 'api.status': '500', payload: bulk(900_000) } })

    const result = trimOversizedEvent(e)

    expect(result.tags.event_trimmed).toBe('true')
    expect(result.tags.payload).toHaveLength(900_000)
    expect(result.contexts.event_size.within_budget).toBe(false)
  })

  it('records the sizes so the budget can be tuned from real data', () => {
    const e = event({ contexts: { vue: { propsData: spreadBulk(900_000) } } })

    const result = trimOversizedEvent(e)
    const size = result.contexts.event_size

    expect(size.original_bytes).toBeGreaterThan(MAX_EVENT_BYTES)
    expect(size.final_bytes).toBeLessThanOrEqual(MAX_EVENT_BYTES)
  })

  it('stays under Sentry\'s hard 1 MiB cap with headroom for envelope framing', () => {
    expect(MAX_EVENT_BYTES).toBeLessThan(1024 * 1024)
  })

  it('is applied by the browser SDK as the last thing before an event is sent', () => {
    const config = readFileSync(resolve(process.cwd(), 'sentry.client.config.ts'), 'utf8')

    // It must be the returned value of beforeSend: anything added after it
    // could push the event back over the cap. The browser passes the tighter
    // keepalive budget — see test/unit/sentry-keepalive-event-budget.test.ts.
    expect(config).toMatch(/return trimOversizedEvent\(event[^)]*\)/)
    expect(config).toMatch(/from ["']\.\/lib\/sentry\/eventSize(\.js)?["']/)
  })
})

describe('unbounded strings on the event itself', () => {
  // Nothing in the SDK caps these (see the maxValueLength canary above), so an
  // exception thrown with a serialised payload in its message is on its own
  // enough to get the whole crash rejected.
  it('truncates an oversized exception message rather than losing the crash', () => {
    const e = event()
    e.exception.values[0].value = `Request failed: ${bulk(900_000)}`

    const result = trimOversizedEvent(e)

    expect(serializedByteLength(result)).toBeLessThanOrEqual(MAX_EVENT_BYTES)
    expect(result.contexts.event_size.within_budget).toBe(true)
    // Shortened, never dropped: the type, the stack and the readable head of
    // the message all survive, so the issue still groups and reads correctly.
    expect(result.exception.values[0].type).toBe('TypeError')
    expect(result.exception.values[0].stacktrace.frames).toHaveLength(1)
    expect(result.exception.values[0].value).toMatch(/^Request failed: x+…\[truncated, \d+ bytes\]$/)
    expect(result.contexts.event_size.removed).toContain('exception.value')
  })

  it('truncates an oversized event.message', () => {
    const e = event({ message: bulk(900_000) })
    delete e.exception

    const result = trimOversizedEvent(e)

    expect(serializedByteLength(result)).toBeLessThanOrEqual(MAX_EVENT_BYTES)
    expect(result.message).toMatch(/\[truncated, \d+ bytes\]$/)
    expect(result.contexts.event_size.removed).toEqual(['message'])
  })

  it('handles the structured message form without dropping the text', () => {
    const e = event({ message: { message: bulk(900_000), params: [bulk(100)] } })
    delete e.exception

    const result = trimOversizedEvent(e)

    expect(result.message.message).toMatch(/\[truncated, \d+ bytes\]$/)
    expect(result.message.params).toBeUndefined()
  })

  it('shortens the exception only after cheaper sections are gone', () => {
    // Ordering matters: the exception message is the most valuable string on
    // the event, so breadcrumbs and extra must be spent before it is touched.
    const e = event({ extra: spreadBulk(600_000), breadcrumbs: [{ message: 'nav', data: spreadBulk(600_000) }] })
    e.exception.values[0].value = `Boom: ${bulk(900_000)}`

    const result = trimOversizedEvent(e)
    const removed = result.contexts.event_size.removed

    expect(removed.indexOf('exception.value')).toBe(removed.length - 1)
    expect(removed).toContain('extra')
  })

  it('trims the SSR request body, which nothing else bounds', () => {
    // An SSR error carries the request that caused it. For a forms product that
    // is a submission body, and `maxValueLength` reaches only `request.url`.
    const e = event({
      request: { url: 'https://formy.test/f/abc', method: 'POST', data: { answer: bulk(900_000) } },
    })

    const result = trimOversizedEvent(e)

    expect(serializedByteLength(result)).toBeLessThanOrEqual(MAX_EVENT_BYTES)
    expect(result.request.url).toBe('https://formy.test/f/abc')
    expect(result.request.method).toBe('POST')
    expect(result.request.data.answer).toMatch(/\[truncated, \d+ bytes\]$/)
  })
})

describe('truncation is byte-accurate', () => {
  it('does not overshoot the budget on Hebrew text', () => {
    // slice() counts UTF-16 code units. Slicing to a byte budget directly would
    // keep twice the intended bytes on Hebrew, which is this product's default.
    const e = event({ extra: { note: 'ש'.repeat(900_000) } })

    const result = trimOversizedEvent(e)
    const kept = result.extra.note.replace(/…\[truncated, \d+ bytes\]$/, '')

    expect(serializedByteLength(kept)).toBeLessThanOrEqual(2048)
    expect(kept.length).toBeGreaterThan(0)
  })
})

describe('sentry.server.config.ts wiring', () => {
  it('applies the same guard on the SSR half', () => {
    // The server config had no size guard at all, so an oversized SSR event was
    // rejected outright even after the browser half was protected.
    const config = readFileSync(resolve(__dirname, '../../sentry.server.config.ts'), 'utf8')

    expect(config).toMatch(/from ["']\.\/lib\/sentry\/eventSize(\.js)?["']/)
    expect(config).toMatch(/return trimOversizedEvent\(event\)/)
  })
})
