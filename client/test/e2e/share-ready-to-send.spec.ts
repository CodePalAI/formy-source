import { expect, test, type APIRequestContext, type Page, type Request } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import { createPublicFormFixture, removePublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'

/**
 * A draft lands on the share page, most often a template copied straight
 * after sign-up. The page offers one act, publish and send, with editing as
 * the quiet alternative; publishing waits for the press, and once the form is
 * live the send buttons are the next thing in view. Each step is recorded
 * under the send-step-v1 contract, with nothing but the step and the action.
 *
 * Run against an isolated worktree stack:
 *   PLAYWRIGHT_NO_WEB_SERVER=1 PLAYWRIGHT_DEV_SERVER=1 PLAYWRIGHT_BASE_URL=<UI> \
 *   PLAYWRIGHT_API_BASE_URL=<API> npx playwright test test/e2e/share-ready-to-send.spec.ts
 */

test.setTimeout(240_000)
test.use({ navigationTimeout: 120_000, reducedMotion: 'reduce' })

const copy = he.forms.share.ready
const fixtures = new Map<string, OwnedPublicForm[]>()

test.afterEach(async ({ request }, info) => {
  for (const owned of fixtures.get(info.testId) || []) await removePublicFormFixture(request, owned)
  fixtures.delete(info.testId)
})

async function login(page: Page, email = 'e2e@example.test', password = 'Abcd@1234', { keepConsentBar = false } = {}) {
  await page.goto('/login')
  const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (!keepConsentBar && await consent.isVisible().catch(() => false)) await consent.click()
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.locator('form button[type="submit"]').first().click()
  await expect(page.locator('input[name="password"]')).toBeHidden({ timeout: 60_000 })
}

const API = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'

// An ordinary, unverified author: the person a template sign-up leaves on
// this page. The seeded e2e account is staff, and staff are never recorded.
async function registerAuthor(request: APIRequestContext) {
  const email = `send-step-${randomUUID()}@example.test`
  const password = 'Synthetic-Send-Step-123!'
  const registration = await request.post(`${API}/register`, {
    data: { name: 'Synthetic send-step author', email, password, password_confirmation: password, agree_terms: true },
    headers: { Accept: 'application/json' },
  })
  expect(registration.ok(), await registration.text()).toBe(true)
  const { user, token } = await registration.json()
  expect(Boolean(user.admin || user.moderator || user.template_editor || user.email_verified_at)).toBe(false)
  return { email, password, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } }
}

async function createOwnDraft(request: APIRequestContext, headers: Record<string, string>, register: (form: OwnedPublicForm) => void) {
  const workspaces = await request.get(`${API}/open/workspaces`, { headers })
  expect(workspaces.ok(), await workspaces.text()).toBe(true)
  const [workspace] = await workspaces.json()
  const definition = draftDefinition(false)
  const response = await request.post(`${API}/open/forms`, {
    headers,
    data: {
      presentation_style: 'classic', width: 'centered', size: 'md', border_radius: 'small', color: '#2563eb',
      pdf_settings: { enabled: false }, uppercase_labels: false, no_branding: false,
      transparent_background: false, submitted_text: 'Done', submit_button_text: 'Submit',
      ...definition, workspace_id: workspace.id,
    },
  })
  expect(response.ok(), await response.text()).toBe(true)
  const { form } = await response.json()
  expect(form.visibility).toBe('draft')
  const owned = { id: form.id, slug: form.slug, title: definition.title, workspace_id: workspace.id, headers }
  register(owned)
  return owned
}

function sendSteps(page: Page) {
  const seen: Array<Record<string, unknown>> = []
  page.on('request', (request: Request) => {
    if (request.method() !== 'POST' || !request.url().endsWith('/audit/events')) return
    const body = request.postDataJSON?.()
    if (body?.event === 'form.send_step') seen.push(body)
  })
  return seen
}

function draftDefinition(signature: boolean) {
  return {
    title: `Ready to send ${randomUUID()}`, theme: 'default', dark_mode: 'light', visibility: 'draft',
    language: 'he', layout_rtl: true,
    properties: [
      { id: randomUUID(), name: 'שם מלא', type: 'text', required: false, hidden: false },
      ...(signature ? [{ id: randomUUID(), name: 'חתימה', type: 'signature', required: false, hidden: false }] : []),
    ],
  }
}

