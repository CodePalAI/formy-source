import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import http from 'node:http'
import { join, resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { closeServer, currentTotp as totpCode, listenLoopback, privateJson, privateRequest } from '../../../../scripts/mcp-live/support.mjs'

export const he = JSON.parse(readFileSync(new URL('../../../i18n/lang/he.json', import.meta.url), 'utf8'))

export type Actor = {
  id: number; name: string; email: string; password: string
  workspace_id: number; workspace_name: string; form_id: number; form_title: string
  denied_form_id: number; revision: number
  totp: { secret: string; digits: number; seconds: number; algorithm: string }
}

type Configuration = {
  origin: string; ca: string; runtimePath: string
  actors: Record<string, Actor>; tools: Record<string, string>; sentinel: string
}

export function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('live-check-failed')
}

export function record(value: unknown): Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}

export function string(value: unknown): string {
  check(typeof value === 'string' && value.length > 0)
  return value
}

export function configuration(): Configuration {
  try {
    const value = JSON.parse(process.env.MCP_LIVE_PRIVATE || '')
    delete process.env.MCP_LIVE_PRIVATE
    const origin = new URL(value.origin)
    const root = resolve(process.cwd(), '..')
    check(origin.origin === value.origin && origin.protocol === 'https:' && origin.hostname === 'localhost')
    check(typeof value.ca === 'string' && value.ca.startsWith('-----BEGIN CERTIFICATE-----'))
    check(typeof value.runtimePath === 'string' && value.runtimePath.startsWith(join(root, '.e2e/mcp-live/')))
    const id = value.runtimePath.slice(join(root, '.e2e/mcp-live/').length)
    check(/^[a-f0-9]{20}$/.test(id) && id.length === 20)
    const owner = JSON.parse(readFileSync(join(value.runtimePath, 'owner'), 'utf8'))
    check(owner.root === root && owner.id === id)
    for (const actor of Object.values(value.actors)) {
      const item = record(actor)
      for (const key of ['id', 'workspace_id', 'form_id', 'denied_form_id', 'revision']) {
        check(Number.isSafeInteger(item[key]) && Number(item[key]) > 0)
      }
      for (const key of ['name', 'email', 'password', 'workspace_name', 'form_title']) string(item[key])
      const totp = record(item.totp)
      check(typeof totp.secret === 'string' && /^[A-Z2-7]+=*$/.test(totp.secret))
      check(totp.digits === 6 && totp.seconds === 30 && totp.algorithm === 'sha1')
    }
    return value
  } catch {
    throw new Error('MCP_LIVE_PHASE:private-configuration')
  }
}

export function currentTotp(actor: Actor): string {
  return totpCode(actor.totp)
}

export class NativeClient {
  readonly secrets = new Set<string>()
  readonly observations: { method: string; path: string; status: number }[] = []
  resourceChecks: Record<string, boolean | number> = {}
  private callbackServer?: http.Server
  private callbackValue: Record<string, string> | null = null
  private callbackState = ''
  private callbackCookies = false
  redirectUri = ''
  clientId = ''

  constructor(readonly config: Configuration) {
    for (const actor of Object.values(config.actors)) {
      this.secrets.add(actor.password)
      this.secrets.add(actor.totp.secret)
    }
    this.secrets.add(config.sentinel)
  }

