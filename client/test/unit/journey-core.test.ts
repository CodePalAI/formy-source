import { describe, expect, it } from 'vitest'
import { createActiveClock, IDLE_MS, SESSION_IDLE_MS } from '../../lib/journey/clock.js'
import { journeyPage, journeyActor, replayPageAllowed, clickAction, journeyReferrer } from '../../lib/journey/policy.js'
import { sanitizeReplayEvent } from '../../lib/journey/replay-sanitize.js'
import siteRoutes from '../fixtures/journey-site-routes.json'

function clock() {
  let time = 0
  const timer = createActiveClock(() => time)
  return { timer, advance: (ms: number) => { time += ms } }
}

describe('journey active-time contract', () => {
  it('stops at the exact idle threshold even when the timer runs after sleep', () => {
    const { timer, advance } = clock()
    advance(4 * 60 * 60 * 1000)
    expect(timer.read()).toBe(IDLE_MS)
    expect(timer.isActive()).toBe(false)
    timer.interact()
    advance(1000)
    expect(timer.read()).toBe(IDLE_MS + 1000)
    expect(SESSION_IDLE_MS).toBe(1800000)
  })

  it('excludes hidden and unfocused intervals without losing foreground time', () => {
    const { timer, advance } = clock()
    advance(15000)
    timer.foreground(false)
    advance(3600000)
    timer.foreground(true)
    advance(10000)
    expect(timer.read()).toBe(25000)
    expect(timer.read()).toBe(25000)
  })

  it('counts continuous interaction without counting idle gaps', () => {
    const { timer, advance } = clock()
    advance(50000)
    timer.interact()
    advance(50000)
    expect(timer.read()).toBe(100000)
    advance(11000)
    expect(timer.read()).toBe(110000)
    timer.interact()
    advance(5000)
    expect(timer.read()).toBe(115000)
  })
})

