import { errors, expect, test, type BrowserContext, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(120_000)
test.use({ actionTimeout: 15_000, navigationTimeout: 60_000, reducedMotion: 'reduce' })

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3100'
const apiBaseURL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const create = he.forms.create
let storageState: Awaited<ReturnType<BrowserContext['storageState']>>
let headers: Record<string, string>
const ownedForms: Array<{ id: number; slug: string }> = []

async function isolateOrigins(context: BrowserContext) {
  const allowed = [new URL(baseURL).origin, new URL(apiBaseURL).origin]
  await context.route('**/*', route => allowed.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))
}

async function dismissTour(page: Page) {
  const skip = page.locator('.formy-tour-skip').first()
  await skip.waitFor({ state: 'visible', timeout: 2000 })
    .then(() => skip.click())
    .catch(error => {
      if (!(error instanceof errors.TimeoutError)) throw error
    })
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000)
  if ([baseURL, apiBaseURL].some(url => !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))) {
    throw new Error('This suite requires the isolated, seeded local Formy stack.')
  }
  const context = await browser.newContext({ baseURL })
  try {
    await isolateOrigins(context)
    const page = await context.newPage()
    const loginResponse = await page.goto('/login')
    expect(loginResponse?.ok(), 'The isolated UI must serve the login page successfully.').toBeTruthy()
    await page.locator('input[name="email"]').waitFor({ timeout: 60_000 })
    await expect(page.locator('form').filter({ has: page.locator('input[name="email"]') })).toHaveAttribute('aria-busy', 'false')
    await expect(page.locator('input[name="email"]')).toBeEditable()
    await page.locator('input[name="email"]').fill('e2e@example.test')
    await page.locator('input[name="password"]').fill('Abcd@1234')
    const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
    if (await consent.isVisible()) await consent.click()
    const loginResponsePromise = page.waitForResponse(response =>
      response.url() === `${apiBaseURL}/login` && response.request().method() === 'POST')
    await page.locator('form button[type="submit"]').first().click()
    const authenticated = await loginResponsePromise
    expect(authenticated.ok(), await authenticated.text()).toBeTruthy()
    await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 })
    await page.getByTestId('dashboard-form-card').first().waitFor({ timeout: 60_000 })
    await dismissTour(page)
    storageState = await context.storageState()
    const token = storageState.cookies.find(cookie => cookie.name === 'opnform_token')
    if (!token) throw new Error('The seeded login did not establish an authenticated session.')
    headers = { Accept: 'application/json', Authorization: `Bearer ${decodeURIComponent(token.value)}` }
  } finally {
    await context.close()
  }
})

test.beforeEach(async ({ context }) => {
  await isolateOrigins(context)
  await context.addCookies(storageState.cookies)
  await context.addInitScript(origins => {
    for (const entry of origins) {
      if (entry.origin !== window.location.origin) continue
      for (const item of entry.localStorage) localStorage.setItem(item.name, item.value)
    }
  }, storageState.origins)
})

test.afterEach(async ({ page, request }) => {
  await page.close()
  for (const form of ownedForms.splice(0)) {
    const deleted = await request.delete(`${apiBaseURL}/open/forms/${form.id}`, { headers })
    expect([200, 404]).toContain(deleted.status())
    const purged = await request.delete(`${apiBaseURL}/open/forms/${form.slug}/force`, { headers })
    expect([200, 204, 404]).toContain(purged.status())
  }
})

async function openChooser(page: Page, query = '') {
  await page.goto(`/forms/create${query}`)
  await expect(page.getByTestId('create-method-blank')).toBeVisible({ timeout: 60_000 })
}

const LEGACY_STYLE_KEY = 'formy:create-form-style:v2'

/**
 * What the retired filling-experience preference left in browsers. Nothing may
 * read it: every new form starts as רציף unless the author chooses otherwise
 * for that form, and the create page clears the key on its first visit.
 */
async function leaveRetiredStylePreference(page: Page) {
  await page.addInitScript(key => {
    if (!sessionStorage.getItem('e2e:legacy-style-seeded')) {
      localStorage.setItem(key, 'focused')
      sessionStorage.setItem('e2e:legacy-style-seeded', '1')
    }
  }, LEGACY_STYLE_KEY)
}