  async start() {
    this.callbackServer = http.createServer((request, response) => {
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Referrer-Policy', 'no-referrer')
      response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
      try {
        const url = new URL(request.url || '/', this.redirectUri)
        if (url.pathname === '/complete') return response.end('Native OAuth continuation received.')
        check(url.pathname === '/callback' && url.searchParams.get('state') === this.callbackState
          && url.searchParams.get('iss') === this.config.origin)
        this.callbackCookies ||= !!request.headers.cookie
        const code = url.searchParams.get('code')
        const error = url.searchParams.get('error')
        check((!!code && !error) || (!code && error === 'access_denied'))
        if (code) this.secrets.add(code)
        this.callbackValue = code ? { code } : { error: 'access_denied' }
        response.writeHead(303, { Location: '/complete' }).end()
      } catch {
        response.writeHead(400).end()
      }
    })
    await listenLoopback(this.callbackServer)
    const address = this.callbackServer.address()
    check(address && typeof address === 'object')
    this.redirectUri = `http://127.0.0.1:${address.port}/callback`
    const response = await this.json('POST', '/mcp/oauth/register', {
      client_name: 'Formy live native client', redirect_uris: [this.redirectUri],
      application_type: 'native', token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    })
    if (response.status !== 201 && response.status !== 200) throw new Error(`MCP_LIVE_PHASE:registration-http-${response.status}`)
    this.clientId = string(response.data.client_id)
    check(response.data.token_endpoint_auth_method === 'none')
  }

  async close() {
    if (this.callbackServer) await closeServer(this.callbackServer)
  }

