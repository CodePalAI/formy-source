import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import priceQuote from '../../data/templates/content/price-quote-form-template.json' with { type: 'json' }

test.setTimeout(120_000)
test.use({ actionTimeout: 15000, navigationTimeout: 60000, reducedMotion: 'reduce' })

const apiBaseURL = process.env.PLAYWRIGHT_API_BASE_URL
let storageState: Awaited<ReturnType<BrowserContext['storageState']>>

function ownTemplate(index: number) {
  return {
    id: 90000 + index,
    slug: `synthetic-personal-template-${index}`,
    name: `תבנית בדיקה אישית ${index}`,
    short_description: 'דוגמה לבדיקת תצוגה בלבד',
    creator_id: 1,
    publicly_listed: index % 2 === 0,
    created_at: '2026-09-01T10:00:00Z',
    updated_at: '2026-09-10T10:00:00Z',
    structure: { properties: [{ id: 'name', type: 'text', name: 'שם מלא' }] },
  }
}

async function dismissCookies(page: Page) {
  const necessaryOnly = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await necessaryOnly.isVisible()) await necessaryOnly.click()
}

test.beforeAll(async ({ browser, baseURL }) => {
  if (!baseURL || !apiBaseURL || [baseURL, apiBaseURL].some(url => !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))) {
    throw new Error('Set PLAYWRIGHT_BASE_URL and PLAYWRIGHT_API_BASE_URL to the isolated, seeded worktree stack.')
  }
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto('/login')
  await page.waitForLoadState('networkidle')
  await dismissCookies(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 60000 })
  storageState = await context.storageState()
  await context.close()
})

test.beforeEach(async ({ context }) => {
  await context.addCookies(storageState.cookies)
  await context.addInitScript((origins) => {
    const origin = origins.find(item => item.origin === window.location.origin)
    for (const { name, value } of origin?.localStorage || []) localStorage.setItem(name, value)
  }, storageState.origins)
})

test('keeps public discovery off a long personal shelf until it is needed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const catalogRequests: URL[] = []
  let releasePersonal!: () => void
  const personalReady = new Promise<void>(resolve => { releasePersonal = resolve })
  await page.route(`${apiBaseURL}/templates?**`, (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('onlymy') === 'true') {
      return personalReady.then(() => route.fulfill({ json: Array.from({ length: 30 }, (_, index) => ownTemplate(index)) }))
    }
    catalogRequests.push(url)
    return route.continue()
  })
  try {
    await page.goto('/templates/my-templates')
    await expect(page.getByTestId('my-templates-loading')).toBeVisible()
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    expect(catalogRequests).toHaveLength(0)
  } finally {
    releasePersonal()
  }
  await expect(page.getByTestId('my-templates-list').locator('article')).toHaveCount(30)
  expect(catalogRequests).toHaveLength(0)
  await page.getByTestId('my-templates-gallery').click()
  await expect(page.getByTestId('gallery-featured')).toBeVisible({ timeout: 45000 })
  expect(catalogRequests).toHaveLength(1)
  expect(catalogRequests[0].searchParams.get('public_only')).toBe('true')
  expect(catalogRequests[0].searchParams.get('summary')).toBe('true')
  await expect(page).toHaveURL(/\/templates\/my-templates$/)
  await expect(page.locator('#template-gallery-heading')).toBeFocused()
  await expect(page.getByTestId('template-gallery').getByText('תבנית בדיקה אישית', { exact: false })).toHaveCount(0)
})

test('allows gallery discovery by scrolling while the personal request is still pending', async ({ page }) => {
  let releasePersonal!: () => void
  const personalReady = new Promise<void>(resolve => { releasePersonal = resolve })
  await page.route(`${apiBaseURL}/templates?**`, route => {
    if (new URL(route.request().url()).searchParams.get('onlymy') === 'true') {
      return personalReady.then(() => route.fulfill({ json: [] }))
    }
    return route.continue()
  })
  try {
    await page.goto('/templates/my-templates')
    await expect(page.getByTestId('my-templates-loading')).toBeVisible()
    await page.locator('#template-gallery-heading').evaluate(element => element.scrollIntoView({ block: 'start' }))
    await expect(page.getByTestId('gallery-featured')).toBeVisible()
    await expect(page.getByTestId('my-templates-loading')).toBeAttached()
  } finally {
    releasePersonal()
  }
})

