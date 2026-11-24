import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  VISITOR_COOKIE,
  ensureVisitorId,
  generateVisitorId,
  isValidVisitorId,
  readVisitorId,
} from '../../lib/audit/visitor.js'

/**
 * A cookie jar with the one behaviour that matters here: assigning to
 * `document.cookie` appends rather than replaces, so a test can prove the
 * module survives sitting alongside unrelated cookies.
 *
 * `blocked` models a browser that silently discards writes — private mode,
 * a strict cookie policy, an embedded webview. The module must report `null`
 * in that case rather than an id the server will never receive.
 */
function installCookieJar({ blocked = false } = {}) {
  const jar: string[] = []

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get cookie() {
        return jar.join('; ')
      },
      set cookie(value: string) {
        if (blocked) return
        jar.push(String(value).split(';')[0])
      },
    },
  })

  return jar
}

const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')

afterEach(() => {
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
  else delete (globalThis as Record<string, unknown>).document
  vi.restoreAllMocks()
})

describe('visitor id generation', () => {
  it('produces ids the API will accept', () => {
    for (let i = 0; i < 50; i += 1) {
      const id = generateVisitorId()
      expect(id).toHaveLength(32)
      expect(isValidVisitorId(id)).toBe(true)
    }
  })

  it('does not repeat itself', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateVisitorId()))
    expect(ids.size).toBe(200)
  })

  /**
   * Old embedded webviews expose no `crypto`. Falling over there would break
   * tracking for exactly the visitors hardest to reach any other way, so the
   * module degrades to `Math.random` — still a valid id, just not a CSPRNG one.
   */
  it('still produces a valid id when the platform has no crypto', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined })

    try {
      expect(isValidVisitorId(generateVisitorId())).toBe(true)
    } finally {
      if (original) Object.defineProperty(globalThis, 'crypto', original)
    }
  })
})

describe('visitor id validation', () => {
  it('accepts the shape the API stores and nothing else', () => {
    expect(isValidVisitorId('abcdefgh')).toBe(true)
    expect(isValidVisitorId('a-b_c-d_1234')).toBe(true)
    expect(isValidVisitorId('a'.repeat(64))).toBe(true)

    expect(isValidVisitorId('short')).toBe(false)
    expect(isValidVisitorId('a'.repeat(65))).toBe(false)
    expect(isValidVisitorId('has spaces here')).toBe(false)
    expect(isValidVisitorId('semi;colon;inject')).toBe(false)
    expect(isValidVisitorId(null as unknown as string)).toBe(false)
    expect(isValidVisitorId(12345678 as unknown as string)).toBe(false)
  })
})

describe('reading the visitor cookie', () => {
  beforeEach(() => {
    installCookieJar()
  })

  it('finds its own cookie among unrelated ones', () => {
    document.cookie = 'other=1'
    document.cookie = `${VISITOR_COOKIE}=abcdefghijklmnop`
    document.cookie = 'another=2'

    expect(readVisitorId()).toBe('abcdefghijklmnop')
  })

  /**
   * A prefix match would let `formy_visitor_theme=dark` masquerade as the id.
   */
  it('does not mistake a similarly named cookie for the id', () => {
    document.cookie = `${VISITOR_COOKIE}_other=abcdefghijklmnop`

    expect(readVisitorId()).toBeNull()
  })

  /**
   * The cookie is client-writable, so anything can end up in it. A malformed
   * value must be treated as absent — the API rejects it anyway, and passing it
   * on would file the event with no session at all.
   */
  it('rejects a tampered value rather than passing it to the API', () => {
    document.cookie = `${VISITOR_COOKIE}=nope`

    expect(readVisitorId()).toBeNull()
  })

  it('returns null when no cookie has been set', () => {
    expect(readVisitorId()).toBeNull()
  })
})

describe('ensuring a visitor id', () => {
  it('mints an id once and reuses it afterwards', () => {
    installCookieJar()

    const first = ensureVisitorId()
    expect(isValidVisitorId(first as string)).toBe(true)
    expect(ensureVisitorId()).toBe(first)
    expect(readVisitorId()).toBe(first)
  })

  it('keeps an id that is already present instead of rotating it', () => {
    installCookieJar()
    document.cookie = `${VISITOR_COOKIE}=existingvisitorid1234`

    expect(ensureVisitorId()).toBe('existingvisitorid1234')
  })

  /**
   * Writing a cookie is not the same as storing one. If the browser drops it,
   * every subsequent read returns null, and callers must be told that now
   * rather than sending an id that will never be seen again.
   */
  it('reports null when the browser silently discards the cookie', () => {
    installCookieJar({ blocked: true })

    expect(ensureVisitorId()).toBeNull()
  })

  it('does nothing during server-side rendering', () => {
    delete (globalThis as Record<string, unknown>).document

    expect(ensureVisitorId()).toBeNull()
    expect(readVisitorId()).toBeNull()
  })
})
