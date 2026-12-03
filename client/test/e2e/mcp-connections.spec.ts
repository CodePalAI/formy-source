import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { COOKIE_CONSENT_NAME, COOKIE_CONSENT_VERSION } from '../../lib/privacy/cookie-consent.js'
import {
  CONNECTION_ID, DECISION_TOKEN, HANDOFF, ISSUER, REQUEST_ID,
  authorityFixture, connectionFixture, consentFixture, formFixture, jwt,
} from '../utils/mcp-fixtures'

// Frontend contract fixtures, not backend/OAuth integration qualification.
// Run against this checkout's client with MCP enabled only for these fixtures.
test.setTimeout(90_000)
test.skip(process.env.PLAYWRIGHT_MCP_FIXTURES !== '1', 'Requires an isolated MCP-configured fixture client')
test.use({
  trace: 'off', video: 'off', reducedMotion: 'reduce',
  browserName: process.env.PLAYWRIGHT_BROWSER === 'firefox' ? 'firefox' : 'chromium',
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
})

const he = JSON.parse(readFileSync(new URL('../../i18n/lang/he.json', import.meta.url), 'utf8'))
const user = {
  id: 7, name: 'משתמש בדיקה', email: 'e2e@example.test',
  email_verified_at: '2026-01-01T00:00:00Z', has_forms: true,
  is_admin: false, is_subscribed: false, has_enterprise_subscription: false,
}
const workspaces = [{ id: 42, name: 'סביבת עבודה לבדיקה', role: 'admin', is_pro: false, is_enterprise: false }]
const consentPath = `/settings/mcp/consent?request_id=${REQUEST_ID}`

