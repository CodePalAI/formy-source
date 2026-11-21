import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { COOKIE_CONSENT_NAME, COOKIE_CONSENT_VERSION } from '../../lib/privacy/cookie-consent.js'
import { APPROVAL_DECISION, APPROVAL_HANDOFF, APPROVAL_ID, approvalFixture, operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import { jwt } from '../utils/mcp-fixtures'

// Actual built client and sign-in/MFA components; deterministic browser API
// fixtures are not live Laravel/PostgreSQL or production adapter qualification.
test.setTimeout(90_000)
test.skip(process.env.PLAYWRIGHT_MCP_APPROVAL_FIXTURES !== '1', 'Requires isolated MCP and approval runtime flags')
test.use({
  trace: 'off', video: 'off', reducedMotion: 'reduce',
  browserName: process.env.PLAYWRIGHT_BROWSER === 'firefox' ? 'firefox' : 'chromium',
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
})

const he = JSON.parse(readFileSync(new URL('../../i18n/lang/he.json', import.meta.url), 'utf8'))
const path = `/settings/mcp/approvals/${APPROVAL_ID}`
const password = 'SENTINEL_APPROVAL_PASSWORD'
const user = {
  id: 7, name: 'משתמש בדיקה', email: 'e2e@example.test',
  email_verified_at: '2026-01-01T00:00:00Z', has_forms: true,
  is_admin: false, is_subscribed: false, has_enterprise_subscription: false,
}

async function fixture(page: Page, baseURL: string, { authenticated = true, mfa = false, analytics = false } = {}) {
  const origin = new URL(baseURL).origin
  expect(['localhost', '127.0.0.1']).toContain(new URL(origin).hostname)
  const requests = []
  const unexpected: string[] = []
  const consoleMessages: string[] = []
  let mode = 'succeeded'
  let malformed = false
  let bindError: string | null = null
  page.on('console', message => consoleMessages.push(message.text()))
  page.on('pageerror', error => consoleMessages.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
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
    const data = request.postData() ? request.postDataJSON() : null
    requests.push({ path: url.pathname, method: request.method(), data, authorization: request.headers().authorization })
    const json = (body, status = 200) => route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify(body),
      headers: { 'Cache-Control': 'no-store' },
    })
    const failure = (error: string, status: number) => json({
      error, error_description: 'SENTINEL_PRIVATE_DESCRIPTION', retryable: false,
    }, status)
    if (url.pathname === '/api/content/feature-flags') return json({
      setup_required: false, billing: { enabled: true }, oidc: { available: false }, registration: { enabled: true },
    })
    if (url.pathname === '/api/user') return json(user)
    if (url.pathname === '/api/open/workspaces') return json([{ id: 42, name: 'סביבת עבודה לבדיקה', role: 'admin', is_pro: false }])
    if (url.pathname === '/api/login') return mfa
      ? json({ requires_2fa: true, pending_auth_token: 'fixture-pending-auth' }, 422)
      : json({ token: jwt(), expires_in: 3600, user })
    if (url.pathname === '/api/auth/two-factor/verify') return json({ token: jwt(), expires_in: 3600, user })
    if (url.pathname === '/api/user/presence') return route.fulfill({ status: 204 })
    if (url.pathname === `/mcp/approvals/${APPROVAL_ID}/bind`) {
      if (bindError) return failure(bindError, 404)
      const value = approvalFixture()
      value.verification.two_factor_required = mfa
      if (malformed) value.preview.version = 99
      return json(value)
    }
    if (url.pathname === `/mcp/approvals/${APPROVAL_ID}/decision`) {
      if (data.decision === 'deny') return json(operationReceiptFixture('denied'))
      if (mode === 'network') return route.abort('failed')
      if (mode === 'reauthentication_required' || mode === 'revoked') return failure(mode, 403)
      if (mode === 'stale_proposal' || mode === 'approval_consumed') return failure(mode, 409)
      if (mode === 'approval_expired') return failure(mode, 410)
      return json(operationReceiptFixture(mode))
    }
    unexpected.push(`${request.method()} ${url.pathname}`)
    return failure('unexpected_fixture_request', 500)
  })
  if (authenticated) await page.context().addCookies([{ name: 'opnform_token', value: jwt(), url: origin }])
  if (analytics) await page.context().addCookies([{
    name: COOKIE_CONSENT_NAME, url: origin,
    value: encodeURIComponent(JSON.stringify({
      version: COOKIE_CONSENT_VERSION, analytics: true, marketing: true, updated_at: new Date().toISOString(),
    })),
  }])
  return {
    requests, unexpected, consoleMessages,
    mode: (value: string) => { mode = value },
    malformed: () => { malformed = true },
    bindError: (value: string) => { bindError = value },
  }
}

