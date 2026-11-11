import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { API_BASE_URL, createPublicFormFixture, removePublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'
import { measureContrast, settleColors } from './helpers/text-contrast'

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
    test(`${theme} ${mode} select placeholders and values remain readable`, async ({
      page, request, baseURL,
    }, testInfo) => {
      const fieldId = randomUUID()
      const form = await createPublicFormFixture(request, baseURL, {
        title: `Select contrast ${randomUUID()}`, theme, dark_mode: mode,
        layout_rtl: true, auto_save: false, enable_partial_submissions: false,
        properties: [{
          id: fieldId, type: 'select', name: 'Owned choice', placeholder: 'Choose an option',
          required: false, hidden: false, without_dropdown: false, use_focused_selector: false,
          allow_creation: false, select: { options: [{ name: 'Alpha' }, { name: 'Beta' }] },
        }],
      }, owned => ownedForms.set(testInfo.testId, owned))
      const blockedWrites: string[] = []
      const pageErrors: string[] = []
      const origins = new Set([new URL(baseURL!).origin, new URL(API_BASE_URL).origin])
      page.on('pageerror', error => pageErrors.push(error.message))
      await page.route('**/*', route => {
        const outgoing = route.request()
        const url = new URL(outgoing.url())
        if (/^https?:$/.test(url.protocol) && !origins.has(url.origin)) return route.abort('blockedbyclient')
        if (url.origin !== new URL(API_BASE_URL).origin) return route.continue()
        if (outgoing.method() === 'POST' && url.pathname === '/audit/events') {
          return route.fulfill({ status: 204, body: '' })
        }
        if (['GET', 'HEAD', 'OPTIONS'].includes(outgoing.method())) return route.continue()
        blockedWrites.push(`${outgoing.method()} ${url.pathname}`)
        return route.abort('blockedbyclient')
      })

      try {
        await page.goto(`/forms/${form.slug}`)
        await page.waitForLoadState('networkidle')
        const trigger = page.locator(`button[id="${fieldId}"]`)
        await expect(trigger).toBeVisible()
        expect(await trigger.evaluate(element => Boolean(element.closest('.dark')))).toBe(mode === 'dark')
        const placeholder = trigger.locator('div').filter({ hasText: /^Choose an option$/ }).last()
        const measurements: Record<string, Awaited<ReturnType<typeof measureContrast>>> = {}
        for (const state of ['resting', 'hovered', 'focused']) {
          if (state === 'resting') {
            await trigger.press('Tab')
            await page.mouse.move(0, 0)
          } else if (state === 'hovered') {
            await trigger.hover()
          } else {
            await trigger.press('Tab')
            await page.keyboard.press('Shift+Tab')
            await expect(trigger).toBeFocused()
          }
          await settleColors(trigger.locator('..'))
          measurements[state] = await measureContrast(placeholder)
        }
        await page.screenshot({ path: testInfo.outputPath(`${theme}-${mode}-placeholder.png`), animations: 'disabled' })

        await trigger.click()
        const option = page.getByRole('option', { name: 'Alpha', exact: true })
        await expect(option).toBeVisible()
        await settleColors(option)
        measurements.option = await measureContrast(option.locator('p').filter({ hasText: /^Alpha$/ }))
        await option.click()
        await expect(trigger).toContainText('Alpha')
        await settleColors(trigger)
        const selected = trigger.locator('div').filter({ hasText: /^Alpha$/ }).last()
        measurements.selected = await measureContrast(selected)
        await page.screenshot({ path: testInfo.outputPath(`${theme}-${mode}-selected.png`), animations: 'disabled' })
        await testInfo.attach('select-text-contrast', {
          body: JSON.stringify(measurements, null, 2), contentType: 'application/json',
        })
        for (const [state, measured] of Object.entries(measurements)) {
          expect.soft(measured.contrast, `${theme} ${mode} ${state}: ${JSON.stringify(measured)}`).toBeGreaterThanOrEqual(4.5)
        }
        expect(blockedWrites).toEqual([])
        expect(pageErrors).toEqual([])
      } finally {
        await page.close()
      }
    })
  }
}
