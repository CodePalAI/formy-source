import { expect, test, type APIResponse, type Locator, type Page } from '@playwright/test'
import { setTimeout as delay } from 'node:timers/promises'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(120_000)
test.use({ actionTimeout: 15_000 })

const api = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const copy = he.dashboard
const prefix = `Dashboard E2E ${Date.now()}`
const tag = `dashboard-tag-${Date.now()}`
type TestForm = { id: number; slug: string; title: string }
const forms: TestForm[] = []
let headers: Record<string, string>
let workspaceId: number
let folderId: number | null = null
let browserErrors: string[] = []

async function withRateLimitRetry(send: () => Promise<APIResponse>) {
  let response = await send()
  if (response.status() === 429) {
    const seconds = Number(response.headers()['retry-after'])
    expect(Number.isFinite(seconds) && seconds >= 0 && seconds <= 120).toBe(true)
    await delay((seconds + 1) * 1000)
    response = await send()
  }
  return response
}

async function login(page: Page) {
  await page.goto('/login')
  await expect(page.locator('input[name="email"]')).toBeEnabled({ timeout: 60_000 })
  await page.waitForLoadState('networkidle')
  const consent = page.getByRole('button', { name: /אישור הכול|accept all/i }).first()
  if (await consent.isVisible()) await consent.click()
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 })
  await expect(page.getByTestId('dashboard-form-grid')).toBeVisible({ timeout: 60_000 })
  const skip = page.locator('.formy-tour-skip').first()
  const hasTour = await skip.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)
  if (hasTour) await skip.click()
  await expect(page.locator('.driver-overlay')).toBeHidden()
}

function cardFor(page: Page, form: TestForm) {
  return page.locator(`[data-testid="dashboard-form-card"][data-form-id="${form.id}"]`)
}

async function search(page: Page, title: string) {
  await page.getByTestId('dashboard-search-input').fill(title)
  await expect(page.getByTestId('dashboard-results-count')).not.toHaveText(copy.forms.updating)
}

async function openMenu(card: Locator) {
  await card.locator('button[aria-haspopup="menu"]').click()
}

