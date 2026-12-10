import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(180_000)
test.use({ actionTimeout: 15_000, navigationTimeout: 60_000, reducedMotion: 'reduce' })

function localOrigin(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must identify the assigned isolated stack`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error(`${name} must be a loopback HTTP URL`)
  }
  return url.origin
}

const ui = localOrigin(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
const api = localOrigin(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
const accounts: Array<{ headers: Record<string, string>; userId: number }> = []

function completionFixture(userId: number, source: 'description' | 'document' | 'cleanup') {
  if (!Number.isSafeInteger(userId)) throw new Error('A synthetic registered user is required')
  const output = execFileSync(process.env.PLAYWRIGHT_PHP_BIN || 'php', [
    'artisan', 'tinker', '--env=codex', '--execute',
    String.raw`
      if (!app()->environment('codex')
        || config('app.url') !== getenv('PLAYWRIGHT_API_BASE_URL')
        || !str_starts_with(DB::connection()->getDatabaseName(), 'opnform_codex_')) {
        throw new RuntimeException('Only the assigned isolated database may contain these fixtures.');
      }
      $user = \App\Models\User::findOrFail(${userId});
      if (!str_ends_with($user->email, '@example.test')) {
        throw new RuntimeException('Synthetic accounts only.');
      }
      if ('${source}' === 'cleanup') {
        \App\Models\Forms\AI\AiFormCompletion::where('user_id', $user->id)
          ->where('context->e2e_fixture', 'welcome-first-form')->delete();
      } else {
        $ids = DB::transaction(function () use ($user) {
          $attributes = [
            'user_id' => $user->id, 'form_prompt' => 'Synthetic welcome fixture',
            'status' => 'completed', 'ip' => '127.0.0.1',
            'context' => ['e2e_fixture' => 'welcome-first-form'],
          ];
          $document = \App\Models\Forms\AI\AiFormCompletion::create(
            $attributes + ['type' => 'form_document']
          );
          $form = \App\Models\Forms\AI\AiFormCompletion::create(
            $attributes + [
              'type' => 'form',
              'source_completion_id' => '${source}' === 'document' ? $document->id : null,
            ]
          );
          return ['document' => $document->id, 'form' => $form->id];
        });
        echo json_encode($ids, JSON_THROW_ON_ERROR);
      }
    `,
  ], {
    cwd: fileURLToPath(new URL('../../../api', import.meta.url)),
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, APP_ENV: 'codex' },
  })
  if (source === 'cleanup') return null
  const ids = JSON.parse(output.trim())
  expect(Number.isSafeInteger(ids.document) && Number.isSafeInteger(ids.form)).toBe(true)
  return ids
}

test.beforeAll(async ({ request }) => {
  const flags = await request.get(`${api}/content/feature-flags`)
  expect(flags.ok()).toBeTruthy()
  // Form saves can also invoke AI spam checks outside the browser's mocks.
  expect((await flags.json()).ai_features,
    'Use an isolated API without OPEN_AI_API_KEY; this suite supplies synthetic AI responses.',
  ).toBe(false)
})

test.beforeEach(async ({ page }) => {
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER).toBe('1')
  await page.context().route('**/*', route => [ui, api].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))
  await page.addLocatorHandler(
    page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }),
    locator => locator.click(),
  )
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())
})

test.afterEach(async ({ page, request }) => {
  await page.close()
  for (const { headers, userId } of accounts.splice(0)) {
    completionFixture(userId, 'cleanup')
    const deleted = await request.delete(`${api}/user`, { headers })
    expect(deleted.ok(), 'The synthetic local account must be cleaned up').toBeTruthy()
  }
})

async function register(page: Page) {
  const form = page.locator('form').filter({ has: page.locator('input[name="email"]') })
  await expect(form).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
  await page.locator('input[name="email"]').fill(`welcome-${randomUUID()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת התחלה')
  await page.locator('input[name="password"]').fill('Welcome-Synthetic-006!')
  const responsePromise = page.waitForResponse(response =>
    response.url() === `${api}/register` && response.request().method() === 'POST')
  await form.locator('button[type="submit"]').click()
  const response = await responsePromise
  expect(response.ok(), await response.text()).toBeTruthy()
  const { token, user } = await response.json()
  expect(user.email_verified_at).toBeFalsy()
  expect(Boolean(user.admin || user.moderator || user.template_editor)).toBe(false)
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  accounts.push({ headers, userId: user.id })
  await expect(page).toHaveURL(/\/welcome(?:\?|$)/, { timeout: 60_000 })
  return { headers, userId: user.id }
}

async function saveDraft(page: Page) {
  const createdResponse = page.waitForResponse(response =>
    response.url() === `${api}/open/forms` && response.request().method() === 'POST')
  const modifier = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta' : 'Control')
  await page.keyboard.press(`${modifier}+s`)
  const created = await createdResponse
  expect(created.ok(), await created.text()).toBeTruthy()
  const { form, users_first_form: isFirstForm } = await created.json()
  expect(isFirstForm).toBe(true)
  expect(form.visibility).toBe('draft')
  await expect(page).toHaveURL(`${ui}/forms/${form.slug}/edit`, { timeout: 60_000 })
  return form
}

async function checkAiHandoff(
  page: Page,
  request: APIRequestContext,
  testInfo: TestInfo,
  source: 'description' | 'document',
) {
  await page.setViewportSize({ width: 390, height: 844 })
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const generated: Array<{ form_prompt: string }> = []
  let completionIds = { document: 0, form: 0 }
  let documentReads = 0
  const documentPrompt = 'Create the name field from this sample form.'

  await page.route(/\/content\/feature-flags(?:\?.*)?$/, async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), ai_features: true } })
  })
  // Only generation responses are synthetic. Real owned completion rows let
  // the unmodified first-save endpoint validate and attach its provenance.
  await page.route(/\/forms\/ai\//, async route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/usage')) {
      return route.fulfill({ json: { ai_usage: { limit: 5, used: 0, remaining: 5 } } })
    }
    if (path.endsWith('/read-document')) {
      documentReads++
      return route.fulfill({ json: { ai_form_completion_id: completionIds.document } })
    }
    if (path.endsWith(`/${completionIds.document}`)) {
      return route.fulfill({ json: { ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({
          document: { title: 'Sample form', fields: [{ label: 'Name', type: 'text' }] },
          form_prompt: documentPrompt,
        }),
      } } })
    }
    if (path.endsWith('/generate')) {
      generated.push(route.request().postDataJSON())
      return route.fulfill({ json: { ai_form_completion_id: completionIds.form } })
    }
    if (path.endsWith(`/${completionIds.form}`)) {
      return route.fulfill({ json: { ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({
          title: 'Welcome generation fixture',
          properties: [{ id: 'welcome-name', name: 'שם מלא', type: 'text', required: false }],
        }),
      } } })
    }
    return route.fulfill({ status: 501, json: { message: 'Unexpected local AI fixture request' } })
  })

  // /home is client-rendered, so the flag request can be intercepted without
  // patching SSR payloads or enabling a real AI provider in the local API.
  await page.goto(`${ui}/home`)
  await page.locator('a[href="/register"]').first().click()

  let releaseWorkspace: () => void = () => {}
  const workspaceReady = new Promise<void>(resolve => { releaseWorkspace = resolve })
  await page.route(/\/open\/workspaces(?:\?.*)?$/, async route => {
    await workspaceReady
    await route.continue()
  })

  try {
    const { headers, userId } = await register(page)
    completionIds = completionFixture(userId, source)
    await expect(page.getByTestId('welcome-composer')).toBeVisible()
    await expect(page.getByTestId('welcome-composer-submit')).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId('welcome-start-template')).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId('welcome-start-blank')).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    await page.screenshot({ path: testInfo.outputPath('welcome-mobile.png'), fullPage: true })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.screenshot({ path: testInfo.outputPath('welcome-desktop.png'), fullPage: true })
    if (source === 'description') {
      await page.getByTestId('welcome-idea-registration').click()
      await page.getByTestId('welcome-composer-submit').click()
    } else {
      await page.locator('input[type="file"]').first().setInputFiles({
        name: 'welcome-example.png',
        mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=', 'base64'),
      })
    }
    await expect(page.getByTestId('ai-composer-workspace-loading')).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId('ai-composer-locked')).toHaveCount(0)
    expect(generated).toEqual([])

    releaseWorkspace()
    if (source === 'document') {
      await expect(page.getByTestId('ai-composer-prompt')).toHaveValue(documentPrompt, { timeout: 60_000 })
      expect(documentReads).toBe(1)
      expect(generated).toEqual([])
      await page.getByTestId('ai-composer-submit').click()
    }
    await expect(page.locator('#form-editor-title')).toHaveValue('Welcome generation fixture', { timeout: 60_000 })
    expect(generated).toHaveLength(1)
    expect(generated[0].form_prompt).toBe(source === 'document'
      ? documentPrompt
      : he.forms.create.ai.composer.ideas.registration.prompt)
    if (source === 'document') {
      expect(generated[0]).toMatchObject({ source_completion_id: completionIds.document })
    }
    const form = await saveDraft(page)
    await page.reload()
    await expect(page.locator('#form-editor-title')).toHaveValue('Welcome generation fixture', { timeout: 60_000 })
    const persisted = await request.get(`${api}/open/forms/${form.slug}`, { headers })
    expect(persisted.ok()).toBeTruthy()
    expect(await persisted.json()).toMatchObject({
      title: 'Welcome generation fixture',
      visibility: 'draft',
      properties: [expect.objectContaining({ id: 'welcome-name', name: 'שם מלא' })],
    })
    const completion = await request.get(`${api}/forms/ai/${completionIds.form}`, { headers })
    expect(completion.ok()).toBeTruthy()
    expect((await completion.json()).ai_form_completion.form_id).toBe(form.id)
    expect(pageErrors).toEqual([])
  } finally {
    releaseWorkspace()
  }
}

