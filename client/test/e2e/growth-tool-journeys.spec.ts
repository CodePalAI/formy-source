import { expect, test } from '@playwright/test'

test.setTimeout(120_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000, reducedMotion: 'reduce' })
const api = process.env.PLAYWRIGHT_API_BASE_URL

test.beforeEach(async ({ page, baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(api!).hostname)
  const allowed = [new URL(baseURL!).origin, new URL(api!).origin]
  await page.context().route('**/*', route => allowed.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))
  await page.addLocatorHandler(page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), locator => locator.click())
  await page.context().addInitScript(() => {
    window.open = () => null
    window.print = () => {
      if (Reflect.get(window.parent, 'rejectPrint')) throw new DOMException('Synthetic unavailable printer', 'NotSupportedError')
      Reflect.set(window.parent, 'printAttempts', (Reflect.get(window.parent, 'printAttempts') || 0) + 1)
    }
  })
})

for (const width of [320, 390, 1280]) {
  test(`quote print remains local, usable and honest at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/tools/price-quote-generator')
    const tool = page.locator('#price-quote-generator')
    await expect(tool).toBeVisible()
    await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
      Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
    ), { timeout: 30_000 }).toBe(false)
    await tool.getByRole('button', { name: 'שירות / פרילנסר', exact: true }).click()
    const name = tool.getByRole('textbox', { name: 'שם העסק / החברה', exact: true })
    await name.fill('עסק פיקטיבי לבדיקת הדפסה')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    await page.evaluate(() => Reflect.set(window, 'rejectPrint', true))
    await tool.getByRole('button', { name: 'הורדה / הדפסה כ-PDF', exact: true }).click()
    await expect(tool.getByRole('alert')).toContainText('הפרטים לא נמחקו')
    await expect(name).toHaveValue('עסק פיקטיבי לבדיקת הדפסה')
    expect(await page.evaluate(() => Reflect.get(window, 'printAttempts') || 0)).toBe(0)
    await testInfo.attach(`quote-print-failure-${width}`, { body: await page.screenshot(), contentType: 'image/png' })
    await page.evaluate(() => Reflect.set(window, 'rejectPrint', false))
    await tool.getByRole('button', { name: 'הורדה / הדפסה כ-PDF', exact: true }).click()
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'printAttempts'))).toBe(1)
    await expect(tool.getByRole('alert')).toHaveCount(0)
    const frame = page.locator('iframe[srcdoc]').last()
    await expect(frame).toHaveCount(1)
    await page.waitForTimeout(2300)
    await expect(frame).toHaveCount(1)
    expect(await frame.evaluate(element => (element as HTMLIFrameElement).contentDocument?.body.textContent?.includes('עסק פיקטיבי'))).toBe(true)
  })

  test(`rental download and blocked print preserve free access at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/blog/rental-agreement-guide')
    const tool = page.locator('#rental-extension-appendix')
    await expect(tool).toBeVisible()
    await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
      Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
    ), { timeout: 30_000 }).toBe(false)
    await tool.getByLabel('שם המשכיר', { exact: true }).fill('משכיר פיקטיבי')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    const file = page.waitForEvent('download')
    await tool.getByRole('link', { name: 'הורדת טופס PDF ריק להדפסה ומילוי ביד', exact: true }).click()
    expect((await file).suggestedFilename()).toMatch(/\.pdf$/)
    await expect(page).toHaveURL(/\/blog\/rental-agreement-guide$/)
    await page.evaluate(() => Reflect.set(window, 'rejectPrint', true))
    await tool.getByRole('button', { name: 'שמירה כ-PDF / הדפסה', exact: true }).click()
    await expect(tool.getByRole('alert')).toContainText('הפרטים לא נמחקו')
    await expect(tool.getByLabel('שם המשכיר', { exact: true })).toHaveValue('משכיר פיקטיבי')
    await testInfo.attach(`rental-print-failure-${width}`, { body: await page.screenshot(), contentType: 'image/png' })
  })
}
