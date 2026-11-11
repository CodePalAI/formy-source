import { expect, test, type APIRequestContext } from '@playwright/test'

const apiBase = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const actor = { email: 'e2e@example.test', password: 'Abcd@1234' }
let owned: { id: number, slug: string, title: string, workspace_id: number, token: string }

test.use({ locale: 'he-IL', trace: 'off', video: 'off', actionTimeout: 15_000 })
test.setTimeout(120_000)

function headers() {
  return { Accept: 'application/json', Authorization: `Bearer ${owned.token}` }
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(apiBase).hostname)
  const login = await request.post(`${apiBase}/login`, { data: actor, headers: { Accept: 'application/json' } })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  const workspaces = await request.get(`${apiBase}/open/workspaces`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  })
  expect(workspaces.ok()).toBe(true)
  const workspace = (await workspaces.json())[0]
  const title = `Sheets links synthetic review ${Date.now()}`
  const created = await request.post(`${apiBase}/open/forms`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    data: {
      title, workspace_id: workspace.id, visibility: 'public', language: 'he',
      properties: [{ id: 'review-name', type: 'text', name: 'שם לבדיקה', required: false, hidden: false }],
      theme: 'default', presentation_style: 'classic', width: 'centered', size: 'md',
      layout_rtl: true, border_radius: 'small', dark_mode: 'light', color: '#3B82F6',
      transparent_background: false, uppercase_labels: false, no_branding: false, re_fillable: false,
      re_fill_button_text: 'Fill Again', submitted_text: 'Thanks!', max_submissions_reached_text: 'Full',
      editable_submissions_button_text: 'Edit submission', auto_save: true, can_be_indexed: false,
      use_captcha: false, captcha_provider: 'recaptcha', seo_meta: {}, settings: {}, analytics: [], tags: [],
    },
  })
  expect(created.ok(), `Fixture creation returned ${created.status()}`).toBe(true)
  const { form } = await created.json()
  expect(form).toMatchObject({ title, workspace_id: workspace.id })
  owned = { id: form.id, slug: form.slug, title, workspace_id: workspace.id, token }
})

test.afterAll(async ({ request }) => {
  if (!owned) return
  await removeOwnedFixture(request)
})

async function removeOwnedFixture(request: APIRequestContext) {
  const current = await request.get(`${apiBase}/open/forms/${owned.slug}`, { headers: headers() })
  expect(current.ok()).toBe(true)
  expect(await current.json()).toMatchObject({
    id: owned.id, slug: owned.slug, title: owned.title, workspace_id: owned.workspace_id,
  })
  const submissions = await request.get(`${apiBase}/open/forms/${owned.id}/submissions`, { headers: headers() })
  expect(submissions.ok()).toBe(true)
  expect(await submissions.json()).toMatchObject({ data: [], meta: { total: 0 } })
  expect((await request.delete(`${apiBase}/open/forms/${owned.id}`, { headers: headers() })).ok()).toBe(true)
  const trash = await request.get(`${apiBase}/open/workspaces/${owned.workspace_id}/forms/trashed`, {
    headers: headers(), params: { search: owned.title },
  })
  const matches = (await trash.json()).data.filter((form: { id: number }) => form.id === owned.id)
  expect(matches).toHaveLength(1)
  expect(matches[0]).toMatchObject({ id: owned.id, slug: owned.slug, title: owned.title })
  expect((await request.delete(`${apiBase}/open/forms/${owned.slug}/force`, { headers: headers() })).ok()).toBe(true)
}

