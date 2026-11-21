import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useMcpConsent } from '~/composables/mcp/useMcpConsent'
import { useMcpSelectors } from '~/composables/query/useMcpSelectors'
import { useMcpSession } from '~/composables/mcp/useMcpSession'
import { CONNECTION_ID, DECISION_TOKEN, HANDOFF, ISSUER, REQUEST_ID, RESOURCE, authorityFixture, connectionFixture, consentFixture, formFixture, jwt } from '../utils/mcp-fixtures'

const { state, config } = vi.hoisted(() => ({
  state: { actor: null, auth: { isImpersonating: false } },
  config: { public: {
    mcp: { enabled: true, issuer: '', resource: '' },
    apiBase: '', appUrl: '',
  } },
}))

vi.mock('~/composables/useCurrentActor', () => ({ useCurrentActor: () => state.actor }))
mockNuxtImport('useRuntimeConfig', () => () => config)
vi.mock('~/api/forms', () => ({ formsApi: { getById: vi.fn(), list: vi.fn() } }))

const fetch = vi.fn()
const mounted = []
let queryClient: QueryClient

function harness() {
  let flow: ReturnType<typeof useMcpConsent>
  const navigate = vi.fn()
  const wrapper = mount(defineComponent({
    setup() {
      flow = useMcpConsent(ref(REQUEST_ID), { navigate })
      return () => h('div')
    },
  }), { global: { plugins: [[VueQueryPlugin, { queryClient, enableDevtoolsV6Plugin: false }]] } })
  mounted.push(wrapper)
  return { get flow() { return flow! }, navigate }
}

beforeEach(() => {
  vi.clearAllMocks()
  fetch.mockReset()
  state.actor = {
    token: ref(jwt()), user: ref({ id: 7, name: 'Owner' }), isAuthenticated: ref(true),
    isLocalActorMode: ref(false), providerName: 'auth',
  }
  state.auth.isImpersonating = false
  config.public.mcp = { enabled: true, issuer: ISSUER, resource: RESOURCE }
  config.public.appUrl = window.location.origin
  config.public.apiBase = `${window.location.origin}/api`
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('useAuthStore', () => state.auth)
  vi.stubGlobal('$fetch', fetch)
  Object.defineProperty(window, '__formyMcpHandoff', { configurable: true, value: { take: vi.fn(() => HANDOFF) } })
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  queryClient.clear()
  delete window.__formyMcpHandoff
  delete window.__formyMcpContinuing
  vi.unstubAllGlobals()
})

