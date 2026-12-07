import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { promisify } from 'node:util'
import { devices, expect, test as base, type BrowserContext, type Page } from '@playwright/test'

type OwnedForm = { id: number, slug: string, title: string, workspace_id: number }
type PublishedSigningForm = OwnedForm & { submit_button_text: string, submitted_text: string }
type Submission = { id: number, form_id: number, submission_id: string, data: Record<string, unknown> }
type Ink = { width: number, height: number, inkPixels: number, inkWidth: number, inkHeight: number, mask: number[] }
type OwnedAccount = {
  email: string
  password: string
  formTitle: string
  registrationAttempted: boolean
  userId?: number
  workspaceId?: number
  form?: OwnedForm
  attemptedCustomers: string[]
  submissionIds: number[]
  customerContexts: BrowserContext[]
  forbiddenBilling: string[]
}

const test = base.extend<{ ownedAccount: OwnedAccount }>({
  ownedAccount: async ({}, use) => {
    const id = randomUUID()
    await use({
      email: `signing020-${id}@business.test`,
      password: 'Synthetic-Signing-020!',
      formTitle: `Synthetic signing ${id}`,
      registrationAttempted: false,
      attemptedCustomers: [],
      submissionIds: [],
      customerContexts: [],
      forbiddenBilling: [],
    })
  },
})

const templateSlug = 'work-completion-confirmation-form-template'
const customerField = 'work-completion-client-name'
const signatureField = 'work-completion-signature'
const executeFile = promisify(execFile)
const requestOptions = { maxRedirects: 0, timeout: 10_000 }

