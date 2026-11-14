import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGa4Controller } from '../../lib/analytics/ga4-controller.js'
import { GA4_MEASUREMENT_ID, ga4Campaign, ga4Page, ga4ProductEvent, ga4Referrer } from '../../lib/analytics/ga4.js'

const home = { name: 'index', path: '/', query: {} }
const pricing = { name: 'pricing', path: '/pricing', query: {} }
const editor = { name: 'forms-slug-edit', path: '/forms/private-customer-contract-45/edit', query: { token: 'secret' } }

function setup(overrides = {}) {
  const context = { allowed: true, actorId: null as null | string, epoch: 1 }
  const push = vi.fn()
  const setBoundary = vi.fn()
  const controller = createGa4Controller({
    env: 'production', hostname: 'formy.co.il', measurementId: GA4_MEASUREMENT_ID,
    getContext: () => context, push, setBoundary,
    referrer: 'https://www.google.com/search?q=private-search',
    ...overrides,
  })
  return { context, push, setBoundary, controller }
}

afterEach(() => vi.restoreAllMocks())

describe('GA4 privacy contract', () => {
  it.each([
    ['forms-slug', '/forms/a-private-form'],
    ['admin-users', '/admin/users'],
    ['signing-token', '/signing/one-time-token'],
    ['password-reset-token', '/password/reset/one-time-token'],
    ['email-verify-user', '/email/verify/42'],
    ['pro-offer-token', '/pro-offer/one-time-token'],
    ['all', '/unknown/customer@example.com'],
  ])('does not measure %s', (name, path) => {
    expect(ga4Page({ name, path })).toBeNull()
  })

  it('redacts creator form identifiers, queries and titles', () => {
    expect(ga4Page(editor, '12')).toEqual({
      location: 'https://formy.co.il/forms/:form/edit',
      title: 'Formy | forms-slug-edit',
      group: 'creator', pageView: true,
    })
  })

  it('keeps public content landings but masks authenticated template details', () => {
    const template = { name: 'templates-slug', path: '/templates/receipt-template' }
    expect(ga4Page(template)?.location).toBe('https://formy.co.il/templates/receipt-template')
    expect(ga4Page(template, '12')?.location).toBe('https://formy.co.il/templates/:template')
    expect(ga4Page({ name: 'templates-slug', path: '/templates/client@example.com' })).toBeNull()
  })

  it('never sends an OAuth code or records the callback as a page view', () => {
    expect(ga4Page({
      name: 'oauth-provider-callback', path: '/oauth/google/callback',
      query: { code: 'secret', state: 'secret' },
    }, '12')).toMatchObject({ location: 'https://formy.co.il/auth/callback', pageView: false })
  })

  it('reduces external referrers to an origin and suppresses self/auth referrals', () => {
    expect(ga4Referrer('https://www.google.com/search?q=personal&email=me@example.com#secret')).toBe('https://www.google.com/')
    expect(ga4Referrer('https://formy.co.il/forms/private-customer/edit')).toBe('')
    expect(ga4Referrer('https://accounts.google.com/o/oauth?code=secret')).toBe('')
    expect(ga4Referrer('not a URL')).toBe('')
    expect(ga4Referrer('javascript:alert(1)')).toBe('')
  })

  it('only accepts bounded campaign tokens, never terms, click IDs or arbitrary query data', () => {
    expect(ga4Campaign({
      utm_source: 'chatgpt', utm_medium: 'referral', utm_campaign: 'receipt-guide',
      utm_term: 'private search', utm_content: 'customer@example.com', gclid: 'private-id', email: 'secret',
    })).toEqual({ source: 'chatgpt', medium: 'referral', name: 'receipt-guide' })
    expect(ga4Campaign({ utm_source: ['google'], utm_campaign: 'customer@example.com', utm_medium: 'x'.repeat(81) })).toEqual({})
  })

  it('allowlists business outcomes rather than forwarding arbitrary product payloads', () => {
    expect(ga4ProductEvent('form_saved', { email: 'secret' })).toBeNull()
    expect(ga4ProductEvent('form_created', { form_id: 45, form_slug: 'secret', fields_count: 4 })).toEqual({
      name: 'form_created', fieldsCount: 4,
    })
    expect(ga4ProductEvent('form_published', { fields_count: -1 })).toEqual({ name: 'form_published', fieldsCount: null })
    expect(ga4ProductEvent('register', { source: 'google', email: 'secret' })).toEqual({ name: 'sign_up', method: 'google' })
    expect(ga4ProductEvent('register', { source: 'customer@example.com' })).toEqual({ name: 'sign_up', method: 'other' })
  })
})