for (const viewport of [{ width: 1280, height: 960 }, { width: 390, height: 844 }]) {
  test(`keeps Drive choices, source context and the destination usable at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    let saves = 0
    const sources = [
      { id: 6101, eligible: true, account_label: 'finance@example.test', folder_label: 'קבלות לבדיקה', folder_path: '2026', has_conditions: false },
      { id: 6102, eligible: true, account_label: 'archive@example.test', folder_label: 'ארכיון לבדיקה', folder_path: null, has_conditions: true },
    ]
    const provider = { id: 9901, provider: 'google', email: 'finance@example.test', scopes: ['https://www.googleapis.com/auth/drive.file'] }
    const connection = {
      id: 5101, form_id: owned.id, integration_id: 'google_sheets', status: 'active',
      oauth_id: provider.id, provider, logic: [], last_event: null,
      sheets_capabilities: { drive_links: true, column_removal: false },
      sheets_delivery_summary: {},
      data: {
        attachment_link_mode: 'formy', drive_integration_id: null as number | string | null,
        mode: 'new', row_mode: 'submission', setup_status: 'ready', delivery_protocol: 2,
        spreadsheet_id: 'synthetic-sheets-links-only', sheet_id: 0,
        spreadsheet_name: 'קובץ בדיקה — בלי נתוני לקוחות', sheet_name: 'תגובות לבדיקה',
        url: 'https://docs.google.com/spreadsheets/d/synthetic-sheets-links-only/edit',
        columns: [{ id: 'review-name', name: 'שם לבדיקה' }],
      },
    }
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort()
      if (url.pathname.endsWith(`/open/forms/${owned.id}/integrations/google-sheets/link-options`)) {
        return route.fulfill({ json: { available: true, sources } })
      }
      if (url.pathname.endsWith(`/open/forms/${owned.id}/integrations`)) {
        return route.fulfill({ json: [connection] })
      }
      if (url.pathname.endsWith(`/open/forms/${owned.id}/integrations/${connection.id}`)) {
        expect(route.request().method()).toBe('PUT')
        const body = route.request().postDataJSON()
        connection.data = { ...connection.data, ...body.data }
        saves++
        return route.fulfill({ json: { form_integration: connection, message: 'Saved synthetic settings' } })
      }
      if (url.pathname.endsWith('/oauth/providers')) return route.fulfill({ json: [provider] })
      return route.continue()
    })
    await page.goto('/login')
    await page.locator('input[name="email"]').fill(actor.email)
    await page.locator('input[name="password"]').fill(actor.password)
    await page.locator('button[type="submit"]').click()
    await page.waitForURL(url => !url.pathname.endsWith('/login'))
    const necessaryCookies = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
    if (await necessaryCookies.isVisible()) await necessaryCookies.click()
    await page.goto(`/forms/${owned.slug}/show/integrations`)
    await page.getByTestId('integration-settings-trigger').click()
    const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
    await expect(dialog.getByTestId('sheets-file-links')).toBeVisible()
    const open = dialog.getByTestId('sheets-open-destination')
    await expect(open).toHaveAttribute('href', /synthetic-sheets-links-only.*#gid=0/)
    await expect.poll(async () => (await open.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    const box = await open.boundingBox()
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)
    await expect(dialog.getByText(connection.data.spreadsheet_name, { exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`sheets-destination-${viewport.width}.png`), fullPage: true })
    const linkChoice = dialog.getByRole('button', { name: /לאן יוביל הקישור/ })
    expect((await linkChoice.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await linkChoice.click()
    await page.getByRole('option', { name: 'התיקייה ב-Google Drive', exact: true }).click()
    await expect(dialog.getByTestId('sheets-drive-prerequisite')).toBeVisible()
    await dialog.getByRole('button', { name: /חיבור Google Drive/ }).click()
    await page.getByRole('option', { name: /archive@example.test/ }).click()
    await expect(dialog.getByTestId('sheets-drive-prerequisite')).toHaveCount(0)
    await expect(dialog.getByText('ארכיון לבדיקה', { exact: true })).toBeVisible()
    await expect(dialog.getByText(/בתיקייה עשויים להיות גם קבצים מתגובות אחרות/)).toBeVisible()
    await expect(dialog.getByTestId('sheets-manage-drive')).toHaveAttribute('target', '_blank')
    await expect(dialog.getByTestId('sheets-drive-refresh')).toBeVisible()
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: /חיבור Google Drive/ })).toContainText('archive@example.test')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: testInfo.outputPath(`sheets-links-${viewport.width}.png`), fullPage: true, animations: 'disabled' })
    await dialog.getByRole('button', { name: 'שמירה', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(saves).toBe(1)
    expect(connection.data.attachment_link_mode).toBe('drive_folder')
    expect(String(connection.data.drive_integration_id)).toBe('6102')
    await page.reload()
    await page.getByTestId('integration-settings-trigger').click()
    const reopened = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
    await expect(reopened.getByRole('button', { name: /לאן יוביל הקישור/ })).toContainText('התיקייה ב-Google Drive')
    await expect(reopened.getByRole('button', { name: /חיבור Google Drive/ })).toContainText('archive@example.test')
  })
}