function assignedUrl(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must identify the coordinator-assigned runtime`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || !url.port || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error(`${name} must be a loopback HTTP origin with an explicit assigned port`)
  }
  return url.origin
}

async function verifyHydratedRuntime(page: Page, ui: string, api: string) {
  const expectedVersion = process.env.PLAYWRIGHT_EXPECTED_APP_VERSION
  if (!expectedVersion || !/^[a-f0-9]{40}$/.test(expectedVersion)) {
    throw new Error('PLAYWRIGHT_EXPECTED_APP_VERSION must be the coordinator-confirmed full served commit SHA')
  }
  const readRuntime = () => page.evaluate(() => {
    const root = document.getElementById('__nuxt')
    const nuxt = root ? Reflect.get(root, '__vue_app__')?.$nuxt : undefined
    return {
      hydrated: nuxt?.isHydrating === false,
      appUrl: nuxt?.$config.public.appUrl,
      apiBase: nuxt?.$config.public.apiBase,
      appVersion: nuxt?.$config.public.appVersion,
    }
  })
  await expect.poll(async () => (await readRuntime()).hydrated).toBe(true)
  const runtime = await readRuntime()
  expect(assignedUrl(runtime.appUrl, 'Hydrated Nuxt appUrl')).toBe(ui)
  expect(assignedUrl(runtime.apiBase, 'Hydrated Nuxt apiBase')).toBe(api)
  expect(runtime.appVersion, 'The hydrated UI must match the assigned rebuilt revision').toBe(expectedVersion)
}

async function localRequestsOnly(context: BrowserContext, origins: Set<string>, api: string, forbiddenBilling: string[]) {
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!origins.has(url.origin)) return route.abort('blockedbyclient')
    if (url.origin === api && (url.pathname === '/subscription' || url.pathname.startsWith('/subscription/'))
      && (request.method() !== 'GET' || !['/subscription', '/subscription/overview', '/subscription/users-count'].includes(url.pathname))) {
      forbiddenBilling.push(url.pathname)
      return route.abort('blockedbyclient')
    }
    return route.continue()
  })
}

async function preparePage(page: Page) {
  page.setDefaultTimeout(30_000)
  page.setDefaultNavigationTimeout(60_000)
  await page.addLocatorHandler(page.getByRole('button', { name: /אישור הכול|accept all/i }).first(), locator => locator.click())
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())
}

async function authReady(page: Page, mode: 'register' | 'login') {
  const scaffold = page.getByTestId(`${mode}-page`)
  await expect(scaffold).toBeVisible()
  await expect(page.getByTestId(`${mode === 'register' ? 'login' : 'register'}-page`)).toHaveCount(0)
  const form = scaffold.locator('form').filter({ has: page.locator('input[name="email"]') })
  await expect(form).toHaveAttribute('aria-busy', 'false')
  await expect(form.locator('input[name="email"]')).toBeEditable()
  await expect(form.locator('input[name="password"]')).toBeEditable()
}

// Read-only oracle, independent of the production signature normalizer.
async function describeInk(page: Page, bytes: Buffer): Promise<Ink> {
  return page.evaluate(async (base64) => {
    const image = await createImageBitmap(new Blob([
      Uint8Array.from(atob(base64), character => character.charCodeAt(0)),
    ], { type: 'image/png' }))
    const { width, height } = image
    if (!width || !height || width * height > 4_000_000) throw new Error('Unexpected signature image dimensions')
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Cannot inspect actual signature image pixels')
    context.drawImage(image, 0, 0)
    image.close()
    const pixels = context.getImageData(0, 0, width, height).data
    const ink: number[] = []
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4
        const darkness = (255 - (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3) * pixels[offset + 3] / 255
        if (darkness < 128) continue
        ink.push(y * width + x)
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
    }
    const mask = new Array<number>(64 * 64).fill(0)
    if (ink.length === 0) return { width, height, inkPixels: 0, inkWidth: 0, inkHeight: 0, mask }
    const inkWidth = maxX - minX + 1
    const inkHeight = maxY - minY + 1
    for (const position of ink) {
      const x = Math.min(63, Math.floor(((position % width) - minX) * 64 / inkWidth))
      const y = Math.min(63, Math.floor((Math.floor(position / width) - minY) * 64 / inkHeight))
      mask[y * 64 + x] = 1
    }
    return { width, height, inkPixels: ink.length, inkWidth, inkHeight, mask }
  }, bytes.toString('base64'))
}

// Compare cropped ink, not PNG encoding or viewport-dependent whitespace.
// One grid-pixel tolerance accommodates antialiasing; coverage is bidirectional.
function inkMatch(left: Ink, right: Ink) {
  if (!left.inkPixels || !right.inkPixels) return 0
  const aspectRatio = (left.inkWidth / left.inkHeight) / (right.inkWidth / right.inkHeight)
  if (aspectRatio < 0.85 || aspectRatio > 1.15) return 0
  const coverage = (source: number[], target: number[]) => {
    let total = 0
    let matches = 0
    for (let index = 0; index < source.length; index++) {
      if (!source[index]) continue
      total++
      const x = index % 64
      const y = Math.floor(index / 64)
      let found = false
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tx = x + dx
          const ty = y + dy
          if (tx >= 0 && tx < 64 && ty >= 0 && ty < 64 && target[ty * 64 + tx]) found = true
        }
      }
      if (found) matches++
    }
    return total ? matches / total : 0
  }
  return Math.min(coverage(left.mask, right.mask), coverage(right.mask, left.mask))
}

async function compositeSoftMask(page: Page, imageBytes: Buffer, maskBytes: Buffer) {
  const base64 = await page.evaluate(async ({ image, mask }) => {
    const decode = (value: string) => createImageBitmap(new Blob([
      Uint8Array.from(atob(value), character => character.charCodeAt(0)),
    ], { type: 'image/png' }))
    const rgb = await decode(image)
    const alpha = await decode(mask)
    const { width, height } = rgb
    if (!width || !height || width * height > 4_000_000 || alpha.width !== width || alpha.height !== height) {
      throw new Error('Unsupported PDF soft-mask dimensions; inspect the retained full-page raster')
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Cannot composite extracted PDF image pixels')
    context.drawImage(alpha, 0, 0)
    const opacity = context.getImageData(0, 0, width, height).data
    context.clearRect(0, 0, width, height)
    context.drawImage(rgb, 0, 0)
    const pixels = context.getImageData(0, 0, width, height)
    for (let offset = 0; offset < pixels.data.length; offset += 4) {
      pixels.data[offset + 3] = Math.round(pixels.data[offset + 3] * opacity[offset] / 255)
    }
    context.putImageData(pixels, 0, 0)
    // Match describeInk's white-background interpretation and keep the
    // composited evidence readable in viewers with a dark transparent backdrop.
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = 'white'
    context.fillRect(0, 0, width, height)
    rgb.close()
    alpha.close()
    return canvas.toDataURL('image/png').split(',')[1]
  }, { image: imageBytes.toString('base64'), mask: maskBytes.toString('base64') })
  return Buffer.from(base64, 'base64')
}

async function extractPdfInk(page: Page, pdfPath: string, imagePrefix: string) {
  const { stdout: inventory } = await executeFile('pdfimages', ['-list', pdfPath])
  await writeFile(`${imagePrefix}-inventory.txt`, inventory, { flag: 'wx' })
  await executeFile('pdfimages', ['-png', pdfPath, imagePrefix])
  const entries = inventory.split('\n').filter(line => /^\s*\d+\s+\d+\s/.test(line)).map(line => {
    const columns = line.trim().split(/\s+/)
    const [pageNumber, number, type, width, height, color, components, bits] = columns
    if (columns.length < 12 || !['image', 'smask'].includes(type)) {
      throw new Error(`Unsupported PDF image inventory row; inspect the retained raster: ${line}`)
    }
    return {
      pageNumber, number: Number(number), type, width, height, color, components, bits,
      objectId: `${columns[10]}:${columns[11]}`,
      file: `${imagePrefix}-${number.padStart(3, '0')}.png`,
    }
  })
  const images: Array<{ file: string, rawFiles: string[], ink: Ink }> = []
  for (let index = 0; index < entries.length; index++) {
    const image = entries[index]
    if (image.type !== 'image') throw new Error('Orphan PDF soft mask; inspect the retained image inventory')
    let bytes = await readFile(image.file)
    let file = image.file
    const rawFiles = [image.file]
    const mask = entries[index + 1]
    if (mask?.type === 'smask') {
      if (mask.pageNumber !== image.pageNumber || mask.number !== image.number + 1
        || mask.objectId !== image.objectId || mask.width !== image.width || mask.height !== image.height
        || mask.color !== 'gray' || mask.components !== '1' || mask.bits !== '8') {
        throw new Error('Unsupported or mismatched PDF soft mask; inspect the retained image inventory and raster')
      }
      // Poppler exports RGB and its following SMask separately. Only their
      // composition is visible ink; neither raw plane is an independent image.
      bytes = await compositeSoftMask(page, bytes, await readFile(mask.file))
      file = `${imagePrefix}-${String(image.number).padStart(3, '0')}-composited.png`
      await writeFile(file, bytes, { flag: 'wx' })
      rawFiles.push(mask.file)
      index++
    }
    images.push({ file, rawFiles, ink: await describeInk(page, bytes) })
  }
  return images
}

async function signAsCustomer(page: Page, ui: string, api: string, form: PublishedSigningForm, customer: string, job: string, index: number) {
  await page.goto(`${ui}/forms/${form.slug}`)
  await expect(page.locator(`input[name="${customerField}"]`)).toBeEditable()
  await verifyHydratedRuntime(page, ui, api)
  expect(await page.evaluate(() => navigator.maxTouchPoints > 0)).toBe(index === 2)
  for (const field of ['work-completion-provider-name', customerField, 'work-completion-work-description', 'work-completion-notes']) {
    await expect(page.locator(`[name="${field}"]`)).toHaveValue('')
  }
  const signature = page.locator(`[id="${signatureField}"]`)
  await expect(signature.locator('img')).toHaveCount(0)
  await expect(signature.locator('input[type="checkbox"]')).not.toBeChecked()
  await expect(signature.locator('canvas')).toHaveCount(0)
  await page.locator('[name="work-completion-provider-name"]').fill('Synthetic Service Business')
  await page.locator(`[name="${customerField}"]`).fill(customer)
  await page.locator('[name="work-completion-work-description"]').fill(job)
  await page.locator('[name="work-completion-notes"]').fill(`Notes for ${customer}`)
  await page.locator('[id="work-completion-date"]').click()
  await page.locator('.vc-day.is-today .vc-day-content').click()
  await page.locator('[id="work-completion-satisfaction"]').click()
  await page.getByRole('option', { name: 'כן, עם הערות', exact: true }).click()

  const submit = page.getByRole('button', { name: form.submit_button_text, exact: true })
  await submit.click({ timeout: 30_000 })
  await expect(signature.locator('input[type="checkbox"]')).toHaveAttribute('aria-invalid', 'true')
  // Accepting consent replaces the checkbox; .check() would wait for a
  // checked state on a control that intentionally no longer exists.
  if (index === 2) await signature.locator('input[type="checkbox"]').tap()
  else await signature.locator('input[type="checkbox"]').click()
  await expect(signature.locator('input[type="checkbox"]')).toHaveCount(0)
  const canvas = signature.locator('canvas')
  await expect(canvas).toBeVisible()
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  if (!box) throw new Error('The actual customer signature pad has no usable bounds')
  if (index === 2) {
    const touch = await page.context().newCDPSession(page)
    try {
      const points = [[15, 65], [25, 25], [60, 15], [85, 35], [65, 60], [30, 65], [105, 75], [135, 30]]
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: box.x + points[0][0], y: box.y + points[0][1] }],
      })
      for (let segment = 1; segment < points.length; segment++) {
        const [fromX, fromY] = points[segment - 1]
        const [toX, toY] = points[segment]
        for (let step = 1; step <= 8; step++) {
          await touch.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{
              x: box.x + fromX + (toX - fromX) * step / 8,
              y: box.y + fromY + (toY - fromY) * step / 8,
            }],
          })
          await page.waitForTimeout(20)
        }
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await touch.detach()
    }
  } else {
    await page.mouse.move(box.x + 15, box.y + 60)
    await page.mouse.down()
    await page.mouse.move(box.x + 50, box.y + 15, { steps: 8 })
    await page.mouse.move(box.x + 85, box.y + 80, { steps: 8 })
    await page.mouse.move(box.x + 125, box.y + 35, { steps: 8 })
    await page.mouse.up()
  }

  const nativeInk = await canvas.evaluate(element => {
    if (!(element instanceof HTMLCanvasElement)) throw new Error('Expected the actual native signature canvas')
    return element.toDataURL('image/png')
  })
  const [submission] = await Promise.all([
    page.waitForResponse(res => res.request().method() === 'POST' && res.url().includes('/answer')),
    index === 2 ? submit.tap() : submit.click(),
  ])
  expect(submission.ok(), await submission.text()).toBeTruthy()
  const successText = await page.evaluate(html =>
    new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim(), form.submitted_text)
  if (!successText) throw new Error('The published form has no readable success message')
  await expect(page.locator('.form-success-page')).toBeVisible()
  await expect(page.locator('.form-success-page')).toContainText(successText)
  await expect(page.locator(`[name="${customerField}"]`)).toHaveCount(0)
  return Buffer.from(nativeInk.split(',')[1], 'base64')
}

// Keep cleanup errors separate from the original journey failure. Recover only
// the exact UUID fixture, and refuse deletion if any ownership check differs.
test.afterEach(async ({ page, request, ownedAccount }, testInfo) => {
  for (const context of ownedAccount.customerContexts) await context.close()
  if (!ownedAccount.registrationAttempted) return
  test.setTimeout(90_000)
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER).toBe('1')
  assignedUrl(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
  const api = assignedUrl(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
  expect(ownedAccount.email).toMatch(/^signing020-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}@business\.test$/)
  expect(ownedAccount.formTitle).toBe(`Synthetic signing ${ownedAccount.email.slice('signing020-'.length).split('@')[0]}`)
  if (!page.isClosed()) await page.close()
  const options = requestOptions
  const admin = await request.post(`${api}/login`, {
    ...options,
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(admin.ok(), 'Fixture inspection login failed').toBe(true)
  const adminToken = (await admin.json()).token
  expect(adminToken).toEqual(expect.any(String))
  const adminOptions = { ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${adminToken}` } }
  const matches = async (): Promise<Array<{ id: number, email: string }>> => {
    const response = await request.get(`${api}/admin/users`, {
      ...adminOptions, params: { q: ownedAccount.email, per_page: 100 },
    })
    expect(response.ok(), 'Exact owned account lookup failed').toBe(true)
    const { data, meta } = await response.json()
    expect(Array.isArray(data)).toBe(true)
    expect(meta.last_page, 'Fixture lookup must not be truncated').toBe(1)
    return data.filter((user: { email: string }) => user.email === ownedAccount.email)
  }
  const accounts = await matches()
  if (accounts.length === 0 && ownedAccount.userId === undefined) return
  expect(accounts).toHaveLength(1)
  const account = accounts[0]
  expect(Number.isSafeInteger(account.id) && account.id > 0).toBe(true)
  if (ownedAccount.userId !== undefined) expect(account.id).toBe(ownedAccount.userId)
  const login = await request.post(`${api}/login`, {
    ...options,
    data: { email: ownedAccount.email, password: ownedAccount.password, remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(login.ok(), 'Owned account cleanup login failed').toBe(true)
  const token = (await login.json()).token
  expect(token).toEqual(expect.any(String))
  const userOptions = { ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } }
  const current = await request.get(`${api}/user`, userOptions)
  expect(current.ok()).toBe(true)
  const currentUser = await current.json()
  expect(currentUser).toMatchObject({
    id: account.id, email: ownedAccount.email, name: 'Synthetic signing business',
    admin: false, moderator: false, template_editor: false,
    is_subscribed: false, has_enterprise_subscription: false, has_customer_id: false,
    plan_tier: 'free',
  })
  const details = await request.get(`${api}/moderator/fetch-user/${account.id}`, adminOptions)
  expect(details.ok()).toBe(true)
  expect(await details.json()).toMatchObject({
    user: { id: account.id, email: ownedAccount.email },
    context: { has_customer: false, is_subscribed: false, plan_tier: 'free' },
  })
  const providers = await request.get(`${api}/open/providers`, userOptions)
  expect(providers.ok()).toBe(true)
  expect(await providers.json()).toEqual([])
  const response = await request.get(`${api}/open/workspaces`, userOptions)
  expect(response.ok()).toBe(true)
  const workspaces: Array<{ id: number, users_count: number, users: Array<{ id: number }> }> = await response.json()
  expect(Array.isArray(workspaces)).toBe(true)
  expect(workspaces.length).toBeLessThanOrEqual(1)
  if (ownedAccount.workspaceId !== undefined) expect(workspaces.map(workspace => workspace.id)).toEqual([ownedAccount.workspaceId])
  for (const workspace of workspaces) {
    expect(Number.isSafeInteger(workspace.id) && workspace.id > 0).toBe(true)
    expect(workspace.users_count).toBe(1)
    expect(workspace.users.map(user => user.id)).toEqual([account.id])
  }

  const formResponse = await request.get(`${api}/open/forms`, userOptions)
  expect(formResponse.ok()).toBe(true)
  const forms: OwnedForm[] = await formResponse.json()
  expect(Array.isArray(forms)).toBe(true)
  expect(forms.length).toBeLessThanOrEqual(1)
  if (ownedAccount.form) expect(forms.map(form => form.id)).toEqual([ownedAccount.form.id])
  const deletedSubmissions: number[] = []
  for (const form of forms) {
    expect(form.title).toBe(ownedAccount.formTitle)
    expect(Number.isSafeInteger(form.id) && form.id > 0).toBe(true)
    expect(form.slug).toEqual(expect.any(String))
    expect(form.slug.length).toBeGreaterThan(0)
    expect(workspaces.map(workspace => workspace.id)).toEqual([form.workspace_id])
    if (ownedAccount.form) expect(form.slug).toBe(ownedAccount.form.slug)
    const rowsResponse = await request.get(`${api}/open/forms/${form.id}/submissions`, userOptions)
    expect(rowsResponse.ok()).toBe(true)
    const { data: rows, meta }: { data: Submission[], meta: { last_page: number } } = await rowsResponse.json()
    expect(Array.isArray(rows)).toBe(true)
    expect(meta.last_page).toBe(1)
    expect(rows.length).toBeLessThanOrEqual(2)
    expect(new Set(rows.map(row => row.data[customerField])).size).toBe(rows.length)
    for (const id of ownedAccount.submissionIds) expect(rows.map(row => row.id)).toContain(id)
    for (const row of rows) {
      expect(Number.isSafeInteger(row.id) && row.id > 0).toBe(true)
      expect(row.form_id).toBe(form.id)
      expect(ownedAccount.attemptedCustomers).toContain(row.data[customerField])
      const suffix = row.data[customerField] === 'Synthetic Customer A' ? 'A' : 'B'
      expect(row.data).toMatchObject({
        [customerField]: `Synthetic Customer ${suffix}`,
        'work-completion-provider-name': 'Synthetic Service Business',
        'work-completion-work-description': `Synthetic Job ${suffix}`,
        'work-completion-notes': `Notes for Synthetic Customer ${suffix}`,
        status: 'completed',
      })
    }
    // All records are checked before the first deletion, including submissions
    // recovered after a lost browser response. Never use a broad admin delete.
    for (const row of rows) {
      const removed = await request.delete(`${api}/open/forms/${form.id}/submissions/${row.id}`, userOptions)
      expect(removed.ok(), `Owned submission ${row.id} deletion failed`).toBe(true)
      deletedSubmissions.push(row.id)
    }
    const remainingRows = await request.get(`${api}/open/forms/${form.id}/submissions`, userOptions)
    expect(remainingRows.ok()).toBe(true)
    expect((await remainingRows.json()).data).toEqual([])
    const deleted = await request.delete(`${api}/open/forms/${form.id}`, userOptions)
    expect(deleted.ok(), 'Owned form deletion failed').toBe(true)
    const purged = await request.delete(`${api}/open/forms/${encodeURIComponent(form.slug)}/force`, userOptions)
    expect(purged.ok(), 'Owned form purge failed').toBe(true)
    const remainingForm = await request.get(`${api}/open/forms/${encodeURIComponent(form.slug)}`, userOptions)
    expect(remainingForm.status()).toBe(404)
  }
  const remainingForms = await request.get(`${api}/open/forms`, userOptions)
  expect(remainingForms.ok()).toBe(true)
  expect(await remainingForms.json()).toEqual([])
  const removed = await request.delete(`${api}/user`, userOptions)
  expect(removed.ok(), 'Owned account deletion failed').toBe(true)
  await expect.poll(matches).toEqual([])
  for (const workspace of workspaces) {
    const remaining = await request.get(`${api}/admin/workspaces/${workspace.id}`, adminOptions)
    expect(remaining.status(), 'Owned workspace survived account deletion').toBe(404)
  }
  await testInfo.attach('owned-fixture-cleanup', {
    body: JSON.stringify({ userId: account.id, workspaceIds: workspaces.map(workspace => workspace.id), formIds: forms.map(form => form.id), submissionIds: deletedSubmissions, removed: true }),
    contentType: 'application/json',
  })
  expect(ownedAccount.forbiddenBilling).toEqual([])
})