/** A focused draft, chosen the way an author chooses one: on the experience step. */
async function startFocusedBlank(page: Page) {
  await openChooser(page)
  await page.getByTestId('create-method-blank').click()
  await page.getByTestId('experience-choice-focused').click()
}

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
}

async function pressEditorShortcut(page: Page, key: string) {
  // Nuxt UI follows the emulated user agent, not Playwright's host platform.
  const modifier = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta' : 'Control')
  await page.keyboard.press(`${modifier}+${key}`)
}

async function saveNewDraft(page: Page, title: string) {
  await page.locator('#form-editor-title').fill(title)
  const createdResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/open/forms' && response.request().method() === 'POST')
  await pressEditorShortcut(page, 's')
  const created = await createdResponse
  expect(created.ok(), await created.text()).toBeTruthy()
  const { form } = await created.json()
  ownedForms.push(form)
  await expect(page).toHaveURL(new RegExp(`/forms/${form.slug}/edit$`), { timeout: 60_000 })
  return form
}

function recordFormWrites(page: Page) {
  const writes: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.origin === new URL(apiBaseURL).origin
      && !['GET', 'OPTIONS'].includes(request.method())
      && /\/(?:open\/)?forms(?:\/|$)/.test(url.pathname)) {
      writes.push(`${request.method()} ${url.pathname}`)
    }
  })
  return writes
}

async function openMockedAi(page: Page) {
  const fixture = {
    mode: 'pending' as 'pending' | 'failed' | 'completed',
    documentReads: 0,
    generated: [] as Array<Record<string, unknown>>,
  }
  await page.route(/\/content\/feature-flags(?:\?.*)?$/, async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), ai_features: true } })
  })
  // All AI traffic is synthetic. No external provider is called or allowance spent.
  await page.route(/\/forms\/ai\//, async route => {
    const path = new URL(route.request().url()).pathname
    const aiUsage = fixture.documentReads ? { limit: 1, used: 1, remaining: 0 } : null
    if (path.endsWith('/usage')) {
      return route.fulfill({ json: { ai_usage: aiUsage } })
    }
    if (path.endsWith('/read-document')) {
      fixture.documentReads++
      return route.fulfill({ json: { ai_form_completion_id: 77001, ai_usage: { limit: 1, used: 1, remaining: 0 } } })
    }
    if (path.endsWith('/generate')) {
      fixture.generated.push(route.request().postDataJSON())
      return fixture.mode === 'failed'
        ? route.fulfill({ status: 503, json: { message: 'Local fixture: generation unavailable.' } })
        : route.fulfill({ json: { ai_form_completion_id: 77002, ai_usage: aiUsage } })
    }
    if (path.endsWith('/77001')) {
      return route.fulfill({ json: { ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({
          document: { title: 'Sample paper form', fields: [{ label: 'Full name', type: 'text' }] },
          form_prompt: 'Create the full-name field from this sample paper form.',
        }),
      } } })
    }
    if (path.endsWith('/77002')) {
      return route.fulfill({ json: { ai_form_completion: {
        status: fixture.mode === 'completed' ? 'completed' : 'processing',
        result: JSON.stringify({
          title: 'Generated creation fixture',
          properties: [{ id: 'sample-name', name: 'Full name', type: 'text', hidden: false, required: false }],
        }),
      } } })
    }
    return route.fulfill({ status: 501, json: { message: 'Unexpected AI request in the local fixture.' } })
  })
  // /home is client-rendered, so its ordinary feature-flag request can be mocked
  // without changing SSR payloads, private Nuxt state, or production flags.
  await page.goto('/home')
  await page.getByTestId('dashboard-form-card').first().waitFor({ timeout: 60_000 })
  await page.getByTestId('dashboard-create-cta').click()
  await expect(page).toHaveURL(/\/forms\/create$/)
  await page.getByTestId('create-method-ai').click()
  await expect(page.getByTestId('ai-composer-prompt')).toBeVisible()
  await expect(page).toHaveURL(/\/forms\/create\?base=ai$/)
  return fixture
}

