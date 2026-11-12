import { expect, test } from '@playwright/test'
import { check, configuration, currentTotp, he, Journey, NativeClient, record, string } from './helpers/mcp-live'

test.skip(process.env.FORMY_MCP_LIVE_E2E !== '1', 'Requires the owned real-service harness')
let config: ReturnType<typeof configuration> | null = null
let native: NativeClient | null = null

test.beforeAll(async () => {
  if (process.env.FORMY_MCP_LIVE_E2E !== '1') return
  try {
    config = configuration()
    native = new NativeClient(config)
    await native.start()
  } catch (error) {
    if (error instanceof Error && /^MCP_LIVE_PHASE:[a-z0-9-]{1,80}$/.test(error.message)) throw error
    throw new Error('MCP_LIVE_PHASE:real-client-registration')
  }
})

test.afterAll(async () => {
  try { await native?.close() } catch { throw new Error('MCP_LIVE_PHASE:owned-callback-cleanup') }
})

function live(name: string, action: (journey: Journey) => Promise<void>) {
  test(`live-${name}`, async ({ page }, info) => {
    check(native && config && config.actors[name])
    check(info.project.name === 'firefox-mcp-live' && info.project.use.trace === 'off'
      && info.project.use.screenshot === 'off' && info.project.use.video === 'off')
    const journey = new Journey(page, native, config.actors[name])
    try {
      await journey.observe()
      if (!process.env.MCP_LIVE_CASE && ['session', 'revocation'].includes(name)) {
        info.setTimeout(150000)
        // Three-case batches respect the real 30/minute browser-control limit without changing it.
        await journey.at('respect-real-browser-throttle-window', () => new Promise(resolve => setTimeout(resolve, 61000)))
      }
      await action(journey)
      await journey.at('private-state-and-artifacts', () => journey.privacy())
      info.annotations.push({ type: 'mcp-live-checks', description: JSON.stringify(await journey.safeDiagnostics()) })
    } catch {
      info.annotations.push({ type: 'mcp-live-checks', description: JSON.stringify(await journey.safeDiagnostics()) })
      throw new Error(`MCP_LIVE_PHASE:${journey.failurePhase()}`)
    }
  })
}

function readData(response: { status: number; data: Record<string, unknown> }) {
  check(response.status === 200 && !response.data.error)
  const result = record(response.data.result)
  check(result.isError === false)
  return record(record(result.structuredContent).data)
}

function denied(response: { status: number; data: Record<string, unknown> }) {
  check(response.status === 200)
  check(response.data.error || record(response.data.result).isError === true)
}

async function authorize(journey: Journey, fields?: string[] | null) {
  const authorization = await journey.at('real-login-mfa-bind', () => journey.begin())
  await journey.at('explicit-authority-selection', () => journey.select(fields))
  await journey.at('real-consent-decision-callback', () => journey.approve())
  const tokens = await journey.at('real-code-pkce-exchange', () => journey.client.exchange(authorization.verifier))
  check(journey.decision)
  return { ...tokens, connectionId: string(journey.decision.connection_id) }
}

async function initialize(client: NativeClient, access: string) {
  const response = await client.rpc(access, 'initialize', {
    protocolVersion: '2025-11-25', capabilities: {},
    clientInfo: { name: 'Formy live native client', version: '1' },
  })
  check(response.status === 200 && record(response.data.result).protocolVersion === '2025-11-25')
}

async function oldCredentialsRejected(client: NativeClient, access: string, refresh: string) {
  const response = await client.call(access, 'context.current')
  check(response.status === 401)
  const renewed = await client.token({ grant_type: 'refresh_token', refresh_token: refresh })
  check(renewed.status === 400 && renewed.data.error === 'invalid_grant')
}

