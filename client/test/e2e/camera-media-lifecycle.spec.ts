import { expect, test } from '@playwright/test'
import { BarcodeFormat, QRCodeWriter } from '@zxing/library'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import { contrastRatio, relativeLuminance } from '../../lib/forms/readable-text.js'

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const code = 'owned-camera-code'
const matrix = new QRCodeWriter().encode(code, BarcodeFormat.QR_CODE, 0, 0, new Map())
const matrixSize = matrix.getWidth()
const cells = Array.from({ length: matrixSize * matrixSize }, (_, index) =>
  matrix.get(index % matrixSize, Math.floor(index / matrixSize)))

declare global {
  interface Window {
    __auditCamera: {
      grant(index: number, withBarcode?: boolean): void
      deny(index: number): void
      requests(): MediaStreamConstraints[]
      states(): MediaStreamTrackState[]
      stop(): void
    }
  }
}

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

for (const mode of [
  'photo-close', 'photo-late-grant', 'photo-resize-narrow',
  'barcode-close', 'barcode-late-grant', 'barcode-switch', 'barcode-decode', 'barcode-denied-mobile',
]) {
  test(`camera media stays owned during ${mode}`, async ({ page, context, request, baseURL }, testInfo) => {
    const barcode = mode.startsWith('barcode-')
    const mobile = mode.endsWith('-mobile') || mode === 'barcode-switch'
    if (mobile) await page.setViewportSize({ width: 360, height: 740 })
    const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
    if (!token) throw new Error('The seeded local fixture account is not authenticated')
    const response = await request.get(`${API_BASE_URL}/open/forms/1`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    })
    expect(response.ok()).toBe(true)
    const source = await response.json()
    expect(source.title).toBe('Product feedback')
    const form = {
      ...source,
      title: he.forms.cameraUpload.takePhoto,
      language: 'he',
      layout_rtl: true,
      properties: [
        { id: 'audit_label', name: he.forms.cameraUpload.takePhoto, type: 'text' },
        { id: 'audit_file', name: he.forms.fileInput.attachedFiles, type: 'files', camera_upload: true },
        { id: 'audit_barcode', name: he.forms.barcodeInput.openCameraAria, type: 'barcode', decoders: ['qr_code_reader'] },
      ],
    }
    const row = {
      id: -9961,
      created_at: '2026-09-01T10:00:00.000000Z',
      audit_label: 'Owned camera response',
      audit_file: [],
      audit_barcode: '',
    }
    const blockedWrites: string[] = []
    const pageErrors: string[] = []
    page.on('pageerror', error => pageErrors.push(error.message))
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
            data: [{ id: row.id, data: row }],
            meta: { current_page: 1, last_page: 1, per_page: 100, total: 1 },
          },
        })
      } else if (operation.method() === 'POST' && path === '/audit/events') {
        await route.fulfill({ status: 204, body: '' })
      } else if (['GET', 'HEAD', 'OPTIONS'].includes(operation.method())) {
        await route.continue()
      } else {
        blockedWrites.push(`${operation.method()} ${path}`)
        await route.abort('blockedbyclient')
      }
    })
    await page.addInitScript(({ matrixSize, cells, mobile }) => {
      if (!navigator.mediaDevices) throw new Error('The local fixture requires a secure media context')
      if (mobile) Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'iPhone' })
      const streams: MediaStream[] = []
      const constraints: MediaStreamConstraints[] = []
      const pending: Array<{
        resolve: (stream: MediaStream) => void
        reject: (error: DOMException) => void
        settled: boolean
      }> = []
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        configurable: true,
        value: (requested: MediaStreamConstraints) => {
          constraints.push(structuredClone(requested))
          return new Promise<MediaStream>((resolve, reject) => {
            pending.push({ resolve, reject, settled: false })
          })
        },
      })
      const takePending = (index: number) => {
        const request = pending[index]
        if (!request || request.settled) throw new Error(`No pending fixture request ${index}`)
        request.settled = true
        return request
      }
      window.__auditCamera = {
        grant(index, withBarcode = false) {
          const request = takePending(index)
          const canvas = document.createElement('canvas')
          canvas.width = matrixSize * 8
          canvas.height = matrixSize * 8
          const drawing = canvas.getContext('2d')
          if (!drawing) throw new Error('The synthetic camera canvas is unavailable')
          drawing.fillStyle = withBarcode ? '#ffffff' : '#2563eb'
          drawing.fillRect(0, 0, canvas.width, canvas.height)
          if (withBarcode) {
            drawing.fillStyle = '#000000'
            cells.forEach((filled, cell) => {
              if (filled) drawing.fillRect((cell % matrixSize) * 8, Math.floor(cell / matrixSize) * 8, 8, 8)
            })
          }
          const stream = canvas.captureStream(10)
          streams.push(stream)
          request.resolve(stream)
        },
        deny(index) {
          takePending(index).reject(new DOMException('Controlled fixture denial', 'NotAllowedError'))
        },
        requests: () => constraints,
        states: () => streams.flatMap(stream => stream.getTracks().map(track => track.readyState)),
        stop: () => streams.forEach(stream => stream.getTracks().forEach(track => track.stop())),
      }
    }, { matrixSize, cells, mobile })

    try {
      await page.goto(`/forms/${source.slug}/show/submissions`)
      await page.waitForLoadState('networkidle')
      const cookies = page.getByRole('button', { name: 'אישור הכול', exact: true })
      if (await cookies.isVisible()) await cookies.click()
      if (!mobile) await page.getByTestId('submissions-view-table').click()
      const records = mobile ? page.getByTestId('submission-card') : page.getByRole('table').getByRole('row')
      const record = records.filter({
        has: page.getByText(row.audit_label, { exact: true }),
      })
      await expect(record).toBeVisible()
      await record.getByTestId('submission-more-button').click()
      await page.getByRole('menuitem', { name: he.forms.submissions.actions.edit, exact: true }).click()
      const viewer = page.getByRole('dialog', { name: he.forms.edit_submission_modal.title, exact: true })
      await expect(viewer.locator('input[name="audit_label"]')).toHaveValue(row.audit_label)
      const open = barcode
        ? viewer.getByRole('button', { name: new RegExp(he.forms.barcodeInput.openCameraAria) })
        : viewer.getByRole('button', { name: he.forms.fileInput.useCamera, exact: true })
      await expect(open).toBeVisible()
      if (mode === 'barcode-close') {
        await open.focus()
        await page.keyboard.press('Space')
      } else {
        await open.click()
      }
      await expect.poll(() => page.evaluate(() => window.__auditCamera.requests().length)).toBe(1)
      const close = viewer.getByRole('button', { name: he.forms.cameraUpload.closeCamera, exact: true })
      const guides = viewer.locator('video').locator('..').locator(':scope > .pointer-events-none')

      if (mode.endsWith('-late-grant')) {
        await close.focus()
        await page.keyboard.press('Space')
        await expect(open).toBeVisible()
        await page.evaluate(() => window.__auditCamera.grant(0))
      } else if (mode === 'barcode-denied-mobile') {
        await expect.soft(guides).toHaveCount(0)
        await page.evaluate(() => window.__auditCamera.deny(0))
        const title = viewer.getByText(he.forms.cameraUpload.allowCameraPermission, { exact: true })
        await expect(title).toBeVisible()
        await page.mouse.move(0, 0)
        await page.screenshot({ path: testInfo.outputPath('camera-permission-mobile.png'), animations: 'disabled' })
        const panel = title.locator('..')
        const feedback = await panel.evaluate(element => {
          const video = element.parentElement?.querySelector('video')
          const copy = element.querySelector('.text-xs')
          const icon = element.querySelector('[aria-hidden="true"]')
          const drawing = document.createElement('canvas').getContext('2d')
          if (!video || !copy || !icon || !drawing) throw new Error('The camera feedback fixture is incomplete')
          const paint = (layers: string[]) => {
            drawing.clearRect(0, 0, 1, 1)
            for (const color of layers) {
              drawing.fillStyle = color
              drawing.fillRect(0, 0, 1, 1)
            }
            const [red, green, blue] = drawing.getImageData(0, 0, 1, 1).data
            return `#${[red, green, blue].map(value => value.toString(16).padStart(2, '0')).join('')}`
          }
          const background = paint([
            '#ffffff', getComputedStyle(video).backgroundColor, getComputedStyle(element).backgroundColor,
          ])
          return {
            background,
            foreground: paint([background, getComputedStyle(copy).color]),
            iconHeight: icon.getBoundingClientRect().height,
          }
        })
        const foreground = relativeLuminance(feedback.foreground)
        const background = relativeLuminance(feedback.background)
        if (foreground === null || background === null) throw new Error('Invalid measured feedback colors')
        const ratio = contrastRatio(foreground, background)
        await testInfo.attach('camera-feedback-layout', {
          body: JSON.stringify({ ...feedback, contrast: ratio }),
          contentType: 'application/json',
        })
        await expect.soft(guides).toHaveCount(0)
        expect.soft(feedback.iconHeight).toBeGreaterThanOrEqual(24)
        expect.soft(ratio).toBeGreaterThanOrEqual(4.5)
        const retry = viewer.getByRole('button', { name: he.forms.cameraUpload.tryAgain, exact: true })
        await retry.scrollIntoViewIfNeeded()
        await expect(retry).toBeInViewport({ ratio: 0.99 })
        await retry.click()
        await expect.poll(() => page.evaluate(() => window.__auditCamera.requests().length)).toBe(2)
        await close.click()
        await expect(open).toBeVisible()
      } else if (mode === 'barcode-decode') {
        await page.evaluate(() => window.__auditCamera.grant(0, true))
        await expect(viewer.getByText(code, { exact: true })).toBeVisible()
      } else {
        await page.evaluate(() => window.__auditCamera.grant(0))
        await expect(close).toHaveAttribute('aria-label', he.forms.cameraUpload.closeCamera)
        await expect(guides).toHaveCount(barcode ? 1 : 0)
        if (mode === 'photo-resize-narrow') {
          await page.setViewportSize({ width: 360, height: 740 })
          await page.screenshot({ path: testInfo.outputPath('camera-resize-narrow.png') })
          const states = await page.evaluate(() => window.__auditCamera.states())
          await testInfo.attach('camera-resize-state', {
            body: JSON.stringify({ states, videoVisible: await viewer.locator('video').isVisible() }),
            contentType: 'application/json',
          })
          expect(states).toEqual(['live'])
          await expect(close).toBeVisible()
        }
        if (mode === 'barcode-switch') {
          expect(await page.evaluate(() => window.__auditCamera.requests())).toMatchObject([
            { video: { facingMode: 'environment' } },
          ])
          await viewer.getByRole('button', { name: he.forms.cameraUpload.switchCamera, exact: true }).click()
          await expect.poll(() => page.evaluate(() => window.__auditCamera.requests().length)).toBe(2)
          expect(await page.evaluate(() => window.__auditCamera.requests())).toMatchObject([
            { video: { facingMode: 'environment' } }, { video: { facingMode: 'user' } },
          ])
          await page.evaluate(() => window.__auditCamera.grant(1))
          await expect(close).toHaveAttribute('aria-label', he.forms.cameraUpload.closeCamera)
          await expect.poll(() => page.evaluate(() => window.__auditCamera.states())).toEqual(['ended', 'live'])
          await page.screenshot({ path: testInfo.outputPath('camera-scanner-mobile.png') })
        }
        await close.focus()
        await page.keyboard.press('Enter')
        await expect(mode === 'photo-resize-narrow' ? viewer.locator('#audit_file') : open).toBeVisible()
      }

      if (mode !== 'barcode-denied-mobile') {
        const count = mode === 'barcode-switch' ? 2 : 1
        await expect.poll(() => page.evaluate(() => window.__auditCamera.states()))
          .toEqual(Array.from({ length: count }, () => 'ended'))
      }
      await expect(viewer.locator('video')).toHaveCount(0)
      expect(blockedWrites).toEqual([])
      expect(pageErrors).toEqual([])
    } finally {
      if (!page.isClosed()) await page.evaluate(() => window.__auditCamera?.stop())
    }
  })
}