  async json(method: string, path: string, data?: unknown, token?: string, userAgent?: string) {
    const response = await privateRequest(this.config.origin, path, {
      method, ca: this.config.ca,
      headers: {
        Accept: 'application/json', 'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}`, Origin: this.config.origin } : {}),
        ...(userAgent ? { 'User-Agent': userAgent } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
    this.observations.push({ method, path: new URL(path, this.config.origin).pathname, status: response.status })
    return { status: response.status, data: response.bytes.length ? record(privateJson(response.bytes)) : {}, headers: response.headers }
  }

  async token(data: Record<string, string>) {
    const response = await privateRequest(this.config.origin, '/mcp/oauth/token', {
      method: 'POST', ca: this.config.ca,
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.clientId, resource: `${this.config.origin}/mcp`, ...data }).toString(),
    })
    const value = record(privateJson(response.bytes))
    for (const key of ['access_token', 'refresh_token']) if (typeof value[key] === 'string') this.secrets.add(value[key])
    return { status: response.status, data: value }
  }

  begin(scopes: string[]) {
    const verifier = randomBytes(48).toString('base64url')
    this.callbackState = randomBytes(32).toString('base64url')
    this.callbackValue = null
    this.secrets.add(verifier)
    const params = new URLSearchParams({
      client_id: this.clientId, redirect_uri: this.redirectUri, response_type: 'code',
      scope: ['mcp:use', ...scopes].join(' '), state: this.callbackState,
      resource: `${this.config.origin}/mcp`,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    })
    return { url: `${this.config.origin}/mcp/oauth/authorize?${params}`, verifier }
  }

  async callback() {
    await expect.poll(() => this.callbackValue !== null).toBe(true)
    check(this.callbackValue && !this.callbackCookies)
    return this.callbackValue
  }

  async exchange(verifier: string) {
    const callback = await this.callback()
    check(typeof callback.code === 'string')
    const tokens = await this.token({
      grant_type: 'authorization_code', code: callback.code, code_verifier: verifier, redirect_uri: this.redirectUri,
    })
    check(tokens.status === 200 && tokens.data.token_type === 'Bearer')
    return { access: string(tokens.data.access_token), refresh: string(tokens.data.refresh_token) }
  }

  async rpc(token: string, method: string, params: Record<string, unknown>) {
    const response = await privateRequest(this.config.origin, '/mcp', {
      method: 'POST', ca: this.config.ca,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', 'MCP-Protocol-Version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    let data: Record<string, unknown> = {}
    if (response.bytes.length) {
      const contentType = String(response.headers['content-type'] || '')
      if (contentType.includes('text/event-stream')) {
        const messages = response.bytes.toString().split(/\r?\n/).filter(line => line.startsWith('data:'))
        check(messages.length > 0)
        data = record(privateJson(Buffer.from(messages[messages.length - 1].slice(5).trim())))
      } else data = record(privateJson(response.bytes))
    }
    const error = data.error
    const result = data.result
    this.resourceChecks = {
      resource_status: response.status,
      protocol_error_code: error && typeof error === 'object' && 'code' in error && typeof error.code === 'number' ? error.code : 0,
      has_protocol_error: Object.hasOwn(data, 'error'),
      has_result: Object.hasOwn(data, 'result'),
      tool_is_error: !!result && typeof result === 'object' && 'isError' in result && result.isError === true,
    }
    return { status: response.status, data }
  }

  call(token: string, operation: string, args: Record<string, unknown> = {}) {
    check(typeof this.config.tools[operation] === 'string')
    return this.rpc(token, 'tools/call', { name: this.config.tools[operation], arguments: args })
  }
}

export class Journey {
  private currentPhase = 'setup'
  jwt = ''
  bound: { id: string; token: string } | null = null
  decision: Record<string, unknown> | null = null
  decisionCount = 0
  managementWrites = 0
  managementStatus = 0
  lastAuthStatus = 0
  bindChecks: Record<string, boolean | number> = {}
  readonly proofs = new Set<string>()
  private pending: Promise<void>[] = []
  private leaked = false
  private unexpectedEgress = false
  private profileImagesBlocked = 0
  private telemetryRequests = 0

  constructor(readonly page: Page, readonly client: NativeClient, readonly actor: Actor) {
    client.resourceChecks = {}
  }

  get phase() { return this.currentPhase }

  set phase(value: string) {
    check(/^[a-z0-9-]{1,80}$/.test(value))
    this.currentPhase = value
    test.info().annotations.push({ type: 'mcp-live-phase', description: value })
  }

  async at<T>(phase: string, action: () => Promise<T>): Promise<T> {
    check(/^[a-z0-9-]+$/.test(phase))
    this.phase = phase
    return action()
  }

  async observe() {
    const profileImagePath = `/avatar/${createHash('md5').update(this.actor.email.toLowerCase()).digest('hex')}.jpg`
    // The predicate never intercepts the issuer, auth, consent, grants, resource or callback.
    await this.page.context().route(url =>
      ['http:', 'https:'].includes(url.protocol) && ![this.client.config.origin, new URL(this.client.redirectUri).origin].includes(url.origin),
    route => {
      const request = route.request()
      const url = new URL(request.url())
      const headers = request.headers()
      // The normal dashboard's own-user avatar is also blocked, never fetched or replaced.
      if (url.origin === 'https://www.gravatar.com' && url.pathname === profileImagePath
        && request.resourceType() === 'image' && request.method() === 'GET'
        && !headers.referer && !headers.cookie && !headers.authorization) this.profileImagesBlocked++
      else this.unexpectedEgress = true
      if (this.containsSecret(request.url()) || this.containsSecret(JSON.stringify(headers))) this.leaked = true
      return route.abort('blockedbyclient')
    })
    this.page.on('console', message => { if (this.containsSecret(message.text())) this.leaked = true })
    this.page.on('pageerror', error => { if (this.containsSecret(error.message)) this.leaked = true })
    this.page.on('request', request => {
      const url = new URL(request.url())
      if (url.origin === this.client.config.origin && /^\/api\/(?:journey\/|audit\/events(?:\/|$))/.test(url.pathname)) {
        this.telemetryRequests++
      }
      if (url.origin === this.client.config.origin && url.pathname.startsWith('/mcp/connections')
        && !['GET', 'HEAD'].includes(request.method())) this.managementWrites++
    })
    this.page.on('response', response => {
      const url = new URL(response.url())
      if (url.origin !== this.client.config.origin) return
      if (url.pathname.startsWith('/mcp/connections') && !['GET', 'HEAD'].includes(response.request().method())) {
        this.managementStatus = response.status()
      }
      if (url.pathname === '/mcp/oauth/authorize') {
        const location = response.headers().location
        if (location) {
          const match = new URL(location).hash.match(/^#handoff=([A-Za-z0-9_-]{64})$/)
          if (match) { this.proofs.add(match[1]); this.client.secrets.add(match[1]) }
        }
      }
      if (!['/api/login', '/api/auth/two-factor/verify', '/api/auth/refresh'].includes(url.pathname)
        && !/^\/mcp\/consent-requests\/[^/]+\/(?:bind|decision)$/.test(url.pathname)) return
      this.lastAuthStatus = response.status()
      this.pending.push(response.json().then(data => {
        if (typeof data.token === 'string') { this.jwt = data.token; this.client.secrets.add(data.token) }
        if (typeof data.pending_auth_token === 'string') this.client.secrets.add(data.pending_auth_token)
        if (url.pathname.endsWith('/bind') && response.ok()) {
          this.bound = { id: string(data.request_id), token: string(data.decision_token) }
          this.proofs.add(this.bound.token)
          this.client.secrets.add(this.bound.token)
          this.bindChecks = {
            actor_matches: data.actor?.id === this.actor.id,
            resource_matches: data.resource === `${this.client.config.origin}/mcp`,
            issuer_matches: data.issuer === this.client.config.origin,
            requested_scope_count: Array.isArray(data.requested_scopes) ? data.requested_scopes.length : -1,
            canonical_grant_count: Array.isArray(data.requested_grants) ? data.requested_grants.length : -1,
            transport_scope_present: Array.isArray(data.requested_scopes) && data.requested_scopes.includes('mcp:use'),
          }
        }
        if (url.pathname.endsWith('/decision')) { this.decision = record(data); this.decisionCount++ }
      }).catch(() => { this.leaked = true }))
    })
  }

  containsSecret(text: string) {
    return [...this.client.secrets].some(secret => secret.length >= 16 && text.includes(secret))
  }

  async settled() {
    await Promise.all(this.pending)
    check(!this.leaked && !this.unexpectedEgress && this.telemetryRequests === 0)
  }

  async login() {
    this.phase = 'await-real-login-page'
    await expect(this.page).toHaveURL(/\/login$/)
    this.phase = 'submit-real-login'
    await this.page.locator('input[name=email]').fill(this.actor.email)
    await this.page.locator('input[name=password]').fill(this.actor.password)
    await this.page.getByRole('button', { name: he.auth.login.submit, exact: true }).click()
    const code = currentTotp(this.actor)
    this.client.secrets.add(code)
    const dialog = this.page.getByRole('dialog')
    this.phase = 'await-current-mfa-dialog'
    await expect(dialog).toBeVisible()
    this.phase = 'submit-current-mfa'
    await dialog.locator('input[inputmode=numeric]').first().pressSequentially(code)
    this.phase = 'await-account-confirmation'
    await expect(this.page.getByRole('button', { name: he.mcp.review_request, exact: true })).toBeVisible()
    await this.settled()
    check(this.jwt.length > 0)
  }

  async begin(scopes = ['context.read', 'workspaces.read', 'forms.metadata.read', 'forms.history.read']) {
    const request = this.client.begin(scopes)
    this.phase = 'real-authorize-navigation'
    await this.page.goto(request.url)
    await this.login()
    await this.bind()
    return request
  }

  async bind() {
    this.phase = 'explicit-real-bind'
    await this.page.getByRole('button', { name: he.mcp.review_request, exact: true }).click()
    await expect(this.page.getByText(he.mcp.no_default_access, { exact: true })).toBeVisible()
    await this.settled()
    check(this.bound !== null)
    check(await this.page.getByRole('checkbox', { checked: true }).count() === 0)
    await this.privacy()
  }

  async grant(scope: Locator, value: string) {
    this.phase = `select-grant-${value.replaceAll('.', '-')}`
    const identifier = scope.locator('bdi').filter({ hasText: new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
    const details = scope.locator('details').filter({ has: this.page.getByText(value, { exact: true }) })
    if (await details.count() && !await details.first().evaluate(element => (element as HTMLDetailsElement).open)) {
      await details.first().locator('summary').click()
    }
    await identifier.locator('..').locator('..').getByRole('checkbox').check()
  }

  async select(fields: string[] | null = ['name', 'lines', 'lines::amount', 'lines::old', 'secret', 'password']) {
    this.phase = 'select-account-grant'
    await this.grant(this.page.getByRole('group', { name: he.mcp.account_access, exact: true }), 'context.read')
    this.phase = 'select-workspace'
    await this.page.getByRole('checkbox', { name: this.actor.workspace_name, exact: true }).check()
    const grants = this.page.getByRole('group', { name: he.mcp.workspace_grants, exact: true })
    await expect(grants).toHaveCount(1)
    this.phase = 'select-workspace-grants'
    for (const grant of ['workspaces.read', 'forms.metadata.read', 'forms.history.read']) await this.grant(grants, grant)
    this.phase = 'select-exact-form'
    await this.page.getByRole('checkbox', { name: this.actor.form_title, exact: true }).check()
    if (fields === null) await this.page.getByRole('radio', { name: he.mcp.all_fields, exact: true }).check()
    else {
      this.phase = 'open-field-catalog'
      await this.page.getByRole('button', { name: he.mcp.choose_fields, exact: true }).click()
      for (const [position, id] of fields.entries()) {
        this.phase = `select-explicit-field-${position}`
        const identifier = this.page.locator('p > bdi').filter({ hasText: new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
        await identifier.locator('..').locator('..').getByRole('checkbox').check()
      }
    }
  }

  async approve() {
    await this.page.getByRole('button', { name: he.mcp.review_access, exact: true }).click()
    await this.page.getByRole('checkbox', { name: he.mcp.confirm_exact_access, exact: true }).check()
    await this.privacy()
    await this.page.getByRole('button', { name: he.mcp.approve_connection, exact: true }).click()
    await expect(this.page).toHaveURL(`${new URL(this.client.redirectUri).origin}/complete`)
    await this.settled()
    check(this.decision && typeof this.decision.connection_id === 'string')
  }

  async privacy() {
    await this.settled()
    const state = await this.page.evaluate(() => JSON.stringify({
      url: location.href, history: history.state, local: { ...localStorage }, session: { ...sessionStorage },
      markup: document.documentElement.outerHTML,
    }))
    check(![...this.proofs].some(secret => state.includes(secret)))
    check(!state.includes(this.actor.password) && !state.includes(this.client.config.sentinel))
    async function scan(directory: string, values: Set<string>) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        check(!entry.isSymbolicLink())
        const path = join(directory, entry.name)
        if (entry.isDirectory()) await scan(path, values)
        else {
          const bytes = await readFile(path)
          check(![...values].some(secret => bytes.includes(Buffer.from(secret.length < 16 ? JSON.stringify(secret) : secret))))
        }
      }
    }
    await scan(join(this.client.config.runtimePath, 'storage'), this.client.secrets)
  }

  failurePhase() {
    const path = new URL(this.page.url()).pathname
    const route = path === '/login' ? 'login' : path === '/setup' ? 'setup'
      : path === '/settings/mcp/consent' ? 'consent' : path === '/mcp/oauth/authorize' ? 'authorize'
      : path === '/home' ? 'home' : path === '/complete' ? 'callback' : 'unclassified'
    return `${this.phase}-at-${route}${this.lastAuthStatus ? `-http${this.lastAuthStatus}` : ''}`
  }

  async safeDiagnostics() {
    return {
      ...this.bindChecks,
      ...this.client.resourceChecks,
      management_status: this.managementStatus,
      profile_images_blocked: this.profileImagesBlocked,
      unexpected_egress: this.unexpectedEgress,
      private_value_observed: this.leaked,
      first_party_telemetry_requests: this.telemetryRequests,
      invalid_response_visible: await this.page.getByText(he.mcp.errors.invalid_response, { exact: true }).count() > 0,
      server_error_visible: await this.page.getByText(he.mcp.errors.server_error, { exact: true }).count() > 0,
    }
  }
}
