import { expect, test, errors, type BrowserContext, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(120_000)
test.use({ actionTimeout: 15_000, navigationTimeout: 60_000 })

const dashboard = he.dashboard
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3100'
const apiBaseURL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const formsEndpoint = /\/open\/workspaces\/[^/]+\/forms(?:\?.*)?$/
let storageState: Awaited<ReturnType<BrowserContext['storageState']>>
let ownedFixture: {
  headers: Record<string, string>
  workspaceId: number
  form: { id: number; slug: string }
  folderId?: number
} | undefined

test.beforeAll(async ({ browser }) => {
  if ([baseURL, apiBaseURL].some(url => !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))) {
    throw new Error('This suite requires the isolated, seeded local Formy stack.')
  }
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  await page.goto('/login')
  await page.locator('input[name="email"]').waitFor({ timeout: 60_000 })
  await page.waitForLoadState('networkidle')
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await consent.isVisible()) await consent.click()
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 })
  await page.getByTestId('dashboard-form-card').first().waitFor({ timeout: 60_000 })
  const skipTour = page.locator('.formy-tour-skip').first()
  await skipTour.waitFor({ state: 'visible', timeout: 3000 })
    .then(() => skipTour.click())
    .catch((error) => {
      if (!(error instanceof errors.TimeoutError)) throw error
    })
  storageState = await context.storageState()
  await context.close()
})

test.beforeEach(async ({ context }) => {
  await context.addCookies(storageState.cookies)
  await context.addInitScript((origins) => {
    for (const entry of origins) {
      if (entry.origin !== window.location.origin) continue
      for (const item of entry.localStorage) localStorage.setItem(item.name, item.value)
    }
  }, storageState.origins)
})

test.afterEach(async ({ request }) => {
  const fixture = ownedFixture
  ownedFixture = undefined
  if (!fixture) return
  const { form, headers, workspaceId, folderId } = fixture
  try {
    const deleted = await request.delete(`${apiBaseURL}/open/forms/${form.id}`, { headers })
    expect([200, 404]).toContain(deleted.status())
    const purged = await request.delete(`${apiBaseURL}/open/forms/${form.slug}/force`, { headers })
    expect(purged.ok()).toBeTruthy()
  } finally {
    if (folderId) {
      const removed = await request.delete(`${apiBaseURL}/open/workspaces/${workspaceId}/folders/${folderId}`, { headers })
      expect([200, 404]).toContain(removed.status())
    }
  }
})

async function openHome(page: Page) {
  await page.goto('/home')
  await expect(page.getByTestId('dashboard-form-card').first()).toBeVisible({ timeout: 60_000 })
}

test('search, status, sorting and filter reset stay in sync with the real API', async ({ page }) => {
  await openHome(page)
  const cards = page.getByTestId('dashboard-form-card')
  const originalCount = await cards.count()
  const initialResponses = await page.getByTestId('dashboard-kpi-submissions').locator('bdi').innerText()

  await page.locator('[data-testid="dashboard-status-tab"][data-tab-value="draft"]').click()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toHaveAttribute('data-status', 'draft')
  await expect(page.getByTestId('dashboard-kpi-submissions').locator('bdi')).toHaveText(initialResponses)

  await page.getByTestId('dashboard-search-input').fill('no-form-matches-this-search')
  await expect(page.getByTestId('dashboard-no-results')).toBeVisible()
  await expect(page.getByTestId('dashboard-empty-state')).toBeHidden()
  await page.getByTestId('dashboard-clear-filters').click()
  await expect(cards).toHaveCount(originalCount)
  await expect(page.getByTestId('dashboard-search-input')).toHaveValue('')

  await page.getByTestId('dashboard-sort-select').click()
  await page.getByRole('option', { name: dashboard.forms.sort.submissions, exact: true }).click()
  await expect(cards.first()).toContainText('Product feedback')
})

test('selection is explicit and is cleared before a different scope is shown', async ({ page }) => {
  await openHome(page)
  await page.getByTestId('dashboard-select-visible').check()
  await expect(page.getByTestId('dashboard-bulk-bar')).toBeVisible()
  await page.locator('[data-testid="dashboard-status-tab"][data-tab-value="draft"]').click()
  await expect(page.getByTestId('dashboard-bulk-bar')).toBeHidden()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(1)
  await expect(page.getByTestId('dashboard-form-card').getByRole('checkbox')).not.toBeChecked()
})

