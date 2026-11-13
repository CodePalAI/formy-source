import { expect, test, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { randomUUID } from 'node:crypto'
import { API_BASE_URL, createPublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'
import { measureContrast, settleColors } from './helpers/text-contrast'
import { WCAG_TAGS } from '../../scripts/a11y/browser-audit.mjs'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(180_000)
test.use({ actionTimeout: 20_000, navigationTimeout: 60_000 })

const fixtures = new Map<string, OwnedPublicForm[]>()
const runtimeErrors = new Map<string, string[]>()

test.beforeEach(({ baseURL, page }, info) => {
  if (!baseURL || [baseURL, API_BASE_URL].some(url => !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))) {
    throw new Error('Accessibility journeys require this worktree\'s isolated, seeded local UI and API.')
  }
  const errors: string[] = []
  runtimeErrors.set(info.testId, errors)
  page.on('pageerror', error => errors.push(error.message))
})

test.afterEach(async ({ page, request }, info) => {
  await info.attach('runtime-errors', { body: JSON.stringify(runtimeErrors.get(info.testId)), contentType: 'application/json' })
  const errors = runtimeErrors.get(info.testId) || []
  runtimeErrors.delete(info.testId)
  if (errors.length) console.error('Accessibility journey runtime errors:', errors)
  await page.close()
  for (const fixture of fixtures.get(info.testId) || []) {
    const current = await request.get(`${API_BASE_URL}/open/forms/${fixture.slug}`, { headers: fixture.headers })
    expect(current.ok()).toBe(true)
    const observed = await current.json()
    expect(observed).toMatchObject({
      id: fixture.id, title: fixture.title, workspace_id: fixture.workspace_id,
    })
    expect(fixture.title).toMatch(/^Accessibility fixture [0-9a-f-]{36}$/)
    expect(Number.isSafeInteger(observed.definition_revision)).toBe(true)
    const deleted = await request.delete(`${API_BASE_URL}/open/forms/${fixture.id}`, {
      headers: fixture.headers, data: { expected_revision: observed.definition_revision },
    })
    expect(deleted.ok(), await deleted.text()).toBe(true)
    const trash = await request.get(`${API_BASE_URL}/open/workspaces/${fixture.workspace_id}/forms/trashed`, {
      headers: fixture.headers, params: { search: fixture.title },
    })
    expect(trash.ok()).toBe(true)
    const rows = (await trash.json()).data.filter((row: { id: number }) => row.id === fixture.id)
    expect(rows).toEqual([expect.objectContaining({ id: fixture.id, title: fixture.title, slug: fixture.slug })])
    const removed = await request.delete(`${API_BASE_URL}/open/forms/${fixture.slug}/force`, {
      headers: fixture.headers, data: { expected_revision: rows[0].definition_revision },
    })
    expect(removed.ok(), await removed.text()).toBe(true)
  }
  fixtures.delete(info.testId)
  expect(errors).toEqual([])
})

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const root = document.getElementById('__nuxt')
    return root && Reflect.get(root, '__vue_app__')?.$nuxt?.isHydrating === false
  })
  await page.waitForFunction(() => document.fonts.status === 'loaded')
}

async function auditState(page: Page, info: TestInfo, name: string) {
  const expectedUrl = page.url()
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(page.url(), `${name}: the page navigated during the audit`).toBe(expectedUrl)
  await info.attach(`${name}-axe`, {
    body: JSON.stringify({
      url: page.url(), engine: result.testEngine, violations: result.violations, incomplete: result.incomplete,
    }, null, 2),
    contentType: 'application/json',
  })
  expect(result.violations.map(violation => ({
    id: violation.id, targets: violation.nodes.map(node => node.target),
  })), name).toEqual([])
  const ids = await page.locator('[id]').evaluateAll(nodes => {
    const counts = new Map<string, number>()
    for (const node of nodes) if (node.id) counts.set(node.id, (counts.get(node.id) || 0) + 1)
    return [...counts].filter(([, count]) => count > 1)
  })
  expect(ids, `${name}: duplicate DOM IDs`).toEqual([])
}

