import { expect, test, type Page } from '@playwright/test'

const apiBase = process.env.PLAYWRIGHT_API_BASE_URL
const canonicalOrigin = process.env.PLAYWRIGHT_CANONICAL_ORIGIN
const requestHost = process.env.PLAYWRIGHT_REQUEST_HOST
const recoverySlugs = ['health-declaration-form-template', 'form-135']

test.setTimeout(180_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000, reducedMotion: 'reduce' })

test.beforeEach(({ baseURL }) => {
  expect(baseURL, 'Use the assigned isolated worktree UI').toBeTruthy()
  expect(apiBase, 'Use the assigned isolated worktree API').toBeTruthy()
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(apiBase!).hostname)
})

async function ready(page: Page) {
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 60_000 }).toBe(false)
  for (const name of ['דילוג על הסיור', 'הכרחיות בלבד']) {
    const button = page.getByRole('button', { name, exact: true })
    if (await button.isVisible()) await button.click()
  }
}

for (const slug of recoverySlugs) {
  test(`${slug} is substantive, responsive and survives the real login-to-editor handoff`, async ({ page, request, baseURL }, testInfo) => {
    const source = await request.get(`${apiBase}/templates/${slug}`)
    expect(source.ok()).toBe(true)
    const template = await source.json()
    expect(template.structure.properties.length).toBeGreaterThan(10)

    const response = await request.get(`/templates/${slug}`, {
      headers: requestHost ? { 'x-forwarded-host': requestHost } : {},
      maxRedirects: 0,
      timeout: 60_000,
    })
    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
    expect(html).toContain(`${canonicalOrigin || baseURL}/templates/${slug}`)
    expect(html).toContain('application/ld+json')
    if (requestHost) {
      expect(response.headers()['x-robots-tag'] || '').not.toContain('noindex')
      expect(html).not.toMatch(/<meta[^>]+name="robots"[^>]+content="[^"]*noindex/)
    }

    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.goto(`/templates/${slug}`)
      await ready(page)
      await expect(page.locator('h1')).toHaveCount(1)
      await expect(page.locator('h1')).toBeVisible()
      await expect(page.locator('link[rel="canonical"]'))
        .toHaveAttribute('href', `${canonicalOrigin || baseURL}/templates/${slug}`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      const firstTextField = template.structure.properties.find(field =>
        field.type === 'text' && !field.hidden && !field.multi_lines)
      expect(firstTextField).toBeTruthy()
      await expect(page.locator(`input[id="${firstTextField.id}"]`)).toBeVisible()
      await page.locator(`input[id="${firstTextField.id}"]`).fill('בדיקה סינתטית')
      await testInfo.attach(`${slug}-${viewport.width}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      })
    }

    if (slug === 'form-135') {
      await expect(page.getByRole('link', { name: 'טופס 135 ובחירת שנת מס באתר רשות המסים', exact: true }).first()).toBeVisible()
      await expect(page.locator('h1')).not.toContainText(/\b20\d{2}\b/)
    }

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.locator(`a[href*="/register?"][href*="template=${slug}"]:visible`).first().click()
    await page.waitForURL(new RegExp(`/register\\?.*template=${slug}`))
    await ready(page)
    await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
    await page.waitForURL(new RegExp(`/login\\?.*template=${slug}`))
    await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
    await ready(page)
    await page.locator('input[name="email"]').fill('e2e@example.test')
    await page.locator('input[name="password"]').fill('Abcd@1234')
    await expect(page.locator('input[name="email"]')).toHaveValue('e2e@example.test')
    await expect(page.locator('input[name="password"]')).toHaveValue('Abcd@1234')
    const login = page.waitForResponse(response =>
      response.url() === `${apiBase}/login` && response.request().method() === 'POST')
    await page.locator('form button[type="submit"]').first().click()
    expect((await login).ok()).toBe(true)
    await page.waitForURL(new RegExp(`/forms/create\\?.*template=${slug}`))
    await ready(page)
    await page.getByTestId('create-method-predefined').click()
    await expect(page.locator('#form-editor')).toBeVisible()
    await expect(page.locator('.form-editor-preview')).toBeVisible()
    await ready(page)

    const copied = await page.locator('#__nuxt').evaluate(root => {
      const app = Reflect.get(root, '__vue_app__')
      const form = app.config.globalProperties.$pinia._s.get('working_form').content.data()
      return {
        properties: form.properties,
        auto_save: form.auto_save,
        enable_partial_submissions: form.enable_partial_submissions,
        language: form.language,
        layout_rtl: form.layout_rtl,
        template_source: form.template_source,
      }
    })
    expect(copied).toMatchObject({
      properties: template.structure.properties,
      auto_save: false,
      enable_partial_submissions: false,
      language: 'he',
      layout_rtl: true,
      template_source: { slug },
    })
    // The journey stops at the unsaved editor; it creates no form or response.
  })
}