async function fixture(page: Page, baseURL: string, { mfa = false, authenticated = false, empty = false, consentedAnalytics = false, draftAuthoring = undefined as boolean | undefined } = {}) {
  const origin = new URL(baseURL).origin
  expect(['127.0.0.1', 'localhost']).toContain(new URL(origin).hostname)
  const requests: { method: string; path: string; data: any; authorization?: string }[] = []
  const unexpected: string[] = []
  const consoleMessages: string[] = []
  const navigations: string[] = []
  let current = connectionFixture()
  let conflict = false
  let failRevoke = false
  let failBind = false
  let listDelay = 0
  let failList = false
  let redirect = ''

  page.on('console', message => consoleMessages.push(message.text()))
  page.on('pageerror', error => consoleMessages.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.isNavigationRequest()) navigations.push(`${url.origin}${url.pathname}`)
    if (url.origin === 'https://client.example') {
      redirect = request.url()
      return route.fulfill({ contentType: 'text/html', body: '<h1>Registered fixture callback</h1>' })
    }
    if (url.origin !== origin) {
      unexpected.push(`${request.method()} ${url.origin}${url.pathname}`)
      return route.abort()
    }
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/mcp/')) {
      if (['fetch', 'xhr'].includes(request.resourceType()) && !url.pathname.startsWith('/_nuxt/')
        && !url.pathname.endsWith('/_payload.json')) {
        unexpected.push(`${request.method()} ${url.pathname}`)
        return route.abort()
      }
      return route.continue()
    }
    const path = url.pathname
    const data = request.postData() ? request.postDataJSON() : null
    requests.push({ method: request.method(), path, data, authorization: request.headers().authorization })
    const json = (body, status = 200) => route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify(body),
      headers: { 'Cache-Control': 'no-store' },
    })
    if (path === '/api/content/feature-flags') return json({
      setup_required: false, billing: { enabled: true },
      oidc: { available: false }, registration: { enabled: true },
    })
    if (path === '/api/user') return json(user)
    if (path === '/api/open/workspaces') return json(workspaces)
    if (path === '/api/open/workspaces/42/forms') return json({
      data: [{ id: 81, workspace_id: 42, title: 'טופס בדיקה' }],
      meta: { current_page: 1, last_page: 1, total: 1 },
    })
    if (path === '/api/open/forms/81') return json(formFixture())
    if (path === '/api/login') return mfa
      ? json({ requires_2fa: true, pending_auth_token: 'fixture-pending-auth' }, 422)
      : json({ token: jwt(), expires_in: 3600, user })
    if (path === '/api/auth/two-factor/verify') return json({ token: jwt(), expires_in: 3600, user })
    if (path === `/mcp/consent-requests/${REQUEST_ID}/bind`) return failBind
      ? json({ error: 'consent_conflict', error_description: 'Fixed safe conflict' }, 409)
      : json(consentFixture())
    if (path === `/mcp/consent-requests/${REQUEST_ID}/decision`) {
      const parameters = data.decision === 'approve'
        ? `code=fixture-code&iss=${encodeURIComponent(ISSUER)}`
        : `error=access_denied&iss=${encodeURIComponent(ISSUER)}`
      return json({
        redirect_url: `https://client.example/callback?registered=1&${parameters}`,
        connection_id: data.decision === 'approve' ? CONNECTION_ID : null,
      })
    }
    if (path === '/mcp/connections') {
      if (listDelay) await new Promise(resolve => setTimeout(resolve, listDelay))
      return failList
        ? json({ error: 'server_error', error_description: 'Fixed safe outage' }, 503)
        : json({
          connections: empty ? [] : [current], has_more: false,
          ...(draftAuthoring === undefined ? {} : { capabilities: { draft_authoring: draftAuthoring } }),
        })
    }
    if (path === `/mcp/connections/${CONNECTION_ID}` && request.method() === 'GET') return json(current)
    if (path === `/mcp/connections/${CONNECTION_ID}/grants`) {
      if (conflict) {
        conflict = false
        current = { ...current, consent_version: current.consent_version + 1 }
        return json({ error: 'consent_conflict', error_description: 'Fixed safe conflict' }, 409)
      }
      current = { ...current, authority: data.authority, consent_version: current.consent_version + 1, reauthorization_required: true }
      return json(current)
    }
    if (path === `/mcp/connections/${CONNECTION_ID}` && request.method() === 'DELETE') {
      if (failRevoke) {
        failRevoke = false
        return json({ error: 'server_error', error_description: 'Fixed safe outage' }, 503)
      }
      current = { ...current, revoked_at: new Date().toISOString() }
      return route.fulfill({ status: 204 })
    }
    if (path === '/api/user/presence') return route.fulfill({ status: 204 })
    unexpected.push(`${request.method()} ${path}`)
    return json({ error: 'unexpected_fixture_request' }, 500)
  })

  if (authenticated) await page.context().addCookies([{ name: 'opnform_token', value: jwt(), url: origin }])
  if (consentedAnalytics) await page.context().addCookies([{
    name: COOKIE_CONSENT_NAME, url: origin,
    value: encodeURIComponent(JSON.stringify({
      version: COOKIE_CONSENT_VERSION, analytics: true, marketing: true, updated_at: new Date().toISOString(),
    })),
  }])
  return {
    requests, unexpected, consoleMessages, navigations, get redirect() { return redirect },
    failBind: () => { failBind = true }, failList: () => { failList = true },
    recoverList: () => { failList = false; listDelay = 0 },
    delayList: () => { listDelay = 700 }, conflict: () => { conflict = true },
    failRevoke: () => { failRevoke = true },
  }
}

async function assertNoPersistedSecrets(page: Page) {
  const browserState = await page.evaluate(() => ({
    url: location.href, history: history.state,
    local: { ...localStorage }, session: { ...sessionStorage }, cookies: document.cookie,
    markup: document.documentElement.outerHTML,
  }))
  const serialized = JSON.stringify(browserState)
  expect(serialized).not.toContain(HANDOFF)
  expect(serialized).not.toContain(DECISION_TOKEN)
  expect(serialized).not.toContain('SENTINEL_FORM_PASSWORD')
  expect(serialized).not.toContain('SENTINEL_PROVIDER_SECRET')
  expect(serialized).not.toContain('SENTINEL_RESPONDENT_VALUE')
}

async function openGrantCategory(scope, name: string) {
  await scope.locator('summary').filter({ hasText: name }).click()
}