test('starts from the sender page and collects two independent customer signatures and final PDFs', async ({ page, browser, request, ownedAccount }, testInfo) => {
  test.setTimeout(360_000)
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER, 'No automatic/shared stack is permitted').toBe('1')
  const ui = assignedUrl(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
  const api = assignedUrl(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
  const origins = new Set([new URL(ui).origin, new URL(api).origin])
  await localRequestsOnly(page.context(), origins, api, ownedAccount.forbiddenBilling)
  await preparePage(page)

  const { email, password } = ownedAccount
  await page.goto(`${ui}/features/send-for-signature`)
  await expect(page.getByTestId('send-signature-start')).toHaveAttribute('href', `/register?template=${templateSlug}&ref=features_send_for_signature`)
  await page.getByTestId('send-signature-start').click()
  await authReady(page, 'register')
  await verifyHydratedRuntime(page, ui, api)
  await page.locator('input[name="email"]').fill(email)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('Synthetic signing business')
  await page.locator('input[name="password"]').fill(password)
  await expect(page.locator('input[name="email"]')).toHaveValue(email)
  await expect(page.locator('input[name="password"]')).toHaveValue(password)
  ownedAccount.registrationAttempted = true
  const [registration] = await Promise.all([
    page.waitForResponse(res => res.url() === `${api}/register` && res.request().method() === 'POST'),
    page.locator('button[type="submit"]').click(),
  ])
  expect(registration.ok(), await registration.text()).toBeTruthy()
  const { user } = await registration.json()
  expect(user.email).toBe(email)
  expect(Number.isSafeInteger(user.id) && user.id > 0).toBe(true)
  ownedAccount.userId = user.id
  expect(Boolean(user.admin || user.moderator || user.template_editor)).toBe(false)
  await expect(page).toHaveURL(new RegExp(`/welcome\\?.*template=${templateSlug}`))
  await expect(page.getByTestId('welcome-start-selected-template')).toBeVisible()
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.locator('#form-editor')).toBeVisible()
  await expect(page.locator('.form-editor-preview')).toContainText('חתימת הלקוח לאישור ביצוע העבודה')

  // Local verification fixture only: the author still registers/logs in through
  // the real UI. The assigned stack must disable external mail and providers.
  const admin = await request.post(`${api}/login`, {
    ...requestOptions,
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(admin.ok(), await admin.text()).toBeTruthy()
  const verified = await request.patch(`${api}/admin/users/${user.id}/email-verification`, {
    ...requestOptions,
    headers: { Accept: 'application/json', Authorization: `Bearer ${(await admin.json()).token}` },
  })
  expect(verified.ok(), await verified.text()).toBeTruthy()
  await page.context().clearCookies({ name: /^(opnform_token|token)$/ })
  await page.goto(`${ui}/features/send-for-signature`)
  await page.getByTestId('send-signature-start').click()
  await authReady(page, 'register')
  await page.locator('header a[href^="/login"]').click()
  await expect(page).toHaveURL(new RegExp(`/login\\?.*template=${templateSlug}`))
  await authReady(page, 'login')
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await expect(page.locator('input[name="email"]')).toHaveValue(email)
  await expect(page.locator('input[name="password"]')).toHaveValue(password)
  const [login] = await Promise.all([
    page.waitForResponse(
      res => res.url() === `${api}/login` && res.request().method() === 'POST',
      { timeout: 30_000 },
    ),
    page.locator('button[type="submit"]').click(),
  ])
  expect(login.ok(), await login.text()).toBeTruthy()
  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${(await login.json()).token}`,
    'User-Agent': await page.evaluate(() => navigator.userAgent),
  }
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${templateSlug}`))
  await expect(page.locator('#form-editor')).toBeVisible()
  await expect(page.locator('.form-editor-preview')).toContainText('חתימת הלקוח לאישור ביצוע העבודה')

  const workspaceResponse = await request.get(`${api}/open/workspaces`, { ...requestOptions, headers })
  expect(workspaceResponse.ok(), await workspaceResponse.text()).toBeTruthy()
  const workspaces = await workspaceResponse.json()
  expect(workspaces).toHaveLength(1)
  const workspace = workspaces[0]
  ownedAccount.workspaceId = workspace.id
  expect(workspace.plan_tier).toBe('free')
  expect(workspace.signed_submissions_used).toBe(0)
  await page.locator('#form-editor-title').fill(ownedAccount.formTitle)
  const [publication] = await Promise.all([
    page.waitForResponse(async res => {
      if (!res.url().startsWith(`${api}/open/forms`) || !['POST', 'PUT'].includes(res.request().method()) || !res.ok()) return false
      return (await res.json()).form?.visibility === 'public'
    }),
    page.getByTestId('save-form-button').click(),
  ])
  const form = (await publication.json()).form
  expect(Number.isSafeInteger(form.id) && form.id > 0).toBe(true)
  expect(form.title).toBe(ownedAccount.formTitle)
  expect(form.submit_button_text).toEqual(expect.any(String))
  expect(form.submit_button_text.length).toBeGreaterThan(0)
  expect(form.submitted_text).toEqual(expect.any(String))
  expect(form.submitted_text.length).toBeGreaterThan(0)
  ownedAccount.form = form
  expect(form.published_at).toBeTruthy()
  expect(form.properties.find((field: { id: string }) => field.id === signatureField).required).toBe(true)
  expect(form.pdf_settings?.include_signature_certificate ?? false).toBe(false)
  await expect(page).toHaveURL(`${ui}/forms/${form.slug}/show/share`)

  const ids = ownedAccount.submissionIds
  const pdfHashes: string[] = []
  const nativeInks: Ink[] = []
  const storedInks: Ink[] = []
  const inkEvidence: Record<string, unknown>[] = []
  for (const [index, customer, job] of [
    [1, 'Synthetic Customer A', 'Synthetic Job A'],
    [2, 'Synthetic Customer B', 'Synthetic Job B'],
  ] as const) {
    const customerContext = await browser.newContext(index === 2
      ? {
          viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
          deviceScaleFactor: 3, userAgent: devices['Pixel 7'].userAgent,
        }
      : { viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false })
    ownedAccount.customerContexts.push(customerContext)
    await localRequestsOnly(customerContext, origins, api, ownedAccount.forbiddenBilling)
    const customerPage = await customerContext.newPage()
    await preparePage(customerPage)
    ownedAccount.attemptedCustomers.push(customer)
    const nativeBytes = await signAsCustomer(customerPage, ui, api, form, customer, job, index)
    await writeFile(testInfo.outputPath(`customer-${index}-native-ink.png`), nativeBytes, { flag: 'wx' })
    const native = await describeInk(customerPage, nativeBytes)
    expect(native.inkPixels, 'The real mouse/touch gesture must leave visible ink').toBeGreaterThan(24)
    nativeInks.push(native)
    expect((await customerContext.cookies()).some(cookie => /^(opnform_token|token)$/.test(cookie.name))).toBe(false)
    if (index === 2) {
      await customerPage.goto(`${ui}/features/send-for-signature`)
      await verifyHydratedRuntime(customerPage, ui, api)
      await expect(customerPage.getByTestId('send-signature-start')).toHaveAttribute('href', `/register?template=${templateSlug}&ref=features_send_for_signature`)
      expect(await customerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await customerPage.screenshot({ path: testInfo.outputPath('sender-page-mobile.png'), fullPage: true })
    }
    await customerContext.close()

    const rowsResponse = await request.get(`${api}/open/forms/${form.id}/submissions`, { ...requestOptions, headers })
    expect(rowsResponse.ok(), await rowsResponse.text()).toBeTruthy()
    const rows = (await rowsResponse.json()).data
    expect(rows).toHaveLength(index)
    const submission = rows.find((row: { data: Record<string, unknown> }) => row.data[customerField] === customer)
    expect(submission.data['work-completion-work-description']).toBe(job)
    expect(submission.data.status).toBe('completed')
    expect(submission.data[signatureField]).toBeTruthy()
    expect(ids).not.toContain(submission.id)
    ids.push(submission.id)
    if (index === 2) expect(JSON.stringify(submission.data)).not.toContain('Synthetic Customer A')
    const evidenceResponse = await request.post(`${api}/signature/verify`, {
      ...requestOptions,
      data: { reference: submission.submission_id },
    })
    expect(evidenceResponse.ok(), await evidenceResponse.text()).toBeTruthy()
    const evidence = (await evidenceResponse.json()).verification
    expect(evidence.valid).toBe(true)
    expect(evidence.consent.present).toBe(true)

    const signatureFiles = submission.data[signatureField]
    expect(Array.isArray(signatureFiles)).toBe(true)
    expect(signatureFiles).toHaveLength(1)
    expect(typeof signatureFiles[0].file_url).toBe('string')
    const storedUrl = new URL(signatureFiles[0].file_url)
    expect(storedUrl.origin).toBe(api)
    expect(storedUrl.pathname.startsWith(`/open/forms/${form.id}/submissions/file/`)).toBe(true)
    const storedResponse = await request.get(storedUrl.href, { ...requestOptions, headers })
    expect(storedResponse.ok(), 'Cannot retrieve the actual stored signature for this customer').toBe(true)
    const storedBytes = await storedResponse.body()
    expect(storedBytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    await writeFile(testInfo.outputPath(`customer-${index}-stored-ink.png`), storedBytes, { flag: 'wx' })
    const stored = await describeInk(page, storedBytes)
    const nativeToStored = inkMatch(native, stored)
    if (index === 1) await page.removeLocatorHandler(page.locator('.formy-tour-skip').first())
    await page.goto(`${ui}/forms/${form.slug}/show/submissions`)
    await verifyHydratedRuntime(page, ui, api)
    if (index === 1) {
      // The first-visit tour starts after the table loads. Finish its real
      // dismissal before opening a modal, or its outside click closes it.
      const skipTour = page.locator('.formy-tour-skip').first()
      const [tourFinished] = await Promise.all([
        page.waitForResponse(res => res.url() === `${api}/user/tours/submissions/complete` && res.request().method() === 'POST'),
        skipTour.click(),
      ])
      expect(tourFinished.ok(), await tourFinished.text()).toBeTruthy()
      await expect(skipTour).toBeHidden()
    }
    const row = page.locator(`[data-testid="submission-overview-row"][data-submission-id="${submission.id}"]`)
    await row.getByTestId('submission-view-button').click()
    await expect(page).toHaveURL(`${ui}/forms/${form.slug}/show/submissions?view=${submission.id}`)
    const detail = page.getByTestId('submission-detail-dialog')
    await expect(detail).toContainText(customer)
    await expect(detail).toContainText(job)
    await detail.getByTestId('submission-export-trigger').click()
    const exportDialog = page.getByTestId('submission-export-modal')
    await expect(exportDialog).toBeVisible()
    await exportDialog.getByRole('radio', { name: /PDF/ }).check()
    await expect(exportDialog.getByRole('radio', { name: /PDF/ })).toBeChecked()
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 90_000 }),
      page.waitForResponse(res => res.request().method() === 'GET'
        && res.url().split('?')[0] === `${api}/open/forms/${form.id}/submissions/${submission.id}/pdf`, { timeout: 90_000 })
        .then(response => expect(response.ok(), `Actual submission PDF returned HTTP ${response.status()}`).toBeTruthy()),
      exportDialog.getByTestId('submission-export-submit').click(),
    ])
    expect(await download.failure()).toBeNull()
    const pdfPath = testInfo.outputPath(`customer-${index}.pdf`)
    await download.saveAs(pdfPath)
    await executeFile('pdftoppm', ['-r', '110', '-png', pdfPath, testInfo.outputPath(`customer-${index}-page`)])
    const bytes = await readFile(pdfPath)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(1000)
    const { stdout } = await executeFile('pdftotext', ['-layout', pdfPath, '-'])
    const documentText = stdout.replace(/\s+/g, ' ')
    expect(documentText).toContain(customer)
    expect(documentText).toContain(job)
    expect(documentText).not.toContain(index === 1 ? 'Synthetic Customer B' : 'Synthetic Customer A')
    expect(documentText).not.toContain(index === 1 ? 'Synthetic Job B' : 'Synthetic Job A')
    expect(documentText).not.toMatch(/sign_[a-f0-9-]+\.png/i)
    const imagePrefix = testInfo.outputPath(`customer-${index}-pdf-ink`)
    const images = await extractPdfInk(page, pdfPath, imagePrefix)
    expect(images.length, 'Actual PDF must embed the stored ink, not just its filename').toBeGreaterThan(0)
    const scores = images.map(image => inkMatch(stored, image.ink))
    const storedToPdf = Math.max(...scores)
    const record = {
      customer, submissionId: submission.id, nativeToStored, storedToPdf,
      nativeSha256: createHash('sha256').update(nativeBytes).digest('hex'),
      storedSha256: createHash('sha256').update(storedBytes).digest('hex'),
      matchingPdfImage: basename(images[scores.indexOf(storedToPdf)].file),
      images: images.map((image, position) => ({
        file: basename(image.file), rawFiles: image.rawFiles.map(file => basename(file)), score: scores[position],
      })),
    }
    await testInfo.attach(`customer-${index}-ink-correspondence`, {
      body: JSON.stringify(record), contentType: 'application/json',
    })
    if (index === 2) expect(inkMatch(nativeInks[0], native), 'Independent customer strokes must be visibly different').toBeLessThan(0.8)
    expect(nativeToStored, 'Persisted signature must correspond to the actual native stroke of this customer').toBeGreaterThanOrEqual(0.9)
    expect(storedToPdf, 'Actual downloaded PDF ink must correspond to the stored signature of this customer').toBeGreaterThanOrEqual(0.9)
    for (const previous of storedInks) {
      expect(Math.max(...images.map(image => inkMatch(previous, image.ink))), 'Ink from the other customer must not carry into this PDF').toBeLessThan(0.9)
    }
    storedInks.push(stored)
    inkEvidence.push(record)
    pdfHashes.push(createHash('sha256').update(bytes).digest('hex'))
    await testInfo.attach(`customer-${index}-final-document`, { path: pdfPath, contentType: 'application/pdf' })
    await expect(page.getByTestId('submission-export-result')).toBeVisible()
    await exportDialog.getByTestId('submission-export-close').click()
    await expect(exportDialog).toBeHidden()
  }
  expect(new Set(pdfHashes).size).toBe(2)
  const finalWorkspace = await request.get(`${api}/open/workspaces`, { ...requestOptions, headers })
  expect(finalWorkspace.ok(), await finalWorkspace.text()).toBeTruthy()
  expect((await finalWorkspace.json())[0].signed_submissions_used).toBe(2)

  await page.goto(`${ui}/features/send-for-signature`)
  await expect(page.getByTestId('send-signature-start')).toHaveAttribute('href', `/forms/create?template=${templateSlug}&ref=features_send_for_signature`)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('sender-page-desktop.png'), fullPage: true })
  await testInfo.attach('synthetic-completions', {
    body: JSON.stringify({ template: templateSlug, formId: form.id, submissionIds: ids, pdfHashes, inkEvidence }),
    contentType: 'application/json',
  })
})