test('searches in place, previews without sending data, and restores the browsing context', async ({ page }) => {
  // The preview fills the customer's name, labelled as the owned file labels it.
  const clientNameLabel = priceQuote.template.structure.properties.find(field => field.id === 'pq-client-name')?.name
  if (!clientNameLabel) throw new Error('price-quote-form-template has no pq-client-name field')
  const mutations: string[] = []
  page.on('request', request => {
    if (request.url().startsWith(`${apiBaseURL}/forms/`) && request.method() === 'POST') mutations.push(request.url())
  })
  await page.goto('/templates/my-templates')
  await page.getByTestId('my-templates-gallery').click()
  await expect(page.getByTestId('template-gallery-search')).toBeVisible({ timeout: 45000 })
  await page.getByTestId('template-gallery-search').fill('price-quote')
  await expect(page.getByTestId('gallery-results').locator('article')).toHaveCount(1)
  const previewButton = page.getByTestId('gallery-template-price-quote-form-template').getByRole('button')
  await previewButton.scrollIntoViewIfNeeded()
  const scrollBeforePreview = await page.evaluate(() => window.scrollY)
  await previewButton.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(he.templates_page.gallery.demo_notice, { exact: true })).toBeVisible()
  await expect(dialog.locator('.open-complete-form')).toBeVisible({ timeout: 45000 })
  await expect(dialog.getByTestId('gallery-preview-use')).toHaveAttribute('href', /\/forms\/create\?template=price-quote-form-template/)
  await dialog.getByRole('textbox', { name: clientNameLabel, exact: true }).fill('דוגמה שלא תישמר')
  await dialog.locator('form button[type="submit"]').click()
  await expect(dialog.getByTestId('gallery-demo-complete')).toBeVisible()
  expect(mutations).toEqual([])
  await dialog.getByRole('button', { name: he.templates_page.gallery.close_preview, exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('template-gallery-search')).toHaveValue('price-quote')
  await expect(previewButton).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBeforePreview)
  await expect(page).toHaveURL(/\/templates\/my-templates$/)
  await previewButton.click()
  await expect(dialog.getByRole('textbox', { name: clientNameLabel, exact: true })).toHaveValue('')
})

test('retries a gallery failure without hiding the personal shelf', async ({ page }) => {
  let failGallery = true
  await page.route(`${apiBaseURL}/templates?**`, route => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('onlymy') === 'true') {
      return route.fulfill({ json: [ownTemplate(1)] })
    }
    if (failGallery) return route.fulfill({ status: 503, json: { message: 'Synthetic catalog outage' } })
    return route.continue()
  })
  await page.goto('/templates/my-templates')
  await page.getByTestId('my-templates-gallery').click()
  await expect(page.getByTestId('template-gallery-error')).toBeVisible({ timeout: 45000 })
  await expect(page.getByTestId('my-template-card-synthetic-personal-template-1')).toBeAttached()
  await expect(page.getByTestId('my-templates-empty')).toHaveCount(0)
  failGallery = false
  await page.getByTestId('template-gallery-retry').click()
  await expect(page.getByTestId('gallery-featured')).toBeVisible({ timeout: 45000 })
})