live('scoped', async journey => {
  const { access, connectionId } = await authorize(journey)
  await journey.at('real-resource-initialize-and-context', async () => {
    await initialize(journey.client, access)
    const context = readData(await journey.client.call(access, 'context.current'))
    check(context.user_id === journey.actor.id && context.connection_id === connectionId)
    check(JSON.stringify(context.account_grants) === JSON.stringify(['context.read']))
    check(Array.isArray(context.workspaces) && context.workspaces.length === 1)
    const workspace = record(context.workspaces[0])
    check(workspace.workspace_id === journey.actor.workspace_id && Array.isArray(workspace.forms) && workspace.forms.length === 1)
    const form = record(workspace.forms[0])
    const fieldIds = form.field_ids
    check(form.form_id === journey.actor.form_id && Array.isArray(fieldIds)
      && ['name', 'lines', 'lines::amount', 'lines::old', 'secret', 'password'].every(id => fieldIds.includes(id))
      && fieldIds.length === 6)
    const ordinaryJwt = await journey.client.call(journey.jwt, 'context.current')
    check(ordinaryJwt.status === 401)
  })
  await journey.at('real-permission-aware-discovery', async () => {
    const response = await journey.client.rpc(access, 'tools/list', {})
    check(response.status === 200)
    const tools = record(response.data.result).tools
    check(Array.isArray(tools))
    const names = tools.map(tool => string(record(tool).name)).sort()
    const expected = ['context.current', 'workspaces.read', 'forms.list', 'forms.read', 'forms.fields.inspect']
      .map(operation => journey.client.config.tools[operation]).sort()
    check(JSON.stringify(names) === JSON.stringify(expected))
    const unknown = await journey.client.rpc(access, 'tools/call', { name: 'not_a_registered_formy_tool', arguments: {} })
    check(unknown.status === 400 && record(unknown.data.error).code === -32602 && !Object.hasOwn(unknown.data, 'result'))
  })
  await journey.at('actual-form-and-field-boundaries', async () => {
    const forms = readData(await journey.client.call(access, 'forms.list', { workspace_id: journey.actor.workspace_id, limit: 10, cursor: null }))
    check(Array.isArray(forms.items) && forms.items.length === 1 && record(forms.items[0]).form_id === journey.actor.form_id)
    const target = { workspace_id: journey.actor.workspace_id, form_id: journey.actor.form_id }
    for (const operation of ['forms.read', 'forms.fields.inspect']) {
      const response = await journey.client.call(access, operation, target)
      const data = readData(response)
      check(Array.isArray(data.fields))
      check(JSON.stringify(data.fields.map(field => record(field).field_id)) === JSON.stringify(['lines', 'name']))
      const children = record(data.fields[0]).children
      check(Array.isArray(children) && JSON.stringify(children.map(child => record(child).field_id)) === JSON.stringify(['lines::amount', 'lines::old']))
      check(!JSON.stringify(response.data).includes(journey.client.config.sentinel))
    }
    denied(await journey.client.call(access, 'forms.read', { ...target, form_id: journey.actor.denied_form_id }))
    const other = journey.client.config.actors.other
    denied(await journey.client.call(access, 'forms.read', { workspace_id: other.workspace_id, form_id: other.form_id }))
    denied(await journey.client.call(access, 'forms.history.read', { ...target, limit: 1, cursor: null }))
  })
})

live('deny', async journey => {
  await journey.at('real-login-mfa-bind', () => journey.begin())
  await journey.at('explicit-oauth-denial', async () => {
    await journey.page.getByRole('button', { name: he.mcp.deny, exact: true }).click()
    check((await journey.client.callback()).error === 'access_denied')
    await expect(journey.page).toHaveURL(`${new URL(journey.client.redirectUri).origin}/complete`)
    const ua = await journey.page.evaluate(() => navigator.userAgent)
    const connections = await journey.client.json('GET', '/mcp/connections', undefined, journey.jwt, ua)
    check(connections.status === 200 && Array.isArray(connections.data.connections) && connections.data.connections.length === 0)
  })
})

live('empty', async journey => {
  const request = await journey.at('real-login-mfa-bind', () => journey.begin())
  await journey.at('explicit-empty-approval', () => journey.approve())
  const tokens = await journey.at('real-empty-token-exchange', () => journey.client.exchange(request.verifier))
  await journey.at('no-default-tools-over-real-resource', async () => {
    await initialize(journey.client, tokens.access)
    const response = await journey.client.rpc(tokens.access, 'tools/list', {})
    check(response.status === 200 && JSON.stringify(record(response.data.result).tools) === '[]')
  })
  await journey.at('no-default-context-access', async () => {
    const response = await journey.client.call(tokens.access, 'context.current')
    check(response.status === 403 && response.data.error === 'insufficient_scope' && !Object.hasOwn(response.data, 'result'))
  })
  await journey.at('empty-stored-connection-authority', async () => {
    const ua = await journey.page.evaluate(() => navigator.userAgent)
    const connections = await journey.client.json('GET', '/mcp/connections', undefined, journey.jwt, ua)
    const rows = connections.data.connections
    check(connections.status === 200 && Array.isArray(rows) && rows.length === 1)
    const authority = record(record(rows[0]).authority)
    check(JSON.stringify(Object.keys(authority).sort()) === '["account_grants","workspaces"]'
      && Array.isArray(authority.account_grants) && authority.account_grants.length === 0
      && Array.isArray(authority.workspaces) && authority.workspaces.length === 0)
  })
})