test('a draft is published and sent from the ready step, and staff are never recorded', async ({ page, request, baseURL }, info) => {
  const form = await createPublicFormFixture(request, baseURL, draftDefinition(false),
    owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  await login(page)
  const steps = sendSteps(page)

  await page.goto(`/forms/${form.slug}/show/share`)
  const card = page.getByTestId('share-ready-to-send')
  await expect(card).toBeVisible({ timeout: 60_000 })
  await expect(card.getByRole('heading', { name: copy.title })).toBeVisible()
  await expect(card.locator('[aria-current="step"]')).toContainText(copy.step_publish)
  await expect(page.getByTestId('share-ready-body')).toHaveText(copy.body)
  await expect(page.getByTestId('share-ready-own-part')).toHaveCount(0)
  await expect(page.getByTestId('share-ready-edit')).toHaveAttribute('href', `/forms/${form.slug}/edit`)
  // Nothing is published on arrival, and no send buttons hand out a dead link.
  await expect(page.getByTestId('share-send-section')).toHaveCount(0)
  const before = await request.get(`${process.env.PLAYWRIGHT_API_BASE_URL}/open/forms/${form.slug}`, { headers: form.headers })
  expect((await before.json()).visibility).toBe('draft')

  await page.getByTestId('share-ready-publish').click()
  await expect(page.getByTestId('share-live-hero')).toContainText(copy.published_title, { timeout: 30_000 })
  const send = page.getByTestId('share-send-section')
  await expect(send).toBeVisible()
  await expect(page.locator('#share-send-title')).toBeFocused()
  await expect(page.getByTestId('share-whatsapp')).toBeVisible()
  await expect(page.getByTestId('share-email')).toBeVisible()
  await expect(page.getByTestId('share-ready-to-send')).toHaveCount(0)
  const after = await request.get(`${process.env.PLAYWRIGHT_API_BASE_URL}/open/forms/${form.slug}`, { headers: form.headers })
  expect((await after.json()).visibility).toBe('public')

  await page.evaluate(() => {
    const opened: string[] = []
    Object.assign(window, { __opened: opened })
    window.open = (url?: string | URL) => { opened.push(String(url)); return null }
  })
  await page.getByTestId('share-whatsapp').click()
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)
  expect(opened).toHaveLength(1)
  expect(decodeURIComponent(opened[0])).toContain(form.slug)

  // The seeded account is a global admin: the tracker drops staff before
  // anything leaves the browser.
  await page.waitForLoadState('networkidle')
  expect(steps).toEqual([])
})

test('an unverified author is recorded step by step and confirms the address in place', async ({ page, request }, info) => {
  const author = await registerAuthor(request)
  const form = await createOwnDraft(request, author.headers,
    owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  const steps = sendSteps(page)
  // A fresh account meets the welcome tour; it is not what this test reads.
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())
  await login(page, author.email, author.password)

  await page.goto(`/forms/${form.slug}/show/share`)
  await expect(page.getByTestId('share-ready-to-send')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('share-ready-verify-note')).toHaveText(copy.verify_note)

  await page.getByTestId('share-ready-publish').click()
  // The code is asked for here, in the page; publishing still waits for it.
  await expect(page.getByTestId('publish-verification-dialog')).toBeVisible()
  await expect(page.getByTestId('publish-verification-code')).toBeVisible()
  await expect.poll(() => steps.map(step => (step.properties as Record<string, string>).action)).toEqual(['viewed', 'verify'])
  for (const step of steps) {
    expect(step).toMatchObject({ url: '/forms/[form]/show/share', path: '/forms/[form]/show/share', target_id: String(form.id) })
    expect(step.properties).toMatchObject({ send_contract: 'send-step-v1', step: 'ready_to_send' })
    expect(Object.keys(step.properties as object).sort()).toEqual(['action', 'send_contract', 'step'])
    expect(JSON.stringify(step)).not.toContain(form.slug)
    expect(JSON.stringify(step)).not.toContain(author.email)
  }
  const still = await request.get(`${API}/open/forms/${form.slug}`, { headers: author.headers })
  expect((await still.json()).visibility).toBe('draft')
})