test('supports small-screen browsing, filtering, and a useful no-results exit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/templates/my-templates')
  await dismissCookies(page)
  await expect(page.getByTestId('gallery-featured')).toBeAttached({ timeout: 45000 })
  await page.getByTestId('gallery-featured').scrollIntoViewIfNeeded()
  await expect(page.getByTestId('gallery-featured')).toBeVisible({ timeout: 45000 })
  await expect(page.getByTestId('gallery-results').locator('article')).toHaveCount(9)
  await page.getByTestId('gallery-load-more').click()
  await expect(page.getByTestId('gallery-results').locator('article')).toHaveCount(18)
  await page.getByTestId('template-gallery-filters-toggle').click()
  await expect(page.getByTestId('template-gallery-type')).toBeVisible()
  await expect(page.getByTestId('template-gallery-industry')).toBeVisible()
  await expect(page.getByTestId('template-gallery-type')).toHaveAccessibleName(`${he.templates_page.gallery.type_label}: ${he.templates_page.all_types_label}`)
  await expect(page.getByTestId('template-gallery-industry')).toHaveAccessibleName(`${he.templates_page.gallery.industry_label}: ${he.templates_page.all_industries_label}`)
  await page.getByTestId('template-gallery-industry').click()
  await expect(page.getByRole('combobox', { name: he.templates_page.gallery.find_industry, exact: true })).toBeVisible()
  const serviceOption = page.getByRole('option', { name: 'טפסי שירותים', exact: true })
  await serviceOption.scrollIntoViewIfNeeded()
  expect((await serviceOption.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  await serviceOption.click()
  await expect(page.getByRole('listbox')).toBeHidden()
  await page.getByTestId('gallery-type-order_forms').click()
  await expect(page.getByTestId('gallery-template-service-work-order-form-template')).toBeVisible()
  await expect(page.getByTestId('template-gallery-industry')).toContainText('טפסי שירותים')
  await expect(page.getByTestId('template-gallery-industry')).toHaveAccessibleName(`${he.templates_page.gallery.industry_label}: טפסי שירותים`)
  await page.getByTestId('template-gallery-search').click()
  await page.getByTestId('template-gallery-search').fill('תבנית שלא קיימת בשום מקום')
  await expect(page.getByTestId('template-gallery-no-results')).toBeVisible()
  await page.getByTestId('gallery-describe-instead').click()
  await expect(page.getByTestId('my-templates-ai-prompt')).toBeFocused()
  await expect(page.getByTestId('my-templates-ai-prompt')).toHaveValue('תבנית שלא קיימת בשום מקום')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('reflows gallery cards by the space beside the sidebar, not the viewport', async ({ page }) => {
  for (const [width, expectedColumns] of [[768, 1], [1024, 2], [1440, 3]]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/templates/my-templates')
    await page.getByTestId('my-templates-gallery').click()
    await expect(page.getByTestId('gallery-featured')).toBeVisible()
    for (const grid of [
      page.getByTestId('gallery-featured').locator('article'),
      page.getByTestId('gallery-results').locator('article'),
    ]) {
      const cards = await grid.evaluateAll(elements => elements.map(element => {
        const { top, width } = element.getBoundingClientRect()
        return { top, width }
      }))
      expect(cards.filter(card => Math.abs(card.top - cards[0].top) < 1)).toHaveLength(expectedColumns)
      expect(cards.every(card => card.width >= 240)).toBe(true)
    }
  }
})

test('docks mobile utilities without obstructing focused form actions or duplicating controls', async ({ page }) => {
  const teleportErrors: string[] = []
  page.on('console', message => {
    if (/teleport.*target|target.*teleport/i.test(message.text())) teleportErrors.push(message.text())
  })
  await page.route(`${apiBaseURL}/templates?**`, route => {
    if (new URL(route.request().url()).searchParams.get('onlymy') === 'true') {
      return route.fulfill({ json: [ownTemplate(1), ownTemplate(2), ownTemplate(3)] })
    }
    return route.continue()
  })
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/templates/my-templates')
    await expect(page.locator('#template-workspace-support-dock #support-launcher')).toBeVisible()
    await expect(page.locator('#template-workspace-admin-dock #admin-actions')).toBeVisible()
    await expect(page.locator('#support-launcher')).toHaveCount(1)
    await expect(page.locator('#admin-actions')).toHaveCount(1)
    await expect(page.locator('#support-launcher')).toHaveCSS('position', 'static')
    await expect(page.locator('#admin-actions')).toHaveCSS('position', 'static')
    await expect(page.getByTestId('my-templates-list').locator('article')).toHaveCount(3)
    for (const control of [
      page.getByTestId('my-templates-ai-prompt'),
      page.getByTestId('my-templates-ai-submit'),
      page.getByTestId('my-templates-list').locator('a[href*="/forms/create?template="]').first(),
    ]) {
      await control.focus()
      await expect(control).toBeFocused()
      const target = await control.evaluate(element => {
        const rect = element.getBoundingClientRect()
        return {
          height: rect.height,
          clear: [0.1, 0.5, 0.9].every(fraction => {
            const hit = document.elementFromPoint(rect.left + rect.width * fraction, rect.top + rect.height / 2)
            return hit !== null && element.contains(hit)
          }),
        }
      })
      expect(target.height).toBeGreaterThanOrEqual(44)
      expect(target.clear).toBe(true)
    }
  }
  await page.locator('#support-launcher').click()
  const supportDialog = page.getByRole('dialog', { name: he.support.title, exact: true })
  await expect(supportDialog).toBeVisible()
  await supportDialog.getByRole('button', { name: he.support.close, exact: true }).click()
  await expect(supportDialog).toBeHidden()
  await expect(page.locator('#support-launcher')).toBeFocused()
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(page.locator('#support-launcher')).toHaveCSS('position', 'fixed')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId('app-breadcrumbs-mobile').click()
  await expect(page).toHaveURL(/\/home$/)
  await expect(page.locator('#template-workspace-support-dock')).toHaveCount(0)
  await expect(page.locator('#support-launcher')).toHaveCSS('position', 'fixed')
  expect(teleportErrors).toEqual([])
})