test('grid titles open responses and edit actions still open the editor', async ({ page }) => {
  await openHome(page)
  await page.getByTestId('dashboard-view-grid').click()
  const card = page.getByTestId('dashboard-form-card').filter({ hasText: 'Product feedback' })
  const title = card.getByTestId('form-card-title')
  const responsesPath = await title.getAttribute('href')
  await title.click()
  await expect(page).toHaveURL(new RegExp(`${responsesPath}$`), { timeout: 60_000 })

  await openHome(page)
  await expect(page.getByTestId('dashboard-view-grid')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('dashboard-form-card').filter({ hasText: 'Product feedback' }).getByTestId('form-card-edit').click()
  await expect(page).toHaveURL(/\/forms\/[^/]+\/edit$/, { timeout: 60_000 })
})

test('a form opened from home keeps a working actions menu', async ({ page }) => {
  // Reached from home, the form page can render this menu while home is still
  // fading out, before the form page is in the document. A menu that looked
  // its portal up by `#id` then never mounted, and opening it crashed the page.
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), skip => skip.click())
  await openHome(page)
  await page.getByTestId('dashboard-form-card').filter({ hasText: 'Product feedback' }).getByTestId('form-card-title').click()
  await expect(page).toHaveURL(/\/forms\/[^/]+\/show\//, { timeout: 60_000 })

  await page.getByRole('button', { name: dashboard.form_card.menu_aria.replace('{title}', 'Product feedback'), exact: true }).click()
  await expect(page.getByRole('menuitem', { name: dashboard.form_card.menu.duplicate })).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('favorites persist and sharing copies the actual public URL', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openHome(page)
  const card = page.getByTestId('dashboard-form-card').filter({ hasText: 'Product feedback' })
  const favorite = card.getByTestId('form-card-favorite')
  const wasFavorite = await favorite.getAttribute('aria-pressed')
  await favorite.click()
  await expect(favorite).toHaveAttribute('aria-pressed', wasFavorite === 'true' ? 'false' : 'true')
  await expect(favorite).toBeEnabled()
  await page.reload()
  await expect(favorite).toHaveAttribute('aria-pressed', wasFavorite === 'true' ? 'false' : 'true', { timeout: 60_000 })
  await favorite.click()
  await expect(favorite).toHaveAttribute('aria-pressed', wasFavorite || 'false')

  const responsesPath = await card.getByTestId('form-card-title').getAttribute('href')
  await card.getByTestId('form-card-share').click()
  await expect(card.getByTestId('form-card-share')).toHaveAttribute('aria-label', dashboard.form_card.copied_label)
  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(clipboard).pathname).toBe(responsesPath?.replace('/show/submissions', ''))
})

test('failed initial loading is recoverable and never looks like an empty workspace', async ({ page }) => {
  let fail = true
  await page.route(formsEndpoint, (route) => fail
    ? route.fulfill({ status: 503, json: { message: 'Dashboard test: temporarily unavailable' } })
    : route.continue())
  await page.goto('/home')
  await expect(page.getByTestId('dashboard-load-error')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('dashboard-empty-state')).toBeHidden()
  await expect(page.getByTestId('dashboard-no-results')).toBeHidden()
  fail = false
  await page.getByTestId('dashboard-retry').click()
  await expect(page.getByTestId('dashboard-form-card').first()).toBeVisible()
  await expect(page.getByTestId('dashboard-load-error')).toBeHidden()
})

test('both share entry points report a clipboard failure instead of false success', async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')) },
    })
  })
  await openHome(page)
  const card = page.getByTestId('dashboard-form-card').filter({ hasText: 'Product feedback' })
  await card.getByTestId('form-card-share').click()
  await expect(page.getByText(dashboard.form_card.copy_error, { exact: true })).toHaveCount(1)
  await card.getByRole('button', {
    name: dashboard.form_card.menu_aria.replace('{title}', 'Product feedback'), exact: true,
  }).click()
  await page.getByRole('menuitem', { name: dashboard.form_card.menu.share, exact: true }).click()
  await expect(page.getByText(dashboard.form_card.copy_error, { exact: true })).toHaveCount(2)
  await expect(page.getByText(dashboard.form_card.copied_toast, { exact: true })).toBeHidden()
})