test('a blank start is empty, correctly named and ignores the retired filling-experience preference', async ({ page }) => {
  const writes = recordFormWrites(page)
  await leaveRetiredStylePreference(page)
  await openChooser(page)
  // The chooser is a list of starting points and nothing else: no response
  // style radios, no sample form to fill in instead of building one.
  await expect(page.locator('input[name="form-presentation-style"]')).toHaveCount(0)
  await expect(page.getByTestId('create-live-preview')).toHaveCount(0)
  await page.getByTestId('create-method-blank').click()
  await expect(page.locator('#form-editor')).toBeVisible({ timeout: 60_000 })
  await dismissTour(page)
  await expect(page.locator('#form-editor-title')).toHaveValue(create.start.untitled_form)
  await expect(page.locator('.form-editor-preview .open-complete-form')).toBeVisible()
  await expect(page.locator('.form-editor-preview input, .form-editor-preview textarea')).toHaveCount(0)
  expect(await page.evaluate(key => localStorage.getItem(key), LEGACY_STYLE_KEY)).toBeNull()
  expect(writes).toEqual([])
})

test('a contact draft saves once, stays private and reloads as רציף with its fields', async ({ page, request }) => {
  const writes = recordFormWrites(page)
  await leaveRetiredStylePreference(page)
  await openChooser(page)
  await page.getByTestId('create-method-contact').click()
  await expect(page.locator('#form-editor-title')).toBeVisible({ timeout: 60_000 })
  await dismissTour(page)
  const title = `Create workspace ${Date.now()}`
  const form = await saveNewDraft(page, title)
  expect(form.visibility).toBe('draft')
  expect(form.presentation_style).toBe('classic')
  expect(form.properties).toHaveLength(4)
  await expect(page).toHaveURL(new RegExp(`/forms/${form.slug}/edit$`), { timeout: 60_000 })
  await page.reload()
  await expect(page.locator('#form-editor-title')).toHaveValue(title, { timeout: 60_000 })
  await expect(page.locator('.form-editor-preview .open-complete-form')).toBeVisible()
  const saved = await request.get(`${apiBaseURL}/open/forms/${form.slug}`, { headers })
  expect(saved.ok()).toBeTruthy()
  expect(await saved.json()).toMatchObject({ title, visibility: 'draft', presentation_style: 'classic' })
  expect(writes.filter(write => write === 'POST /open/forms')).toHaveLength(1)
})

test('first publication reaches sharing without a false unsaved-changes warning', async ({ page, request }) => {
  const dialogs: string[] = []
  page.on('dialog', dialog => {
    dialogs.push(dialog.message())
    return dialog.dismiss()
  })
  await openChooser(page)
  await page.getByTestId('create-method-contact').click()
  await expect(page.locator('#form-editor-title')).toBeVisible({ timeout: 60_000 })
  await dismissTour(page)
  const title = `First publication ${Date.now()}`
  await page.locator('#form-editor-title').fill(title)
  const createdResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/open/forms' && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const created = await createdResponse
  expect(created.ok(), await created.text()).toBeTruthy()
  const { form } = await created.json()
  ownedForms.push(form)
  expect(form.visibility).toBe('public')
  await expect(page).toHaveURL(new RegExp(`/forms/${form.slug}/show/share$`), { timeout: 60_000 })
  expect(dialogs).toEqual([])
  const saved = await request.get(`${apiBaseURL}/open/forms/${form.slug}`, { headers })
  expect(saved.ok()).toBeTruthy()
  expect(await saved.json()).toMatchObject({ title, visibility: 'public' })
})

test('import deep links choose the right provider and valid JSON opens a saved private draft', async ({ page }) => {
  await openChooser(page, '?import=tally')
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('combobox')).toContainText('Tally')
  const upload = modal.locator('input[type="file"]')
  await upload.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('[]') })
  await expect(modal.getByRole('alert')).toHaveText(create.import.invalid_shape)
  await modal.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Typeform', exact: true }).click()
  const title = `Imported creation ${Date.now()}`
  await upload.setInputFiles({
    name: 'sample-form.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ title, fields: [{ type: 'short_text', title: 'Full name' }] })),
  })
  const importedResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/open/forms/import' && response.request().method() === 'POST')
  await modal.getByRole('button', { name: create.import.submit, exact: true }).click()
  const imported = await importedResponse
  expect(imported.ok(), await imported.text()).toBeTruthy()
  expect(imported.request().postDataJSON().provider).toBe('typeform')
  const { form } = await imported.json()
  ownedForms.push(form)
  expect(form.visibility).toBe('draft')
  await expect(page).toHaveURL(new RegExp(`/forms/${form.slug}/edit$`), { timeout: 60_000 })
  await expect(page.locator('#form-editor-title')).toHaveValue(title)
})