async function noSecrets(page: Page) {
  const state = await page.evaluate(() => ({
    url: location.href, history: history.state, local: { ...localStorage }, session: { ...sessionStorage },
    cookies: document.cookie, markup: document.documentElement.outerHTML,
    nuxt: window.__NUXT__, inputs: Array.from(document.querySelectorAll('input')).map(input => input.value),
  }))
  const serialized = JSON.stringify(state)
  for (const secret of [APPROVAL_HANDOFF, APPROVAL_DECISION, password, 'SENTINEL_PRIVATE_DESCRIPTION']) {
    expect(serialized).not.toContain(secret)
  }
}

async function open(page: Page) {
  const response = await page.goto(`${path}#handoff=${APPROVAL_HANDOFF}`)
  expect(response?.headers()['cache-control']).toContain('no-store')
  expect(response?.headers()['x-frame-options']).toBe('DENY')
  expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(response?.headers()['referrer-policy']).toBe('no-referrer')
  return response
}

async function review(page: Page) {
  await page.getByRole('button', { name: he.mcp.approval.review, exact: true }).click()
  await expect(page.getByRole('heading', { name: he.mcp.approval.preview_title, exact: true })).toBeVisible()
}

async function approve(page: Page, code: string | null = null) {
  const checkbox = page.getByRole('checkbox', { name: he.mcp.approval.confirm_exact_operation, exact: true })
  await checkbox.focus()
  await page.keyboard.press('Space')
  await page.getByLabel(he.mcp.approval.password, { exact: true }).fill(password)
  if (code) await page.getByLabel(he.mcp.approval.two_factor, { exact: true }).fill(code)
  await page.getByRole('button', { name: he.mcp.approval.approve, exact: true }).click()
}

test('private mobile RTL approval survives real SPA login/MFA and requires separate current verification', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await fixture(page, baseURL!, { authenticated: false, mfa: true, analytics: true })
  await open(page)
  await expect(page).toHaveURL(/\/login$/)
  await noSecrets(page)
  expect(api.requests.some(request => request.path.endsWith('/bind'))).toBe(false)
  await page.locator('input[name=email]').fill('e2e@example.test')
  await page.locator('input[name=password]').fill('Abcd@1234')
  await page.getByRole('button', { name: he.auth.login.submit, exact: true }).click()
  await page.getByRole('dialog').locator('input[inputmode=numeric]').first().pressSequentially('123456')
  await expect(page).toHaveURL(new RegExp(`${path}$`))
  await review(page)
  await expect(page.getByText(he.mcp.approval.first_party, { exact: true })).toBeVisible()
  await expect(page.getByText(he.mcp.first_party, { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-journey-private]').first()).toHaveAttribute('dir', 'rtl')
  await expect(page.getByText('Example assistant <img src=x onerror=alert(1)>', { exact: true })).toBeVisible()
  await expect(page.locator('[data-journey-private] img')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: he.mcp.approval.confirm_exact_operation, exact: true })).not.toBeChecked()
  await expect(page.getByRole('button', { name: he.mcp.approval.approve, exact: true })).toBeDisabled()
  await expect(page.getByLabel(he.mcp.approval.password, { exact: true })).toHaveValue('')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await noSecrets(page)
  await page.screenshot({ path: test.info().outputPath('mcp-approval-mobile.png'), fullPage: true })

  api.mode('reauthentication_required')
  await approve(page, '123456')
  await expect(page.getByRole('alert')).toContainText(he.mcp.approval.errors.reauthentication_required)
  await expect(page.getByLabel(he.mcp.approval.password, { exact: true })).toHaveValue('')
  await expect(page.getByLabel(he.mcp.approval.two_factor, { exact: true })).toHaveValue('')
  await noSecrets(page)
  api.mode('succeeded')
  await approve(page, 'aB12CD34')
  await expect(page.getByRole('region', { name: he.mcp.approval.receipt_title }).getByRole('status')).toHaveText(he.mcp.approval.states.succeeded)
  await expect(page.getByText(he.mcp.approval.receipt_no_polling, { exact: true })).toBeVisible()
  const binding = api.requests.find(request => request.path.endsWith('/bind'))
  const decisions = api.requests.filter(request => request.path.endsWith('/decision'))
  expect(binding.data).toEqual({ handoff: APPROVAL_HANDOFF })
  expect(decisions).toHaveLength(2)
  expect(decisions[1].data).toEqual({
    decision: 'approve', decision_token: APPROVAL_DECISION, password, two_factor_code: 'aB12CD34',
  })
  expect(decisions.every(request => request.authorization === binding.authorization)).toBe(true)
  await noSecrets(page)
  expect(api.unexpected).toEqual([])
  expect(api.consoleMessages.join('\n')).not.toMatch(new RegExp(`${APPROVAL_HANDOFF}|${APPROVAL_DECISION}|SENTINEL`))
})