test.beforeAll(async ({ request }) => {
  const auth = await withRateLimitRetry(() => request.post(`${api}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  }))
  expect(auth.ok()).toBeTruthy()
  headers = { Accept: 'application/json', Authorization: `Bearer ${(await auth.json()).token}` }
  const workspaces = await withRateLimitRetry(() => request.get(`${api}/open/workspaces`, { headers }))
  expect(workspaces.ok()).toBeTruthy()
  workspaceId = (await workspaces.json())[0].id

  for (let i = 0; i < 12; i++) {
    const response = await withRateLimitRetry(() => request.post(`${api}/open/forms`, {
      headers,
      data: {
        title: `${prefix} ${String(i + 1).padStart(2, '0')}`,
        workspace_id: workspaceId, visibility: 'draft',
        properties: [{ id: 'dashboard_name', name: 'Full name', type: 'text', hidden: false, required: false }],
        language: 'he', theme: 'default', presentation_style: 'classic',
        width: 'centered', size: 'md', layout_rtl: true, border_radius: 'small',
        dark_mode: 'light', color: '#3B82F6', transparent_background: false,
        uppercase_labels: false, no_branding: false, re_fillable: false,
        re_fill_button_text: 'Fill Again', submitted_text: 'Thanks!',
        max_submissions_reached_text: 'This form has reached its response limit.',
        editable_submissions_button_text: 'Edit submission', auto_save: true,
        can_be_indexed: true, use_captcha: false, captcha_provider: 'recaptcha',
        seo_meta: {}, settings: {}, analytics: [], tags: i === 0 ? [tag] : [],
      },
    }))
    expect(response.ok(), (await response.text()).slice(0, 500)).toBeTruthy()
    forms.push((await response.json()).form)
  }
})

test.beforeEach(async ({ page, request }) => {
  const budget = await withRateLimitRetry(() => request.get(`${api}/open/workspaces/${workspaceId}/forms?per_page=1`, { headers }))
  expect(budget.ok()).toBeTruthy()
  // Leave room for a full browser flow without disabling the real API limiter.
  if (Number(budget.headers()['x-ratelimit-remaining']) < 45) {
    const wait = Number(budget.headers()['x-ratelimit-reset']) * 1000 - Date.now() + 1000
    if (wait > 0) await delay(wait)
  }
  browserErrors = []
  page.on('pageerror', error => browserErrors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
})

test.afterEach(() => {
  expect(browserErrors).toEqual([])
})

test.afterAll(async ({ request }) => {
  for (const form of forms) {
    const trashed = await withRateLimitRetry(() => request.delete(`${api}/open/forms/${form.id}`, { headers }))
    expect.soft([200, 204, 404]).toContain(trashed.status())
    const removed = await withRateLimitRetry(() => request.delete(`${api}/open/forms/${form.slug}/force`, { headers }))
    expect.soft(removed.ok(), `Cleanup of form ${form.id}: HTTP ${removed.status()}`).toBeTruthy()
  }
  if (folderId !== null) {
    const removed = await withRateLimitRetry(() => request.delete(`${api}/open/workspaces/${workspaceId}/folders/${folderId}`, { headers }))
    expect(removed.ok()).toBeTruthy()
  }
})

test('search, pagination, complete tags, and insights agree', async ({ page }) => {
  const overview = await page.getByTestId('dashboard-kpis').innerText()
  await search(page, prefix)
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(10)
  await expect(page.getByTestId('dashboard-results-count')).toContainText('12')
  await page.getByTestId('dashboard-load-more').click()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(12)
  const ids = await page.getByTestId('dashboard-form-card').evaluateAll(cards => cards.map(card => card.getAttribute('data-form-id')))
  expect(new Set(ids).size).toBe(12)
  expect(await page.getByTestId('dashboard-kpis').innerText()).toBe(overview)

  await page.locator('[data-testid="dashboard-status-tab"][data-tab-value="public"]').click()
  await expect(page.getByTestId('dashboard-no-results')).toBeVisible()
  await page.locator('[data-testid="dashboard-status-tab"][data-tab-value="draft"]').click()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(10)
  for (const sort of ['created', 'submissions'] as const) {
    await page.getByTestId('dashboard-sort-select').click()
    await page.getByRole('option', { name: copy.forms.sort[sort], exact: true }).click()
    await expect(page.getByTestId('dashboard-sort-select')).toContainText(copy.forms.sort[sort])
    await expect(page.getByTestId('dashboard-form-card').first()).toHaveAttribute('data-form-id', String(forms[11].id))
  }
  await expect(cardFor(page, forms[0])).toHaveCount(0)
  await page.getByTestId('dashboard-tag-filter').click()
  await page.getByRole('button', { name: tag, exact: true }).click()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(1)
  await expect(cardFor(page, forms[0])).toBeVisible()
  await page.getByTestId('dashboard-clear-filters').click()
  await page.getByTestId('dashboard-nav-insights').click()
  await expect(page.getByTestId('dashboard-response-trend').locator('li')).toHaveCount(7)
  await expect(page.getByTestId('dashboard-activity')).toBeVisible()
  await expect(page.getByTestId('dashboard-activity-error')).toHaveCount(0)
})

test('rename, publish, copy, and favorites work without leaving the dashboard', async ({ page, context }) => {
  const form = forms[0]
  await search(page, form.title)
  const card = cardFor(page, form)
  await expect(card).toBeVisible()
  await openMenu(card)
  await page.getByRole('menuitem', { name: copy.form_card.menu.rename, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: copy.form_row.actions.rename })
  form.title = `${form.title} renamed`
  await dialog.getByLabel(copy.form_card.name_label).fill(form.title)
  await dialog.getByRole('button', { name: he.common.save, exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(card.getByRole('heading')).toHaveText(form.title)

  await openMenu(card)
  await page.getByRole('menuitem', { name: copy.form_row.actions.publish, exact: true }).click()
  await expect(card).toHaveAttribute('data-status', 'public')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
  await card.getByRole('button', { name: copy.form_card.menu.share, exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(form.slug)

  const pinned = page.waitForResponse(response =>
    response.url().endsWith(`/open/forms/${form.id}/pin`) && response.request().method() === 'PATCH')
  await card.getByRole('button', { name: copy.favorites.add }).click()
  expect((await pinned).ok()).toBeTruthy()
  await expect(card.getByRole('button', { name: copy.favorites.remove })).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('dashboard-favorites-toggle').click()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(1)
  await card.getByRole('button', { name: copy.favorites.remove }).click()
  await expect(page.getByTestId('dashboard-no-results')).toBeVisible()
  await page.getByTestId('dashboard-clear-filters').click()
  await search(page, form.title)
  await openMenu(card)
  await page.getByRole('menuitem', { name: copy.form_row.actions.unpublish, exact: true }).click()
  await expect(card).toHaveAttribute('data-status', 'draft')
})

test('grid titles open responses and mobile layouts keep titles and actions usable', async ({ page }, testInfo) => {
  const form = forms[2]
  await search(page, form.title)
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(1)
  await page.getByTestId('dashboard-view-grid').click()
  await expect(page.getByTestId('dashboard-view-grid')).toHaveAttribute('aria-pressed', 'true')
  const heading = await cardFor(page, form).getByRole('heading').boundingBox()
  expect(heading).not.toBeNull()
  if (!heading) throw new Error('The form title is not visible')
  await page.mouse.click(heading.x + heading.width / 2, heading.y + heading.height / 2)
  await expect(page).toHaveURL(new RegExp(`/forms/${form.slug}/show/submissions`), { timeout: 60_000 })

  await page.goto('/home')
  await search(page, form.title)
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    for (const view of ['list', 'grid']) {
      await page.getByTestId(`dashboard-view-${view}`).click()
      await expect(page.getByTestId(`dashboard-view-${view}`)).toHaveAttribute('aria-pressed', 'true')
      const card = cardFor(page, form)
      await expect(card.getByRole('heading')).toHaveText(form.title)
      await expect(card.getByText(copy.forms.stats.submissions, { exact: true })).toBeVisible()
      await expect(card.getByText(copy.forms.stats.views, { exact: true })).toBeVisible()
      await expect(card.getByRole('button', { name: copy.form_card.menu.share, exact: true })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId('dashboard-view-list').click()
  await testInfo.attach('mobile-dashboard', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
})

test('folder management and bulk moves preserve selection boundaries', async ({ page }) => {
  const folderName = `${prefix} folder`
  await page.getByTestId('dashboard-folder-filter').click()
  await page.getByRole('button', { name: copy.folders.new, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: copy.folders.create_title })
  await dialog.getByLabel(copy.folders.name_label).fill(folderName)
  const created = page.waitForResponse(response =>
    response.url().endsWith(`/open/workspaces/${workspaceId}/folders`) && response.request().method() === 'POST')
  await dialog.getByRole('button', { name: copy.folders.save, exact: true }).click()
  const response = await created
  expect(response.ok()).toBeTruthy()
  folderId = (await response.json()).id
  await expect(dialog).toBeHidden()

  await search(page, prefix)
  await page.getByTestId('dashboard-load-more').click()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(12)
  for (const form of [forms[2], forms[3]]) {
    await cardFor(page, form).getByRole('checkbox').check()
  }
  await expect(page.getByTestId('dashboard-bulk-bar')).toBeVisible()
  await page.getByTestId('dashboard-bulk-bar').getByRole('button', { name: copy.bulk.move, exact: true }).click()
  await page.getByRole('dialog', { name: copy.move.title }).getByRole('button', { name: new RegExp(folderName) }).click()
  await expect(page.getByTestId('dashboard-bulk-bar')).toBeHidden()

  await page.getByTestId('dashboard-folder-filter').click()
  await page.getByRole('button', { name: new RegExp(folderName) }).click()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(2)
  await page.getByRole('checkbox', { name: copy.bulk.select_visible, exact: true }).check()
  await page.getByTestId('dashboard-search-input').fill('no matching title')
  await expect(page.getByTestId('dashboard-bulk-bar')).toBeHidden()
  await expect(page.getByTestId('dashboard-no-results')).toBeVisible()
  await page.getByTestId('dashboard-clear-filters').click()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(10)

  await page.getByTestId('dashboard-folder-filter').click()
  let folderRow = page.getByRole('button', { name: new RegExp(folderName) }).locator('..')
  await folderRow.hover()
  await folderRow.getByRole('button', { name: copy.folders.rename, exact: true }).click()
  const editDialog = page.getByRole('dialog', { name: copy.folders.edit_title })
  const renamed = `${folderName} renamed`
  await editDialog.getByLabel(copy.folders.name_label).fill(renamed)
  await editDialog.getByRole('button', { name: copy.folders.save, exact: true }).click()
  await expect(editDialog).toBeHidden()

  await page.getByTestId('dashboard-folder-filter').click()
  folderRow = page.getByRole('button', { name: new RegExp(renamed) }).locator('..')
  await folderRow.hover()
  await folderRow.getByRole('button', { name: copy.folders.delete, exact: true }).click()
  await expect(folderRow).toBeHidden()
  const removed = page.waitForResponse(response =>
    response.url().endsWith(`/folders/${folderId}`) && response.request().method() === 'DELETE')
  await page.getByRole('button', { name: copy.folders.delete, exact: true }).click()
  expect((await removed).ok()).toBeTruthy()
  folderId = null
  await search(page, forms[2].title)
  await expect(cardFor(page, forms[2])).toBeVisible()
})

test('failed form requests show a retry instead of pretending the workspace is empty', async ({ page }) => {
  const pattern = `**/open/workspaces/${workspaceId}/forms?*`
  await page.route(pattern, route => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Temporarily unavailable' }),
    headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true' },
  }))
  await page.getByTestId('dashboard-search-input').fill(prefix)
  await expect(page.getByTestId('dashboard-load-error')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('dashboard-empty-state')).toHaveCount(0)
  await page.unroute(pattern)
  await page.getByTestId('dashboard-retry').click()
  await expect(page.getByTestId('dashboard-load-error')).toBeHidden()
  await expect(page.getByTestId('dashboard-form-card')).toHaveCount(10)
})

test('duplicate and trash actions update the list while keeping deleted forms recoverable', async ({ page, request }) => {
  await search(page, forms[4].title)
  const card = cardFor(page, forms[4])
  await expect(card).toBeVisible()
  await openMenu(card)
  const duplicated = page.waitForResponse(response =>
    response.url().endsWith(`/open/forms/${forms[4].id}/duplicate`) && response.request().method() === 'POST')
  await page.getByRole('menuitem', { name: copy.form_card.menu.duplicate, exact: true }).click()
  const response = await duplicated
  expect(response.ok()).toBeTruthy()
  const duplicate: TestForm = (await response.json()).new_form
  forms.push(duplicate)
  await expect(page).toHaveURL(new RegExp(`/forms/${duplicate.slug}/show`), { timeout: 60_000 })

  await page.goto('/home')
  await search(page, duplicate.title)
  await expect(cardFor(page, duplicate)).toBeVisible()
  await openMenu(cardFor(page, duplicate))
  await page.getByRole('menuitem', { name: copy.form_card.menu.trash, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: copy.form_card.delete_modal.title })
  await dialog.getByRole('button', { name: copy.form_card.delete_modal.confirm, exact: true }).click()
  await expect(cardFor(page, duplicate)).toHaveCount(0)
  await expect(dialog).toBeHidden()
  const trash = await request.get(`${api}/open/workspaces/${workspaceId}/forms/trashed`, { headers })
  expect(trash.ok()).toBeTruthy()
  expect((await trash.json()).data.some((form: TestForm) => form.id === duplicate.id)).toBe(true)
})