test('built-in templates still open as editable drafts through their existing entry URL', async ({ page }) => {
  await openChooser(page)
  await expect(page.getByTestId('create-method-templates')).toHaveAttribute('href', '/templates')
  await page.goto('/forms/create?template=restaurant-table-request-form-template')
  await expect(page.locator('#form-editor-title')).toHaveValue('טופס בקשת שולחן במסעדה', { timeout: 60_000 })
  await expect(page.locator('.form-editor-navbar')).toContainText('טיוטה')
  await expect(page.locator('.form-editor-preview .open-complete-form')).toBeVisible()
})

test('an empty successful template response shows recovery instead of loading forever', async ({ page }) => {
  await page.route(/\/templates\/missing-create-template(?:\?.*)?$/, route => route.fulfill({ status: 200, body: '' }))
  await page.goto('/forms/create?template=missing-create-template')
  await page.getByRole('button', { name: create.start.choose_another, exact: true }).click()
  await expect(page).toHaveURL(/\/forms\/create$/)
  await page.getByTestId('create-method-blank').click()
  await expect(page.locator('#form-editor')).toBeVisible({ timeout: 60_000 })
})

test('recovering from an unavailable starting point clears old intent without losing unrelated query parameters', async ({ page }) => {
  await page.goto('/forms/create?from=hero&import=tally&utm_source=create-workspace')
  await page.getByRole('button', { name: create.start.choose_another, exact: true }).click()
  await expect(page.getByTestId('create-method-blank')).toBeVisible()
  await expect(page).toHaveURL(/\/forms\/create\?utm_source=create-workspace$/)
  expect(new URL(page.url()).searchParams.toString()).toBe('utm_source=create-workspace')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByTestId('create-method-blank').click()
  await expect(page.locator('#form-editor')).toBeVisible({ timeout: 60_000 })
})

test('guests get the same chooser, clean recovery and blank title without authenticated actions', async ({ browser }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    await page.route(/\/templates\/missing-guest-template(?:\?.*)?$/, route => route.fulfill({ status: 200, body: '' }))
    await page.goto('/forms/create/guest?template=missing-guest-template&utm_source=guest-create')
    await page.getByRole('button', { name: create.start.choose_another, exact: true }).click()
    await expect(page).toHaveURL(/\/forms\/create\/guest\?utm_source=guest-create$/)
    await expect(page.getByTestId('create-method-templates')).toBeVisible()
    await expect(page.getByTestId('create-method-ai')).toHaveCount(0)
    await expect(page.getByTestId('create-method-import')).toHaveCount(0)
    await page.getByTestId('create-method-blank').click()
    await expect(page.locator('#form-editor-title')).toHaveValue(create.start.untitled_form, { timeout: 60_000 })
    await expect(page.locator('[data-tour="add-field"]')).toHaveCount(1)
    await expect(page.locator('[data-tour="add-field"]')).toBeInViewport({ ratio: 1 })
  } finally {
    await context.close()
  }
})

