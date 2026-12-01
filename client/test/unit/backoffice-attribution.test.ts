import { describe, expect, it } from 'vitest'
import {
  ATTRIBUTION_NONE,
  attributionRoute,
  channelColor,
  channelLabel,
  hasAttribution,
  landingDisplay,
  landingPrefix,
} from '../../lib/backoffice/attribution.js'

/**
 * Attribution is shown in three places — a table cell, a detail panel, an
 * analytics breakdown — and the whole point of routing it through one module
 * is that the same value leads to the same cohort from all three. The failures
 * worth guarding are the silent ones: a link that lands on an unfiltered list
 * (which reads as a broken filter), and a landing-page filter that matches
 * exactly one person because it carried its own attribution along with it.
 */

const t = (key: string) => key

describe('attributionRoute', () => {
  it('builds the same route for a value wherever it was clicked', () => {
    expect(attributionRoute('campaign', 'summer-sale'))
      .toEqual({ path: '/admin/users', query: { campaign: 'summer-sale' } })
    expect(attributionRoute('source', 'google'))
      .toEqual({ path: '/admin/users', query: { source: 'google' } })
    expect(attributionRoute('referrer', 'news.ycombinator.com'))
      .toEqual({ path: '/admin/users', query: { referrer: 'news.ycombinator.com' } })
  })

  /**
   * A landing URL carries the very parameters that attributed it. Linking the
   * whole thing would filter to the one person who arrived through that exact
   * link, which looks like a working filter returning one result.
   */
  it('reduces a landing page to the page itself', () => {
    expect(attributionRoute('landing', 'https://formy.co.il/pricing?utm_source=google&gclid=abc'))
      .toEqual({ path: '/admin/users', query: { landing: 'https://formy.co.il/pricing' } })
  })

  it('refuses a value that could not narrow anything', () => {
    // A link that lands on an unfiltered list reads as a broken filter, which
    // is worse than a plain label.
    expect(attributionRoute('campaign', '')).toBeNull()
    expect(attributionRoute('campaign', null)).toBeNull()
    expect(attributionRoute('campaign', '   ')).toBeNull()
    expect(attributionRoute('nonsense', 'value')).toBeNull()
  })

  /**
   * The channel filter is a server-side enum, so an unrecognised value would
   * be rejected outright — better to render it as plain text.
   */
  it('only links a channel the API can actually filter by', () => {
    expect(attributionRoute('channel', 'paid'))
      .toEqual({ path: '/admin/users', query: { channel: 'paid' } })
    expect(attributionRoute('channel', 'ai_assistant'))
      .toEqual({ path: '/admin/users', query: { channel: 'ai_assistant' } })
    expect(attributionRoute('channel', 'carrier-pigeon')).toBeNull()
  })

  /**
   * `(none)` is how an analytics breakdown labels a blank bucket, and the
   * users list understands it as "rows with nothing here", so it has to
   * survive the round trip rather than being treated as an empty value.
   */
  it('carries the blank-bucket sentinel through unchanged', () => {
    expect(attributionRoute('source', ATTRIBUTION_NONE))
      .toEqual({ path: '/admin/users', query: { source: '(none)' } })
  })
})

describe('landingPrefix / landingDisplay', () => {
  it('drops the query string and the fragment', () => {
    expect(landingPrefix('https://formy.co.il/pricing?a=1')).toBe('https://formy.co.il/pricing')
    expect(landingPrefix('https://formy.co.il/pricing#plans')).toBe('https://formy.co.il/pricing')
    expect(landingPrefix('/pricing?a=1')).toBe('/pricing')
  })

  it('reads a landing page by its path, since the origin is the same on every row', () => {
    expect(landingDisplay('https://formy.co.il/pricing?a=1')).toBe('/pricing')
    expect(landingDisplay('https://formy.co.il/')).toBe('/')
  })

  it('leaves a value it cannot parse alone rather than blanking it', () => {
    expect(landingDisplay('/blog/how-to')).toBe('/blog/how-to')
    expect(landingDisplay('')).toBe('')
    expect(landingDisplay(null)).toBe('')
  })
})

describe('channelLabel', () => {
  it('translates the channels the product knows about', () => {
    expect(channelLabel(t, 'paid')).toBe('admin.backoffice.channels.paid')
  })

  /**
   * A channel the translations do not know about must still read as something.
   * Showing the raw i18n key in a console is what makes a tool look broken.
   */
  it('degrades an unknown channel to a readable rendering of the value', () => {
    expect(channelLabel(t, 'affiliate')).toBe('Affiliate')
    expect(channelLabel(t, null)).toBe('admin.backoffice.channels.unknown')
  })
})

describe('channelColor', () => {
  it('gives every known channel a distinct colour so the column scans', () => {
    const colors = ['organic', 'paid', 'social', 'referral', 'email'].map(channelColor)

    expect(new Set(colors).size).toBe(colors.length)
    expect(channelColor('affiliate')).toBe('neutral')
  })

  // Assistant signups used to sit in referral and organic; the colour has to
  // tell them apart from both, and from the uncoloured direct bucket.
  it('sets the AI-assistant channel apart from the channels it used to hide in', () => {
    const assistant = channelColor('ai_assistant')

    expect(['referral', 'organic', 'direct'].map(channelColor)).not.toContain(assistant)
  })
})

describe('hasAttribution', () => {
  /**
   * Accounts created before capture shipped carry an empty object rather than
   * a missing one, so truthiness on `acquisition` answers the wrong question.
   */
  it('sees through an empty acquisition object', () => {
    expect(hasAttribution({ acquisition: {} })).toBe(false)
    expect(hasAttribution({})).toBe(false)
    expect(hasAttribution(null)).toBe(false)
  })

  it('counts any captured field, not only the channel', () => {
    expect(hasAttribution({ acquisition: { channel: 'paid' } })).toBe(true)
    expect(hasAttribution({ acquisition: { gclid: 'abc' } })).toBe(true)
    expect(hasAttribution({ acquisition: { landing_page: '/pricing' } })).toBe(true)
  })

  // What the user typed at sign-up is attribution too, and it is all we have
  // for anyone who arrived before first-touch capture existed.
  it('counts what the user told us themselves', () => {
    expect(hasAttribution({ acquisition: {}, signup_source: 'חבר סיפר לי' })).toBe(true)
  })
})