describe('GA4 lifecycle', () => {
  it('waits for hydration and emits exactly one initial view', () => {
    const { controller, push } = setup()
    controller.settle(home)
    expect(push).not.toHaveBeenCalled()
    controller.mount(home)
    controller.refresh()
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][0]).toMatchObject({
      event: 'formy_analytics_event', formy_analytics_contract: 'formy-ga4-v1',
      formy_analytics_page_location: 'https://formy.co.il/',
      formy_analytics_page_referrer: 'https://www.google.com/',
    })
  })

  it.each([
    { env: 'local' }, { hostname: 'localhost' }, { hostname: '127.0.0.1' },
    { hostname: 'preview.formy.co.il' }, { hostname: 'tenant.example.com' },
    { measurementId: 'G-ANOTHER' }, { measurementId: null },
  ])('fails closed outside the approved production destination: %j', (overrides) => {
    const { controller, push, setBoundary } = setup(overrides)
    controller.mount(home)
    expect(push).not.toHaveBeenCalled()
    expect(setBoundary).toHaveBeenLastCalledWith({ allowed: false, epoch: 1 })
  })

  it('does not measure an excluded, unknown or unconsented actor', () => {
    const { controller, context, push } = setup()
    context.allowed = false
    controller.mount(home)
    context.actorId = '12'
    expect(controller.capture('register', { source: 'google' })).toBe(false)
    expect(push).not.toHaveBeenCalled()
    context.allowed = true
    controller.refresh()
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('suspends before history changes and resumes with one sanitized view', () => {
    const { controller, push, setBoundary } = setup()
    controller.mount(home)
    controller.suspend()
    expect(setBoundary).toHaveBeenLastCalledWith({ allowed: false, epoch: 1 })
    controller.settle(pricing)
    controller.settle({ ...pricing, query: { secret: 'dont-send' } })
    expect(push).toHaveBeenCalledTimes(2)
    expect(push.mock.calls[1][0]).toMatchObject({
      formy_analytics_page_location: 'https://formy.co.il/pricing',
      formy_analytics_page_referrer: 'https://formy.co.il/',
    })
  })

  it('does not count a failed navigation restored to the same page', () => {
    const { controller, push } = setup()
    controller.mount(home)
    controller.suspend()
    controller.settle(home)
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('clears the referrer when leaving an excluded respondent/admin route', () => {
    const { controller, push } = setup()
    controller.mount(home)
    controller.suspend()
    controller.settle({ name: 'forms-slug', path: '/forms/customer-secret', query: {} })
    controller.settle(pricing)
    expect(push).toHaveBeenCalledTimes(2)
    expect(push.mock.calls[1][0].formy_analytics_page_referrer).toBe('')
  })

  it('does not generate another page view across a token refresh or account hydration', () => {
    const { controller, context, push } = setup()
    controller.mount(home)
    context.allowed = false
    context.epoch++
    controller.refresh()
    context.allowed = true
    context.actorId = '12'
    context.epoch++
    controller.refresh()
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('drops denied outcomes and measures only the current page after renewed consent', () => {
    const { controller, context, push, setBoundary } = setup()
    context.actorId = '12'
    controller.mount(home)
    context.allowed = false
    context.epoch++
    controller.revokeConsent()
    expect(setBoundary).toHaveBeenLastCalledWith({ allowed: false, epoch: 2 })
    expect(controller.capture('form_published', { fields_count: 4 })).toBe(false)
    controller.settle(pricing)
    context.allowed = true
    context.epoch++
    controller.refresh()
    expect(push.mock.calls.map(([event]) => event.formy_analytics_event_name)).toEqual(['page_view', 'page_view'])
    expect(push.mock.calls[1][0].formy_analytics_epoch).toBe(3)
  })

  it('retains the document referrer for the initial delayed consent decision', () => {
    const { controller, context, push } = setup()
    context.allowed = false
    controller.revokeConsent()
    controller.mount(home)
    context.allowed = true
    controller.refresh()
    expect(push.mock.calls[0][0].formy_analytics_page_referrer).toBe('https://www.google.com/')
  })

  it('only counts confirmed authenticated signups, with auth method separate from acquisition', () => {
    const { controller, context, push } = setup()
    controller.mount(home)
    expect(controller.capture('register', { source: 'google' })).toBe(false)
    context.actorId = '12'
    controller.capture('register', { source: 'google', email: 'private@example.com' })
    controller.capture('register', { source: 'google' })
    const event = push.mock.calls[1][0]
    expect(event.formy_analytics_event_name).toBe('sign_up')
    expect(event.formy_analytics_method).toBe('google')
    expect(event.formy_analytics_campaign_source).toBeUndefined()
    expect(JSON.stringify(event)).not.toContain('private@example.com')
    expect(push).toHaveBeenCalledTimes(2)
  })

  it('resets optional event properties rather than carrying stale values into later events', () => {
    const { controller, context, push } = setup()
    context.actorId = '12'
    controller.mount(editor)
    controller.capture('form_published', { form_id: 45, form_slug: 'secret', fields_count: 4 })
    controller.capture('register', { source: 'credentials' })
    expect(push.mock.calls[1][0].formy_analytics_fields_count).toBe(4)
    expect(push.mock.calls[2][0].formy_analytics_fields_count).toBeUndefined()
    expect(JSON.stringify(push.mock.calls)).not.toContain('private-customer-contract')
    expect(JSON.stringify(push.mock.calls)).not.toContain('secret')
  })

  it('surfaces a vendor dispatch failure without breaking auth or consuming the signup', () => {
    const { controller, context, push } = setup()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    context.actorId = '12'
    controller.mount(editor)
    push.mockImplementationOnce(() => { throw new Error('vendor unavailable') })
    expect(controller.capture('register', { source: 'google' })).toBe(false)
    expect(error).toHaveBeenCalledWith('[GA4] Failed to dispatch event', 'sign_up', expect.any(Error))
    expect(controller.capture('register', { source: 'google' })).toBe(true)
  })
})
