import { expect, test } from '@playwright/test'

function assignedOrigin(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must explicitly name the assigned isolated runtime`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || !url.port || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error(`${name} must be a loopback HTTP origin with an explicit assigned port`)
  }
  return url.origin
}

type NuxtRoot = HTMLElement & {
  __vue_app__?: {
    config: {
      globalProperties: {
        $nuxt?: {
          isHydrating: boolean
          $config: { public: { appUrl: string, apiBase: string } }
        }
      }
    }
  }
}

test.use({ serviceWorkers: 'block', trace: 'off', video: 'off', screenshot: 'off' })

for (const { mode, width, isMobile } of [
  { mode: 'desktop', width: 1280, isMobile: false },
  { mode: 'mobile', width: 390, isMobile: true },
]) {
  test.describe(mode, () => {
    test.use({ viewport: { width, height: 900 }, isMobile, hasTouch: isMobile })

    test('disables cold file selection until hydration and processes the first ready selection locally', async ({ page }) => {
      test.setTimeout(120_000)
      expect(process.env.PLAYWRIGHT_NO_WEB_SERVER, 'Only run against a coordinator-assigned rebuilt runtime').toBe('1')
      const ui = assignedOrigin(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
      const api = assignedOrigin(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
      const allowedOrigins = new Set([ui, api])
      const filename = 'synthetic-readiness-019.pdf'
      const content = '%PDF-1.7\n/Type /Sig /Name (Synthetic readiness 019)\n%%EOF'
      const fileRequests: string[] = []
      let releaseScripts: () => void = () => {}
      const scriptsReady = new Promise<void>(resolve => { releaseScripts = resolve })
      let heldScripts = 0
      let fileChoosers = 0
      page.on('filechooser', () => { fileChoosers++ })

      // Match the auth-hydration held-JS pattern, but never allow document
      // uploads, provider traffic or even local API writes for this free tool.
      await page.context().route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (/upload|submit/i.test(url.pathname)
          || `${request.url()}\n${request.postData() || ''}`.includes(filename)
          || (request.postData() || '').includes('Synthetic readiness 019')) {
          fileRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
          return route.abort('blockedbyclient')
        }
        if (!allowedOrigins.has(url.origin) || !['GET', 'HEAD'].includes(request.method())) {
          return route.abort('blockedbyclient')
        }
        if (request.resourceType() === 'script') {
          heldScripts++
          await scriptsReady
        }
        return route.continue()
      })

      try {
        const response = await page.goto(`${ui}/tools/signature-verification`, { waitUntil: 'commit' })
        expect(response?.status()).toBe(200)
        const tool = page.locator('#verify-tool .ph-no-capture.sentry-block[data-clarity-mask="true"]')
        const input = tool.locator('input[type="file"]')
        const picker = tool.locator('label:has(input[type="file"])')
        await expect(input).toBeAttached()
        await expect(picker).toHaveCount(1)
        await expect.poll(() => heldScripts).toBeGreaterThan(0)
        await expect(tool).toHaveAttribute('aria-busy', 'true')
        await expect(input).toBeDisabled()
        await expect(tool.getByRole('status')).toContainText('טוענים את כלי הבדיקה')
        await picker.click({ force: true, noWaitAfter: true })
        expect(fileChoosers).toBe(0)
        expect(await input.evaluate(element => (element as HTMLInputElement).files?.length)).toBe(0)
        await expect(page.locator('h1')).toBeVisible()
        const businessLink = page.locator('#collect a[href]').first()
        await expect(businessLink).toBeAttached()
        expect(await businessLink.evaluate(element => element.closest('[inert], [aria-busy="true"], .ph-no-capture'))).toBeNull()
        await expect(page.locator('main a[href="/features/digital-signature"]').first()).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)

        releaseScripts()
        await expect.poll(() => page.locator('#__nuxt').evaluate(element =>
          (element as NuxtRoot).__vue_app__?.config.globalProperties.$nuxt?.isHydrating), { timeout: 60_000 }).toBe(false)
        const runtime = await page.locator('#__nuxt').evaluate(element => {
          const config = (element as NuxtRoot).__vue_app__?.config.globalProperties.$nuxt?.$config.public
          return { ui: config?.appUrl, api: config?.apiBase }
        })
        expect(runtime).toEqual({ ui, api })
        await expect(tool).toHaveAttribute('aria-busy', 'false')
        await expect(input).toBeEnabled()
        await expect(tool.getByRole('status')).toHaveCount(0)
        expect(await input.evaluate(element => (element as HTMLInputElement).files?.length)).toBe(0)
        const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
        if (await consent.isVisible()) await consent.click()

        // Unlike setInputFiles on a disabled input, a native label click
        // proves that selection only becomes available after readiness.
        const chooser = page.waitForEvent('filechooser')
        await picker.click()
        await (await chooser).setFiles({ name: filename, mimeType: 'application/pdf', buffer: Buffer.from(content) })
        expect(fileChoosers).toBe(1)
        await expect(tool.getByText(filename, { exact: true })).toBeVisible()
        await expect(tool.getByText('נמצאו סימנים אפשריים לחתימה', { exact: true })).toBeVisible()
        await expect(tool).toHaveAttribute('aria-busy', 'false')
        await expect(tool.locator('[title]')).toHaveCount(0)
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
        expect(fileRequests).toEqual([])
        await expect(page).toHaveURL(`${ui}/tools/signature-verification`)
      } finally {
        releaseScripts()
      }
    })
  })
}