async function login(page: Page) {
  await page.goto('/login')
  await ready(page)
  const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await consent.isVisible()) await consent.click()
  await page.getByRole('textbox', { name: he.auth.login.email, exact: true }).fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 })
  await ready(page)
  const tour = page.locator('.formy-tour-skip')
  if (await tour.isVisible()) await tour.click()
}

for (const mode of ['light', 'dark']) {
  test(`Classic form ${mode}: named controls, errors, readable footer and successful submission`, async ({ page, request, baseURL }, info) => {
    const nameId = randomUUID()
    const emailId = randomUUID()
    const fixture = await createPublicFormFixture(request, baseURL, {
      title: `Accessibility fixture ${randomUUID()}`, theme: 'default', dark_mode: mode,
      language: 'he', layout_rtl: true, submit_button_text: 'שליחת בדיקת נגישות',
      submitted_text: 'תודה, בדיקת הנגישות הושלמה',
      properties: [
        { id: nameId, name: 'שם מלא', type: 'text', required: true, hidden: false, help: 'הזינו שם לבדיקה בלבד' },
        { id: emailId, name: 'כתובת דוא"ל', type: 'email', required: true, hidden: false },
      ],
    }, owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
    await page.goto(`/forms/${fixture.slug}`)
    await ready(page)
    await expect(page).toHaveURL(new RegExp(`/forms/${fixture.slug}$`))
    await expect(page.locator('#public-form')).toBeVisible()
    const name = page.getByRole('textbox', { name: 'שם מלא', exact: true })
    await expect(name).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', /^he/)
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await auditState(page, info, `${mode}-classic-initial`)

    const measurements = []
    for (const link of await page.locator('.formy-branding-footer a').all()) {
      await settleColors(link)
      const measurement = await measureContrast(link)
      measurements.push(measurement)
      expect(measurement.contrast, measurement.text || 'Footer link').toBeGreaterThanOrEqual(4.5)
    }
    await info.attach(`${mode}-footer-contrast`, { body: JSON.stringify(measurements), contentType: 'application/json' })

    await page.getByRole('button', { name: 'שליחת בדיקת נגישות', exact: true }).click()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toBeFocused()
    const describedBy = await name.getAttribute('aria-describedby')
    expect(describedBy).toContain(`${nameId}-error`)
    await expect(page.locator(`[id="${nameId}-error"]`)).toContainText(/\S/)
    await auditState(page, info, `${mode}-classic-errors`)
    const toastList = page.locator('[role="region"] ol').filter({ has: page.locator('li') })
    await page.keyboard.press('F8')
    await expect(toastList).toBeFocused()
    await page.keyboard.press('Tab')
    expect(await toastList.evaluate(list => list.contains(document.activeElement))).toBe(true)
    expect(await page.evaluate(() => document.activeElement?.closest('[aria-hidden="true"]') === null)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(toastList.locator('li')).toHaveCount(0)

    await name.fill('נועה בדיקת נגישות')
    await page.getByRole('textbox', { name: 'כתובת דוא"ל', exact: true }).fill('accessibility@example.test')
    const responsePromise = page.waitForResponse(response => response.request().method() === 'POST'
      && response.url().endsWith(`/forms/${fixture.slug}/answer`))
    await page.getByRole('button', { name: 'שליחת בדיקת נגישות', exact: true }).click()
    const response = await responsePromise
    expect(response.ok(), await response.text()).toBe(true)
    await expect(page.getByText('תודה, בדיקת הנגישות הושלמה', { exact: true })).toBeVisible()
    await auditState(page, info, `${mode}-classic-success`)
  })
}

test('Focused form retains labels, RTL direction and keyboard progression', async ({ page, request, baseURL }, info) => {
  const fixture = await createPublicFormFixture(request, baseURL, {
    title: `Accessibility fixture ${randomUUID()}`, theme: 'default', dark_mode: 'light',
    language: 'he', layout_rtl: true, presentation_style: 'focused', show_progress_bar: true,
    submit_button_text: 'שליחת בדיקת נגישות',
    properties: [
      { id: randomUUID(), name: 'שם מלא', type: 'text', required: true, hidden: false },
      { id: randomUUID(), name: 'כתובת דוא"ל', type: 'email', required: true, hidden: false },
    ],
  }, owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  await page.goto(`/forms/${fixture.slug}`)
  await ready(page)
  const name = page.getByRole('textbox', { name: 'שם מלא', exact: true })
  await expect(name).toBeVisible()
  await auditState(page, info, 'focused-first-question')
  await name.fill('נועה בדיקת נגישות')
  await name.press('Enter')
  const email = page.getByRole('textbox', { name: 'כתובת דוא"ל', exact: true })
  await expect(email).toBeVisible()
  await expect(email).toBeFocused()
  await auditState(page, info, 'focused-second-question')
})

test('authenticated dashboard, creator, editor and contact journeys retain accessible semantics', async ({ page, request, baseURL }, info) => {
  const fixture = await createPublicFormFixture(request, baseURL, {
    title: `Accessibility fixture ${randomUUID()}`, theme: 'default', dark_mode: 'light',
    language: 'he', layout_rtl: true,
    properties: [{ id: randomUUID(), name: 'שם מלא', type: 'text', required: true, hidden: false }],
  }, owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  await login(page)
  for (const [path, selector] of [
    ['/home', '[data-form-id]'],
    ['/forms/create', 'h1'],
    [`/forms/${fixture.slug}/edit`, '#form-editor'],
    ['/contacts', 'main'],
  ]) {
    await page.goto(path)
    await ready(page)
    await expect(page).toHaveURL(new URL(path, baseURL).href)
    await expect(page.locator(selector).first()).toBeVisible()
    const skipTour = page.locator('.formy-tour-skip')
    if (await skipTour.isVisible()) await skipTour.click()
    await auditState(page, info, path.replaceAll('/', '-'))
    await page.locator('[data-a11y-skip="main"]').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main')).toBeFocused()
  }
})

test('accessibility reporting supports validation, keyboard dismissal and a real local receipt', async ({ page }, info) => {
  await page.goto('/accessibility-statement')
  await ready(page)
  const report = page.getByTestId('accessibility-report')
  await report.click()
  const dialog = page.getByRole('dialog', { name: he.support.title, exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('#support-email')).toBeFocused()
  await dialog.getByRole('button', { name: he.support.send, exact: true }).click()
  await expect(dialog.locator('#support-email')).toHaveAttribute('aria-invalid', 'true')
  await auditState(page, info, 'reporting-validation')
  await dialog.locator('#support-email').fill('accessibility@example.test')
  await dialog.locator('#support-message').fill('בדיקת נגישות מקומית בלבד. נא להתעלם מהודעת הבדיקה.')
  const receiptResponse = page.waitForResponse(response => response.request().method() === 'POST'
    && response.url().endsWith('/support/contact'))
  await dialog.getByRole('button', { name: he.support.send, exact: true }).click()
  const response = await receiptResponse
  expect(response.status()).toBe(202)
  const { reference } = await response.json()
  await expect(dialog.getByTestId('support-success')).toContainText(reference)
  await expect(dialog.getByTestId('support-success')).toBeFocused()
  await auditState(page, info, 'reporting-receipt')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(report).toBeFocused()
})

test('registration restates the chosen template and plan without losing accessible semantics', async ({ page, request }, info) => {
  const listing = await request.get(`${API_BASE_URL}/templates`, { params: { summary: true, public_only: true } })
  expect(listing.ok()).toBe(true)
  const body = await listing.json()
  const template = (Array.isArray(body) ? body : body.data).find((item: { slug?: string, name?: string }) => item.slug && item.name)
  expect(template, 'the seeded stack lists at least one public template').toBeTruthy()

  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    await page.goto(`/register?template=${template.slug}`)
    await ready(page)
    const card = page.getByTestId('register-intent')
    await expect(card).toContainText(he.auth.register.intent.template_label)
    await expect(card).toContainText(template.name)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(he.auth.register.title)
    await auditState(page, info, `register-template-${viewport.width}`)

    await page.goto('/register?plan=basic&yearly=true')
    await ready(page)
    await expect(page.getByTestId('register-intent')).toContainText(he.auth.register.intent.plan_label)
    await auditState(page, info, `register-plan-${viewport.width}`)
  }
})

test('mobile navigation is dismissible and keeps focus inside its modal surface', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 900 })
  await login(page)
  const toggle = page.getByRole('button', { name: he.dashboard.sidebar.toggle_menu_aria, exact: true })
  await expect(toggle).toBeVisible()
  await toggle.click()
  const navigation = page.getByRole('dialog')
  await expect(navigation).toBeVisible()
  await expect(navigation.getByRole('navigation', { name: he.accessibility.primary_navigation, exact: true })).toBeVisible()
  expect(await navigation.locator('aside').evaluate(node => node.closest('[aria-hidden="true"], [inert]') === null)).toBe(true)
  await expect(page.getByRole('main')).toHaveCount(0)
  await expect(page.locator('#main')).toHaveJSProperty('inert', true)
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let index = 0; index < 6; index++) {
      await page.keyboard.press(key)
      expect(await navigation.evaluate(node => node.contains(document.activeElement))).toBe(true)
    }
  }
  await auditState(page, info, 'mobile-navigation')
  await page.keyboard.press('Escape')
  await expect(navigation).toBeHidden()
  await expect(toggle).toBeFocused()
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page.locator('#main')).toHaveJSProperty('inert', false)
})