test('AI descriptions survive back navigation, failures and cancellation before a successful handoff', async ({ page }) => {
  const fixture = await openMockedAi(page)
  const prompt = page.getByTestId('ai-composer-prompt')
  await prompt.fill('A description I do not want to lose')
  await page.getByTestId('ai-composer-idea-contact').click()
  await page.getByTestId('ai-composer-undo-idea').click()
  await expect(prompt).toHaveValue('A description I do not want to lose')
  await page.getByTestId('ai-composer-back').click()
  await expect(page).toHaveURL(/\/forms\/create$/)
  await page.getByTestId('create-method-ai').click()
  await expect(prompt).toHaveValue('A description I do not want to lose')

  await page.getByTestId('ai-composer-submit').click()
  await expect(page.getByTestId('ai-generation-overlay')).toBeVisible()
  await page.getByTestId('ai-generation-overlay-cancel').click()
  await expect(page.getByTestId('ai-generation-overlay')).toBeHidden()
  await expect(prompt).toBeFocused()
  fixture.mode = 'failed'
  await page.getByTestId('ai-composer-submit').click()
  await expect(page.getByTestId('ai-composer-error')).toBeVisible()
  await expect(prompt).toHaveValue('A description I do not want to lose')

  fixture.mode = 'completed'
  await page.getByTestId('ai-composer-submit').click()
  await expect(page.locator('#form-editor-title')).toHaveValue('Generated creation fixture', { timeout: 60_000 })
  expect(fixture.generated).toHaveLength(3)
})

test('mobile AI keeps its action visible and preserves a completed document read and its final credit', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const fixture = await openMockedAi(page)
  await expect(page.getByTestId('ai-composer-submit')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('ai-composer-settings-toggle')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByTestId('ai-style-switch')).toHaveAttribute('data-style', 'classic')
  await page.getByTestId('ai-style-option-focused').click()
  await expect(page.getByTestId('ai-style-switch')).toHaveAttribute('data-source', 'manual')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('ai-composer-mobile.png') })
  await page.getByTestId('ai-composer-prompt').fill('An earlier description')
  await page.locator('#ai-composer-document input[type="file"]').first().setInputFiles({
    name: 'sample-paper.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=', 'base64'),
  })
  await expect(page.getByTestId('ai-document-reading')).toBeVisible()
  await expect(page.getByTestId('ai-composer-submit')).toBeDisabled()
  await expect(page.getByTestId('ai-document-result')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ai-composer-back').click()
  await page.getByTestId('create-method-ai').click()
  await expect(page.getByTestId('ai-document-result')).toBeVisible()
  await expect(page.getByTestId('ai-composer-exhausted')).toBeHidden()
  fixture.mode = 'completed'
  await page.getByTestId('ai-composer-submit').click()
  await expect(page.locator('#form-editor-title')).toHaveValue('Generated creation fixture', { timeout: 60_000 })
  expect(fixture.documentReads).toBe(1)
  expect(fixture.generated[0]).toMatchObject({
    source_completion_id: 77001,
    generation_params: { presentation_style: 'focused', presentation_style_source: 'author' },
  })
})

test('the AI composer starts on רציף, follows an explicit request and lets the author overrule it', async ({ page }) => {
  await leaveRetiredStylePreference(page)
  await page.setViewportSize({ width: 320, height: 640 })
  const fixture = await openMockedAi(page)
  const styleSwitch = page.getByTestId('ai-style-switch')
  await expect(styleSwitch).toHaveAttribute('data-style', 'classic')
  await expect(styleSwitch).toBeInViewport()

  await page.getByTestId('ai-composer-prompt').fill('שאלון משוב קצר, שאלה אחת בכל פעם')
  await expect(styleSwitch).toHaveAttribute('data-style', 'focused')
  await expect(page.getByTestId('ai-style-detected')).toHaveText(he.forms.create.ai.composer.style.detected)
  await expectNoHorizontalOverflow(page)

  await page.getByTestId('ai-style-option-classic').click()
  await expect(styleSwitch).toHaveAttribute('data-source', 'manual')
  await expect(page.getByTestId('ai-style-detected')).toBeEmpty()
  await page.getByTestId('ai-composer-submit').click()
  await expect.poll(() => fixture.generated.length).toBe(1)
  expect(fixture.generated[0]).toMatchObject({
    generation_params: { presentation_style: 'classic', presentation_style_source: 'author' },
  })
  expect(await page.evaluate(key => localStorage.getItem(key), LEGACY_STYLE_KEY)).toBeNull()
})

