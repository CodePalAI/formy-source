import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { templateSelectionPayload, normalizeTemplateSelection, isTemplateSelectionActorAllowed } from '../../lib/audit/public-template'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('public template selection contract', () => {
  it('retains a public destination without claiming a detail preview was public', () => {
    const payload = templateSelectionPayload('/templates/private-preview', '/register?template=price-quote-form-template&ref=compare_jotform&email=PRIVATE', 'https://formy.test')
    expect(payload).toEqual({
      url: '/templates/[template]', path: '/templates/[template]',
      properties: {
        template_contract: 'public-template-selection-v1',
        source_family: 'template_detail_visibility_unknown',
        template_slug: 'price-quote-form-template', ref: 'compare_jotform',
      },
    })
    expect(JSON.stringify(payload)).not.toContain('private-preview')
    expect(JSON.stringify(payload)).not.toContain('PRIVATE')
  })

  it.each([
    ['/forms/private/edit', '/register?template=public'],
    ['/templates', 'https://foreign.test/register?template=public'],
    ['/templates', '/register?template=one&template=two'],
    ['/templates', '/register?template=public%0A'],
    ['/templates', '/register'],
    ['/templates', '/forms/public/fill'],
    ['/compare/private-preview', '/register?template=public'],
  ])('rejects a non-selection from %s to %s', (path, href) => {
    expect(templateSelectionPayload(path, href, 'https://formy.test')).toBeNull()
  })

  it('rebuilds a matching canonical payload instead of forwarding private fields', () => {
    const safe = templateSelectionPayload('/compare/jotform', '/register?template=public', 'https://formy.test')
    expect(normalizeTemplateSelection({
      ...safe, title: 'PRIVATE', targetId: '123', search: 'PRIVATE',
      properties: { ...safe.properties, email: 'PRIVATE' },
    }, '/compare/jotform')).toEqual(safe)
    expect(normalizeTemplateSelection(safe, '/forms/private/edit')).toBeNull()
    expect(normalizeTemplateSelection({ ...safe, url: '/compare/jotform?private=1' }, '/compare/jotform')).toBeNull()
  })

  it.each([
    { user: { admin: true } }, { user: { moderator: true } }, { user: { template_editor: true } },
    { user: { is_blocked: true } }, { impersonating: true }, { token: 'synthetic', user: null },
  ])('fails closed for an excluded or unresolved actor: %j', (actor) => {
    expect(isTemplateSelectionActorAllowed(actor)).toBe(false)
  })

  it('permits guests and ordinary resolved accounts', () => {
    expect(isTemplateSelectionActorAllowed({})).toBe(true)
    expect(isTemplateSelectionActorAllowed({ token: 'synthetic', user: { id: 1 } })).toBe(true)
  })
})

describe('selection collector boundary', () => {
  async function collector(token: string | null = 'synthetic-token', allowed = true) {
    vi.resetModules()
    const browser = { location: new URL('https://formy.test/templates/private-preview'), innerWidth: 500, innerHeight: 900 }
    const document = { cookie: 'formy_visitor=existing-browser', title: 'PRIVATE TITLE' }
    const fetch = vi.fn().mockResolvedValue({ ok: true })
    const beacon = vi.fn().mockReturnValue(true)
    vi.stubGlobal('window', browser)
    vi.stubGlobal('document', document)
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('navigator', { sendBeacon: beacon })
    const { configureAuditTracking, trackAuditEvent } = await import('../../lib/audit/track')
    configureAuditTracking({ enabled: true, token: () => token, templateAllowed: () => allowed })
    const safe = templateSelectionPayload(browser.location.pathname, '/register?template=public', browser.location.href)
    return { trackAuditEvent, fetch, beacon, safe, document }
  }

  it.each([null, 'synthetic-token'])('uses no-referrer keepalive without anonymous downgrade for token=%s', async (token) => {
    const test = await collector(token)
    test.trackAuditEvent('template.selected', {
      ...test.safe, title: 'PRIVATE', referrer: '/forms/PRIVATE', search: 'PRIVATE', targetId: '123',
      properties: { ...test.safe.properties, content: 'PRIVATE' },
    }, { beacon: true })
    expect(test.beacon).not.toHaveBeenCalled()
    expect(test.fetch).toHaveBeenCalledOnce()
    const request = test.fetch.mock.calls[0][1]
    expect(request).toMatchObject({ keepalive: true, referrerPolicy: 'no-referrer', credentials: 'omit' })
    expect(request.headers.Authorization).toBe(token ? `Bearer ${token}` : undefined)
    expect(JSON.parse(request.body)).toEqual({
      event: 'template.selected', ...test.safe, visitor_id: 'existing-browser',
    })

    expect(request.body).not.toContain('PRIVATE')
    expect(test.document.cookie).toBe('formy_visitor=existing-browser')
  })

  it('does not fall through to generic collection when either name or contract is wrong', async () => {
    const test = await collector()
    test.trackAuditEvent('template.selected', { ...test.safe, properties: { ...test.safe.properties, template_contract: 'wrong' } })
    test.trackAuditEvent('template.selected', { url: '/templates', properties: {} })
    test.trackAuditEvent('navigation.page_view', test.safe)
    expect(test.fetch).not.toHaveBeenCalled()
    expect(test.beacon).not.toHaveBeenCalled()
  })

  it('consults current eligibility at delivery time', async () => {
    const test = await collector('synthetic-token', false)
    test.trackAuditEvent('template.selected', test.safe)
    expect(test.fetch).not.toHaveBeenCalled()
    expect(test.beacon).not.toHaveBeenCalled()
  })
})

it('bounds real pending 2FA context and resets it for cancellation and a fresh credentials attempt', async () => {
  vi.resetModules()
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('useAuthStore', () => ({ setToken: vi.fn(), updateUser: vi.fn() }))
  vi.stubGlobal('useCurrentActor', () => ({ isLocalActorMode: ref(false) }))
  vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
  vi.stubGlobal('useMarketingConversions', () => ({ track: vi.fn() }))
  vi.stubGlobal('useRouter', () => ({ push: vi.fn() }))
  vi.stubGlobal('useNuxtApp', () => ({ $i18n: { t: (key: string) => key } }))
  const { useAuthFlow } = await import('../../composables/useAuthFlow')
  const flow = useAuthFlow()
  const pending = {
    requires_2fa: true, pending_auth_token: 'synthetic-pending',
    auth_intention: '/register?template=public-template&plan=pro&yearly=true&email=PRIVATE',
    is_invited: true,
  }
  await flow.handleAuthSuccess(pending, 'google_one_tap', true)
  const completed = await flow.handleTwoFactorVerified({ token: 'synthetic.verified.token' })
  expect(completed).toMatchObject({
    source: 'google_one_tap', isNewUser: true, isInvited: true,
    authIntention: '/register?template=public-template&plan=pro&yearly=true',
  })
  expect(JSON.stringify(completed)).not.toContain('PRIVATE')
  await flow.handleAuthSuccess(pending, 'google_one_tap', true)
  flow.handleTwoFactorCancel()
  expect(flow.pendingAuthToken.value).toBeNull()
  await flow.handleAuthSuccess({ requires_2fa: true, pending_auth_token: 'fresh-pending' }, 'credentials')
  expect(await flow.handleTwoFactorVerified({ token: 'fresh.verified.token' })).toEqual({
    source: 'credentials', isNewUser: false,
  })
})