test('workspace lookup errors offer a retry instead of an endless skeleton', async ({ page }) => {
  let fail = true
  await page.route(/\/open\/workspaces(?:\?.*)?$/, route => fail
    ? route.fulfill({ status: 503, json: { message: 'Dashboard test: workspace unavailable' } })
    : route.continue())
  await page.goto('/home')
  const error = page.getByTestId('dashboard-workspace-error')
  await expect(error).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('dashboard-loading-skeletons')).toBeHidden()
  await expect(page.getByTestId('dashboard-empty-state')).toBeHidden()
  fail = false
  await error.getByRole('button').click()
  await expect(page.getByTestId('dashboard-form-card').first()).toBeVisible({ timeout: 60_000 })
  await expect(error).toBeHidden()
})

test('read-only members can view and filter without seeing mutation controls', async ({ page }) => {
  await page.route(/\/open\/workspaces(?:\?.*)?$/, async (route) => {
    const response = await route.fetch()
    const workspaces: Array<{ id: number }> = await response.json()
    await route.fulfill({ response, json: workspaces.map(workspace => ({ ...workspace, is_readonly: true })) })
  })
  await openHome(page)
  await expect(page.getByTestId('dashboard-create-cta')).toBeHidden()
  await expect(page.getByTestId('dashboard-select-visible')).toBeHidden()
  await expect(page.getByTestId('form-card-edit')).toHaveCount(0)
  await expect(page.getByTestId('form-card-favorite')).toHaveCount(0)
  await expect(page.getByTestId('form-card-share').first()).toBeVisible()
  await page.getByTestId('dashboard-search-input').fill('Product feedback')
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(1)
  await page.getByTestId('dashboard-folder-filter').click()
  await expect(page.getByRole('button', { name: dashboard.folders.new, exact: true })).toBeHidden()
})

test('failed refreshes preserve cards and provide an explicit retry', async ({ page }) => {
  await openHome(page)
  const cards = page.getByTestId('dashboard-form-card')
  const count = await cards.count()
  let fail = true
  await page.route(formsEndpoint, route => fail
    ? route.fulfill({ status: 503, json: { message: 'Dashboard test: refresh unavailable' } })
    : route.continue())
  await page.getByTestId('dashboard-refresh').click()
  await expect(page.getByTestId('dashboard-load-error')).toContainText(dashboard.forms.refresh_error, { timeout: 60_000 })
  await expect(cards).toHaveCount(count)
  fail = false
  await page.getByTestId('dashboard-retry').click()
  await expect(page.getByTestId('dashboard-load-error')).toBeHidden()
  await expect(cards).toHaveCount(count)
})

test('a failed next page preserves loaded forms and retries the same page', async ({ page }) => {
  let failNextPage = true
  let payload: { data: Array<{ id: number }>; meta: Record<string, number> } | undefined
  await page.route(formsEndpoint, async (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('page') === '2') {
      if (failNextPage) return route.fulfill({ status: 503, json: { message: 'Dashboard test: next page unavailable' } })
      if (!payload) throw new Error('The next page was requested before the first page.')
      return route.fulfill({
        json: {
          ...payload,
          data: payload.data.slice(2),
          meta: { ...payload.meta, current_page: 2, last_page: 2, total: payload.data.length },
        },
      })
    }
    const response = await route.fetch()
    payload = await response.json()
    if (!payload) throw new Error('Missing first-page payload.')
    await route.fulfill({
      response,
      json: {
        ...payload,
        data: payload.data.slice(0, 2),
        meta: { ...payload.meta, current_page: 1, last_page: 2, total: payload.data.length },
      },
    })
  })
  await openHome(page)
  const cards = page.getByTestId('dashboard-form-card')
  await expect(cards).toHaveCount(2)
  await page.getByTestId('dashboard-load-more').click()
  await expect(page.getByTestId('dashboard-load-error')).toBeVisible({ timeout: 60_000 })
  await expect(cards).toHaveCount(2)
  failNextPage = false
  await page.getByTestId('dashboard-retry').click()
  await expect(cards).toHaveCount(3)
  await expect(page.getByTestId('dashboard-load-more')).toBeHidden()
  await expect(page.getByTestId('dashboard-load-error')).toBeHidden()
})

