import { test as base, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import { measureContrast, settleColors } from './helpers/text-contrast'

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const copyText = he.editor.form_settings.information
type FormData = {
  id: number
  slug: string
  title: string
  workspace_id: number
  submit_button_text: string
  tags: string[]
  properties: Record<string, unknown>[]
  [key: string]: unknown
}

function gate() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}

async function makeFixture(
  page: Page, context: BrowserContext, request: APIRequestContext, baseURL: string,
  paginated: boolean, initialLaterPageFailure: boolean,
) {
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
  const login = await request.post(`${API_BASE_URL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  await context.addCookies([{ name: 'opnform_token', value: token, url: baseURL }])
  const listResponse = await request.get(`${API_BASE_URL}/open/workspaces/1/forms`, { headers })
  expect(listResponse.ok()).toBe(true)
  const originalList = await listResponse.json()
  if (!originalList.data?.length) throw new Error('The established audit workspace must contain a real form DTO')
  const detailResponse = await request.get(`${API_BASE_URL}/open/forms/${originalList.data[0].slug}`, { headers })
  expect(detailResponse.ok()).toBe(true)
  const originalDetail = await detailResponse.json()
  const run = randomUUID().slice(0, 8)
  const target: FormData = {
    ...originalDetail,
    id: 930101, slug: `copy-target-${run}`, title: `Copy target ${run}`, workspace_id: 1,
    submit_button_text: `Target submit ${run}`, tags: ['target-tag'],
    properties: [{ id: randomUUID(), name: `Target question ${run}`, type: 'text', required: false, hidden: false }],
    visibility: 'draft', is_closed: false, closes_at: null,
    password: null, has_password: false, is_password_protected: false, max_number_of_submissions_reached: false,
    max_submissions_count: null, require_signer_identity_verification: false, signing_flow_enabled: false,
    language: 'he', theme: 'default', presentation_style: 'classic', width: 'centered', layout_rtl: true,
    settings: {}, analytics: { provider: null, tracking_id: null }, translations: {},
    logo_picture: null, cover_picture: null, custom_code: null, custom_css: null,
    use_captcha: false, color: '#3B82F6', dark_mode: 'light',
  }
  const source: FormData = {
    ...target,
    id: 930102, slug: `copy-source-${run}`, title: `Copy source ${run}`,
    submit_button_text: `Source submit ${run}`, tags: ['source-tag'], color: '#B45309',
    properties: [{ id: randomUUID(), name: `Source question ${run}`, type: 'text', required: false, hidden: false }],
  }
  const rowFor = (form: FormData) => ({
    ...originalList.data[0], id: form.id, slug: form.slug, title: form.title, workspace_id: 1,
    tags: form.tags, visibility: 'draft', is_closed: false, closes_at: null,
    folder_id: null, pinned_at: null, max_number_of_submissions_reached: false,
  })
  const rows = [rowFor(target)]
  if (paginated) {
    for (let index = 0; index < 9; index++) {
      rows.push(rowFor({ ...source, id: 930200 + index, slug: `copy-other-${run}-${index}`, title: `Other form ${index}` }))
    }
  }
  rows.push(rowFor(source))
  expect(rows.every(row => !Object.hasOwn(row, 'submit_button_text'))).toBe(true)
  const writes: Record<string, unknown>[] = []
  const reads: string[] = []
  const blocked: string[] = []
  const pageErrors: string[] = []
  const sourceGate = gate()
  const state = { holdSource: false, failSource: false, failLaterPage: initialLaterPageFailure }
  let savedTarget = structuredClone(target)
  page.on('pageerror', error => pageErrors.push(error.message))

  // Only read authentic DTOs above. Every editor write below is intercepted.
  await page.route('**/*', async route => {
    const outgoing = route.request()
    const url = new URL(outgoing.url())
    const method = outgoing.method()
    const path = url.pathname
    if (![new URL(baseURL).origin, new URL(API_BASE_URL).origin].includes(url.origin)) {
      await route.abort('blockedbyclient')
      return
    }
    if (url.origin !== new URL(API_BASE_URL).origin) {
      await route.continue()
      return
    }
    const json = (body: unknown, status = 200) => route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify(body),
    })
    if (method === 'GET') reads.push(outgoing.url())
    if (method === 'GET' && path === '/open/workspaces/1/forms') {
      const currentPage = Number(url.searchParams.get('page') || 1)
      if (state.failLaterPage && currentPage > 1) {
        await json({ message: 'Controlled later-page outage' }, 404)
        return
      }
      await json({
        ...originalList, data: rows.slice((currentPage - 1) * 10, currentPage * 10),
        folders: [], counts: { all: rows.length, public: 0, draft: rows.length },
        stats: { forms: rows.length, submissions: 0, views: 0 },
        meta: { ...originalList.meta, current_page: currentPage, last_page: Math.ceil(rows.length / 10), per_page: 10, total: rows.length },
      })
      return
    }
    const detail = path.match(/^\/(?:open\/)?forms\/([^/]+)$/)
    const fixtureForm = detail && [source, target].find(form => String(form.id) === detail[1] || form.slug === detail[1])
    if (method === 'GET' && fixtureForm) {
      if (fixtureForm.id === source.id) {
        if (state.holdSource) await sourceGate.promise
        if (state.failSource) {
          await json({ message: 'Controlled missing source form' }, 404)
          return
        }
      }
      await json(fixtureForm.id === target.id ? savedTarget : source)
      return
    }
    if (method === 'PUT' && path === `/open/forms/${target.id}`) {
      const body = outgoing.postDataJSON()
      expect(body).toMatchObject({
        title: target.title, workspace_id: target.workspace_id, properties: target.properties,
      })
      writes.push(body)
      savedTarget = { ...savedTarget, ...body, id: target.id, slug: target.slug }
      await json({ form: savedTarget, message: 'Saved browser-local copy fixture' })
      return
    }
    if (method === 'POST' && path === '/audit/events') {
      await route.fulfill({ status: 204, body: '' })
      return
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      await route.continue()
      return
    }
    blocked.push(`${method} ${path}`)
    await route.abort('blockedbyclient')
  })

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/home')
  await page.waitForLoadState('networkidle')
  const necessary = page.getByRole('button', { name: '\u05d4\u05db\u05e8\u05d7\u05d9\u05d5\u05ea \u05d1\u05dc\u05d1\u05d3', exact: true })
  if (await necessary.isVisible()) await necessary.click()
  const card = page.getByTestId('dashboard-form-card').filter({ hasText: target.title })
  await expect(card).toBeVisible()
  await card.getByRole('link', { name: he.dashboard.form_card.menu.edit, exact: true }).click()
  await expect(page.locator('#form-editor')).toBeVisible()
  await expect(page.locator('.form-editor-preview')).toContainText(target.submit_button_text)
  await page.getByRole('button', { name: he.editor.settings_button, exact: true }).click()
  await expect(page.getByRole('button', { name: copyText.copy_settings_cta, exact: true })).toBeVisible()

  return {
    source, target, state, reads, writes, blocked, pageErrors,
    releaseSource: sourceGate.release,
  }
}

const test = base.extend<{
  copy: Awaited<ReturnType<typeof makeFixture>>
  paginated: boolean
  initialLaterPageFailure: boolean
}>({
  paginated: [false, { option: true }],
  initialLaterPageFailure: [false, { option: true }],
  copy: [async ({ page, context, request, baseURL, paginated, initialLaterPageFailure }, use) => {
    if (!baseURL) throw new Error('A worktree-specific browser URL is required')
    const fixture = await makeFixture(page, context, request, baseURL, paginated, initialLaterPageFailure)
    try {
      await use(fixture)
    } finally {
      fixture.releaseSource()
      expect(fixture.blocked).toEqual([])
      expect(fixture.pageErrors).toEqual([])
    }
  }, { auto: true }],
})
test.setTimeout(90_000)
test.use({ actionTimeout: 15_000 })

async function openCopy(page: Page) {
  await page.getByRole('button', { name: copyText.copy_settings_cta, exact: true }).click()
  const dialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: copyText.copy_modal_title, exact: true }),
  })
  await expect(dialog).toBeVisible()
  return dialog
}

test('copying settings applies the full source configuration without replacing the target questions', async ({ page, copy }) => {
  const dialog = await openCopy(page)
  await dialog.getByRole('button', { name: `${copyText.copy_from} ${copyText.choose_form}`, exact: true }).click()
  await page.getByRole('option', { name: copy.source.title, exact: true }).click()
  const saved = page.waitForResponse(reply => reply.request().method() === 'PUT'
    && new URL(reply.url()).pathname === `/open/forms/${copy.target.id}`)
  await dialog.getByRole('button', { name: copyText.confirm_copy, exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('dialog').getByRole('button', { name: he.common.close, exact: true }).click()
  await (await saved).finished()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(copy.writes.at(-1)).toMatchObject({
    title: copy.target.title, properties: copy.target.properties,
    tags: copy.source.tags, submit_button_text: copy.source.submit_button_text, color: copy.source.color,
  })
  await expect(page.locator('.form-editor-preview')).toContainText(copy.source.submit_button_text)
  await expect(page.locator('.form-editor-preview')).toContainText(String(copy.target.properties[0].name))
  await expect(page.locator('.form-editor-preview')).not.toContainText(String(copy.source.properties[0].name))
})

test('an enabled copy-source placeholder remains readable', async ({ page, copy }, testInfo) => {
  const dialog = await openCopy(page)
  await expect(dialog).toHaveCSS('opacity', '1')
  const picker = dialog.getByRole('button', { name: `${copyText.copy_from} ${copyText.choose_form}`, exact: true })
  const placeholder = picker.locator('div').filter({ hasText: new RegExp(`^${copyText.choose_form}$`) }).last()
  await expect(placeholder).toHaveText(copyText.choose_form)
  await settleColors(picker)
  const measured = await measureContrast(placeholder)
  await testInfo.attach('enabled-select-placeholder-contrast', {
    body: JSON.stringify(measured), contentType: 'application/json',
  })
  expect.soft(measured.contrast, JSON.stringify(measured)).toBeGreaterThanOrEqual(4.5)
  await picker.click()
  await expect(page.getByRole('option', { name: copy.source.title, exact: true })).toBeVisible()
})

test('a failed full-source load is announced inside the modal and can be retried without copying', async ({ page, copy }) => {
  copy.state.failSource = true
  const dialog = await openCopy(page)
  await dialog.getByRole('button', { name: `${copyText.copy_from} ${copyText.choose_form}`, exact: true }).click()
  await page.getByRole('option', { name: copy.source.title, exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText(copyText.copy_load_error)
  await expect(dialog.getByRole('button', { name: copyText.confirm_copy, exact: true })).toBeDisabled()
  copy.state.failSource = false
  await dialog.getByRole('button', { name: he.common.retry, exact: true }).click()
  await expect(dialog.getByRole('alert')).toBeHidden()
  await expect(dialog.getByRole('button', { name: copyText.confirm_copy, exact: true })).toBeEnabled()
  expect(copy.writes.every(write => write.submit_button_text === copy.target.submit_button_text)).toBe(true)
  await expect(page.locator('.form-editor-preview')).toContainText(copy.target.submit_button_text)
})

test('canceling a pending source load preserves the target when the late reply arrives', async ({ page, copy }) => {
  copy.state.holdSource = true
  const dialog = await openCopy(page)
  await dialog.getByRole('button', { name: `${copyText.copy_from} ${copyText.choose_form}`, exact: true }).click()
  await page.getByRole('option', { name: copy.source.title, exact: true }).click()
  await expect.poll(() => copy.reads.some(read => new URL(read).pathname === `/open/forms/${copy.source.slug}`)).toBe(true)
  await expect(dialog.getByRole('button', { name: copyText.confirm_copy, exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: copyText.cancel, exact: true }).click()
  await expect(dialog).toBeHidden()
  const response = page.waitForResponse(reply => new URL(reply.url()).pathname === `/open/forms/${copy.source.slug}`)
  copy.releaseSource()
  await (await response).finished()
  expect(copy.writes.every(write => write.submit_button_text === copy.target.submit_button_text)).toBe(true)
  await expect(page.locator('.form-editor-preview')).toContainText(copy.target.submit_button_text)
  await expect(page.getByText(copyText.copy_success, { exact: true })).toHaveCount(0)
})

for (const width of [1440, 390]) {
  test(`the settings-copy dialog has an accessible title at ${width}px`, async ({ page }, testInfo) => {
    const dialog = await openCopy(page)
    await page.setViewportSize({ width, height: 1000 })
    await expect(dialog).toHaveCSS('opacity', '1')
    await expect.soft(dialog).toHaveAccessibleName(copyText.copy_modal_title)
    const bounds = (await dialog.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    const close = dialog.locator('button[aria-label]')
    await expect(close).toHaveCount(1)
    const closeBounds = (await close.boundingBox())!
    const titleBounds = await dialog.getByRole('heading', { name: copyText.copy_modal_title, exact: true }).evaluate(element => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return Array.from(range.getClientRects(), rectangle => ({
        x: rectangle.x, y: rectangle.y, width: rectangle.width, height: rectangle.height,
      }))
    })
    expect(titleBounds.length).toBeGreaterThan(0)
    for (const text of titleBounds) {
      expect(
        text.x + text.width <= closeBounds.x || text.x >= closeBounds.x + closeBounds.width
        || text.y + text.height <= closeBounds.y || text.y >= closeBounds.y + closeBounds.height,
        `The rendered ${width}px title must not overlap the close control`,
      ).toBe(true)
    }
    await page.screenshot({ path: testInfo.outputPath(`settings-copy-${width}.png`), animations: 'disabled' })
  })
}

test.describe('paginated settings sources', () => {
  test.use({ paginated: true })
  test('the copy picker includes forms beyond the first list page', async ({ page, copy }) => {
    const dialog = await openCopy(page)
    await dialog.getByRole('button', { name: `${copyText.copy_from} ${copyText.choose_form}`, exact: true }).click()
    await expect(page.getByRole('option', { name: copy.source.title, exact: true })).toBeVisible()
  })
})

test.describe('failed later source pages', () => {
  test.use({ paginated: true, initialLaterPageFailure: true })
  test('the copy picker exposes the page error and recovers the missing source on retry', async ({ page, copy }) => {
    const dialog = await openCopy(page)
    await expect(dialog.getByRole('alert')).toContainText(copyText.forms_load_error)
    copy.state.failLaterPage = false
    await dialog.getByRole('button', { name: he.common.retry, exact: true }).click()
    await expect(dialog.getByRole('alert')).toBeHidden()
    await dialog.getByRole('button', { name: `${copyText.copy_from} ${copyText.choose_form}`, exact: true }).click()
    await expect(page.getByRole('option', { name: copy.source.title, exact: true })).toBeVisible()
  })
})
