import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

function loopback(value: string | undefined) {
  if (!value) throw new Error('Assign isolated UI and API URLs explicitly')
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error('Journey tests may only use an isolated loopback stack')
  }
  return url.origin
}

test('retains pre-login navigation, active time and safe clicks in the actual user inspector', async ({ page, request }) => {
  test.setTimeout(180000)
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER).toBe('1')
  const ui = loopback(process.env.PLAYWRIGHT_BASE_URL)
  const api = loopback(process.env.PLAYWRIGHT_API_BASE_URL)
  const allowed = new Set([ui, api])
  page.setDefaultTimeout(10000)
  await page.context().route('**/*', route => allowed.has(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))
  const sent: object[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (request.url() === `${api}/journey/events` && request.postData()) sent.push(request.postDataJSON())
  })
  await page.addLocatorHandler(page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), locator => locator.click())
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())

  await page.goto(`${ui}/pricing`)
  await expect.poll(() => sent.length).toBeGreaterThan(0)
  await page.goto(`${ui}/register`)
  const form = page.locator('form').filter({ has: page.locator('input[name="email"]') })
  await expect(form).toHaveAttribute('aria-busy', 'false')
  const email = `journey-${randomUUID()}@example.test`
  const password = 'Journey-Synthetic-Only-123!'
  await form.locator('input[name="email"]').fill(email)
  // The form opens the name and password fields once the email continues.
  await form.locator('button[type="submit"]').click()
  await form.locator('input[name="name"]').fill('Synthetic journey user')
  await form.locator('input[name="password"]').fill(password)
  const registrationPromise = page.waitForResponse(response => response.url() === `${api}/register` && response.request().method() === 'POST')
  await form.locator('button[type="submit"]').click()
  const registration = await registrationPromise
  expect(registration.ok(), await registration.text()).toBe(true)
  const { user, token } = await registration.json()
  expect(user.id).toEqual(expect.any(Number))

  try {
    await expect.poll(() => sent.some(body => 'associate' in body && body.associate === true)).toBe(true)
    const login = await request.post(`${api}/login`, {
      data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    })
    expect(login.ok()).toBe(true)
    const adminToken = (await login.json()).token
    const headers = { Authorization: `Bearer ${adminToken}`, Accept: 'application/json' }
    await page.goto(`${ui}/home`)
    await expect(page).toHaveURL(`${ui}/home`)
    await expect.poll(() => sent.some(body => 'events' in body
      && Array.isArray(body.events) && body.events.some(event => event.path === '/home'))).toBe(true)
    const customerHeaders = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    const workspaces = await request.get(`${api}/open/workspaces`, { headers: customerHeaders })
    expect(workspaces.ok()).toBe(true)
    const created = await request.post(`${api}/open/forms`, {
      headers: customerHeaders,
      data: {
        title: 'Synthetic journey form', visibility: 'public', workspace_id: (await workspaces.json())[0].id,
        properties: [{ id: 'journey_name', name: 'Journey input', type: 'text', hidden: false, required: false }],
        language: 'he', theme: 'default', presentation_style: 'classic', width: 'centered', size: 'md',
        layout_rtl: true, border_radius: 'small', dark_mode: 'light', color: '#3B82F6',
        transparent_background: false, uppercase_labels: false, no_branding: false, re_fillable: false,
        re_fill_button_text: 'Fill Again', submitted_text: 'Thanks!',
        max_submissions_reached_text: 'Maximum submissions reached.', editable_submissions_button_text: 'Edit submission',
        auto_save: true, can_be_indexed: true, use_captcha: false, captcha_provider: 'recaptcha',
        seo_meta: {}, settings: {}, analytics: [], tags: [],
      },
    })
    expect(created.ok(), await created.text()).toBe(true)
    const { form: ownedForm } = await created.json()
    await page.goto(`${ui}/forms/${ownedForm.slug}/edit`)
    await expect(page.locator('#form-editor')).toBeVisible()
    const privateInput = page.locator('.form-editor-preview input').first()
    await privateInput.fill('PRIVATE SYNTHETIC ANSWER')
    await expect(privateInput).toHaveValue('PRIVATE SYNTHETIC ANSWER')
    await expect(privateInput).toBeFocused()
    await expect.poll(() => sent.some(body => 'events' in body
      && Array.isArray(body.events) && body.events.some(event => event.path === '/forms/[form]/edit'))).toBe(true)
    if (process.env.JOURNEY_TEST_PUBLIC === '1') {
      const adminWorkspaces = await request.get(`${api}/open/workspaces`, { headers })
      expect(adminWorkspaces.ok()).toBe(true)
      const seededForms = await request.get(`${api}/open/workspaces/${(await adminWorkspaces.json())[0].id}/forms`, { headers })
      expect(seededForms.ok()).toBe(true)
      const published = (await seededForms.json()).data.find(form => form.visibility === 'public')
      expect(published, 'The isolated E2E seed must include a public form').toBeTruthy()
      await page.goto(`${ui}/forms/${published.slug}`)
      const respondentInput = page.locator('input:not([type="hidden"])').first()
      await expect(respondentInput).toBeVisible()
      await respondentInput.fill('private-respondent@example.test')
      await expect(respondentInput).toHaveValue('private-respondent@example.test')
      await expect(respondentInput).toBeFocused()
      await expect.poll(() => sent.some(body => 'events' in body
        && Array.isArray(body.events) && body.events.some(event => event.path === '/forms/[form]' && event.route === 'forms-slug'))).toBe(true)
    }
    await page.goto(`${ui}/pricing`)
    const read = () => request.get(`${api}/admin/users/${user.id}/journey?days=7`, { headers }).then(async response => {
      expect(response.ok(), await response.text()).toBe(true)
      return response.json()
    })
    await expect.poll(async () => (await read()).meta.summary.active_ms).toBeGreaterThan(0)
    const journey = await read()
    const visits = journey.data.flatMap(session => session.visits)
    expect(visits.some(visit => visit.path === '/pricing' && visit.provenance === 'before_login')).toBe(true)
    expect(visits.some(visit => visit.path === '/home' && visit.provenance === 'authenticated')).toBe(true)
    expect(visits.some(visit => visit.path === '/forms/[form]/edit' && visit.form_label === ownedForm.title)).toBe(true)
    expect(visits.some(visit => visit.click_count > 0)).toBe(true)
    expect(JSON.stringify(sent)).not.toContain(password)
    expect(JSON.stringify(sent)).not.toContain(email)
    expect(JSON.stringify(sent)).not.toContain('PRIVATE SYNTHETIC ANSWER')
    expect(JSON.stringify(sent)).not.toContain('private-respondent@example.test')

    // Use the real admin UI, not token injection into the customer context.
    const admin = await page.context().browser()!.newContext()
    await admin.route('**/*', route => allowed.has(new URL(route.request().url()).origin)
      ? route.continue() : route.abort('blockedbyclient'))
    try {
      const inspector = await admin.newPage()
      inspector.setDefaultTimeout(10000)
      await inspector.addLocatorHandler(inspector.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), locator => locator.click())
      await inspector.goto(`${ui}/login`)
      const loginForm = inspector.locator('form').filter({ has: inspector.locator('input[name="email"]') })
      await expect(loginForm).toHaveAttribute('aria-busy', 'false')
      await loginForm.locator('input[name="email"]').fill('e2e@example.test')
      await loginForm.locator('input[name="password"]').fill('Abcd@1234')
      await loginForm.locator('button[type="submit"]').click()
      await expect(inspector).toHaveURL(/\/home/)
      await inspector.goto(`${ui}/admin/users?q=${encodeURIComponent(email)}`)
      await inspector.getByRole('row').filter({ hasText: email }).getByTestId('users-open-detail').click()
      await inspector.getByTestId('user-detail-tab-journey').click()
      await expect(inspector.getByRole('tabpanel')).toContainText('/pricing')
      await test.info().attach('website-journey-inspector', {
        body: await inspector.screenshot({ path: test.info().outputPath('journey-inspector.png') }), contentType: 'image/png',
      })
    } finally {
      await admin.close()
    }
    expect(errors).toEqual([])
  } finally {
    // Only this test's ordinary synthetic account; associated journey data is
    // erased by the real account lifecycle, never by a broad database cleanup.
    if (!page.isClosed()) await page.close()
    const removed = await fetch(`${api}/user`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    expect(removed.ok, await removed.text()).toBe(true)
  }
})
