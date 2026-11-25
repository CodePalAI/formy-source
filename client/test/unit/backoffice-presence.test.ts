import { describe, expect, it } from 'vitest'
import { ONLINE_WINDOW_MS, isOnline, lastActivityAt } from '../../lib/backoffice/presence.js'

/**
 * The rule behind the green dot in `/admin/users`.
 *
 * Worth pinning precisely, because both ways of getting it wrong are silent.
 * A false grey tells an operator somebody has gone when they are mid-sentence
 * in the editor; a permanently green dot on an account with no signals at all
 * makes the indicator decorative.
 */
const NOW = Date.parse('2026-09-07T12:00:00.000Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()

const MINUTE = 60 * 1000

describe('backoffice presence', () => {
  describe('lastActivityAt', () => {
    it('takes the fresher of the two signals, whichever one it is', () => {
      const presenceWins = lastActivityAt({
        last_present_at: ago(MINUTE),
        last_seen_at: ago(30 * MINUTE),
      })

      const requestWins = lastActivityAt({
        last_present_at: ago(30 * MINUTE),
        last_seen_at: ago(MINUTE),
      })

      expect(presenceWins?.toISOString()).toBe(ago(MINUTE))
      expect(requestWins?.toISOString()).toBe(ago(MINUTE))
    })

    it('falls through to whichever signal exists on its own', () => {
      expect(lastActivityAt({ last_present_at: ago(MINUTE), last_seen_at: null })?.toISOString())
        .toBe(ago(MINUTE))
      expect(lastActivityAt({ last_present_at: null, last_seen_at: ago(MINUTE) })?.toISOString())
        .toBe(ago(MINUTE))
    })

    it('reports nothing rather than a bogus date when neither signal exists', () => {
      expect(lastActivityAt({ last_present_at: null, last_seen_at: null })).toBeNull()
      expect(lastActivityAt({})).toBeNull()
      expect(lastActivityAt(null)).toBeNull()
    })

    it('ignores a value that is not a date instead of propagating Invalid Date', () => {
      expect(lastActivityAt({ last_present_at: 'not-a-date', last_seen_at: ago(MINUTE) })?.toISOString())
        .toBe(ago(MINUTE))
      expect(lastActivityAt({ last_present_at: 'not-a-date', last_seen_at: null })).toBeNull()
    })
  })

  describe('isOnline', () => {
    it('counts either signal on its own as being here', () => {
      expect(isOnline({ last_present_at: ago(MINUTE), last_seen_at: null }, NOW)).toBe(true)
      expect(isOnline({ last_present_at: null, last_seen_at: ago(MINUTE) }, NOW)).toBe(true)
    })

    /**
     * The case the "freshest of the two" rule exists for: a blocked or absent
     * heartbeat must not paint somebody grey while their requests prove they
     * are clicking around.
     */
    it('stays online on a fresh request even when presence is long stale', () => {
      expect(isOnline({
        last_present_at: ago(6 * 60 * MINUTE),
        last_seen_at: ago(MINUTE),
      }, NOW)).toBe(true)
    })

    it('goes offline only once both signals are outside the window', () => {
      const stale = ONLINE_WINDOW_MS + MINUTE

      expect(isOnline({ last_present_at: ago(stale), last_seen_at: ago(stale) }, NOW)).toBe(false)
      expect(isOnline({ last_present_at: ago(stale), last_seen_at: ago(MINUTE) }, NOW)).toBe(true)
    })

    it('holds the window open right up to its edge', () => {
      expect(isOnline({ last_seen_at: ago(ONLINE_WINDOW_MS - 1000) }, NOW)).toBe(true)
      expect(isOnline({ last_seen_at: ago(ONLINE_WINDOW_MS) }, NOW)).toBe(false)
    })

    /**
     * Absence of evidence is the most common state on this table — every
     * account that predates the columns has neither signal — so it has to
     * resolve to offline rather than to "unknown, show it green".
     */
    it('treats an account that has never reported anything as offline', () => {
      expect(isOnline({ last_present_at: null, last_seen_at: null }, NOW)).toBe(false)
      expect(isOnline({}, NOW)).toBe(false)
      expect(isOnline(null, NOW)).toBe(false)
      expect(isOnline(undefined, NOW)).toBe(false)
    })

    it('reads a timestamp from the future as clock skew, not as ancient history', () => {
      expect(isOnline({ last_seen_at: new Date(NOW + 30 * 1000).toISOString() }, NOW)).toBe(true)
    })

    it('is forgiving of exactly one dropped ping from a once-a-minute writer', () => {
      expect(ONLINE_WINDOW_MS).toBeGreaterThan(2 * MINUTE)
    })
  })
})
