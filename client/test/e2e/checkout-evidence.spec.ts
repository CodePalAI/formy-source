import { randomUUID } from 'node:crypto'
import { expect, test as base, type Page, type Request } from '@playwright/test'

type OwnedAccount = {
  email: string
  password: string
  registrationAttempted: boolean
  userId?: number
}
const test = base.extend<{ ownedAccount: OwnedAccount }>({
  ownedAccount: async ({}, use) => {
    await use({
      email: `checkout004-${randomUUID()}@billing.test`,
      password: 'Checkout-Synthetic-004!',
      registrationAttempted: false,
    })
  },
})

type Observation = {
  event?: string
  action?: string
  actor_id?: number | null
  url?: string
  properties?: Record<string, string>
  meta?: { reported_by?: string, properties?: Record<string, string> }
}
declare global {
  interface Window {
    checkout004: { opens: object[], emit: (event: object) => void }
  }
}

function assignedOrigin(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must explicitly name the assigned isolated runtime`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || !url.port || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error(`${name} must be a loopback HTTP origin with an explicit assigned port`)
  }
  return url.origin
}

async function authReady(page: Page) {
  const form = page.locator('form').filter({ has: page.locator('input[name="email"]') })
  await expect(form).toHaveAttribute('aria-busy', 'false')
  await expect(form.locator('input[name="password"]')).toBeEditable()
}

async function auditPayload(request: Request): Promise<Observation | null> {
  const payload = request.postDataJSON()
  if (payload !== null) return payload
  expect(await request.response(), 'A bodyless audit request must not have been delivered').toBeNull()
  expect(request.failure()?.errorText).toBe('net::ERR_ABORTED')
  return null
}

// A separate hook lets Playwright retain the journey's original failure while
// reporting teardown failures as additional errors, without a catch/finally mask.
test.afterEach(async ({ page, request, ownedAccount }) => {
  if (!ownedAccount.registrationAttempted) return
  test.setTimeout(60_000)
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER).toBe('1')
  assignedOrigin(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
  const api = assignedOrigin(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
  expect(ownedAccount.email).toMatch(/^checkout004-[a-f0-9-]{36}@billing\.test$/)
  if (!page.isClosed()) await page.close()
  const options = { maxRedirects: 0, timeout: 10_000 }
  const admin = await request.post(`${api}/login`, {
    ...options,
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(admin.ok(), 'Fixture inspection login failed').toBe(true)
  const adminToken = (await admin.json()).token
  expect(adminToken).toEqual(expect.any(String))
  const adminOptions = { ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${adminToken}` } }
  const matches = async (): Promise<Array<{ id: number, email: string }>> => {
    const response = await request.get(`${api}/admin/users`, {
      ...adminOptions, params: { q: ownedAccount.email, per_page: 100 },
    })
    expect(response.ok(), 'Owned account lookup failed').toBe(true)
    const { data, meta } = await response.json()
    expect(Array.isArray(data)).toBe(true)
    expect(meta.last_page, 'Fixture lookup must not be truncated').toBe(1)
    return data.filter((user: { email: string }) => user.email === ownedAccount.email)
  }
  const accounts = await matches()
  // The registration response can be lost even after the account was created.
  // An exact email lookup also recovers that fixture; no prefix-wide deletion.
  if (accounts.length === 0 && ownedAccount.userId === undefined) return
  expect(accounts).toHaveLength(1)
  const account = accounts[0]
  expect(Number.isSafeInteger(account.id) && account.id > 0).toBe(true)
  if (ownedAccount.userId !== undefined) expect(account.id).toBe(ownedAccount.userId)
  const login = await request.post(`${api}/login`, {
    ...options,
    data: { email: ownedAccount.email, password: ownedAccount.password, remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(login.ok(), 'Owned account cleanup login failed').toBe(true)
  const token = (await login.json()).token
  expect(token).toEqual(expect.any(String))
  const userOptions = { ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } }
  const current = await request.get(`${api}/user`, userOptions)
  expect(current.ok()).toBe(true)
  expect(await current.json()).toMatchObject({
    id: account.id, email: ownedAccount.email,
    admin: false, moderator: false, template_editor: false,
    is_subscribed: false, has_customer_id: false, has_forms: false,
  })
  const response = await request.get(`${api}/open/workspaces`, userOptions)
  expect(response.ok()).toBe(true)
  const workspaces: Array<{ id: number, users_count: number, users: Array<{ id: number }> }> = await response.json()
  expect(Array.isArray(workspaces)).toBe(true)
  for (const workspace of workspaces) {
    expect(Number.isSafeInteger(workspace.id) && workspace.id > 0).toBe(true)
    expect(workspace.users_count).toBe(1)
    expect(workspace.users.map(user => user.id)).toEqual([account.id])
  }
  // The existing self-delete endpoint removes this user's sole-member
  // workspaces. Never send the seeded admin's bearer to a deletion endpoint.
  const removed = await request.delete(`${api}/user`, userOptions)
  expect(removed.ok(), 'Owned account deletion failed').toBe(true)
  await expect.poll(matches).toEqual([])
  for (const workspace of workspaces) {
    const remaining = await request.get(`${api}/admin/workspaces/${workspace.id}`, adminOptions)
    expect(remaining.status(), 'Owned workspace survived account deletion').toBe(404)
  }
})

