import { randomUUID } from 'node:crypto'
import { expect, test, type Page, type Request } from '@playwright/test'

type AuditEvent = {
  event: string
  url?: string
  path?: string
  target_id?: string | null
  referrer?: string | null
  search_query?: string | null
  actor_id?: number
  session_id?: string
  properties?: { audit_contract?: string, route?: string, phase?: string }
  meta?: { reported_by?: string, properties?: AuditEvent['properties'] }
}

function localUrl(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must name the assigned isolated stack; defaults are not allowed`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${name} must use an explicitly assigned loopback HTTP URL`)
  }
  return value.replace(/\/+$/, '')
}

function entryCounts(events: AuditEvent[], stored = false) {
  const counts: Record<string, number> = {}
  for (const event of events) {
    const properties = stored ? event.meta?.properties : event.properties
    if (properties?.audit_contract !== 'authoring-v1' || properties.phase !== 'enter') continue
    const route = properties.route!
    counts[route] = (counts[route] || 0) + 1
  }
  return counts
}

async function auditPayload(request: Request): Promise<AuditEvent | null> {
  const payload = request.postDataJSON()
  if (payload !== null) return payload
  // Chromium can report an unload beacon aborted before interception without
  // its body. Never silently ignore an uninspectable request that was delivered.
  expect(await request.response(), 'A bodyless audit request must have no response').toBeNull()
  expect(request.failure()?.errorText, 'A bodyless audit request must be aborted').toBe('net::ERR_ABORTED')
  return null
}

async function authReady(page: Page) {
  const form = page.locator('form').filter({ has: page.locator('input[name="email"]') })
  await expect(form).toHaveAttribute('aria-busy', 'false')
  await expect(form.locator('input[name="email"]')).toBeEditable()
  await expect(form.locator('input[name="password"]')).toBeEditable()
}