test('a form to sign says so, and offers to fill the author\'s part once live', async ({ page, request, baseURL }, info) => {
  const form = await createPublicFormFixture(request, baseURL, draftDefinition(true),
    owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  await login(page)
  await page.goto(`/forms/${form.slug}/show/share`)
  await expect(page.getByTestId('share-ready-body')).toHaveText(copy.body_signature, { timeout: 60_000 })
  await expect(page.getByTestId('share-ready-own-part')).toHaveText(copy.own_part)
  // The seeded author is verified: no code step is promised.
  await expect(page.getByTestId('share-ready-verify-note')).toHaveCount(0)
})

test('on a phone the steps keep to one line and the one primary action clears the cookie bar', async ({ page, request, baseURL }, info) => {
  const form = await createPublicFormFixture(request, baseURL, draftDefinition(true),
    owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  await login(page, undefined, undefined, { keepConsentBar: true })
  for (const viewport of [{ width: 360, height: 780 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto(`/forms/${form.slug}/show/share`)
    const publish = page.getByTestId('share-ready-publish')
    await expect(publish).toBeVisible({ timeout: 60_000 })

    const tops = await page.getByTestId('share-ready-steps').locator('li').evaluateAll(items =>
      items.map(item => Math.round(item.getBoundingClientRect().top)))
    expect(tops).toHaveLength(3)
    expect(Math.max(...tops) - Math.min(...tops), `${viewport.width}px`).toBeLessThanOrEqual(2)

    const cta = (await publish.boundingBox())!
    const bar = page.locator('[role="dialog"][aria-labelledby="cookie-consent-title"]')
    const fold = await bar.isVisible() ? (await bar.boundingBox())!.y : viewport.height
    expect(cta.y + cta.height, `${viewport.width}px`).toBeLessThanOrEqual(fold)

    // One primary on the screen: the header's edit steps back while the card shows.
    const fill = (testId: string) => page.getByTestId(testId).evaluate(el => getComputedStyle(el).backgroundColor)
    expect(await fill('form-header-edit')).not.toBe(await fill('share-ready-publish'))
  }
})


test('a template with blanks left to fill in leads with editing, on a phone too', async ({ page, request, baseURL }, info) => {
  const definition = { ...draftDefinition(false), title: 'הצעת מחיר מ[שם העסק]' }
  const form = await createPublicFormFixture(request, baseURL, definition,
    owned => fixtures.set(info.testId, [...(fixtures.get(info.testId) || []), owned]))
  await login(page, undefined, undefined, { keepConsentBar: true })
  for (const viewport of [{ width: 360, height: 780 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto(`/forms/${form.slug}/show/share`)
    const card = page.getByTestId('share-ready-to-send')
    await expect(card).toBeVisible({ timeout: 60_000 })
    await expect(card.getByRole('heading', { name: copy.title_placeholders })).toBeVisible()
    await expect(page.getByTestId('share-ready-body')).toHaveText(copy.body_placeholders.replace('{example}', '[שם העסק]'))

    // Editing is the primary, first in reading order; publishing stays one press away.
    const edit = page.getByTestId('share-ready-edit')
    const publish = page.getByTestId('share-ready-publish')
    await expect(edit).toHaveAttribute('href', `/forms/${form.slug}/edit`)
    await expect(publish).toBeVisible()
    const order = await card.locator('[data-testid="share-ready-edit"], [data-testid="share-ready-publish"]')
      .evaluateAll(items => items.map(item => item.getAttribute('data-testid')))
    expect(order).toEqual(['share-ready-edit', 'share-ready-publish'])
    const fill = (testId: string) => page.getByTestId(testId).evaluate(el => getComputedStyle(el).backgroundColor)
    expect(await fill('share-ready-edit')).not.toBe(await fill('share-ready-publish'))

    const cta = (await edit.boundingBox())!
    const bar = page.locator('[role="dialog"][aria-labelledby="cookie-consent-title"]')
    const fold = await bar.isVisible() ? (await bar.boundingBox())!.y : viewport.height
    expect(cta.y + cta.height, `${viewport.width}px`).toBeLessThanOrEqual(fold)
  }
})