live('session', async journey => {
  await journey.at('real-login-mfa-bind', () => journey.begin())
  await journey.at('real-wrong-actor-cannot-use-bound-proof', async () => {
    check(journey.bound)
    const other = journey.client.config.actors.other
    const ua = await journey.page.evaluate(() => navigator.userAgent)
    const login = await journey.client.json('POST', '/api/login', { email: other.email, password: other.password, remember: false }, undefined, ua)
    check(login.status === 422 && login.data.requires_2fa === true)
    const pending = string(login.data.pending_auth_token)
    journey.client.secrets.add(pending)
    const code = currentTotp(other)
    journey.client.secrets.add(code)
    const verified = await journey.client.json('POST', '/api/auth/two-factor/verify', { pending_auth_token: pending, code }, undefined, ua)
    check(verified.status === 200)
    const otherJwt = string(verified.data.token)
    journey.client.secrets.add(otherJwt)
    const conflict = await journey.client.json('POST', `/mcp/consent-requests/${journey.bound.id}/decision`, {
      decision: 'deny', decision_token: journey.bound.token,
    }, otherJwt, ua)
    check(conflict.status === 409 && conflict.data.error === 'consent_conflict')
  })
  await journey.at('real-jwt-rotation-conflicts-with-binding', async () => {
    check(journey.bound)
    const ua = await journey.page.evaluate(() => navigator.userAgent)
    const refreshed = await journey.client.json('POST', '/api/auth/refresh', {}, journey.jwt, ua)
    check(refreshed.status === 200)
    const rotated = string(refreshed.data.token)
    journey.client.secrets.add(rotated)
    check(rotated !== journey.jwt)
    const response = await journey.client.json('POST', `/mcp/consent-requests/${journey.bound.id}/decision`, {
      decision: 'deny', decision_token: journey.bound.token,
    }, rotated, ua)
    check(response.status === 409 && response.data.error === 'consent_conflict')
    await journey.page.context().addCookies([{ name: 'opnform_token', value: rotated, url: journey.client.config.origin }])
    await journey.page.reload()
    await expect(journey.page.getByRole('button', { name: he.mcp.approve_connection, exact: true })).toHaveCount(0)
    check(journey.decisionCount === 0)
  })
})

live('replacement', async journey => {
  const first = await authorize(journey)
  const next = journey.client.begin(['context.read', 'workspaces.read', 'forms.metadata.read', 'forms.history.read'])
  await journey.at('actual-replacement-selection', async () => {
    await journey.page.goto(next.url)
    await journey.bind()
    await journey.select(['name'])
    await journey.page.getByRole('button', { name: he.mcp.choose_replacement, exact: true }).click()
    await journey.page.getByRole('radio', { name: new RegExp(first.connectionId) }).check()
  })
  await journey.at('actual-replacement-consent', () => journey.approve())
  const replacement = await journey.at('actual-replacement-token', () => journey.client.exchange(next.verifier))
  await journey.at('replacement-retires-prior-family', async () => {
    check(journey.decision?.connection_id === first.connectionId)
    await oldCredentialsRejected(journey.client, first.access, first.refresh)
    const context = readData(await journey.client.call(replacement.access, 'context.current'))
    check(context.connection_id === first.connectionId && context.consent_version === 2)
    const data = readData(await journey.client.call(replacement.access, 'forms.fields.inspect', { workspace_id: journey.actor.workspace_id, form_id: journey.actor.form_id }))
    check(Array.isArray(data.fields) && data.fields.length === 1 && record(data.fields[0]).field_id === 'name')
  })
})

