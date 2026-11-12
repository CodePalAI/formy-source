import { expect, test, type Request } from '@playwright/test'

function assignedUrl(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must name the assigned isolated stack`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${name} must use an explicitly assigned loopback HTTP URL`)
  }
  return url.origin
}

for (const { mode, width } of [
  { mode: 'login', width: 1280 }, { mode: 'register', width: 1280 },
  { mode: 'login', width: 390 }, { mode: 'register', width: 390 },
]) {
  test(`${mode} at ${width}px protects early input and submit while hydration is deliberately delayed`, async ({ page }) => {
    expect(process.env.PLAYWRIGHT_NO_WEB_SERVER).toBe('1')
    const ui = assignedUrl(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
    const api = assignedUrl(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
    await page.setViewportSize({ width, height: 900 })
    let releaseScripts: () => void = () => {}
    const scriptsReady = new Promise<void>(resolve => { releaseScripts = resolve })
    let heldScripts = 0
    const authPosts: Request[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && [`${ui}/${mode}`, `${api}/${mode}`].includes(request.url())) authPosts.push(request)
    })
    await page.context().route('**/*', async route => {
      if (![ui, api].includes(new URL(route.request().url()).origin)) return route.abort('blockedbyclient')
      if (route.request().resourceType() === 'script') {
        heldScripts++
        await scriptsReady
      }
      return route.continue()
    })

    try {
      await page.goto(`${ui}/${mode}`, { waitUntil: 'commit' })
      const email = page.locator('input[name="email"]')
      await expect(email).toBeVisible()
      await expect.poll(() => heldScripts).toBeGreaterThan(0)
      const form = page.locator('form').filter({ has: email })
      await expect(form).toHaveAttribute('aria-busy', 'true')
      for (const control of await form.locator('input:not([type="hidden"]), button').all()) {
        await expect(control).toBeDisabled()
      }
      const nativeLink = page.locator(mode === 'login' ? 'a[href^="/password/email"]' : 'a[href="/terms-conditions"]').first()
      await expect(nativeLink).toBeVisible()
      expect(await nativeLink.evaluate(link => link.closest('[inert]') === null)).toBe(true)
      await email.click({ force: true })
      await page.keyboard.type('early-input-must-not-be-lost')
      await page.keyboard.press('Enter')
      await form.locator('button[type="submit"]').click({ force: true, noWaitAfter: true })
      expect(authPosts).toHaveLength(0)
      await expect(email).toHaveValue('')
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)

      releaseScripts()
      await expect(form).toHaveAttribute('aria-busy', 'false')
      await expect(email).toBeEditable()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
      const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
      if (await consent.isVisible()) await consent.click()
      const address = mode === 'register' ? 'e2e@example.test' : 'hydration-nonexistent@example.test'
      await email.fill(address)
      if (mode === 'register') {
        // The form opens the name and password fields once the email continues.
        await form.locator('button[type="submit"]').click()
        await page.locator('input[name="name"]').fill('Synthetic readiness check')
      }
      await page.locator('input[name="password"]').fill('Synthetic-Readiness-003!')
      const submitted = page.waitForResponse(response => response.url() === `${api}/${mode}` && response.request().method() === 'POST')
      await form.locator('button[type="submit"]').click()
      const response = await submitted
      // Invalid credentials / duplicate seeded address exercise real hydrated
      // submission without creating another account or sending email.
      expect(response.status()).toBe(422)
      expect(authPosts.map(request => request.url())).toEqual([`${api}/${mode}`])
      await expect(email).toHaveValue(address)
      await expect(page).toHaveURL(`${ui}/${mode}`)
    } finally {
      releaseScripts()
    }
  })
}