test('public form survives narrow reflow, text spacing and a doubled-text stress test', async ({ page, request, baseURL }, info) => {
  const fixture = await createPublicFormFixture(request, baseURL, {
    title: `Accessibility fixture ${randomUUID()}`, theme: 'default', dark_mode: 'light',
    language: 'he', layout_rtl: true, submit_button_text: 'שליחת בדיקת נגישות',
    properties: [
      { id: randomUUID(), name: 'שם מלא', type: 'text', required: true, hidden: false, help: 'מידע המסייע במילוי הטופס' },
      { id: randomUUID(), name: 'הערות נוספות', type: 'text', multi_lines: true, required: false, hidden: false },
    ],
  }, owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  await page.setViewportSize({ width: 320, height: 900 })
  await page.goto(`/forms/${fixture.slug}`)
  await ready(page)
  await expect(page.locator('#public-form')).toBeVisible()
  await auditState(page, info, 'public-form-320px')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)

  const spacing = await page.addStyleTag({
    content: '#public-form * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } #public-form p { margin-block-end: 2em !important; }',
  })
  await expect(page.getByRole('textbox', { name: 'שם מלא', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await spacing.evaluate(node => node.remove())

  // A controlled text-size stress test; native browser text-only zoom still requires manual review.
  await page.locator('#public-form').evaluate(root => {
    const measurements = Array.from(root.querySelectorAll<HTMLElement>('*')).filter(node =>
      node.matches('input, textarea, button') || Array.from(node.childNodes).some(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()),
    ).map(node => ({ node, size: parseFloat(getComputedStyle(node).fontSize) }))
    for (const { node, size } of measurements) node.style.fontSize = `${size * 2}px`
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.getByRole('textbox', { name: 'שם מלא', exact: true }).fill('בדיקת טקסט מוגדל')
  await expect(page.getByRole('button', { name: 'שליחת בדיקת נגישות', exact: true })).toBeVisible()
  await info.attach('doubled-text-stress', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
})
