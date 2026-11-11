import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { measureContrast, settleColors } from './helpers/text-contrast'
import { API_BASE_URL, createPublicFormFixture, removePublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'

const ownedForms = new Map<string, OwnedPublicForm>()

test.setTimeout(120_000)

test.afterEach(async ({ request }, testInfo) => {
  const owned = ownedForms.get(testInfo.testId)
  if (!owned) return
  await removePublicFormFixture(request, owned)
  ownedForms.delete(testInfo.testId)
})

for (const theme of ['default', 'minimal', 'notion', 'transparent']) {
  for (const mode of ['light', 'dark']) {
    test(`${theme} ${mode} upload instructions and progress remain readable`, async ({
      page, request, baseURL,
    }, testInfo) => {
      expect(baseURL).toBeTruthy()
      expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
      expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
      const flags = await request.get(`${API_BASE_URL}/content/feature-flags`)
      expect(flags.ok()).toBe(true)
      expect((await flags.json()).storage.local).toBe(true)
      const title = `Upload contrast ${randomUUID()}`
      const fieldId = randomUUID()
      const form = await createPublicFormFixture(request, baseURL, {
        title, theme, dark_mode: mode,
        properties: [{
          id: fieldId, name: 'Owned attachment', type: 'files', required: true,
          multiple: false, allowed_file_types: 'txt', max_file_size: 1,
        }],
      }, owned => ownedForms.set(testInfo.testId, owned))

      const blockedWrites: string[] = []
      const pageErrors: string[] = []
      const origins = new Set([new URL(baseURL!).origin, new URL(API_BASE_URL).origin])
      let releaseUpload: () => void
      const uploadGate = new Promise<void>(resolve => { releaseUpload = resolve })
      let uploadRequest: Promise<void> | null = null
      page.on('pageerror', error => pageErrors.push(error.message))
      await page.route('**/*', route => {
        const operation = route.request()
        const url = new URL(operation.url())
        if (/^https?:$/.test(url.protocol) && !origins.has(url.origin)) return route.abort('blockedbyclient')
        if (url.origin !== new URL(API_BASE_URL).origin) return route.continue()
        if (operation.method() === 'POST' && url.pathname === '/upload-file') {
          const uuid = randomUUID()
          uploadRequest = uploadGate.then(() => route.fulfill({
            status: 201, json: { uuid, key: `tmp/${uuid}` },
          }))
          return uploadRequest
        }
        if (operation.method() === 'POST' && url.pathname === '/audit/events') {
          return route.fulfill({ status: 204, body: '' })
        }
        if (['GET', 'HEAD', 'OPTIONS'].includes(operation.method())) return route.continue()
        blockedWrites.push(`${operation.method()} ${url.pathname}`)
        return route.abort('blockedbyclient')
      })

      try {
        await page.goto(`/forms/${form.slug}`)
        await page.waitForLoadState('networkidle')
        const field = page.locator(`[id="${fieldId}"]`)
        await expect(field).toBeVisible()
        expect(await field.evaluate(element => Boolean(element.closest('.dark')))).toBe(mode === 'dark')
        const measurements: Record<string, Awaited<ReturnType<typeof measureContrast>>> = {}
        for (const state of ['resting', 'hovered']) {
          if (state === 'hovered') await field.hover()
          else await page.mouse.move(0, 0)
          await settleColors(field)
          measurements[`${state}-action`] = await measureContrast(field.locator('p.font-medium'))
          measurements[`${state}-limit`] = await measureContrast(field.locator('p.text-xs'))
        }
        await field.locator('input[type="file"]').setInputFiles({
          name: 'contrast.txt', mimeType: 'text/plain', buffer: Buffer.from('Owned contrast fixture'),
        })
        await expect.poll(() => uploadRequest !== null).toBe(true)
        const progress = field.getByRole('status')
        await expect(progress).toBeVisible()
        await page.mouse.move(0, 0)
        await settleColors(field)
        measurements.progress = await measureContrast(progress)
        await testInfo.attach('upload-text-contrast', {
          body: JSON.stringify(measurements, null, 2), contentType: 'application/json',
        })
        for (const [state, measurement] of Object.entries(measurements)) {
          expect.soft(measurement.contrast, `${theme} ${mode} ${state}`).toBeGreaterThanOrEqual(4.5)
        }
        expect(blockedWrites).toEqual([])
        expect(pageErrors).toEqual([])
      } finally {
        releaseUpload!()
        if (uploadRequest) await uploadRequest
        await page.close()
      }
    })
  }
}