async function bindConsent(page: Page) {
  await expect(page.getByRole('button', { name: he.mcp.review_request, exact: true })).toBeVisible()
  await page.getByRole('button', { name: he.mcp.review_request, exact: true }).click()
  // The consent screen opens on its one-screen choice; these cases drive the full editor behind it.
  const advanced = page.getByTestId('mcp-consent-advanced-toggle')
  const editor = page.getByText(he.mcp.no_default_access, { exact: true })
  await expect(advanced.or(editor).first()).toBeVisible()
  if (await advanced.isVisible()) await advanced.click()
  await expect(editor).toBeVisible()
}

test('mobile RTL consent survives real SPA login/MFA with no default access or secret persistence', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await fixture(page, baseURL!, { mfa: true })
  const response = await page.goto(`${consentPath}#handoff=${HANDOFF}`)
  expect(response?.headers()['cache-control']).toContain('no-store')
  expect(response?.headers()['x-frame-options']).toBe('DENY')
  expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  await expect(page).toHaveURL(/\/login$/)
  expect(await page.evaluate(() => location.hash)).toBe('')
  await assertNoPersistedSecrets(page)
  await expect(page.getByRole('dialog', { name: 'הבחירה שלכם לגבי מדידה ופרסום' })).toHaveCount(0)
  expect(api.requests.some(request => request.path.includes('/bind'))).toBe(false)
  await page.locator('input[name=email]').fill('e2e@example.test')
  await page.locator('input[name=password]').fill('Abcd@1234')
  await page.getByRole('button', { name: he.auth.login.submit, exact: true }).click()
  const mfa = page.getByRole('dialog')
  await expect(mfa.getByText(he.auth.login.two_factor_title, { exact: true })).toBeVisible()
  await mfa.locator('input[inputmode=numeric]').first().pressSequentially('123456')
  await expect(page).toHaveURL(new RegExp(`/settings/mcp/consent\\?request_id=${REQUEST_ID}$`))
  await bindConsent(page)
  await expect(page.getByText('mcp:use', { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-journey-private]').first()).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('img', { name: /Example assistant/ })).toHaveCount(0)
  expect(await page.getByRole('checkbox').evaluateAll(inputs => inputs.every(input => !(input as HTMLInputElement).checked))).toBe(true)
  const account = page.getByRole('group', { name: he.mcp.account_access, exact: true })
  await openGrantCategory(account, he.mcp.categories.domain)
  const accountGrant = account.getByRole('checkbox', { name: he.mcp.grants.account_read, exact: true })
  await accountGrant.focus()
  await page.keyboard.press('Space')
  await expect(accountGrant).toBeChecked()
  await page.getByRole('checkbox', { name: workspaces[0].name, exact: true }).check()
  const workspace = page.getByRole('group', { name: he.mcp.workspace_grants, exact: true })
  await openGrantCategory(workspace, he.mcp.categories.domain)
  await workspace.getByRole('checkbox', { name: he.mcp.grants.forms_metadata_read, exact: true }).check()
  await page.getByRole('checkbox', { name: 'טופס בדיקה', exact: true }).check()
  await page.getByRole('button', { name: he.mcp.choose_fields, exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'סכום', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: 'פריטים', exact: true }).check()
  await page.getByRole('checkbox', { name: 'סכום', exact: true }).check()
  await expect(page.getByRole('checkbox', { name: 'כמות', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: he.mcp.review_access, exact: true }).click()
  await expect(page.getByRole('button', { name: he.mcp.approve_connection, exact: true })).toBeDisabled()
  await assertNoPersistedSecrets(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('mcp-consent-mobile.png'), fullPage: true })
  await page.getByRole('checkbox', { name: he.mcp.confirm_exact_access, exact: true }).check()
  await page.getByRole('button', { name: he.mcp.approve_connection, exact: true }).click()
  await expect(page).toHaveURL(/https:\/\/client\.example\/callback\?registered=1&code=/).catch(async error => {
    await test.info().attach('callback-diagnostic', {
      contentType: 'application/json',
      body: JSON.stringify({
        navigations: api.navigations, unexpected: api.unexpected,
        requests: api.requests.map(({ method, path }) => ({ method, path })),
        console: api.consoleMessages.map(message => message.replaceAll(HANDOFF, '[handoff]').replaceAll(DECISION_TOKEN, '[decision]')),
      }),
    })
    throw error
  })
  const binding = api.requests.find(request => request.path.endsWith('/bind'))!
  const decision = api.requests.find(request => request.path.endsWith('/decision'))!
  expect(binding.data).toEqual({ handoff: HANDOFF })
  expect(decision.data).toEqual({
    decision: 'approve', decision_token: DECISION_TOKEN,
    authority: { account_grants: ['account.read'], workspaces: [{
      workspace_id: 42, grants: ['forms.metadata.read'], forms: [{ form_id: 81, field_ids: ['items', 'items::amount'] }],
    }] },
  })
  expect(binding.authorization).toBe(`Bearer ${jwt()}`)
  expect(decision.authorization).toBe(binding.authorization)
  expect(api.unexpected).toEqual([])
  expect(api.consoleMessages.join('\n')).not.toMatch(new RegExp(`${HANDOFF}|${DECISION_TOKEN}|SENTINEL`))
})

test('management summaries are inert; reduction conflicts recover and disconnect needs confirmation', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!, { authenticated: true, consentedAnalytics: true })
  await page.goto('/settings/mcp')
  await expect(page.getByRole('heading', { name: he.mcp.connections_title })).toBeVisible()
  await page.locator('summary').filter({ hasText: he.mcp.view_access }).click()
  await page.screenshot({ path: test.info().outputPath('mcp-connections-desktop.png'), fullPage: true })
  expect(api.requests.filter(request => request.path.startsWith('/mcp/')).map(request => request.path)).toEqual(['/mcp/connections'])
  await page.getByRole('button', { name: he.mcp.reduce_access, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const account = dialog.getByRole('group', { name: he.mcp.account_access, exact: true })
  await openGrantCategory(account, he.mcp.categories.selected)
  await account.getByRole('checkbox', { name: he.mcp.grants.account_read, exact: true }).uncheck()
  await expect(dialog.getByRole('radio', { name: he.mcp.all_forms, exact: true })).toBeDisabled()
  await expect(dialog.getByRole('radio', { name: he.mcp.all_fields, exact: true })).toBeDisabled()
  api.conflict()
  await dialog.getByRole('button', { name: he.mcp.review_reduction, exact: true }).click()
  await dialog.getByRole('button', { name: he.mcp.save_reduction, exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText(he.mcp.errors.consent_conflict)
  await dialog.getByRole('button', { name: he.mcp.reload_access, exact: true }).click()
  await openGrantCategory(account, he.mcp.categories.selected)
  await account.getByRole('checkbox', { name: he.mcp.grants.account_read, exact: true }).uncheck()
  await dialog.getByRole('button', { name: he.mcp.review_reduction, exact: true }).click()
  await dialog.getByRole('button', { name: he.mcp.save_reduction, exact: true }).click()
  await expect(page.getByText(he.mcp.reduction_saved, { exact: true })).toBeVisible()
  const updates = api.requests.filter(request => request.method === 'PUT')
  expect(updates).toHaveLength(2)
  expect(updates[0].data).toEqual({ consent_version: 3, authority: { ...authorityFixture(), account_grants: [] } })
  expect(updates[1].data.consent_version).toBe(4)
  await expect(page.getByText(he.mcp.status_reauthorize, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: he.mcp.disconnect, exact: true }).click()
  expect(api.requests.filter(request => request.method === 'DELETE')).toHaveLength(0)
  await expect(dialog.getByText(he.mcp.disconnect_effect, { exact: true })).toBeVisible()
  api.failRevoke()
  await dialog.getByRole('button', { name: he.mcp.confirm_disconnect, exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText(he.mcp.errors.server_error)
  await expect(page.getByText(he.mcp.disconnected, { exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: he.mcp.confirm_disconnect, exact: true }).click()
  await expect(page.getByText(he.mcp.disconnected, { exact: true })).toBeVisible()
  await expect(page.getByText(he.mcp.status_revoked, { exact: true })).toBeVisible()
  expect(api.unexpected).toEqual([])
})

test('loading and server errors remain distinct from an empty connection list', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!, { authenticated: true, empty: true })
  api.delayList()
  api.failList()
  await page.goto('/settings/mcp')
  await expect(page.getByText(he.mcp.loading, { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText(he.mcp.errors.server_error)
  await expect(page.getByRole('heading', { name: he.mcp.empty_title })).toHaveCount(0)
  api.recoverList()
  await page.getByRole('button', { name: he.mcp.retry, exact: true }).click()
  await expect(page.getByRole('heading', { name: he.mcp.empty_title })).toBeVisible()
})

test('the empty state promises only what the server can do and gives current ChatGPT steps', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await fixture(page, baseURL!, { authenticated: true, empty: true, draftAuthoring: false })
  await page.goto('/settings/mcp')
  await expect(page.getByRole('heading', { name: he.mcp.empty_title })).toBeVisible()
  await expect(page.getByText(he.mcp.connections_intro_read, { exact: true })).toBeVisible()
  await expect(page.getByText(he.mcp.connect.prompt_3_read, { exact: true })).toBeVisible()
  await expect(page.getByText(he.mcp.connect.prompt_3, { exact: true })).toHaveCount(0)

  await page.getByRole('radio', { name: /ChatGPT/ }).check({ force: true })
  for (const label of ['Advanced settings', 'Add custom MCP server', 'Create as a plugin']) {
    await expect(page.getByText(label, { exact: true })).toBeVisible()
  }
  await expect(page.getByText('Security and login')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expect(api.unexpected).toEqual([])
})

test('reload loses a handoff and malformed links never bind or retain the fragment', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!, { authenticated: true })
  await page.goto(`${consentPath}#handoff=${HANDOFF}`)
  await expect(page.getByRole('button', { name: he.mcp.review_request, exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('alert')).toContainText(he.mcp.errors.invalid_link)
  await page.goto(`/settings/mcp/consent?request_id=invalid#handoff=${HANDOFF}`)
  await expect(page.getByRole('alert')).toContainText(he.mcp.errors.invalid_link)
  await assertNoPersistedSecrets(page)
  expect(api.requests.some(request => request.path.includes('/bind'))).toBe(false)
})

test('denial has no authority and returns only to the bound client', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!, { authenticated: true })
  await page.goto(`${consentPath}#handoff=${HANDOFF}`)
  await bindConsent(page)
  await page.getByRole('button', { name: he.mcp.deny, exact: true }).click()
  await expect(page).toHaveURL(/https:\/\/client\.example\/callback\?registered=1&error=access_denied/)
  expect(api.requests.find(request => request.path.endsWith('/decision'))?.data).toEqual({
    decision: 'deny', decision_token: DECISION_TOKEN,
  })
  expect(api.unexpected).toEqual([])
})

test('a used or conflicted handoff fails closed without an automatic retry', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!, { authenticated: true })
  api.failBind()
  await page.goto(`${consentPath}#handoff=${HANDOFF}`)
  await page.getByRole('button', { name: he.mcp.review_request, exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(he.mcp.errors.consent_conflict)
  await expect(page.getByRole('button', { name: he.mcp.approve_connection, exact: true })).toHaveCount(0)
  expect(api.requests.filter(request => request.path.endsWith('/bind'))).toHaveLength(1)
  expect(api.requests.filter(request => request.path.endsWith('/decision'))).toHaveLength(0)
  await assertNoPersistedSecrets(page)
})

test('a hash-only handoff inside a private tab receives a fresh scrubbed document', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!, { authenticated: true })
  await page.goto(consentPath)
  await expect(page.getByRole('alert')).toContainText(he.mcp.errors.invalid_link)
  const count = api.navigations.length
  await page.goto(`${consentPath}#handoff=${HANDOFF}`)
  await expect(page.getByRole('button', { name: he.mcp.review_request, exact: true })).toBeVisible()
  expect(api.navigations.length).toBeGreaterThan(count)
  await expect(page).toHaveURL(new RegExp(`/settings/mcp/consent\\?request_id=${REQUEST_ID}$`))
  await assertNoPersistedSecrets(page)
  expect(api.requests.filter(request => request.path.endsWith('/bind'))).toHaveLength(0)
})
