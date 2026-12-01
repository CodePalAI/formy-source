import { devices, expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { API_BASE_URL, createPublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'
import { retryRateLimitedRequest } from './helpers/rate-limited-request'

/**
 * A public form is server-rendered. Until Vue hydrates the page it is bare HTML: a <form> whose
 * inputs are named by field id, and no submit handler. A native submit in that window, from Enter
 * in a field or a press on Send, reloaded the page as GET /forms/<slug>?<field id>=<answer>. That
 * wrote the respondent's answers, or the form's password, into the address bar, the browser
 * history and the server logs, and threw them out of the form.
 *
 * Each case holds back every script, fills every required field of the server-rendered form (the
 * browser's own validation would otherwise stop the submit), presses Enter or Send, and only then
 * lets the page hydrate. Every case runs at desktop size and at phone size, where Send is tapped.
 * It needs this worktree's own seeded stack and a production build of the client:
 *
 *   PLAYWRIGHT_NO_WEB_SERVER=1 PLAYWRIGHT_BASE_URL=<ui> PLAYWRIGHT_API_BASE_URL=<api> \
 *     npx playwright test test/e2e/public-form-prehydration-submit.spec.ts
 *
 * (`node .output/server/index.mjs` serving <ui>), or Playwright's own production web server.
 */

test.setTimeout(120_000)
test.use({ actionTimeout: 20_000, navigationTimeout: 60_000 })

type Case = { name: string, presentation: 'classic' | 'focused', fields: number, password?: boolean }

const cases: Case[] = [
  { name: 'classic', presentation: 'classic', fields: 2 },
  { name: 'focused', presentation: 'focused', fields: 1 },
  { name: 'password-protected', presentation: 'classic', fields: 1, password: true },
]

const fixtures = new Map<string, OwnedPublicForm>()

test.afterEach(async ({ page, request }, info) => {
  await page.close()
  const fixture = fixtures.get(info.testId)
  fixtures.delete(info.testId)
  if (fixture) await removeFixture(request, fixture)
})

function loopbackOrigin(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must name this worktree's isolated stack`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${name} must be a loopback HTTP URL`)
  }
  return url.origin
}

async function removeFixture(request: APIRequestContext, fixture: OwnedPublicForm) {
  const { headers } = fixture
  const current = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/${fixture.slug}`, { headers }))
  expect(current.ok(), `Fixture lookup HTTP ${current.status()}`).toBe(true)
  const observed = await current.json()
  expect(observed).toMatchObject({ id: fixture.id, title: fixture.title, workspace_id: fixture.workspace_id })
  // Nothing typed before hydration may have reached the API either.
  const submissions = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/${fixture.id}/submissions`, { headers }))
  expect(submissions.ok(), `Fixture submissions HTTP ${submissions.status()}`).toBe(true)
  expect(await submissions.json()).toMatchObject({ data: [], meta: { total: 0 } })
  const trashed = await retryRateLimitedRequest(() => request.delete(`${API_BASE_URL}/open/forms/${fixture.id}`, {
    headers, data: { expected_revision: observed.definition_revision },
  }))
  expect(trashed.ok(), await trashed.text()).toBe(true)
  const trash = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/workspaces/${fixture.workspace_id}/forms/trashed`, {
    headers, params: { search: fixture.title },
  }))
  expect(trash.ok(), `Fixture trash HTTP ${trash.status()}`).toBe(true)
  const rows = (await trash.json()).data.filter((row: { id: number }) => row.id === fixture.id)
  expect(rows).toEqual([expect.objectContaining({ id: fixture.id, slug: fixture.slug, title: fixture.title })])
  const purged = await retryRateLimitedRequest(() => request.delete(`${API_BASE_URL}/open/forms/${fixture.slug}/force`, {
    headers, data: { expected_revision: rows[0].definition_revision },
  }))
  expect(purged.ok(), await purged.text()).toBe(true)
}

async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const root = document.getElementById('__nuxt')
    return root && Reflect.get(root, '__vue_app__')?.$nuxt?.isHydrating === false
  }, undefined, { timeout: 60_000 })
}

/**
 * A real click, or a tap on a touch screen, after proving nothing (a banner, an overlay) sits on
 * top of the control.
 */
async function pressOn(page: Page, control: Locator, touch: boolean) {
  await control.scrollIntoViewIfNeeded()
  const box = await control.boundingBox()
  expect(box, 'the control has no box to press').not.toBeNull()
  const point = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
  expect(await control.evaluate((element, { x, y }) => element.contains(document.elementFromPoint(x, y)), point)).toBe(true)
  if (touch) await page.touchscreen.tap(point.x, point.y)
  else await page.mouse.click(point.x, point.y)
}

const phone = devices['Pixel 7']
const sizes = ['desktop', 'phone'] as const

function registerCase(size: typeof sizes[number], formCase: Case, action: 'Enter' | 'Send') {
  test(`${formCase.name} form: ${action} before hydration does not submit the server-rendered form`, async ({ page, request, baseURL }, info) => {
    const ui = loopbackOrigin(baseURL, 'PLAYWRIGHT_BASE_URL')
    const api = loopbackOrigin(API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
    const ids = Array.from({ length: formCase.fields }, () => randomUUID())
    // Letters, digits and hyphens only, so a form-encoded URL carries it verbatim.
    const secret = `prehydration-${randomUUID()}`
    const form = await createPublicFormFixture(request, baseURL, {
      title: `Pre-hydration fixture ${randomUUID()}`,
      theme: 'default',
      dark_mode: 'light',
      presentation_style: formCase.presentation,
      submit_button_text: 'Submit',
      use_captcha: false,
      auto_save: false,
      enable_partial_submissions: false,
      ...(formCase.password ? { password: secret } : {}),
      properties: ids.map((id, index) => ({
        id, name: `Answer ${index + 1}`, type: 'text', required: true, hidden: false,
      })),
    }, owned => fixtures.set(info.testId, owned))

    let releaseScripts: () => void = () => {}
    const scriptsReleased = new Promise<void>(resolve => { releaseScripts = resolve })
    let heldScripts = 0
    await page.context().route('**/*', async route => {
      if (![ui, api].includes(new URL(route.request().url()).origin)) return route.abort('blockedbyclient')
      if (route.request().resourceType() === 'script') {
        heldScripts++
        await scriptsReleased
      }
      return route.continue()
    })
    const leaks: string[] = []
    page.on('request', outgoing => {
      if (`${outgoing.url()} ${outgoing.postData() ?? ''}`.includes(secret)) leaks.push(`${outgoing.method()} ${outgoing.url()}`)
    })

    const formUrl = `${ui}/forms/${form.slug}`
    try {
      await page.goto(formUrl, { waitUntil: 'commit' })
      // Every answer carries the secret, so a leak of any one of them is caught.
      const answers = formCase.password
        ? [{ input: page.locator('input[name="password"]'), value: secret }]
        : ids.map((id, index) => ({ input: page.locator(`input[name="${id}"]`), value: `${secret}-${index + 1}` }))
      await expect(answers[0].input).toBeVisible()
      await expect.poll(() => heldScripts, 'the page must still be waiting for its scripts').toBeGreaterThan(0)
      const native = page.locator('form').filter({ has: answers[0].input })
      const send = formCase.presentation === 'focused'
        ? native.getByRole('button', { name: 'Submit', exact: true })
        : native.locator('button[type="submit"]')
      await expect(send).toHaveCount(1)

      for (const { input, value } of answers) {
        await input.focus()
        await page.keyboard.type(value)
        await expect(input).toHaveValue(value)
      }
      const navigation = page.waitForRequest(outgoing => outgoing.isNavigationRequest(), { timeout: 3_000 })
        .then(outgoing => `${outgoing.method()} ${outgoing.url()}`, () => null)
      if (action === 'Enter') await page.keyboard.press('Enter')
      else await pressOn(page, send, size === 'phone')
      expect(await navigation, 'the bare server-rendered form was submitted natively').toBeNull()
      expect(leaks, 'an answer left the page before hydration').toEqual([])
      expect(new URL(page.url()).search, 'the answers were written into the address bar').toBe('')
      expect(page.url()).toBe(formUrl)

      await expect(send).toBeDisabled()
      await expect(send).toHaveAttribute('aria-busy', 'true')
      expect(await native.evaluate(element => (element as HTMLFormElement).method)).toBe('dialog')

      releaseScripts()
      await hydrated(page)
      await expect(send).toBeEnabled()
      await expect(send).not.toHaveAttribute('aria-busy', 'true')
      expect(page.url()).toBe(formUrl)
    } finally {
      releaseScripts()
    }
  })
}

for (const size of sizes) {
  test.describe(size, () => {
    if (size === 'phone') {
      test.use({
        viewport: phone.viewport,
        userAgent: phone.userAgent,
        deviceScaleFactor: phone.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      })
    }
    for (const formCase of cases) {
      for (const action of ['Enter', 'Send'] as const) registerCase(size, formCase, action)
    }
  })
}