test('ink correspondence rejects blank, different, stretched and extra ink', () => {
  const shape = (points: number[]): Ink => ({
    width: 64, height: 64, inkWidth: 64, inkHeight: 64, inkPixels: points.length,
    mask: Array.from({ length: 64 * 64 }, (_, index) => Number(points.includes(index))),
  })
  const horizontal = shape(Array.from({ length: 40 }, (_, index) => 20 * 64 + index + 10))
  const vertical = shape(Array.from({ length: 40 }, (_, index) => (index + 10) * 64 + 20))
  const shifted = shape(Array.from({ length: 40 }, (_, index) => 21 * 64 + index + 10))
  const filled = shape(Array.from({ length: 64 * 64 }, (_, index) => index))
  expect(inkMatch(horizontal, horizontal)).toBe(1)
  expect(inkMatch(horizontal, shifted)).toBe(1)
  expect(inkMatch(horizontal, shape([]))).toBe(0)
  expect(inkMatch(horizontal, vertical)).toBeLessThan(0.2)
  expect(inkMatch(horizontal, filled)).toBeLessThan(0.2)
  expect(inkMatch(horizontal, { ...horizontal, inkWidth: 16 })).toBe(0)
})

test('PDF image extraction composites transparent ink and rejects different or blank controls', async ({ page }, testInfo) => {
  await page.context().setOffline(true)
  const { PDFDocument } = await import('pdf-lib')
  const controls = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 100
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Cannot draw the transparent oracle control')
    return ['transparent', 'different', 'blank', 'opaque'].map(kind => {
      context.clearRect(0, 0, canvas.width, canvas.height)
      if (kind === 'opaque') {
        context.fillStyle = 'white'
        context.fillRect(0, 0, canvas.width, canvas.height)
      }
      if (kind !== 'blank') {
        const points = kind === 'different'
          ? [[15, 65], [25, 25], [60, 15], [85, 35], [65, 60], [30, 65], [105, 75], [135, 30]]
          : [[15, 65], [45, 15], [85, 80], [130, 30]]
        context.lineWidth = 4
        context.beginPath()
        context.moveTo(points[0][0], points[0][1])
        for (const [x, y] of points.slice(1)) context.lineTo(x, y)
        context.stroke()
      }
      return { kind, base64: canvas.toDataURL('image/png').split(',')[1] }
    })
  })
  const pdf = await PDFDocument.create()
  const sources: Ink[] = []
  for (const control of controls) {
    const bytes = Buffer.from(control.base64, 'base64')
    await writeFile(testInfo.outputPath(`${control.kind}-control.png`), bytes, { flag: 'wx' })
    sources.push(await describeInk(page, bytes))
    const image = await pdf.embedPng(bytes)
    pdf.addPage([200, 140]).drawImage(image, { x: 20, y: 20, width: 160, height: 100 })
  }
  const pdfPath = testInfo.outputPath('image-controls.pdf')
  await writeFile(pdfPath, await pdf.save(), { flag: 'wx' })
  await executeFile('pdftoppm', ['-r', '72', '-png', pdfPath, testInfo.outputPath('image-controls-page')])
  const images = await extractPdfInk(page, pdfPath, testInfo.outputPath('image-controls-ink'))
  expect(images).toHaveLength(4)
  expect(images.map(image => image.rawFiles.length)).toEqual([2, 2, 2, 1])
  const rawScores: number[] = []
  for (const file of images[0].rawFiles) {
    rawScores.push(inkMatch(sources[0], await describeInk(page, await readFile(file))))
  }
  const scores = images.map(image => inkMatch(sources[0], image.ink))
  await testInfo.attach('actual-pdf-image-controls', {
    body: JSON.stringify({ rawScores, scores, images: images.map(image => ({
      file: basename(image.file), rawFiles: image.rawFiles.map(file => basename(file)), inkPixels: image.ink.inkPixels,
    })) }), contentType: 'application/json',
  })
  expect(Math.max(...rawScores), 'Uncomposited RGB and SMask reproduce the original false rejection').toBeLessThan(0.9)
  expect(scores[0], 'A transparent source must match its composited PDF image').toBeGreaterThanOrEqual(0.9)
  expect(scores[1], 'The different image must not inherit the first image mask').toBeLessThan(0.9)
  expect(inkMatch(sources[1], images[1].ink)).toBeGreaterThanOrEqual(0.9)
  expect(images[2].ink.inkPixels, 'Fully transparent black RGB must remain invisible').toBe(0)
  expect(scores[2]).toBe(0)
  expect(scores[3], 'Opaque source images must still match without a soft mask').toBeGreaterThanOrEqual(0.9)
})