test('the AI dialog stays readable and keyboard-accessible across screen and motion preferences', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await openMockedAi(page)
  await page.getByTestId('ai-composer-prompt').fill('A simple registration form.')
  await page.getByTestId('ai-composer-submit').click()
  const overlay = page.getByTestId('ai-generation-overlay')
  await expect(overlay).toBeFocused()
  await page.keyboard.press('Tab')
  const cancel = page.getByTestId('ai-generation-overlay-cancel')
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(cancel).toBeFocused()
  await expect(overlay.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow')
  await expect(overlay.locator('.ai-mark__halo')).toHaveCSS('animation-name', 'none')
  await expect(overlay).toHaveCSS('color-scheme', 'dark')
  // Full-bleed brand scene: it owns the viewport rather than floating a card in it.
  const scene = await overlay.boundingBox()
  expect(scene?.width).toBe(320)
  expect(scene?.height).toBe(568)
  // The narration must fit the short viewport without the footer covering it.
  const stage = await overlay.locator('.ai-stage').boundingBox()
  const footer = await overlay.locator('.ai-footer').boundingBox()
  expect(stage?.y).toBeGreaterThanOrEqual(0)
  expect(stage && footer && stage.y + stage.height).toBeLessThanOrEqual(footer!.y + 1)
  await page.screenshot({ path: testInfo.outputPath('ai-dialog-mobile.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
  await expect(overlay.locator('.ai-mark__halo')).toHaveCSS('animation-duration', '4.8s')
  await page.screenshot({ path: testInfo.outputPath('ai-dialog-desktop.png') })
  await cancel.press('Enter')
  await expect(overlay).toBeHidden()
  await expect(page.getByTestId('ai-composer-prompt')).toBeFocused()
  await expectNoHorizontalOverflow(page)
})

test.describe('editor interactions', () => {
  test.use({ hasTouch: true, viewport: { width: 1440, height: 1000 } })

  test('focused navigation preferences save and remain reversible without mount-time changes', async ({ page }) => {
    await startFocusedBlank(page)
    await expect(page.locator('#form-editor-title')).toBeVisible({ timeout: 60_000 })
    await dismissTour(page)
    const title = `Focused preferences ${Date.now()}`
    const form = await saveNewDraft(page, title)
    await page.getByRole('radio', { name: he.editor.tabs.design, exact: true }).click()
    const arrows = page.locator('[id="settings.navigation_arrows"]')
    await expect(arrows).toHaveAttribute('aria-checked', 'true')
    await arrows.click()
    await expect(arrows).toHaveAttribute('aria-checked', 'false')
    const updatedResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/open/forms/${form.id}` && response.request().method() === 'PUT')
    await pressEditorShortcut(page, 's')
    const updated = await updatedResponse
    expect(updated.ok()).toBeTruthy()
    expect(updated.request().postDataJSON().settings.navigation_arrows).toBe(false)

    await page.reload()
    await expect(page.locator('#form-editor-title')).toHaveValue(title, { timeout: 60_000 })
    await page.getByRole('radio', { name: he.editor.tabs.design, exact: true }).click()
    await expect(arrows).toHaveAttribute('aria-checked', 'false')
    await arrows.click()
    await expect(arrows).toHaveAttribute('aria-checked', 'true')
    await pressEditorShortcut(page, 'z')
    await expect(arrows).toHaveAttribute('aria-checked', 'false')
  })

  test('rename, keyboard moves, dragging and touch controls keep one coherent saved form', async ({ page, context }) => {
    await openChooser(page)
    await page.getByTestId('create-method-contact').click()
    await expect(page.locator('#form-editor-title')).toBeVisible({ timeout: 60_000 })
    await dismissTour(page)
    const form = await saveNewDraft(page, `Field interactions ${Date.now()}`)
    const list = page.locator('[data-tour="fields-list"]')
    const addAnchor = page.locator('[data-tour="add-field"]')
    await expect(addAnchor).toHaveCount(1)
    await expect(addAnchor).toHaveClass(/ff-add-cta/)
    await expect(addAnchor).toBeInViewport({ ratio: 1 })
    const original = list.locator('[data-field-index="1"]')
    await original.locator('[role="button"]').click()
    await original.locator('input').fill('')
    await original.locator('input').pressSequentially('Renamed field with spaces')
    await original.locator('input').press('Enter')
    const renamed = list.getByRole('listitem').filter({ hasText: 'Renamed field with spaces' })
    await expect(renamed.locator('[role="button"]')).toBeFocused()
    await renamed.locator('[role="button"]').click()
    await original.locator('input').fill('Discard this name')
    await original.locator('input').press('Escape')
    await expect(renamed.locator('[role="button"]')).toHaveText('Renamed field with spaces')

    await renamed.locator('.field-settings-button').click()
    const grip = renamed.locator('.field-drag-handle')
    await grip.focus()
    await grip.press('ArrowDown')
    await expect(renamed).toHaveAttribute('data-field-index', '2')
    await expect(grip).toBeFocused()
    await expect(renamed.locator('.field-settings-button')).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('radio', { name: he.editor.tabs.design, exact: true }).click()
    await expect(list).toHaveCount(0)
    await page.getByRole('radio', { name: he.editor.tabs.design, exact: true }).focus()
    await pressEditorShortcut(page, 'z')
    await expect(page.locator('input#name')).toHaveCount(1)
    await expect(page.locator('input#name')).toHaveValue('Renamed field with spaces')
    await page.getByRole('radio', { name: he.editor.tabs.build, exact: true }).click()
    await expect(renamed).toHaveAttribute('data-field-index', '1')
    await expect(renamed.locator('.field-settings-button')).toHaveAttribute('aria-expanded', 'true')
    await pressEditorShortcut(page, 'Shift+z')
    await expect(page.locator('input#name')).toHaveCount(1)
    await expect(page.locator('input#name')).toHaveValue('Renamed field with spaces')
    await expect(renamed).toHaveAttribute('data-field-index', '2')

    await grip.dragTo(list.getByRole('listitem').first(), { targetPosition: { x: 20, y: 5 } })
    await expect(renamed).toHaveAttribute('data-field-index', '0')
    await page.locator('.editor-add-button').click()
    const search = page.getByRole('textbox', { name: he.editor.field_panel.search_placeholder, exact: true })
    await search.fill('אימייל')
    await search.press('ArrowDown')
    const option = page.locator('button[data-block-index="0"]')
    await expect(option).toBeFocused()
    await option.press('Enter')
    await expect(list.getByRole('listitem')).toHaveCount(5)

    await page.setViewportSize({ width: 1440, height: 420 })
    await expect(addAnchor).toHaveCount(1)
    await expect(addAnchor).not.toHaveClass(/ff-add-cta/)
    await expect(addAnchor).toBeInViewport({ ratio: 1 })
    await addAnchor.click()
    await expect(search).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 1000 })
    await expect(addAnchor).toHaveCount(1)
    await expect(addAnchor).toHaveClass(/ff-add-cta/)
    await expect(addAnchor).toBeInViewport({ ratio: 1 })

    const updatedResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/open/forms/${form.id}` && response.request().method() === 'PUT')
    await pressEditorShortcut(page, 's')
    expect((await updatedResponse).ok()).toBeTruthy()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await expect(renamed).toBeVisible({ timeout: 60_000 })
    const gripBox = await grip.boundingBox()
    expect(gripBox?.width).toBeGreaterThanOrEqual(36)
    expect(gripBox?.height).toBeGreaterThanOrEqual(36)
    const target = await list.getByRole('listitem').nth(1).boundingBox()
    if (!gripBox || !target) throw new Error('The mobile drag controls are not laid out.')
    const x = gripBox.x + gripBox.width / 2
    const startY = gripBox.y + gripBox.height / 2
    const endY = target.y + target.height - 4
    const touch = await context.newCDPSession(page)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: startY }] })
    for (let step = 1; step <= 10; step++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: startY + (endY - startY) * step / 10 }] })
      await page.waitForTimeout(40)
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await touch.detach()
    await expect(renamed).toHaveAttribute('data-field-index', '1')
    await renamed.getByRole('button', { name: he.editor.form_field.hide_field, exact: true }).tap()
    await expect(renamed.getByRole('button', { name: he.editor.form_field.show_field, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await renamed.getByRole('button', { name: he.editor.form_field.show_field, exact: true }).tap()
    await expectNoHorizontalOverflow(page)
  })
})
