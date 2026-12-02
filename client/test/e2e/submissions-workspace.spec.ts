import { expect, test, errors, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(180_000)
test.use({ actionTimeout: 15_000, navigationTimeout: 60_000 })

const baseURL = process.env.PLAYWRIGHT_BASE_URL
const apiBaseURL = process.env.PLAYWRIGHT_API_BASE_URL
const copy = he.forms.submissions
const FIELD_COUNT = 35
const formDefaults = {
  visibility: 'public',
  language: 'he',
  theme: 'default',
  presentation_style: 'classic',
  width: 'centered',
  size: 'md',
  layout_rtl: true,
  border_radius: 'small',
  dark_mode: 'light',
  color: '#3B82F6',
  transparent_background: false,
  uppercase_labels: false,
  no_branding: false,
  re_fillable: false,
  submitted_text: 'Thanks!',
  max_submissions_reached_text: 'Closed',
  editable_submissions_button_text: 'Edit',
  auto_save: true,
  use_captcha: false,
  captcha_provider: 'recaptcha',
  settings: {},
  seo_meta: {},
  analytics: [],
  tags: [],
}
let storageState: Awaited<ReturnType<BrowserContext['storageState']>>
let fixture: { id: number; slug: string } | undefined
let headers: Record<string, string>
let workspaceId: number

async function dismissTour(page: Page) {
  // First visits offer the tour in a corner card rather than starting it.
  const later = page.getByTestId('submissions-tour-offer-dismiss')
  await later.waitFor({ state: 'visible', timeout: 3000 })
    .then(() => later.click())
    .catch(error => {
      if (!(error instanceof errors.TimeoutError)) throw error
    })
  const skip = page.locator('.formy-tour-skip').first()
  await skip.waitFor({ state: 'visible', timeout: 3000 })
    .then(() => skip.click())
    .catch(error => {
      if (!(error instanceof errors.TimeoutError)) throw error
    })
}

test.beforeAll(async ({ browser, request }) => {
  if (!baseURL || !apiBaseURL || [baseURL, apiBaseURL].some(url => !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))) {
    throw new Error('Set PLAYWRIGHT_BASE_URL and PLAYWRIGHT_API_BASE_URL to this worktree\'s isolated, seeded local stack.')
  }
  const login = await request.post(`${apiBaseURL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  })
  expect(login.ok()).toBeTruthy()
  headers = { Accept: 'application/json', Authorization: `Bearer ${(await login.json()).token}` }
  const workspaces = await request.get(`${apiBaseURL}/open/workspaces`, { headers })
  expect(workspaces.ok()).toBeTruthy()
  workspaceId = (await workspaces.json())[0].id
  const created = await request.post(`${apiBaseURL}/open/forms`, {
    headers,
    data: {
      ...formDefaults,
      title: `Submissions workspace ${Date.now()}`,
      workspace_id: workspaceId,
      properties: Array.from({ length: FIELD_COUNT }, (_, index) => ({
        id: `field-${index}`,
        name: index === 0 ? 'שם מלא' : `שאלה ${index}`,
        type: index === 3 ? 'checkbox' : index === 4 ? 'number' : 'text',
        required: false,
        hidden: index === 6,
      })),
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  fixture = (await created.json()).form
  for (const name of ['נועה לוי', 'מיה כהן']) {
    const submitted = await request.post(`${apiBaseURL}/forms/${fixture!.slug}/answer`, {
      data: {
        ...Object.fromEntries(Array.from({ length: FIELD_COUNT }, (_, index) => [
          `field-${index}`, index === 0 ? name : index === 1 ? '001234567' : index === 2 ? '0501234567' : index === 3 ? false : index === 4 ? 0 : index === 5 ? '=1+1' : `תשובה לשאלה ${index}`,
        ])),
        completion_time: 12,
      },
    })
    expect(submitted.ok(), await submitted.text()).toBeTruthy()
  }

  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  await page.goto('/login')
  await page.locator('input[name="email"]').waitFor()
  await page.waitForLoadState('networkidle')
  const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await consent.isVisible()) await consent.click()
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 })
  await dismissTour(page)
  storageState = await context.storageState()
  await context.close()
})

test.beforeEach(async ({ context }) => {
  await context.addCookies(storageState.cookies)
  await context.addInitScript(origins => {
    for (const origin of origins) {
      if (origin.origin !== location.origin) continue
      for (const item of origin.localStorage) localStorage.setItem(item.name, item.value)
    }
  }, storageState.origins)
})

test.afterAll(async ({ request }) => {
  if (!fixture) return
  const deleted = await request.delete(`${apiBaseURL}/open/forms/${fixture.id}`, { headers })
  expect([200, 404]).toContain(deleted.status())
  const purged = await request.delete(`${apiBaseURL}/open/forms/${fixture.slug}/force`, { headers })
  expect(purged.ok()).toBeTruthy()
})

async function openSubmissions(page: Page) {
  await page.goto(`/forms/${fixture!.slug}/show/submissions`)
  await expect(page.getByTestId('submissions-table')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('submission-overview-row')).toHaveCount(2)
  await dismissTour(page)
}

async function downloadExport(page: Page, dialog: Locator, timeout = 30_000) {
  const isExport = (request: { method(): string; url(): string }) => request.method() === 'POST' && request.url().endsWith('/submissions/export')
  const requestPromise = page.waitForRequest(isExport)
  const responsePromise = page.waitForResponse(response => isExport(response.request())).then(async response => {
    expect(response.ok(), response.ok() ? '' : await response.text()).toBeTruthy()
  })
  const downloadPromise = page.waitForEvent('download', { timeout })
  const [request, , download] = await Promise.all([
    requestPromise,
    responsePromise,
    downloadPromise,
    dialog.getByTestId('submission-export-submit').click(),
  ])
  return { payload: request.postDataJSON(), download }
}

async function showExportFields(dialog: Locator) {
  const modes = dialog.getByTestId('submission-export-column-mode')
  if (!(await modes.isVisible())) await dialog.locator('summary').click()
  await expect(modes).toBeVisible()
}

test('wide forms open as a compact overview and retain every answer in the reader', async ({ page }, testInfo) => {
  await openSubmissions(page)
  await expect(page.getByTestId('submissions-overview')).toBeVisible()
  await expect(page.locator('.submissions-grid')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('overview.png'), fullPage: true })

  await page.getByTestId('submission-overview-row').first().getByTestId('submission-view-button').click()
  const detail = page.getByTestId('submission-detail-dialog')
  await expect(detail).toBeVisible()
  await expect(detail.locator('dt')).toHaveCount(FIELD_COUNT)
  await expect(detail.getByText('001234567', { exact: true })).toBeVisible()
  await page.getByLabel(copy.detail.search_label).fill('שאלה 34')
  await expect(detail.locator('dt')).toHaveCount(1)
  await expect(detail.getByText('תשובה לשאלה 34', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('response-detail.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(detail).toBeHidden()
  await expect(page.getByTestId('submission-overview-row').first().getByTestId('submission-view-button')).toBeFocused()
})

test('row controls stay inside the viewport at both ends of a wide RTL and LTR table', async ({ page }, testInfo) => {
  await openSubmissions(page)
  await page.getByTestId('submissions-view-table').click()
  const scroller = page.locator('.submissions-grid')
  await expect(scroller).toBeVisible()
  const scrollSize = await scroller.evaluate(element => ({ total: element.scrollWidth, viewport: element.clientWidth }))
  expect(scrollSize.total).toBeGreaterThan(scrollSize.viewport + 1000)
  for (const direction of ['rtl', 'ltr']) {
    await page.getByTestId('submissions-table').evaluate((element, dir) => element.setAttribute('dir', dir), direction)
    for (const end of [false, true]) {
      await scroller.evaluate((element, options) => {
        element.scrollLeft = options.end ? (options.direction === 'rtl' ? -element.scrollWidth : element.scrollWidth) : 0
      }, { direction, end })
      if (end) expect(Math.abs(await scroller.evaluate(element => element.scrollLeft))).toBeGreaterThan(1000)
      const bounds = await scroller.boundingBox()
      for (const selector of ['tbody .submission-actions-column', 'tbody .submission-selection-column', 'tbody td[data-pinned="left"]:not(.submission-selection-column)']) {
        const pinned = await scroller.locator(selector).first().boundingBox()
        expect(pinned!.x).toBeGreaterThanOrEqual(bounds!.x - 1)
        expect(pinned!.x + pinned!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1)
      }
      await expect(scroller.getByTestId('submission-export-button').first()).toBeVisible()
    }
  }
  await page.getByTestId('submissions-table').evaluate(element => element.setAttribute('dir', 'rtl'))
  const resizeHandle = scroller.getByRole('separator').first()
  await expect(resizeHandle).toHaveAttribute('aria-valuenow', '200')
  await resizeHandle.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(resizeHandle).toHaveAttribute('aria-valuenow', '220')
  await page.keyboard.press('ArrowRight')
  await expect(resizeHandle).toHaveAttribute('aria-valuenow', '200')
  await expect(resizeHandle).toHaveAttribute('aria-valuemax', '240')
  await page.screenshot({ path: testInfo.outputPath('pinned-wide-table.png'), fullPage: true })
  await page.getByRole('button', { name: copy.fullscreen, exact: true }).click()
  await scroller.getByTestId('submission-view-button').first().click()
  await expect(page.getByTestId('submission-detail-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('submission-detail-dialog')).toBeHidden()
  await expect(page.getByRole('button', { name: copy.exit_fullscreen, exact: true })).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('button', { name: copy.exit_fullscreen, exact: true }).click()
  await expect(page.getByTestId('submissions-table')).not.toHaveClass(/\bfixed\b/)
})

test('mobile keeps controls, selection and full-answer access without horizontal page scrolling', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openSubmissions(page)
  const cards = page.getByTestId('submission-card')
  await expect(cards.first()).toBeVisible()
  await expect(cards.first().getByTestId('submission-export-button')).toBeVisible()
  await cards.first().getByRole('checkbox').check()
  await expect(page.getByTestId('submissions-selection-bar')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.screenshot({ path: testInfo.outputPath('mobile-submissions.png'), fullPage: true })
  await cards.first().getByRole('button', { name: copy.overview.all_answers, exact: true }).click()
  await expect(page.getByTestId('submission-answers').locator('dt')).toHaveCount(FIELD_COUNT)
})

test('mobile custom exports keep the submit action reachable while choosing many fields', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openSubmissions(page)
  await page.locator('[data-tour="submissions-export"]').click()
  const dialog = page.getByTestId('submission-export-modal')
  await dialog.getByRole('radio', { name: he.editor.export.formats.json, exact: true }).check()
  await dialog.getByTestId('submission-export-column-mode').getByRole('radio', { name: 'בחירת שדות', exact: true }).check()
  const fields = dialog.getByTestId('submission-export-custom-columns')
  await expect(fields.getByRole('checkbox')).toHaveCount(FIELD_COUNT + 1)
  const search = dialog.getByRole('textbox', { name: he.editor.export.search_fields, exact: true })
  await search.fill('שם מלא')
  await expect(fields.getByRole('checkbox')).toHaveCount(1)
  await fields.getByRole('checkbox', { name: 'שם מלא', exact: true }).uncheck()
  await search.fill('שאלה 34')
  await expect(fields.getByRole('checkbox')).toHaveCount(1)
  await expect(fields.getByRole('checkbox')).toBeChecked()
  await expect(dialog.getByTestId('submission-export-submit')).toBeInViewport({ ratio: 1 })
  const bounds = await dialog.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(376)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(813)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.screenshot({ path: testInfo.outputPath('mobile-export.png'), animations: 'disabled' })
  const { payload, download } = await downloadExport(page, dialog)
  expect(payload.columns['field-0']).toBe(false)
  const filePath = testInfo.outputPath('mobile-custom.json')
  await download.saveAs(filePath)
  const responses = JSON.parse(await readFile(filePath, 'utf8')).submissions
  expect(responses).toHaveLength(2)
  for (const response of responses) {
    expect(response).not.toHaveProperty('field-0')
    expect(response['field-1']).toBe('001234567')
  }
})

test('search resets selection and distinguishes no matches from an empty form', async ({ page }) => {
  await openSubmissions(page)
  await page.getByTestId('submission-overview-row').first().getByRole('checkbox').check()
  await expect(page.getByTestId('submissions-selection-bar')).toBeVisible()
  await page.getByTestId('submissions-search').fill('does-not-match-any-response')
  await expect(page.getByTestId('submissions-selection-bar')).toBeHidden()
  await expect(page.getByTestId('submissions-empty')).toContainText(copy.empty_filtered)
  await page.getByTestId('submissions-empty').getByRole('button', { name: copy.clear_filters }).click()
  await expect(page.getByTestId('submission-overview-row')).toHaveCount(2)
})

test('field choices are searchable, keyboard-accessible and persist without resetting the chosen view', async ({ page }) => {
  await openSubmissions(page)
  await page.getByTestId('submissions-fields-button').click()
  const fields = page.getByTestId('submissions-fields-panel')
  await fields.getByRole('textbox', { name: copy.fields.search }).fill('שאלה 34')
  await expect(fields.getByRole('checkbox')).toHaveCount(1)
  await fields.getByRole('checkbox', { name: 'שאלה 34', exact: true }).uncheck()
  await expect(fields.getByRole('checkbox', { name: 'שאלה 34', exact: true })).not.toBeChecked()
  await fields.getByRole('button', { name: copy.fields.options_for.replace('{field}', 'שאלה 34') }).click()
  await page.getByRole('menuitem', { name: copy.fields.move_first }).click()
  await expect(fields.getByRole('checkbox', { name: 'שאלה 34', exact: true })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('submissions-overview').getByText('שאלה 34', { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByTestId('submissions-overview').getByText('שאלה 34', { exact: true })).toBeVisible()
  await page.getByTestId('submissions-view-table').click()
  await page.getByTestId('submissions-fields-button').click()
  await fields.getByRole('button', { name: copy.fields.reset, exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('submissions-view-table')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.submissions-grid thead')).toContainText('שם מלא')
})

test('overview and selected actions fit tablet and landscape with system dark mode and reduced motion', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 820, height: 900 })
  await openSubmissions(page)
  await page.getByTestId('submission-overview-row').first().getByRole('checkbox').check()
  await expect(page.getByTestId('submissions-export-selected')).toBeVisible()
  expect((await page.getByTestId('submissions-search').boundingBox())!.width).toBeGreaterThanOrEqual(180)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.screenshot({ path: testInfo.outputPath('tablet-submissions.png'), fullPage: true })
  await page.setViewportSize({ width: 812, height: 375 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(812)
  await expect(page.getByTestId('submissions-export-selected')).toBeVisible()
})

test('a failed refresh keeps existing responses and exposes a working retry', async ({ page }) => {
  await openSubmissions(page)
  const submissionsURL = `${apiBaseURL}/open/forms/${fixture!.id}/submissions*`
  await page.route(submissionsURL, route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ message: 'The submission list is temporarily unavailable.' }),
  }))
  await page.getByRole('button', { name: copy.refresh, exact: true }).click()
  const alert = page.getByTestId('submissions-error')
  await expect(alert).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('submission-overview-row')).toHaveCount(2)
  await expect(page.getByTestId('submissions-empty')).toBeHidden()
  await page.unroute(submissionsURL)
  await alert.getByRole('button', { name: copy.retry, exact: true }).click()
  await expect(alert).toBeHidden()
  await expect(page.getByTestId('submission-overview-row')).toHaveCount(2)
})

test('Excel exports all answer fields even when a field is hidden from the table', async ({ page }, testInfo) => {
  await openSubmissions(page)
  await page.getByTestId('submissions-fields-button').click()
  const fields = page.getByTestId('submissions-fields-panel')
  await fields.getByRole('textbox', { name: copy.fields.search }).fill('שאלה 34')
  await fields.getByRole('checkbox', { name: 'שאלה 34', exact: true }).uncheck()
  await page.keyboard.press('Escape')
  await page.locator('[data-tour="submissions-export"]').click()
  const dialog = page.getByRole('dialog').last()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('radio', { name: he.editor.export.formats.xlsx, exact: true })).toBeChecked()
  await showExportFields(dialog)
  await expect(dialog.getByRole('radio', { name: /כל שדות.*פעילים/ })).toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('export-chooser.png'), fullPage: true, animations: 'disabled' })
  const { payload, download } = await downloadExport(page, dialog)
  expect(payload.format).toBe('xlsx')
  expect(payload.submissionIds).toBeUndefined()
  expect(payload.search).toBeUndefined()
  expect(payload.status).toBeUndefined()
  for (let index = 0; index < FIELD_COUNT; index++) expect(payload.columns[`field-${index}`]).toBe(true)
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/)
  const filePath = testInfo.outputPath('responses.xlsx')
  await download.saveAs(filePath)
  const bytes = await readFile(filePath)
  expect(bytes.subarray(0, 2).toString()).toBe('PK')
  expect(bytes.length).toBeGreaterThan(1000)
  const entries = execFileSync('unzip', ['-Z1', filePath], { encoding: 'utf8' }).split('\n')
  expect(entries).toContain('xl/worksheets/sheet1.xml')
  const worksheet = execFileSync('unzip', ['-p', filePath, 'xl/worksheets/sheet1.xml'], { encoding: 'utf8' })
  const sharedStrings = entries.includes('xl/sharedStrings.xml')
    ? execFileSync('unzip', ['-p', filePath, 'xl/sharedStrings.xml'], { encoding: 'utf8' })
    : '<sst/>'
  const cells = await page.evaluate(({ worksheet, sharedStrings }) => {
    const parser = new DOMParser()
    const strings = [...parser.parseFromString(sharedStrings, 'application/xml').querySelectorAll('si')].map(item => item.textContent)
    return [...parser.parseFromString(worksheet, 'application/xml').querySelectorAll('sheetData c')].map(cell => ({
      type: cell.getAttribute('t'),
      value: cell.getAttribute('t') === 's'
        ? strings[Number(cell.querySelector('v')?.textContent)]
        : (cell.querySelector('is')?.textContent ?? cell.querySelector('v')?.textContent),
      formula: cell.querySelector('f')?.textContent,
    }))
  }, { worksheet, sharedStrings })
  expect(worksheet).toMatch(/rightToLeft="(?:1|true)"/)
  expect(cells.some(cell => cell.value === 'תשובה לשאלה 34')).toBe(true)
  for (const value of ['001234567', '0501234567', '=1+1']) {
    const cell = cells.find(cell => cell.value === value)
    expect(cell).toBeDefined()
    expect(['inlineStr', 's', 'str']).toContain(cell!.type)
    expect(cell!.formula).toBeUndefined()
  }
})

test('selected CSV export includes only the chosen response and supports visible fields', async ({ page }, testInfo) => {
  await openSubmissions(page)
  const rows = page.getByTestId('submission-overview-row')
  const selected = rows.first()
  const id = Number(await selected.getAttribute('data-submission-id'))
  const name = await selected.getByTestId('submission-summary-button').innerText()
  const otherName = await rows.nth(1).getByTestId('submission-summary-button').innerText()
  await selected.getByRole('checkbox').check()
  await page.getByTestId('submissions-export-selected').click()
  const dialog = page.getByRole('dialog').last()
  await dialog.getByRole('radio', { name: he.editor.export.formats.csv, exact: true }).check()
  await showExportFields(dialog)
  await dialog.getByRole('radio', { name: /^רק השדות/ }).check()
  const { payload, download } = await downloadExport(page, dialog)
  expect(payload.format).toBe('csv')
  expect(payload.submissionIds).toEqual([id])
  expect(payload.search).toBeUndefined()
  expect(payload.status).toBeUndefined()
  const filePath = testInfo.outputPath('selected.csv')
  await download.saveAs(filePath)
  const contents = await readFile(filePath, 'utf8')
  expect(contents.charCodeAt(0)).toBe(0xFEFF)
  expect(contents).toContain(name)
  expect(contents).not.toContain(otherName)
  expect(contents).toContain('שאלה 34')
})

test('the reader exports one complete JSON response with raw typed values', async ({ page }, testInfo) => {
  await openSubmissions(page)
  const row = page.getByTestId('submission-overview-row').first()
  const id = Number(await row.getAttribute('data-submission-id'))
  const name = await row.getByTestId('submission-summary-button').innerText()
  await row.getByTestId('submission-view-button').click()
  const detail = page.getByTestId('submission-detail-dialog')
  await page.getByLabel(copy.detail.search_label).fill('שאלה 34')
  await expect(detail.locator('dt')).toHaveCount(1)
  await detail.getByTestId('submission-export-trigger').click()
  const dialog = page.getByTestId('submission-export-modal')
  await dialog.getByRole('radio', { name: he.editor.export.formats.json, exact: true }).check()
  const { payload, download } = await downloadExport(page, dialog)
  expect(payload.submissionIds).toEqual([id])
  expect(payload.search).toBeUndefined()
  const filePath = testInfo.outputPath('single-response.json')
  await download.saveAs(filePath)
  const exported = JSON.parse(await readFile(filePath, 'utf8'))
  expect(exported.schema_version).toBe(1)
  expect(exported.form.id).toBe(fixture!.id)
  expect(exported.submissions).toHaveLength(1)
  expect(exported.submissions[0]).toMatchObject({
    'field-0': name,
    'field-1': '001234567',
    'field-2': '0501234567',
    'field-3': false,
    'field-4': 0,
    'field-5': '=1+1',
    'field-6': 'תשובה לשאלה 6',
    'field-34': 'תשובה לשאלה 34',
  })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(detail).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(detail).toBeHidden()
})

test('filtered exports use the server filter while all-scope explicitly ignores it', async ({ page }, testInfo) => {
  await openSubmissions(page)
  await page.getByTestId('submissions-search').fill('נועה')
  await expect(page.getByTestId('submission-overview-row')).toHaveCount(1)
  await page.locator('[data-tour="submissions-export"]').click()
  let dialog = page.getByTestId('submission-export-modal')
  await dialog.getByRole('radio', { name: he.editor.export.formats.json, exact: true }).check()
  const filtered = await downloadExport(page, dialog)
  expect(filtered.payload.search).toBe('נועה')
  expect(filtered.payload.submissionIds).toBeUndefined()
  const filteredPath = testInfo.outputPath('filtered.json')
  await filtered.download.saveAs(filteredPath)
  const filteredRows = JSON.parse(await readFile(filteredPath, 'utf8')).submissions
  expect(filteredRows).toHaveLength(1)
  expect(filteredRows[0]['field-0']).toBe('נועה לוי')
  await page.keyboard.press('Escape')

  await page.locator('[data-tour="submissions-export"]').click()
  dialog = page.getByTestId('submission-export-modal')
  await dialog.getByTestId('submission-export-scope').getByRole('radio', { name: /^כל ה/ }).check()
  await dialog.getByRole('radio', { name: he.editor.export.formats.json, exact: true }).check()
  const all = await downloadExport(page, dialog)
  expect(all.payload.search).toBeUndefined()
  expect(all.payload.status).toBeUndefined()
  expect(all.payload.submissionIds).toBeUndefined()
  const allPath = testInfo.outputPath('all-responses.json')
  await all.download.saveAs(allPath)
  expect(JSON.parse(await readFile(allPath, 'utf8')).submissions).toHaveLength(2)
})

test('export failures stay visible and retry preserves the selected response scope', async ({ page }, testInfo) => {
  await openSubmissions(page)
  const row = page.getByTestId('submission-overview-row').first()
  const id = Number(await row.getAttribute('data-submission-id'))
  await row.getByRole('checkbox').check()
  await page.getByTestId('submissions-export-selected').click()
  const dialog = page.getByTestId('submission-export-modal')
  await dialog.getByRole('radio', { name: he.editor.export.formats.csv, exact: true }).check()
  let failing = true
  const bodies: object[] = []
  const message = 'הייצוא אינו זמין כרגע. אפשר לנסות שוב.'
  await page.route(`${apiBaseURL}/open/forms/${fixture!.id}/submissions/export`, route => {
    bodies.push(route.request().postDataJSON())
    return failing
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message }) })
      : route.continue()
  })
  await dialog.getByTestId('submission-export-submit').click()
  await expect(dialog.getByTestId('submission-export-error')).toContainText(message)
  await expect(dialog.getByTestId('submission-export-result')).toBeHidden()
  const original = bodies[bodies.length - 1]
  failing = false
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByTestId('submission-export-retry').click(),
  ])
  expect(bodies[bodies.length - 1]).toEqual(original)
  expect(bodies[bodies.length - 1]).toMatchObject({ submissionIds: [id], format: 'csv' })
  await download.saveAs(testInfo.outputPath('retried.csv'))
  await expect(dialog.getByTestId('submission-export-error')).toBeHidden()
  await expect(dialog.getByTestId('submission-export-result')).toBeVisible()
})

test('PDF archives contain a real canonical document for each response', async ({ page }, testInfo) => {
  test.skip(process.env.PLAYWRIGHT_REAL_PDF !== '1', 'Requires the configured server-side Chromium renderer.')
  await openSubmissions(page)
  await page.locator('[data-tour="submissions-export"]').click()
  const dialog = page.getByRole('dialog').last()
  await dialog.getByRole('radio', { name: /PDF.*ZIP/ }).check()
  const { payload, download } = await downloadExport(page, dialog, 90_000)
  expect(payload.format).toBe('pdf_zip')
  expect(payload.columns).toEqual({})
  expect(payload.submissionIds).toBeUndefined()
  const filePath = testInfo.outputPath('responses-pdf.zip')
  await download.saveAs(filePath)
  const entries = execFileSync('unzip', ['-Z1', filePath], { encoding: 'utf8' }).trim().split('\n')
  const documents = entries.filter(entry => entry.endsWith('.pdf'))
  expect(documents).toHaveLength(2)
  expect(entries).toContain('manifest.jsonl')
  const manifest = execFileSync('unzip', ['-p', filePath, 'manifest.jsonl'], { encoding: 'utf8' }).trim().split('\n').map(line => JSON.parse(line))
  expect(manifest.map(entry => entry.file).sort()).toEqual(documents.sort())
  for (const entry of documents) {
    const bytes = execFileSync('unzip', ['-p', filePath, entry])
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0)
  }
})

test('individual response PDF export downloads the selected canonical document', async ({ page }, testInfo) => {
  test.skip(process.env.PLAYWRIGHT_REAL_PDF !== '1', 'Requires the configured server-side Chromium renderer.')
  await openSubmissions(page)
  const row = page.getByTestId('submission-overview-row').first()
  const id = await row.getAttribute('data-submission-id')
  await row.getByTestId('submission-export-button').click()
  const dialog = page.getByRole('dialog').last()
  await expect(dialog.getByRole('radio', { name: /PDF/ })).toBeChecked()
  const [request, download] = await Promise.all([
    page.waitForRequest(request => request.url().endsWith(`/submissions/${id}/pdf-link`)),
    page.waitForEvent('download', { timeout: 60_000 }),
    dialog.getByTestId('submission-export-submit').click(),
  ])
  expect(request.method()).toBe('GET')
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  const filePath = testInfo.outputPath('single-response.pdf')
  await download.saveAs(filePath)
  expect((await PDFDocument.load(await readFile(filePath))).getPageCount()).toBeGreaterThan(0)
  await expect(page.getByTestId('submission-export-result')).toBeVisible()
})

test('partial-only responses remain exportable after filtering without inventing an all-status count', async ({ page, request }, testInfo) => {
  const nameId = randomUUID()
  const created = await request.post(`${apiBaseURL}/open/forms`, {
    headers,
    data: {
      ...formDefaults,
      title: `Partial export ${Date.now()}`,
      workspace_id: workspaceId,
      enable_partial_submissions: true,
      properties: [{ id: nameId, name: 'שם מלא', type: 'text' }],
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const partialForm = (await created.json()).form
  try {
    for (const respondent of ['טיוטה א', 'טיוטה ב']) {
      const submitted = await request.post(`${apiBaseURL}/forms/${partialForm.slug}/answer`, {
        data: { [nameId]: respondent, is_partial: true, completion_time: 12 },
      })
      expect(submitted.ok(), await submitted.text()).toBeTruthy()
    }
    const listing = await request.get(`${apiBaseURL}/open/forms/${partialForm.id}/submissions`, { headers })
    expect(listing.ok()).toBeTruthy()
    const rows = (await listing.json()).data
    expect(rows).toHaveLength(2)
    expect(rows.map(row => row.data.status)).toEqual(['partial', 'partial'])
    await page.goto(`/forms/${partialForm.slug}/show/submissions`)
    await expect(page.getByTestId('submission-overview-row')).toHaveCount(2)
    await dismissTour(page)
    const filtered = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === `/open/forms/${partialForm.id}/submissions` && url.searchParams.get('search') === 'טיוטה'
    })
    await page.getByTestId('submissions-search').fill('טיוטה')
    expect((await filtered).ok()).toBeTruthy()
    const trigger = page.locator('[data-tour="submissions-export"]').getByTestId('submission-export-trigger')
    await expect(trigger).toBeEnabled()
    await trigger.click()
    const dialog = page.getByTestId('submission-export-modal')
    await expect(dialog.getByRole('radio', { name: he.editor.export.scope_all, exact: true })).toBeEnabled()
    await expect(dialog.getByRole('radio', { name: he.editor.export.scope_filtered, exact: true })).toBeChecked()
    await dialog.getByRole('radio', { name: he.editor.export.formats.json, exact: true }).check()
    const { payload, download } = await downloadExport(page, dialog)
    expect(payload.search).toBe('טיוטה')
    expect(payload.columns.status).toBe(true)
    const filePath = testInfo.outputPath('partial-responses.json')
    await download.saveAs(filePath)
    const responses = JSON.parse(await readFile(filePath, 'utf8')).submissions
    expect(responses).toHaveLength(2)
    expect(responses.every(response => response.status === 'partial')).toBe(true)
  } finally {
    const deleted = await request.delete(`${apiBaseURL}/open/forms/${partialForm.id}`, { headers })
    expect([200, 404]).toContain(deleted.status())
    const purged = await request.delete(`${apiBaseURL}/open/forms/${partialForm.slug}/force`, { headers })
    expect(purged.ok()).toBeTruthy()
  }
})

for (const uploadField of [{ type: 'files' }, { type: 'url', file_upload: true }]) {
  test(`attachment archives contain real hidden ${uploadField.type} uploads`, async ({ page, request }, testInfo) => {
    const created = await request.post(`${apiBaseURL}/open/forms`, {
      headers,
      data: {
        ...formDefaults,
        title: `Attachment archive ${Date.now()}`,
        workspace_id: workspaceId,
        properties: [
          { id: 'respondent', name: 'שם מלא', type: 'text' },
          { id: 'documents', name: 'מסמכים', ...uploadField, hidden: true, required: false },
        ],
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const attachmentForm = (await created.json()).form
    try {
      const contents = Buffer.from('A real registered upload for the submission export regression.\n')
      const upload = await request.post(`${apiBaseURL}/upload-file`, {
        multipart: { file: { name: 'evidence.txt', mimeType: 'text/plain', buffer: contents } },
      })
      expect(upload.ok(), await upload.text()).toBeTruthy()
      const filename = `evidence_${(await upload.json()).uuid}.txt`
      const submitted = await request.post(`${apiBaseURL}/forms/${attachmentForm.slug}/answer`, {
        data: { respondent: 'נועה לוי', documents: [filename], completion_time: 12 },
      })
      expect(submitted.ok(), await submitted.text()).toBeTruthy()
      await page.goto(`/forms/${attachmentForm.slug}/show/submissions`)
      await expect(page.getByTestId('submission-overview-row')).toHaveCount(1)
      await dismissTour(page)
      await page.locator('[data-tour="submissions-export"]').click()
      const dialog = page.getByRole('dialog').last()
      await dialog.getByRole('radio', { name: /^(?!.*PDF).*ZIP/ }).check()
      const { payload, download } = await downloadExport(page, dialog)
      expect(payload.format).toBe('attachments_zip')
      const filePath = testInfo.outputPath('attachments.zip')
      await download.saveAs(filePath)
      const manifest = execFileSync('unzip', ['-p', filePath, 'manifest.jsonl'], { encoding: 'utf8' }).trim().split('\n').map(line => JSON.parse(line))
      const files = manifest.filter(entry => entry.kind === 'upload')
      expect(files).toHaveLength(1)
      expect(files[0].field_id).toBe('documents')
      expect(files[0].file).not.toContain('..')
      expect(execFileSync('unzip', ['-p', filePath, files[0].file])).toEqual(contents)
    } finally {
      const deleted = await request.delete(`${apiBaseURL}/open/forms/${attachmentForm.id}`, { headers })
      expect([200, 404]).toContain(deleted.status())
      const purged = await request.delete(`${apiBaseURL}/open/forms/${attachmentForm.slug}/force`, { headers })
      expect(purged.ok()).toBeTruthy()
    }
  })
}