test('stores real browser observations with a mocked SDK, never a provider purchase or settled-cash claim', async ({ page, request, ownedAccount }) => {
  test.setTimeout(180_000)
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER, 'Only run after coordinator integration/runtime assignment').toBe('1')
  const ui = assignedOrigin(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
  const api = assignedOrigin(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
  const allowedOrigins = new Set([ui, api])
  const transactionId = `txn_${randomUUID().replaceAll('-', '').slice(0, 26)}`
  const auditRequests: Request[] = []
  const blockedExternal: string[] = []
  const forbiddenBilling: string[] = []
  let bootstrapRequests = 0
  page.on('request', req => {
    if (req.method() === 'POST' && req.url() === `${api}/audit/events`) auditRequests.push(req)
  })

  // Intercept BEFORE any signup/auth navigation can recover a saved plan.
  // Even a surprising billing path must not reach a live provider via the API.
  await page.context().route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (!allowedOrigins.has(url.origin)) {
      blockedExternal.push(url.origin)
      return route.abort('blockedbyclient')
    }
    if (url.origin === api && (url.pathname === '/subscription' || url.pathname.startsWith('/subscription/'))) {
      if (req.method() === 'POST' && /^\/subscription\/checkout\/(?:lite|basic|pro)\/(?:monthly|yearly)\/bootstrap$/.test(url.pathname)) {
        bootstrapRequests++
        expect(req.headers()['x-formy-marketing-consent']).toBe('denied')
        return route.fulfill({ json: {
          client_side_token: 'synthetic-checkout004', environment: 'production',
          price_id: `pri_${'a'.repeat(26)}`, customer_id: `ctm_${'b'.repeat(26)}`,
          custom_data: { app: 'formy', plan_family: 'basic', plan: 'yearly', marketing_consent: 'denied' },
        } })
      }
      // Overview is a local read; portal/invoice GETs and all writes are not.
      if (req.method() !== 'GET' || !['/subscription', '/subscription/overview', '/subscription/users-count'].includes(url.pathname)) {
        forbiddenBilling.push(url.pathname)
        return route.abort('blockedbyclient')
      }
    }
    return route.continue()
  })
  await page.addInitScript(() => {
    window.checkout004 = { opens: [], emit: () => { throw new Error('Mock SDK not initialized') } }
    Object.assign(window, { Paddle: {
      Initialize: (options: { eventCallback: (event: object) => void }) => { window.checkout004.emit = options.eventCallback },
      Checkout: { open: (options: object) => { window.checkout004.opens.push(options) } },
    } })
  })
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())
  const sent = async () => (await Promise.all(auditRequests.map(auditPayload)))
    .filter((row): row is Observation => row?.properties?.checkout_contract === 'checkout-evidence-v1')

  await page.goto(`${ui}/pricing`)
  await page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }).click()
  await expect.poll(async () => (await sent()).some(row => row.event === 'pricing.viewed')).toBe(true)
  expect((await sent()).some(row => row.event === 'checkout.open_requested')).toBe(false)
  await page.locator('#tier-basic a').click()
  await expect(page).toHaveURL(/\/register/)
  await expect.poll(async () => (await sent()).some(row => row.event === 'checkout.plan_selected')).toBe(true)

  const { email, password } = ownedAccount
  await authReady(page)
  await page.locator('input[name="email"]').fill(email)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('Synthetic checkout observer')
  await page.locator('input[name="password"]').fill(password)
  const registered = page.waitForResponse(response => response.url() === `${api}/register` && response.request().method() === 'POST')
  ownedAccount.registrationAttempted = true
  await page.locator('button[type="submit"]').click()
  const registration = await registered
  expect(registration.ok(), await registration.text()).toBe(true)
  const { user } = await registration.json()
  expect(user.email).toBe(email)
  expect(Number.isSafeInteger(user.id) && user.id > 0).toBe(true)
  ownedAccount.userId = user.id
  expect(Boolean(user.admin || user.moderator || user.template_editor)).toBe(false)
  await expect(page.locator('input[name="password"]')).toBeHidden()

  // Admin is used only to verify this synthetic fixture and inspect stored audit.
  const admin = await request.post(`${api}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(admin.ok()).toBe(true)
  const headers = { Accept: 'application/json', Authorization: `Bearer ${(await admin.json()).token}` }
  expect((await request.patch(`${api}/admin/users/${user.id}/email-verification`, { headers })).ok()).toBe(true)
  await page.context().clearCookies({ name: /^(opnform_token|token)$/ })
  await page.goto(`${ui}/login`)
  await authReady(page)
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  const loggedIn = page.waitForResponse(response => response.url() === `${api}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  expect((await loggedIn).ok()).toBe(true)
  await expect(page.locator('input[name="password"]')).toBeHidden()

  const before = (await sent()).length
  await page.goto(`${ui}/redirect/checkout?plan=basic&yearly=true`)
  await expect.poll(() => page.evaluate(() => window.checkout004.opens.length)).toBe(1)
  await expect.poll(async () => (await sent()).slice(before).filter(row => row.event === 'checkout.open_requested').length).toBe(1)
  const firstAttempt = (await sent()).slice(before).find(row => row.event === 'checkout.open_requested')!.properties!.attempt_id
  expect((await sent()).some(row => row.properties?.attempt_id === firstAttempt && row.event === 'checkout.opened')).toBe(false)
  await expect(page.locator('.paddle-checkout-container')).toHaveAttribute('aria-busy', 'true')
  await page.evaluate(id => {
    const sdk = window.checkout004
    sdk.emit({ name: 'checkout.loaded', data: { transaction_id: id } })
    sdk.emit({ name: 'checkout.loaded', data: { transaction_id: id } })
    sdk.emit({ name: 'checkout.payment.failed', data: { transaction_id: id, customer: { email: 'PRIVATE' } } })
    sdk.emit({ name: 'checkout.closed', data: { transaction_id: id } })
  }, transactionId)
  await expect(page.getByRole('button', { name: 'לנסות שוב', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'לנסות שוב', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.checkout004.opens.length)).toBe(2)
  await page.evaluate(id => {
    const sdk = window.checkout004
    sdk.emit({ name: 'checkout.loaded', data: { transaction_id: id } })
    sdk.emit({ name: 'checkout.completed', data: { transaction_id: id } })
    sdk.emit({ name: 'checkout.completed', data: { transaction_id: id } })
  }, transactionId)
  await expect(page).toHaveURL(`${ui}/subscriptions/success`)
  await expect.poll(async () => (await sent()).some(row => row.event === 'checkout.return_viewed')).toBe(true)
  const requestsBeforeReturn = (await sent()).filter(row => row.event === 'checkout.open_requested').length
  await page.goto(`${ui}/subscriptions/error`)
  await expect.poll(async () => (await sent()).some(row => row.properties?.return_status === 'error')).toBe(true)
  expect((await sent()).filter(row => row.event === 'checkout.open_requested')).toHaveLength(requestsBeforeReturn)

  const visitor = (await page.context().cookies()).find(cookie => cookie.name === 'formy_visitor')?.value
  expect(visitor).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  const retained = async (): Promise<Observation[]> => {
    const response = await request.get(`${api}/admin/audit-logs/sessions/${visitor}?limit=250`, { headers })
    expect(response.ok()).toBe(true)
    return (await response.json()).data
  }
  const counts = (rows: Observation[]) => {
    const result: Record<string, number> = {}
    for (const row of rows) {
      if (row.meta?.properties?.attempt_id === firstAttempt) {
        result[row.action!] = (result[row.action!] || 0) + 1
        expect(row.actor_id).toBe(user.id)
        expect(row.meta?.reported_by).toBe('client')
      }
    }
    return result
  }
  await expect.poll(async () => counts(await retained())).toEqual({
    'checkout.open_requested': 1, 'checkout.opened': 1, 'checkout.failed': 1, 'checkout.closed': 1,
  })
  await expect.poll(async () => (await retained()).some(row => row.action === 'checkout.completion_reported')).toBe(true)
  const records = await retained()
  expect(records.some(row => ['transaction.completed', 'payment.completed', 'payment.settled'].includes(row.action || ''))).toBe(false)
  expect(JSON.stringify(await sent())).not.toContain('PRIVATE')
  expect(JSON.stringify(records.filter(row => row.meta?.reported_by === 'client'))).not.toContain('PRIVATE')
  expect(bootstrapRequests).toBeGreaterThanOrEqual(2)
  expect(forbiddenBilling).toEqual([])
  expect(blockedExternal.filter(origin => /posthog|amplitude|facebook|googletagmanager/i.test(origin))).toEqual([])
  // No vendor receipt is asserted. The fake transaction has no persisted
  // Cashier entity; it must remain unmatched in the separate local report.
})