test('retains a real ordinary-author journey once per visit without private or respondent content', async ({ page, request }) => {
  test.setTimeout(240_000)
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER, 'The coordinator must assign and start an isolated stack').toBe('1')
  const ui = localUrl(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
  const api = localUrl(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
  const allowedOrigins = new Set([new URL(ui).origin, new URL(api).origin])
  await page.context().route('**/*', route => allowedOrigins.has(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))

  const auditRequests: Request[] = []
  const nativeAuthPosts: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', request => {
    if (request.method() === 'POST' && request.url() === `${api}/audit/events`) auditRequests.push(request)
    if (request.method() === 'POST' && request.isNavigationRequest() && [`${ui}/login`, `${ui}/register`].includes(request.url())) {
      nativeAuthPosts.push(request.url())
    }
  })
  const sent = async (): Promise<AuditEvent[]> => {
    const payloads = await Promise.all(auditRequests.map(auditPayload))
    return payloads.filter((payload): payload is AuditEvent => payload !== null)
  }
  await page.addLocatorHandler(page.getByRole('button', { name: /אישור הכול|accept all/i }).first(), locator => locator.click())
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())

  const email = `audit003-${randomUUID()}@example.test`
  const password = 'Audit-Synthetic-003!'
  const privateTitle = `PRIVATE-AUDIT-TITLE-${randomUUID()}`
  const privateAnswer = `PRIVATE-AUDIT-ANSWER-${randomUUID()}`
  const privateSearch = `PRIVATE-AUDIT-SEARCH-${randomUUID()}`
  await page.goto(`${ui}/register`)
  await authReady(page)
  await page.locator('input[name="email"]').fill(email)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('Synthetic audit author')
  await page.locator('input[name="password"]').fill(password)
  const registered = page.waitForResponse(response => response.url() === `${api}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const registration = await registered
  expect(registration.ok(), await registration.text()).toBeTruthy()
  const { user } = await registration.json()
  expect(user.id).toEqual(expect.any(Number))
  expect(Boolean(user.admin || user.moderator || user.template_editor)).toBe(false)
  await expect(page.locator('input[name="password"]')).toBeHidden()
  expect(nativeAuthPosts).toEqual([])
  expect(pageErrors).toEqual([])

  await page.goto(`${ui}/forms/create`)
  await expect.poll(async () => entryCounts(await sent())['forms-create']).toBe(1)
  const created = page.waitForResponse(response => response.url() === `${api}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('create-method-contact').click()
  await expect(page.locator('#form-editor')).toBeVisible()
  await page.locator('#form-editor-title').fill(privateTitle)
  // The editor follows the emulated browser OS, not Playwright's host OS.
  const modifier = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta' : 'Control')
  await page.keyboard.press(`${modifier}+s`)
  const creation = await created
  expect(creation.ok(), await creation.text()).toBeTruthy()
  const { form } = await creation.json()
  // A real unverified signup saves a draft through the existing publication gate.
  expect(form.visibility).toBe('draft')
  expect(form.published_at).toBeFalsy()
  await expect(page).toHaveURL(`${ui}/forms/${form.slug}/edit`)
  await expect.poll(async () => entryCounts(await sent())['forms-slug-edit']).toBe(1)

  // Admin access is fixture setup and audit inspection only, never the author.
  // The isolated stack must have array/log mail and no live captcha or vendors.
  const adminLogin = await request.post(`${api}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(adminLogin.ok(), await adminLogin.text()).toBeTruthy()
  const adminHeaders = { Accept: 'application/json', Authorization: `Bearer ${(await adminLogin.json()).token}` }
  const verification = await request.patch(`${api}/admin/users/${user.id}/email-verification`, { headers: adminHeaders })
  expect(verification.ok(), await verification.text()).toBeTruthy()
  expect((await verification.json()).email_verified_at).toBeTruthy()

  // Preserve the audit visitor while exercising normal UI login with fresh user
  // state. No token is injected and webdriver auto-login is not used.
  await page.context().clearCookies({ name: /^(opnform_token|token)$/ })
  await page.goto(`${ui}/login`)
  await authReady(page)
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  const loggedIn = page.waitForResponse(response => response.url() === `${api}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const login = await loggedIn
  expect(login.ok(), await login.text()).toBeTruthy()
  expect((await login.json()).token).toEqual(expect.any(String))
  await expect(page.locator('input[name="password"]')).toBeHidden()
  await page.goto(`${ui}/forms/${form.slug}/edit?q=${privateSearch}`)
  await expect(page.locator('#form-editor')).toBeVisible()
  await expect.poll(async () => entryCounts(await sent())['forms-slug-edit']).toBe(2)
  await page.locator('#form-editor-title').fill(privateTitle)
  await page.locator('.form-editor-preview input[type="text"]:visible').first().fill(privateAnswer)

  const published = page.waitForResponse(async response => {
    if (!response.url().startsWith(`${api}/open/forms/`) || response.request().method() !== 'PUT' || !response.ok()) return false
    return (await response.json()).form?.visibility === 'public'
  })
  await page.getByTestId('save-form-button').click()
  const publication = await published
  const publishedForm = (await publication.json()).form
  expect(publishedForm.id).toBe(form.id)
  expect(publishedForm.title).toBe(privateTitle)
  expect(publishedForm.published_at).toBeTruthy()
  await expect(page).toHaveURL(`${ui}/forms/${form.slug}/show/share`)
  await expect.poll(async () => entryCounts(await sent())['forms-slug-show-share']).toBe(1)

  const visitor = (await page.context().cookies()).find(cookie => cookie.name === 'formy_visitor')?.value
  expect(visitor).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  const expectedEntries = { 'forms-create': 1, 'forms-slug-edit': 2, 'forms-slug-show-share': 1 }
  expect(entryCounts(await sent())).toEqual(expectedEntries)

  const rows = async (): Promise<AuditEvent[]> => {
    const response = await request.get(`${api}/admin/audit-logs/sessions/${visitor}?limit=250`, { headers: adminHeaders })
    expect(response.ok(), await response.text()).toBeTruthy()
    return (await response.json()).data
  }
  await expect.poll(async () => entryCounts(await rows(), true)).toEqual(expectedEntries)

  await page.goto(`${ui}/forms/${form.slug}?q=${privateSearch}`)
  await expect(page.locator('input[type="text"]:visible').first()).toBeVisible()
  await page.locator('input[type="text"]:visible').first().fill(privateAnswer)
  await page.goto(`${ui}/pricing`, { referer: `${ui}/forms/${form.slug}?q=${privateSearch}` })
  await expect.poll(async () => (await sent()).some(event => event.event === 'pricing.viewed')).toBe(true)
  await page.evaluate(src => {
    const frame = document.createElement('iframe')
    frame.id = 'audit-authoring-frame'
    frame.src = src
    document.body.appendChild(frame)
  }, `${ui}/forms/${form.slug}/edit`)
  await expect(page.frameLocator('#audit-authoring-frame').locator('#form-editor')).toBeVisible()
  await page.locator('#audit-authoring-frame').evaluate(frame => frame.remove())
  expect(entryCounts(await sent())).toEqual(expectedEntries)

  const retained = await rows()
  expect(entryCounts(retained, true)).toEqual(expectedEntries)
  const authoringRows = retained.filter(event => event.meta?.properties?.audit_contract === 'authoring-v1')
  for (const row of authoringRows) {
    expect(row.actor_id).toBe(user.id)
    expect(row.session_id).toBe(visitor)
    expect(row.target_id).toBeNull()
    expect(row.referrer).toBeNull()
    expect(row.search_query).toBeNull()
    expect(row.meta?.reported_by).toBe('client')
  }
  for (const request of auditRequests) {
    if ((await auditPayload(request))?.properties?.audit_contract !== 'authoring-v1') continue
    const headers = await request.allHeaders()
    expect(headers.authorization).toMatch(/^Bearer /)
    expect(headers.referer).toBeUndefined()
  }
  for (const secret of [privateTitle, privateAnswer, privateSearch, form.slug]) {
    expect(JSON.stringify(await sent())).not.toContain(secret)
    expect(JSON.stringify(retained.filter(event => event.meta?.reported_by === 'client'))).not.toContain(secret)
  }
  expect(nativeAuthPosts).toEqual([])
  expect(pageErrors).toEqual([])
})