describe('journey privacy and route boundaries', () => {
  it.each(siteRoutes.allowed)('retains the server-approved site path %s', (path) => {
    expect(journeyPage({ path, name: 'page' })?.path).toBe(path)
    if (path !== '/') expect(journeyPage({ path: `${path}/`, name: 'page' })?.path).toBe(path)
  })

  it.each(siteRoutes.excluded)('excludes unsupported site path %s before batching', (path) => {
    expect(journeyPage({ path, name: 'page' })).toBeNull()
    expect(replayPageAllowed(path)).toBe(false)
  })

  it('sends nothing for a page the router has not resolved', () => {
    // A first navigation that could not load its page leaves the router on
    // its start location: "/" with no name, under whatever address the
    // browser shows. The API refuses a visit without a route (422).
    expect(journeyPage({ path: '/', name: undefined })).toBeNull()
    expect(journeyPage({ path: '/', name: '' })).toBeNull()
    expect(journeyPage({ path: '/forms/private-slug' }, 'proof')).toBeNull()
    expect(journeyPage({ path: '/', name: 'index' })).toEqual({ path: '/', route: 'index' })
  })

  it('retains only valid source hostnames and never IPs, paths or credentials', () => {
    expect(journeyReferrer('https://user:secret@Example.test/private?token=secret')).toBe('example.test')
    expect(journeyReferrer('https://example.test./')).toBe('example.test')
    for (const referrer of ['', 'invalid', 'http://127.0.0.1/private', 'http://2130706433/', 'http://[::1]/', 'https://bad_host.test/', 'file:///private']) {
      expect(journeyReferrer(referrer)).toBeNull()
    }
  })

  it('retains canonical forms only with server context and no live links', () => {
    expect(journeyPage({ path: '/forms/private-slug', name: 'forms-slug' })).toBeNull()
    expect(journeyPage({ path: '/signing/SECRET', name: 'signing-token' }, 'proof')).toEqual({
      path: '/signing/[redacted]', route: 'signing-token', form_context: 'proof',
    })
    expect(journeyPage({ path: '/forms/private-slug/edit', name: 'forms-slug-edit' }, 'proof')?.path)
      .toBe('/forms/[form]/edit')
    expect(journeyPage({ path: '/password/reset/SECRET', name: 'password-reset-token' })).toBeNull()
    expect(journeyPage({ path: '/admin/users', name: 'admin-users' })).toBeNull()
    expect(journeyPage({ path: '/blog/a-post', name: 'blog-slug', query: { token: 'SECRET' } })).toEqual({
      path: '/blog/a-post', route: 'blog-slug',
    })
  })

  it('never records editor/respondent/signing DOM or unknown identities', () => {
    for (const path of ['/forms/create', '/forms/a/edit', '/forms/[form]', '/signing/[redacted]', '/home']) {
      expect(replayPageAllowed(path)).toBe(false)
    }
    // The help center, workflow guides, developer docs, changelog, video watch
    // pages, the author page, the HTML sitemap and the English landing page
    // count as visits, but never start the DOM recorder: replay stays with the
    // low-churn marketing set.
    for (const path of ['/help', '/help/add-calculated-field', '/guides/employee-onboarding', '/developers/api',
      '/changelog/2026-10', '/videos/form-with-signature-from-template', '/authors/tomer-gal', '/sitemap', '/hebrew-form-builder']) {
      expect(journeyPage({ path, name: 'page' })?.path, path).toBe(path)
      expect(replayPageAllowed(path), path).toBe(false)
    }
    expect(replayPageAllowed('/pricing')).toBe(true)
    expect(journeyActor({ user: null, token: null })).toBe('guest')
    expect(journeyActor({ user: { id: 1 }, token: 'pending' })).toBe('unknown')
    expect(journeyActor({ user: { id: 1, admin: true }, token: 'pending' })).toBe('excluded')
    const token = `header.${btoa(JSON.stringify({ sub: '1' }))}.signature`
    expect(journeyActor({ user: { id: 1 }, token })).toBe('1')
    expect(journeyActor({ user: { id: 2 }, token })).toBe('unknown')
    expect(journeyActor({ user: { id: 1 }, token, impersonating: true })).toBe('excluded')
    expect(clickAction({ closest: () => null })).toBeNull()
  })

  it('rebuilds snapshots, mutations and metadata without private data or executable attributes', () => {
    const snapshot = sanitizeReplayEvent({
      type: 2, timestamp: 1000,
      data: { node: { type: 0, id: 1, childNodes: [{
        type: 2, id: 2, tagName: 'a', attributes: {
          href: '/signing/SECRET', 'data-email': 'SECRET', onclick: 'SECRET', style: 'background:url(SECRET)',
        }, childNodes: [
          { type: 3, id: 3, textContent: 'SECRET' },
          { type: 2, id: 4, tagName: 'input', attributes: { value: 'SECRET' } },
          { type: 2, id: 5, tagName: 'script', childNodes: [{ type: 3, id: 6, textContent: 'SECRET' }] },
        ],
      }] } },
    }, '/pricing')
    expect(JSON.stringify(snapshot)).not.toContain('SECRET')
    expect(snapshot.data.node.childNodes[0].attributes).toEqual({})
    expect(snapshot.data.node.childNodes[0].childNodes[0].textContent).toBe('***')
    const mutation = sanitizeReplayEvent({
      type: 3, timestamp: 1000, data: {
        source: 0, texts: [{ id: 3, value: 'SECRET' }],
        attributes: [{ id: 2, attributes: { title: 'SECRET', href: 'SECRET' } }],
      },
    }, '/pricing')
    expect(JSON.stringify(mutation)).not.toContain('SECRET')
    expect(sanitizeReplayEvent({ type: 4, timestamp: 1, data: { href: 'SECRET', width: 100, height: 200 } }, '/pricing'))
      .toEqual({ type: 4, timestamp: 1, data: { href: '/pricing', width: 100, height: 200 } })
    expect(sanitizeReplayEvent({ type: 3, timestamp: 1, data: { source: 5, text: 'SECRET' } }, '/pricing')).toBeNull()
  })
})