describe('Real MCP consent composable with exact session binding', () => {
  it('never binds or authorizes simply because the page mounted', () => {
    const { flow } = harness()
    expect(flow.ready.value).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('binds after explicit account confirmation, keeps tokens out of reactive state and both query caches', async () => {
    fetch.mockResolvedValue(consentFixture())
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value).toBeNull()
    expect(flow.consent.value?.client.id).toBe(consentFixture().client.id)
    expect(JSON.stringify(flow.consent.value)).not.toContain(DECISION_TOKEN)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
  })

  it('posts the exact approved selection and follows only the bound continuation', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow, navigate } = harness()
    await flow.bind()
    const redirect = `https://client.example/callback?registered=1&code=code&iss=${encodeURIComponent(ISSUER)}`
    fetch.mockResolvedValueOnce({ redirect_url: redirect, connection_id: CONNECTION_ID })
    await flow.decide('approve', authorityFixture())
    expect(fetch.mock.calls[1][1].body).toEqual({
      decision: 'approve', decision_token: DECISION_TOKEN, authority: authorityFixture(),
    })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(fetch.mock.calls[1][1].headers.Authorization)
    expect(navigate).toHaveBeenCalledWith(redirect)
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
  })

  it('never converts transport admission into domain authority for mcp:use-only consent', async () => {
    fetch.mockResolvedValueOnce({ ...consentFixture(), requested_scopes: ['mcp:use'], requested_grants: [] })
    const { flow, navigate } = harness()
    await flow.bind()
    expect(flow.error.value).toBeNull()
    expect(flow.consent.value?.requested_grants).toEqual([])
    const redirect = `https://client.example/callback?registered=1&code=code&iss=${encodeURIComponent(ISSUER)}`
    fetch.mockResolvedValueOnce({ redirect_url: redirect, connection_id: CONNECTION_ID })
    await flow.decide('approve', { account_grants: [], workspaces: [] })
    expect(fetch.mock.calls[1][1].body.authority).toEqual({ account_grants: [], workspaces: [] })
    expect(navigate).toHaveBeenCalledWith(redirect)
  })

  it.each([
    { account_grants: ['mcp:use'], workspaces: [] },
    { account_grants: [], workspaces: [{ workspace_id: 42, grants: ['mcp:use'], forms: null }] },
  ])('rejects transport scope injected into domain authority before any decision request', async authority => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow, navigate } = harness()
    await flow.bind()
    await flow.decide('approve', authority)
    expect(flow.error.value?.code).toBe('invalid_authority')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('discards bound consent on refresh or account change instead of reusing it', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow } = harness()
    await flow.bind()
    state.actor.token.value = jwt(7, 'refreshed')
    await nextTick()
    expect(flow.error.value?.code).toBe('session_changed')
    expect(flow.consent.value).toBeNull()
    await flow.decide('approve', authorityFixture())
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('replaces only the explicit matching connection and sends its exact consent version', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow } = harness()
    await flow.bind()
    const replacement = connectionFixture()
    fetch.mockResolvedValueOnce({
      redirect_url: `https://client.example/callback?registered=1&code=new&iss=${encodeURIComponent(ISSUER)}`,
      connection_id: CONNECTION_ID,
    })
    await flow.decide('approve', { account_grants: [], workspaces: [] }, replacement)
    expect(fetch.mock.calls[1][1].body).toEqual({
      decision: 'approve', decision_token: DECISION_TOKEN,
      authority: { account_grants: [], workspaces: [] },
      connection_id: CONNECTION_ID, consent_version: 3,
    })
  })

  it('refuses an existing connection belonging to a different client', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow } = harness()
    await flow.bind()
    const replacement = connectionFixture()
    replacement.client.id = REQUEST_ID
    await flow.decide('approve', authorityFixture(), replacement)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(flow.error.value?.code).toBe('invalid_authority')
  })

  it('marks a verified continuation before navigating and cannot submit the decision twice', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow, navigate } = harness()
    await flow.bind()
    fetch.mockResolvedValueOnce({
      redirect_url: `https://client.example/callback?registered=1&code=new&iss=${encodeURIComponent(ISSUER)}`,
      connection_id: CONNECTION_ID,
    })
    navigate.mockImplementation(() => { expect(window.__formyMcpContinuing).toBe(true) })
    await flow.decide('approve', authorityFixture())
    expect(flow.continuing.value).toBe(true)
    await flow.decide('approve', authorityFixture())
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('distinguishes a confirmed decision with a failed navigation from an uncertain server result', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow, navigate } = harness()
    await flow.bind()
    fetch.mockResolvedValueOnce({
      redirect_url: `https://client.example/callback?registered=1&code=new&iss=${encodeURIComponent(ISSUER)}`,
      connection_id: CONNECTION_ID,
    })
    navigate.mockImplementation(() => { throw new Error('SENTINEL navigation refusal') })
    await flow.decide('approve', authorityFixture())
    expect(flow.error.value?.code).toBe('continuation_failed')
    expect(flow.continuing.value).toBe(false)
    expect(window.__formyMcpContinuing).toBeUndefined()
    expect(JSON.stringify(flow.error.value)).not.toContain('SENTINEL')
  })

  it('refuses stale bind results when the session changes during the request', async () => {
    let resolve
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const { flow } = harness()
    const binding = flow.bind()
    await flushPromises()
    state.actor.token.value = jwt(8)
    state.actor.user.value = { id: 8, name: 'Different account' }
    resolve(consentFixture())
    await binding
    expect(flow.consent.value).toBeNull()
    expect(flow.error.value?.code).toBe('session_changed')
  })

  it.each([
    () => { state.actor.isLocalActorMode.value = true },
    () => { state.auth.isImpersonating = true },
    () => { state.actor.token.value = 'pat-or-mcp-token' },
    () => { state.actor.token.value = jwt(99) },
    () => { state.actor.isAuthenticated.value = false },
    () => { config.public.mcp.enabled = false },
  ])('fails closed without a real matching first-party session and enabled deployment', async change => {
    change()
    const { flow } = harness()
    await flow.bind()
    expect(fetch).not.toHaveBeenCalled()
    expect(flow.error.value).toBeTruthy()
  })

  it('fails after a reload rather than retrieving a secret from storage', async () => {
    delete window.__formyMcpHandoff
    const { flow } = harness()
    expect(flow.error.value?.code).toBe('invalid_link')
    await flow.bind()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('discards secrets after unmount and cannot approve later', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow } = harness()
    await flow.bind()
    mounted[0].unmount()
    await flow.decide('approve', authorityFixture())
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('expires a request with no retry or automatic approval', async () => {
    fetch.mockResolvedValueOnce({ ...consentFixture(), expires_at: '2000-01-01T00:00:00Z' })
    const { flow } = harness()
    await flow.bind()
    expect(flow.error.value?.code).toBe('expired')
    expect(flow.consent.value).toBeNull()
    await flow.decide('approve', authorityFixture())
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports uncertain decision outcomes explicitly and never retries the consumed token', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow, navigate } = harness()
    await flow.bind()
    fetch.mockRejectedValueOnce(new Error('SENTINEL network response missing'))
    await flow.decide('approve', authorityFixture())
    expect(flow.error.value?.code).toBe('decision_uncertain')
    expect(JSON.stringify(flow.error.value)).not.toContain('SENTINEL')
    await flow.decide('approve', authorityFixture())
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('does not follow a URL supplied by an unverified response', async () => {
    fetch.mockResolvedValueOnce(consentFixture())
    const { flow, navigate } = harness()
    await flow.bind()
    fetch.mockResolvedValueOnce({ redirect_url: 'https://attacker.example/?code=private', connection_id: CONNECTION_ID })
    await flow.decide('approve', authorityFixture())
    expect(flow.error.value?.code).toBe('invalid_response')
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('MCP selector query cache boundary', () => {
  it('caches only the closed field projection, never an owner FormResource', async () => {
    const { formsApi } = await import('~/api/forms')
    vi.mocked(formsApi.getById).mockResolvedValue(formFixture())
    let query
    const wrapper = mount(defineComponent({
      setup() {
        query = useMcpSelectors(useMcpSession()).fields(42, 81)
        return () => h('div')
      },
    }), { global: { plugins: [[VueQueryPlugin, { queryClient, enableDevtoolsV6Plugin: false }]] } })
    mounted.push(wrapper)
    await flushPromises()
    expect(query.data.value).toHaveLength(7)
    const stored = queryClient.getQueryCache().getAll().map(entry => entry.state.data)
    expect(JSON.stringify(stored)).not.toContain('SENTINEL')
    expect(JSON.stringify(stored)).not.toContain('password')
    expect(formsApi.getById).toHaveBeenCalledWith(81, expect.objectContaining({ cache: 'no-store', retry: 0 }))
  })
})