test('a new account keeps its welcome description while its workspace loads', async ({ page, request }, testInfo) => {
  await checkAiHandoff(page, request, testInfo, 'description')
})

test('a new account keeps its welcome document while its workspace loads', async ({ page, request }, testInfo) => {
  await checkAiHandoff(page, request, testInfo, 'document')
})

test('a new unverified account can start manually and save a private first draft', async ({ page, request }) => {
  await page.goto(`${ui}/register`)
  const { headers } = await register(page)
  await page.getByTestId('welcome-start-blank').click()
  await expect(page.locator('#form-editor-title')).toBeVisible({ timeout: 60_000 })
  const title = `Welcome manual ${randomUUID()}`
  await page.locator('#form-editor-title').fill(title)
  const form = await saveDraft(page)

  await page.reload()
  await expect(page.locator('#form-editor-title')).toHaveValue(title, { timeout: 60_000 })
  const persisted = await request.get(`${api}/open/forms/${form.slug}`, { headers })
  expect(persisted.ok()).toBeTruthy()
  expect(await persisted.json()).toMatchObject({ title, visibility: 'draft' })
})

test('a template selected before signup survives onboarding and blocked publication keeps the draft', async ({ page, request }) => {
  await page.goto(`${ui}/register?template=restaurant-table-request-form-template&ref=welcome_regression`)
  const { headers } = await register(page)
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.locator('#form-editor-title')).toHaveValue('טופס בקשת שולחן במסעדה', { timeout: 60_000 })
  const form = await saveDraft(page)

  const publishedResponse = page.waitForResponse(response =>
    response.url() === `${api}/open/forms/${form.id}` && response.request().method() === 'PUT')
  await page.getByTestId('save-form-button').click()
  const publication = await publishedResponse
  expect([200, 403]).toContain(publication.status())
  await expect(page).toHaveURL(`${ui}/forms/${form.slug}/edit`)
  const persisted = await request.get(`${api}/open/forms/${form.slug}`, { headers })
  expect(persisted.ok()).toBeTruthy()
  expect(await persisted.json()).toMatchObject({ visibility: 'draft' })
})