test('five explicit verification failures lock approval while denial needs no credentials', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!, { mfa: true })
  api.mode('reauthentication_required')
  await open(page)
  await review(page)
  await page.screenshot({ path: test.info().outputPath('mcp-approval-desktop.png'), fullPage: true })
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await approve(page, '123456')
    const message = attempt === 5 ? he.mcp.approval.errors.too_many_attempts : he.mcp.approval.errors.reauthentication_required
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(page.getByLabel(he.mcp.approval.password, { exact: true })).toHaveValue('')
    expect(api.requests.filter(request => request.path.endsWith('/decision'))).toHaveLength(attempt)
  }
  await expect(page.getByRole('button', { name: he.mcp.approval.approve, exact: true })).toBeDisabled()
  await page.getByRole('button', { name: he.mcp.approval.deny, exact: true }).click()
  await expect(page.getByRole('region', { name: he.mcp.approval.receipt_title }).getByRole('status')).toHaveText(he.mcp.approval.states.denied)
  expect(api.requests.filter(request => request.path.endsWith('/decision')).at(-1).data).toEqual({
    decision: 'deny', decision_token: APPROVAL_DECISION,
  })
  await noSecrets(page)
  expect(api.unexpected).toEqual([])
})

test('unsupported previews and a reload cannot recover or silently approve a handoff', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!)
  api.malformed()
  await open(page)
  await page.getByRole('button', { name: he.mcp.approval.review, exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(he.mcp.approval.errors.unsupported_preview)
  await expect(page.getByLabel(he.mcp.approval.password, { exact: true })).toHaveCount(0)
  await noSecrets(page)
  await page.reload()
  await expect(page.getByRole('alert')).toContainText(he.mcp.approval.errors.invalid_link)
  expect(api.requests.filter(request => request.path.endsWith('/bind'))).toHaveLength(1)
  expect(api.requests.filter(request => request.path.endsWith('/decision'))).toHaveLength(0)
  expect(api.unexpected).toEqual([])
})

for (const code of ['stale_proposal', 'revoked', 'approval_expired']) {
  test(`${code} discards verification without changing the frozen request or retrying`, async ({ page, baseURL }) => {
    const api = await fixture(page, baseURL!)
    api.mode(code)
    await open(page)
    await review(page)
    await approve(page)
    await expect(page.getByRole('alert')).toContainText(he.mcp.approval.errors[code])
    await expect(page.getByLabel(he.mcp.approval.password, { exact: true })).toHaveCount(0)
    expect(api.requests.filter(request => request.path.endsWith('/decision'))).toHaveLength(1)
    await noSecrets(page)
    expect(api.unexpected).toEqual([])
  })
}

test('a lost decision response is uncertain and never automatically retried', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!)
  api.mode('network')
  await open(page)
  await review(page)
  await approve(page)
  await expect(page.getByRole('alert')).toContainText(he.mcp.approval.errors.decision_uncertain)
  await expect(page.getByRole('button', { name: he.mcp.approval.approve, exact: true })).toHaveCount(0)
  expect(api.requests.filter(request => request.path.endsWith('/decision'))).toHaveLength(1)
  await noSecrets(page)
  expect(api.unexpected).toEqual([])
})

test('a wrong-account bind exposes no preview, client metadata or decision control', async ({ page, baseURL }) => {
  const api = await fixture(page, baseURL!)
  api.bindError('not_found')
  await open(page)
  await page.getByRole('button', { name: he.mcp.approval.review, exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(he.mcp.approval.errors.not_found)
  await expect(page.getByText('Example assistant <img src=x onerror=alert(1)>', { exact: true })).toHaveCount(0)
  expect(api.requests.filter(request => request.path.endsWith('/decision'))).toHaveLength(0)
  await noSecrets(page)
  expect(api.unexpected).toEqual([])
})