live('reduction', async journey => {
  const tokens = await authorize(journey)
  await journey.at('real-management-reduction', async () => {
    await journey.page.goto(`${journey.client.config.origin}/settings/mcp`)
    await journey.page.getByRole('button', { name: he.mcp.reduce_access, exact: true }).click()
    const dialog = journey.page.getByRole('dialog')
    await dialog.getByRole('button', { name: he.mcp.choose_fields, exact: true }).click()
    await dialog.getByRole('checkbox', { name: 'Allowed group', exact: true }).uncheck()
    await dialog.getByRole('checkbox', { name: 'Secret input', exact: true }).uncheck()
    await dialog.getByRole('checkbox', { name: 'Password input', exact: true }).uncheck()
    await dialog.getByRole('button', { name: he.mcp.review_reduction, exact: true }).click()
    await dialog.getByRole('button', { name: he.mcp.save_reduction, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(journey.page.getByText(he.mcp.reduction_saved, { exact: true })).toBeVisible()
  })
  await journey.at('reduction-retires-access-and-refresh', () => oldCredentialsRejected(journey.client, tokens.access, tokens.refresh))
  await journey.at('real-reduction-cannot-expand', async () => {
    const ua = await journey.page.evaluate(() => navigator.userAgent)
    const detail = await journey.client.json('GET', `/mcp/connections/${tokens.connectionId}`, undefined, journey.jwt, ua)
    check(detail.status === 200)
    const authority = record(detail.data.authority)
    const workspaces = authority.workspaces
    check(Array.isArray(workspaces) && workspaces.length === 1)
    const forms = record(workspaces[0]).forms
    check(Array.isArray(forms) && JSON.stringify(record(forms[0]).field_ids) === '["name"]')
    record(forms[0]).field_ids = null
    const expansion = await journey.client.json('PUT', `/mcp/connections/${tokens.connectionId}/grants`, {
      consent_version: detail.data.consent_version, authority,
    }, journey.jwt, ua)
    check(expansion.status === 400 && expansion.data.error === 'invalid_scope')
  })
})

live('revocation', async journey => {
  const tokens = await authorize(journey)
  await journey.at('actual-card-open-is-read-only', async () => {
    await journey.page.goto(`${journey.client.config.origin}/settings/mcp`)
    await journey.page.locator('summary').filter({ hasText: he.mcp.view_access }).click()
    const context = readData(await journey.client.call(tokens.access, 'context.current'))
    check(context.connection_id === tokens.connectionId)
    check(journey.managementWrites === 0)
  })
  await journey.at('actual-disconnect-confirmation', async () => {
    journey.phase = 'open-revoke-dialog'
    await journey.page.getByRole('button', { name: he.mcp.disconnect, exact: true }).click()
    const dialog = journey.page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    readData(await journey.client.call(tokens.access, 'context.current'))
    check(journey.managementWrites === 0)
    journey.phase = 'confirm-revoke-click'
    await dialog.getByRole('button', { name: he.mcp.confirm_disconnect, exact: true }).click()
    journey.phase = 'await-revoke-dialog-close'
    await expect(dialog).toHaveCount(0)
    journey.phase = 'await-revoke-feedback'
    await expect(journey.page.getByText(he.mcp.disconnected, { exact: true })).toBeVisible()
  })
  await journey.at('revocation-retires-access-and-refresh', () => oldCredentialsRejected(journey.client, tokens.access, tokens.refresh))
})

live('refresh', async journey => {
  const tokens = await authorize(journey, ['name'])
  await journey.at('real-refresh-rotation-and-replay-cutoff', async () => {
    const refreshed = await journey.client.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh })
    check(refreshed.status === 200)
    const nextAccess = string(refreshed.data.access_token)
    check(nextAccess !== tokens.access && refreshed.data.refresh_token !== tokens.refresh)
    check((await journey.client.call(tokens.access, 'context.current')).status === 401)
    readData(await journey.client.call(nextAccess, 'context.current'))
    const replay = await journey.client.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh })
    check(replay.status === 400 && replay.data.error === 'invalid_grant')
    check((await journey.client.call(nextAccess, 'context.current')).status === 401)
  })
})

live('boundaries', async journey => {
  const tokens = await authorize(journey, null)
  await journey.at('actual-explicit-null-authority', async () => {
    const context = readData(await journey.client.call(tokens.access, 'context.current'))
    check(Array.isArray(context.workspaces))
    const forms = record(context.workspaces[0]).forms
    check(Array.isArray(forms) && forms.length === 1 && record(forms[0]).field_ids === null)
  })
  const target = { workspace_id: journey.actor.workspace_id, form_id: journey.actor.form_id }
  await journey.at('actual-free-tier-history-entitlement', async () => {
    const response = await journey.client.call(tokens.access, 'forms.history.read', { ...target, limit: 1, cursor: null })
    denied(response)
    check(record(record(response.data.result).structuredContent).code === 'entitlement_required')
  })
  await journey.at('explicit-form-boundary-with-wildcard-fields', async () => {
    denied(await journey.client.call(tokens.access, 'forms.read', { ...target, form_id: journey.actor.denied_form_id }))
  })
})
