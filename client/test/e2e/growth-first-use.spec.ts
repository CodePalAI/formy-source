import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

test.setTimeout(180_000)
test.use({ viewport: { width: 390, height: 844 }, actionTimeout: 30_000, navigationTimeout: 60_000 })
const api = process.env.PLAYWRIGHT_API_BASE_URL
let owned: { id: number, slug: string, title: string, headers: Record<string, string> } | null = null

test.beforeEach(async ({ page, baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(api!).hostname)
  const origins = [new URL(baseURL!).origin, new URL(api!).origin]
  await page.context().route('**/*', route => origins.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))
  await page.addLocatorHandler(page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), locator => locator.click())
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())
})

test.afterEach(async ({ page, request }) => {
  await page.close()
  if (!owned) return
  const { id, slug, title, headers } = owned
  const current = await request.get(`${api}/open/forms/${slug}`, { headers })
  expect(current.ok()).toBe(true)
  expect(await current.json()).toMatchObject({ id, slug, title })
  const records = await request.get(`${api}/open/forms/${id}/submissions`, { headers })
  expect(records.ok()).toBe(true)
  expect((await records.json()).meta.total).toBeLessThanOrEqual(1)
  expect((await request.delete(`${api}/open/forms/${id}`, { headers })).ok()).toBe(true)
  expect((await request.delete(`${api}/open/forms/${slug}/force`, { headers })).ok()).toBe(true)
  owned = null
})

test('mobile creator explicitly publishes a draft and opens the unfilled public form for a new owner record', async ({ page, request, baseURL }) => {
  const login = await request.post(`${api}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  })
  expect(login.ok()).toBe(true)
  const headers = { Accept: 'application/json', Authorization: `Bearer ${(await login.json()).token}` }
  const workspaces = await request.get(`${api}/open/workspaces`, { headers })
  expect(workspaces.ok()).toBe(true)
  const workspace = (await workspaces.json())[0]
  const title = `Growth owner-entry fixture ${randomUUID()}`
  const created = await request.post(`${api}/open/forms`, {
    headers,
    data: {
      title, workspace_id: workspace.id, visibility: 'draft',
      properties: [{ id: 'growth_record', name: 'רשומה עסקית לבדיקה', type: 'text', required: true, hidden: false }],
      language: 'he', layout_rtl: true, theme: 'default', presentation_style: 'classic',
      width: 'centered', size: 'md', border_radius: 'small', dark_mode: 'light', color: '#3B82F6',
      transparent_background: false, uppercase_labels: false, no_branding: false,
      use_captcha: false, captcha_provider: 'recaptcha', auto_save: false, enable_partial_submissions: false,
      submitted_text: 'הרשומה נשמרה', seo_meta: {}, settings: {}, analytics: [], tags: [],
    },
  })
  expect(created.ok()).toBe(true)
  const { form } = await created.json()
  expect(form.visibility).toBe('draft')
  owned = { id: form.id, slug: form.slug, title, headers }
  await page.goto('/login')
  await expect(page.locator('form').filter({ has: page.locator('input[name="email"]') })).toHaveAttribute('aria-busy', 'false')
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 })
  await page.goto(`/forms/${form.slug}/show/share`)
  const publish = page.getByRole('button', { name: 'פרסום הטופס', exact: true })
  await expect(publish).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('share-owner-entry')).toHaveCount(0)
  await publish.click()
  // Secondary share options are folded so the link leads; unfold this one.
  const ownerEntry = page.getByTestId('share-more-owner-entry-toggle')
  await expect(ownerEntry).toHaveAttribute('aria-expanded', 'false', { timeout: 30_000 })
  await ownerEntry.click()
  await expect(ownerEntry).toHaveAttribute('aria-expanded', 'true')
  const entry = page.getByTestId('share-owner-entry-link')
  await expect(entry).toBeVisible({ timeout: 30_000 })
  await expect(entry).toHaveAttribute('href', `${baseURL}/forms/${form.slug}`)
  await expect(page.getByTestId('share-publish-error')).toHaveCount(0)
  const opened = page.waitForEvent('popup')
  await entry.click()
  const respondent = await opened
  await respondent.waitForLoadState('domcontentloaded')
  await expect(respondent).toHaveURL(`${baseURL}/forms/${form.slug}`)
  const input = respondent.locator('input[id="growth_record"]')
  await expect(input).toHaveValue('')
  await expect.poll(() => respondent.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 30_000 }).toBe(false)
  await input.fill('רשומה פיקטיבית חדשה')
  const answer = respondent.waitForResponse(response =>
    response.url() === `${api}/forms/${form.slug}/answer` && response.request().method() === 'POST')
  await respondent.locator('.open-complete-form button[type="submit"]').click()
  expect((await answer).ok()).toBe(true)
  await expect(respondent).toHaveURL(`${baseURL}/forms/${form.slug}`)
  const records = await request.get(`${api}/open/forms/${form.id}/submissions`, { headers })
  expect(records.ok()).toBe(true)
  expect((await records.json()).meta.total).toBe(1)
  await respondent.close()
})