test('RTL tab keys expose insights, and activity failures can be retried', async ({ page }) => {
  let failActivity = true
  await page.route(/\/open\/workspaces\/[^/]+\/activity(?:\?.*)?$/, (route) => failActivity
    ? route.fulfill({ status: 503, json: { message: 'Dashboard test: activity unavailable' } })
    : route.continue())
  await openHome(page)
  const formsTab = page.getByTestId('dashboard-nav-forms')
  const insightsTab = page.getByTestId('dashboard-nav-insights')
  await formsTab.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(insightsTab).toBeFocused()
  await expect(insightsTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('dashboard-activity-error')).toBeVisible({ timeout: 60_000 })
  failActivity = false
  await page.getByTestId('dashboard-activity-error').getByRole('button').click()
  await expect(page.getByTestId('dashboard-activity').getByRole('listitem').first()).toBeVisible()
  await insightsTab.focus()
  await page.keyboard.press('Home')
  await expect(formsTab).toBeFocused()
  await expect(page.getByTestId('dashboard-form-card').first()).toBeVisible()
})

test('create, import and template entry points are usable', async ({ page }) => {
  await openHome(page)
  await page.getByTestId('home-page').getByRole('button', { name: he.forms.create.import.trigger, exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('combobox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByTestId('dashboard-create-cta').click()
  await expect(page).toHaveURL(/\/forms\/create$/, { timeout: 60_000 })
  await openHome(page)
  await page.getByTestId('home-page').getByRole('link', { name: dashboard.sidebar.templates, exact: true }).click()
  await expect(page).toHaveURL(/\/templates$/, { timeout: 60_000 })
})

test('list and grid fit phone, tablet and desktop widths with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
  await page.route(formsEndpoint, async (route) => {
    const response = await route.fetch()
    const payload = await response.json()
    await route.fulfill({
      response,
      json: {
        ...payload,
        data: payload.data.map((form: Record<string, unknown>, index: number) =>
          index === 0 ? { ...form, views_count: 12000, submissions_count: 120 } : form),
      },
    })
  })
  await openHome(page)
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const view of ['list', 'grid']) {
      await page.getByTestId(`dashboard-view-${view}`).click()
      const bounds = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
        cards: [...document.querySelectorAll('[data-testid="dashboard-form-card"]')].map((card) => {
          const bounds = card.getBoundingClientRect()
          return { left: bounds.left, right: bounds.right, overflow: card.scrollWidth - card.clientWidth }
        }),
      }))
      expect(bounds.document, `${width}px ${view} document width`).toBeLessThanOrEqual(bounds.viewport + 1)
      for (const card of bounds.cards) {
        expect(card.left).toBeGreaterThanOrEqual(0)
        expect(card.right).toBeLessThanOrEqual(width)
        expect(card.overflow, `${width}px ${view} card overflow`).toBeLessThanOrEqual(1)
      }
      await expect(page.getByTestId('dashboard-form-card').first().getByTestId('form-card-title')).toBeVisible()
    }
  }
})

