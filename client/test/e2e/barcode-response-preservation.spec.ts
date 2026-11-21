import { expect, test } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'

test.setTimeout(120_000)

test.beforeEach(async ({ context, request, baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(response.ok()).toBe(true)
  const { token } = await response.json()
  await context.addCookies([{ name: 'opnform_token', value: token, url: baseURL! }])
})

for (const format of ['barcode', 'qr']) {
  for (const action of ['view', 'edit-other-field', 'clear-code']) {
    test(`${format} keeps its saved answer during ${action}`, async ({ page, context, request, baseURL }) => {
      const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
      if (!token) throw new Error('The seeded local fixture account is not authenticated')
      const sourceResponse = await request.get(`${API_BASE_URL}/open/forms/1`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      })
      expect(sourceResponse.ok()).toBe(true)
      const source = await sourceResponse.json()
      expect(source.title).toBe('Product feedback')
      const savedCode = format === 'barcode' ? 'INV-000123' : 'https://example.test/owned-qr-code'
      const nextCode = format === 'barcode' ? 'NEXT-000456' : 'https://example.test/next-owned-qr-code'
      const form = {
        ...source,
        title: he.forms.barcodeInput.openCameraAria,
        language: 'he',
        layout_rtl: true,
        properties: [
          { id: 'audit_label', name: he.forms.cameraUpload.takePhoto, type: 'text' },
          {
            id: 'audit_code',
            name: he.forms.barcodeInput.openCameraAria,
            type: 'barcode',
            decoders: [format === 'qr' ? 'qr_reader' : 'code_128_reader'],
            required: false,
          },
        ],
      }
      const row = {
        id: -9971,
        created_at: '2026-09-01T10:00:00.000000Z',
        audit_label: 'Owned barcode response',
        audit_code: savedCode,
      }
      const rows = [row, { ...row, id: -9972, audit_label: 'Second owned barcode response', audit_code: nextCode }]
      const updates: Record<string, unknown>[] = []
      const blockedWrites: string[] = []
      const pageErrors: string[] = []
      page.on('pageerror', error => pageErrors.push(error.message))
      await page.addInitScript(() => {
        if (!navigator.mediaDevices) throw new Error('The local fixture requires a secure media context')
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
          configurable: true,
          value: () => Promise.reject(new DOMException('No camera in response preservation fixtures', 'NotAllowedError')),
        })
      })
      const localOrigins = new Set([new URL(baseURL!).origin, new URL(API_BASE_URL).origin])
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        return /^https?:$/.test(url.protocol) && !localOrigins.has(url.origin)
          ? route.abort('blockedbyclient')
          : route.fallback()
      })
      await page.route(url => url.origin === new URL(API_BASE_URL).origin, async route => {
        const operation = route.request()
        const path = new URL(operation.url()).pathname
        if (operation.method() === 'GET' && path === `/open/forms/${source.slug}`) {
          await route.fulfill({ json: form })
        } else if (operation.method() === 'GET' && path === `/open/forms/${source.id}/submissions`) {
          await route.fulfill({
            json: {
              data: rows.map(data => ({ id: data.id, data })),
              meta: { current_page: 1, last_page: 1, per_page: 100, total: rows.length },
            },
          })
        } else if (operation.method() === 'PUT' && path === `/open/forms/${source.id}/submissions/${row.id}`) {
          const payload: Record<string, unknown> = operation.postDataJSON()
          updates.push(payload)
          Object.assign(row, payload)
          await route.fulfill({ json: { type: 'success', message: 'Controlled update', data: { data: row } } })
        } else if (operation.method() === 'POST' && path === '/audit/events') {
          await route.fulfill({ status: 204, body: '' })
        } else if (['GET', 'HEAD', 'OPTIONS'].includes(operation.method())) {
          await route.continue()
        } else {
          blockedWrites.push(`${operation.method()} ${path}`)
          await route.abort('blockedbyclient')
        }
      })

      await page.goto(`/forms/${source.slug}/show/submissions`)
      await page.waitForLoadState('networkidle')
      await page.getByTestId('submissions-view-table').click()
      const record = page.getByRole('table').getByRole('row').filter({
        has: page.getByText(row.audit_label, { exact: true }),
      })
      await expect(record).toBeVisible()
      if (action === 'view') {
        await record.getByTestId('submission-view-button').click()
        const viewer = page.getByRole('dialog', { name: he.forms.submissions.view_title, exact: true })
        await expect(viewer.getByText(savedCode, { exact: true })).toBeVisible()
        await expect(viewer.getByRole('button', { name: new RegExp(he.forms.barcodeInput.openCameraAria) })).toHaveCount(0)
        await viewer.getByRole('button', { name: he.forms.buttons.next, exact: true }).click()
        await expect(viewer.getByText(nextCode, { exact: true })).toBeVisible()
        await expect(viewer.getByText(savedCode, { exact: true })).toBeHidden()
        expect(updates).toEqual([])
      } else {
        await record.getByTestId('submission-more-button').click()
        await page.getByRole('menuitem', { name: he.forms.submissions.actions.edit, exact: true }).click()
        const editor = page.getByRole('dialog', { name: he.forms.edit_submission_modal.title, exact: true })
        await expect(editor.getByText(savedCode, { exact: true })).toBeVisible()
        if (action === 'clear-code') {
          const clear = editor.getByRole('button', {
            name: `${he.forms.barcodeInput.openCameraAria}, ${he.forms.barcodeInput.clearValue}`, exact: true,
          })
          await expect.poll(async () => (await clear.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44)
          await expect.poll(async () => (await clear.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
          await clear.focus()
          await page.keyboard.press('Space')
          await expect(editor.getByText(savedCode, { exact: true })).toBeHidden()
        } else {
          await editor.locator('input[name="audit_label"]').fill('Only the label was edited')
        }
        await editor.getByRole('button', { name: he.forms.edit_submission_modal.submit, exact: true }).click()
        await expect.poll(() => updates.length).toBe(1)
        expect(updates[0]).toMatchObject(action === 'clear-code'
          ? { audit_label: 'Owned barcode response', audit_code: null }
          : { audit_label: 'Only the label was edited', audit_code: savedCode })
      }
      expect(blockedWrites).toEqual([])
      expect(pageErrors).toEqual([])
    })
  }
}
