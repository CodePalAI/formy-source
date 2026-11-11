import { expect, test, type Page } from '@playwright/test'

type Metrics = { lcp: number; cls: number; input: number[] }
test.use({ trace: 'off', video: 'off', screenshot: 'off' })

test('compares the optimized collector off/on without changing login input or layout', async ({ browser }) => {
  test.skip(!process.env.JOURNEY_BASELINE_URL, 'Requires the same optimized build with collection disabled on a second loopback port')
  test.setTimeout(240000)
  const enabled = process.env.PLAYWRIGHT_BASE_URL!
  const disabled = process.env.JOURNEY_BASELINE_URL!
  const api = process.env.PLAYWRIGHT_API_BASE_URL!
  for (const value of [enabled, disabled, api]) {
    expect(['127.0.0.1', 'localhost']).toContain(new URL(value).hostname)
  }
  const observations: Array<{ mode: string; cpu: number; sample: number; metrics: Metrics }> = []

  async function prepare(page: Page) {
    await page.addInitScript(() => {
      const metrics: Metrics = { lcp: 0, cls: 0, input: [] }
      Object.assign(window, { journeyPerformance: metrics })
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) metrics.lcp = entry.startTime
      }).observe({ type: 'largest-contentful-paint', buffered: true })
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (!('hadRecentInput' in entry) || entry.hadRecentInput) continue
          metrics.cls += Number('value' in entry ? entry.value : 0)
        }
      }).observe({ type: 'layout-shift', buffered: true })
      document.addEventListener('keydown', () => {
        const before = performance.now()
        requestAnimationFrame(() => metrics.input.push(performance.now() - before))
      }, { passive: true, capture: true })
    })
  }

  for (const cpu of [1, 4]) {
    for (let sample = 0; sample < 6; sample++) {
      for (const mode of sample % 2 ? ['on', 'off'] : ['off', 'on']) {
        const origin = mode === 'on' ? enabled : disabled
        const context = await browser.newContext({ viewport: cpu === 1 ? { width: 1366, height: 900 } : { width: 390, height: 844 } })
        await context.route('**/*', route => {
          const url = new URL(route.request().url())
          return [origin, api].includes(url.origin) ? route.continue() : route.abort('blockedbyclient')
        })
        let visitWrites = 0
        await context.route(`${api}/journey/**`, route => {
          const contexts = route.request().url().endsWith('/contexts')
          if (!contexts) visitWrites++
          return route.fulfill({ json: contexts ? {
            token: 'synthetic-performance-context', expires_at: new Date(Date.now() + 86400000).toISOString(),
            policy: { enabled: true, public_enabled: false, replay_enabled: false },
          } : { ok: true } })
        })
        const page = await context.newPage()
        try {
          const cdp = await context.newCDPSession(page)
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
          await prepare(page)
          await page.goto(`${origin}/login`)
          const input = page.locator('input[name="email"]')
          await expect(input).toBeVisible()
          await expect(page.locator('form').filter({ has: input })).toHaveAttribute('aria-busy', 'false')
          if (mode === 'on') await expect.poll(() => visitWrites).toBeGreaterThan(0)
          else expect(visitWrites).toBe(0)
          const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
          if (await consent.isVisible()) await consent.click()
          await input.click()
          const text = 'journey-performance@example.test'
          for (let index = 0; index < text.length; index++) {
            // Vary cadence to avoid locking input samples to one display phase.
            await input.pressSequentially(text[index], { delay: 12 + (index * 13) % 29 })
          }
          await expect(input).toHaveValue(text)
          await expect(input).toBeFocused()
          await page.waitForTimeout(250)
          const metrics = await page.evaluate(() => (window as Window & { journeyPerformance: Metrics }).journeyPerformance)
          expect(metrics.input.length).toBe(text.length)
          observations.push({ mode, cpu, sample, metrics })
        } finally {
          await context.close()
        }
      }
    }
  }
  const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
  const percentile95 = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * 0.95)]
  const summary = [1, 4].map(cpu => {
    const modes = ['off', 'on'].map(mode => {
      const values = observations.filter(value => value.cpu === cpu && value.mode === mode).map(value => value.metrics)
      return {
        mode, lcp: median(values.map(value => value.lcp)),
        cls: Math.max(...values.map(value => value.cls)),
        inputP95: percentile95(values.flatMap(value => value.input)),
      }
    })
    return { cpu, modes }
  })
  await test.info().attach('journey-performance', { body: JSON.stringify({ observations, summary }, null, 2), contentType: 'application/json' })
  console.log(JSON.stringify(summary))
  for (const { modes: [off, on] } of summary) {
    expect(on.cls).toBeLessThanOrEqual(off.cls)
    expect(on.lcp).toBeLessThanOrEqual(off.lcp * 1.05)
    expect(on.inputP95).toBeLessThanOrEqual(off.inputP95 * 1.05)
  }
})