test.describe('touch dashboard controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('folders, tags and bulk changes work together without hidden selections', async ({ page, request }) => {
    const login = await request.post(`${apiBaseURL}/login`, {
      data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
      headers: { Accept: 'application/json' },
    })
    expect(login.ok()).toBeTruthy()
    const headers = { Accept: 'application/json', Authorization: `Bearer ${(await login.json()).token}` }
    const workspaceResponse = await request.get(`${apiBaseURL}/open/workspaces`, { headers })
    expect(workspaceResponse.ok()).toBeTruthy()
    const workspaceId = (await workspaceResponse.json())[0].id
    const title = `Home dashboard regression ${Date.now()}`
    const folderName = `Home folder ${Date.now()}`
    const created = await request.post(`${apiBaseURL}/open/forms`, {
      headers,
      data: {
        title,
        workspace_id: workspaceId,
        visibility: 'draft',
        properties: [{ id: 'home_feedback', name: 'Feedback', type: 'text' }],
        tags: ['home-regression'],
        language: 'he',
        theme: 'default',
        presentation_style: 'classic',
        width: 'centered',
        size: 'md',
        layout_rtl: true,
        border_radius: 'small',
        dark_mode: 'light',
        color: '#3B82F6',
        uppercase_labels: false,
        no_branding: false,
        transparent_background: false,
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const form: { id: number; slug: string } = (await created.json()).form
    ownedFixture = { form, headers, workspaceId }

    await openHome(page)
    const menu = page.getByRole('button', { name: dashboard.sidebar.toggle_menu_aria, exact: true })
    await menu.click()
    await expect(page.locator('aside nav')).toBeVisible()
    await menu.click()
    await expect(page.locator('aside nav')).toBeHidden()

    await page.getByTestId('dashboard-search-input').fill(title)
    const card = page.getByTestId('dashboard-form-card')
    await expect(card).toHaveCount(1)
    await expect(card).toHaveAttribute('data-status', 'draft')

    await page.getByTestId('dashboard-folder-filter').click()
    await page.getByRole('button', { name: dashboard.folders.new, exact: true }).click()
    const folderDialog = page.getByRole('dialog', { name: dashboard.folders.create_title, exact: true })
    await folderDialog.getByRole('textbox', { name: dashboard.folders.name_label, exact: true }).fill(folderName)
    const folderCreated = page.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/folders'))
    await folderDialog.getByRole('button', { name: dashboard.folders.save, exact: true }).click()
    const folderResponse = await folderCreated
    expect(folderResponse.ok()).toBeTruthy()
    ownedFixture.folderId = (await folderResponse.json()).id
    await expect(folderDialog).toBeHidden()

    const bulk = page.getByTestId('dashboard-bulk-bar')
    await page.getByTestId('dashboard-select-visible').check()
    await bulk.getByRole('button', { name: dashboard.bulk.publish, exact: true }).click()
    await expect(card).toHaveAttribute('data-status', 'public')
    await expect(bulk).toBeHidden()

    await page.getByTestId('dashboard-select-visible').check()
    await bulk.getByRole('button', { name: dashboard.bulk.move, exact: true }).click()
    await page.getByRole('dialog', { name: dashboard.move.title, exact: true })
      .getByRole('button', { name: new RegExp(folderName) }).click()
    await expect(bulk).toBeHidden()

    await page.getByTestId('dashboard-folder-filter').click()
    await page.getByRole('button', { name: new RegExp(`${folderName}.*1`) }).click()
    await expect(page.getByTestId('dashboard-remove-filter-folder')).toBeVisible()
    await expect(card).toHaveCount(1)
    await page.getByTestId('dashboard-tag-filter').click()
    await page.getByRole('button', { name: 'home-regression', exact: true }).click()
    await expect(page.getByTestId('dashboard-remove-filter-tag')).toBeVisible()
    await expect(card).toHaveCount(1)

    await page.getByTestId('dashboard-select-visible').check()
    await bulk.getByRole('button', { name: dashboard.bulk.pin, exact: true }).click()
    await expect(card.getByTestId('form-card-favorite')).toHaveAttribute('aria-pressed', 'true')
    await expect(bulk).toBeHidden()
    await page.getByTestId('dashboard-favorites-toggle').click()
    await expect(page.getByTestId('dashboard-remove-filter-folder')).toBeHidden()
    await expect(card).toHaveCount(1)

    await page.getByTestId('dashboard-select-visible').check()
    await bulk.getByRole('button', { name: dashboard.bulk.draft, exact: true }).click()
    await expect(card).toHaveAttribute('data-status', 'draft')
    await expect(bulk).toBeHidden()
    await page.getByTestId('dashboard-select-visible').check()
    await bulk.getByRole('button', { name: dashboard.bulk.trash, exact: true }).click()
    await page.getByRole('region').getByRole('button', { name: dashboard.bulk.trash, exact: true }).click()
    await expect(card).toHaveCount(0)
    await expect(bulk).toBeHidden()
    await expect(page.getByTestId('dashboard-no-results')).toBeVisible()

    await page.getByTestId('dashboard-folder-filter').click()
    const folderRow = page.getByRole('button', { name: new RegExp(folderName) }).locator('..')
    await folderRow.getByRole('button', { name: dashboard.folders.delete, exact: true }).click()
    await expect(folderRow).toBeHidden()
    await page.getByRole('region').getByRole('button', { name: dashboard.folders.delete, exact: true }).click()
    await page.getByTestId('dashboard-folder-filter').click()
    await expect(page.getByRole('button', { name: new RegExp(folderName) })).toBeHidden()
  })
})
