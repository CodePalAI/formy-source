import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import { documentFixture } from '../utils/document-template'
import { API_BASE_URL, createPublicFormFixture, removePublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'

test.setTimeout(180_000)
test.use({ serviceWorkers: 'block', trace: 'off', video: 'off', screenshot: 'off', actionTimeout: 20_000 })

let owned: OwnedPublicForm | null = null

function assignedOrigin(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must explicitly name the assigned isolated runtime`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)
    || !url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${name} must be a loopback HTTP origin with an explicit assigned port`)
  }
  return url.origin
}

test.afterEach(async ({ page, request }) => {
  if (!owned) return
  if (!page.isClosed()) await page.close()
  await removePublicFormFixture(request, owned)
  owned = null
})

test('uploads and maps an original PDF, then renders live answers on its public mobile view', async ({ page, context, request, baseURL }) => {
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER, 'Use only a coordinator-assigned isolated runtime').toBe('1')
  const ui = assignedOrigin(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
  const api = assignedOrigin(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
  expect(baseURL?.replace(/\/$/, '')).toBe(ui)
  expect(API_BASE_URL.replace(/\/$/, '')).toBe(api)
  const allowedOrigins = new Set([ui, api])
  await context.route('**/*', route => allowedOrigins.has(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))

  await page.goto('/login')
  await expect.poll(() => page.locator('#__nuxt').evaluate(element => {
    const nuxt = (element as HTMLElement & {
      __vue_app__?: {
        config: {
          globalProperties: {
            $nuxt?: { isHydrating: boolean, $config: { public: { appUrl: string, apiBase: string } } }
          }
        }
      }
    }).__vue_app__?.config.globalProperties.$nuxt
    return { hydrating: nuxt?.isHydrating, ui: nuxt?.$config.public.appUrl, api: nuxt?.$config.public.apiBase }
  }), { timeout: 60_000 }).toEqual({ hydrating: false, ui, api })

  const fieldId = randomUUID()
  const fieldName = 'שם מקבל המסמך'
  const form = await createPublicFormFixture(request, baseURL, {
    title: `בדיקת מסמך מקורי ${randomUUID()}`,
    theme: 'default',
    dark_mode: 'light',
    properties: [{ id: fieldId, name: fieldName, type: 'text', required: false, hidden: false }],
    auto_save: false,
    enable_partial_submissions: false,
    use_captcha: false,
    require_signer_identity_verification: false,
    signing_flow_enabled: false,
    submit_button_text: 'שליחה',
    submitted_text: 'התשובה התקבלה',
  }, fixture => { owned = fixture })
  await test.info().attach('owned-document-form', {
    body: JSON.stringify({ id: form.id, slug: form.slug, title: form.title, workspace_id: form.workspace_id }),
    contentType: 'application/json',
  })
  const detail = await request.get(`${api}/open/forms/${form.id}`, { headers: form.headers })
  expect(detail.ok()).toBe(true)
  expect((await detail.json()).document_templates_available, 'The isolated API needs an enabled, configured PDF driver').toBe(true)
  await context.addCookies([{
    name: 'opnform_token', value: form.headers.Authorization.replace(/^Bearer /i, ''), url: ui,
  }])

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`/forms/${form.slug}/edit`)
  await expect(page.locator('#form-editor')).toBeVisible({ timeout: 60_000 })
  const necessaryCookies = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await necessaryCookies.isVisible()) await necessaryCookies.click()
  const skipTour = page.locator('.formy-tour-skip').first()
  if (await skipTour.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false)) {
    await skipTour.click()
    await expect(page.locator('.driver-overlay')).toBeHidden()
  }
  await page.getByRole('button', { name: he.editor.settings_button, exact: true }).click()
  await page.getByRole('button', { name: he.editor.settings_modal.submission, exact: true }).click()
  await page.getByRole('button', { name: he.document_template.add_document, exact: true }).click()
  const editor = page.getByRole('dialog', { name: he.document_template.editor_title, exact: true })
  await expect(editor).toBeVisible()
  await expect(editor.locator('input[type=file]')).toBeDisabled()
  const sourcePicker = editor.getByRole('button', { name: he.document_template.choose_source, exact: true })
  await expect(sourcePicker).toBeDisabled()
  await editor.getByRole('checkbox', { name: he.document_template.visibility_consent, exact: true }).check()
  await expect(editor.locator('input[type=file]')).toBeEnabled()
  await expect(sourcePicker).toBeEnabled()

  const source = await documentFixture()
  const endpoint = `/open/forms/${form.id}/document-template`
  const uploaded = page.waitForResponse(response => new URL(response.url()).pathname === endpoint
    && response.request().method() === 'POST')
  const picker = page.waitForEvent('filechooser')
  await sourcePicker.click()
  await (await picker).setFiles({
    name: 'synthetic-agreement.pdf', mimeType: 'application/pdf', buffer: Buffer.from(source.bytes),
  })
  const uploadResponse = await uploaded
  expect(uploadResponse.ok(), `Original-PDF upload HTTP ${uploadResponse.status()}`).toBe(true)
  const uploadedBody = await uploadResponse.json()
  expect(uploadedBody).toMatchObject({
    presentation_style: 'classic',
    pdf_settings: { enabled: true },
    document_template: { sha256: source.template.sha256, byte_length: source.bytes.length, pages: source.template.pages },
  })
  const preview = editor.getByRole('region', { name: he.document_template.original_document, exact: true })
  await expect(preview.locator('canvas')).toBeVisible({ timeout: 60_000 })
  await expect(preview).toHaveAttribute('aria-busy', 'false')
  await editor.getByRole('button', { name: he.document_template.choose_field, exact: true }).click()
  await page.getByRole('option', { name: fieldName, exact: true }).click()
  await editor.getByRole('button', { name: he.document_template.add_placement, exact: true }).click()
  await editor.locator('input[name=document_zone_x]').fill('0.22')
  await editor.locator('input[name=document_zone_width]').fill('0.35')

  const updated = page.waitForResponse(response => new URL(response.url()).pathname === endpoint
    && response.request().method() === 'PUT')
  await editor.getByRole('button', { name: he.document_template.save_placements, exact: true }).click()
  const updateResponse = await updated
  expect(updateResponse.ok(), `PDF mapping update HTTP ${updateResponse.status()}`).toBe(true)
  const { document_template: saved } = await updateResponse.json()
  expect(saved.source_id).toBe(uploadedBody.document_template.source_id)
  expect(saved.revision_hash).not.toBe(uploadedBody.document_template.revision_hash)
  expect(saved.zones).toEqual([expect.objectContaining({ field_id: fieldId, page: 1, x: 0.22, width: 0.35 })])

  // No submissions or signatures are created: cleanup may only delete this owned,
  // empty fixture. The public page must fetch the real persisted source and layout.
  await context.clearCookies()
  await page.goto(`/forms/${form.slug}`)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('html')).toHaveAttribute('lang', /^he(?:-|$)/)
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  const original = page.getByRole('region', { name: he.document_template.original_document, exact: true })
  await expect(original.locator('canvas')).toBeVisible({ timeout: 60_000 })
  await expect(original).toHaveAttribute('aria-busy', 'false')
  if (await necessaryCookies.isVisible()) await necessaryCookies.click()
  await expect(original.getByRole('link', { name: he.document_template.download_source, exact: true })).toHaveAttribute('href', /^blob:/)
  await page.locator(`input[name="${fieldId}"]`).fill('דנה לוי')
  await expect(original.locator(`[data-zone-id="${saved.zones[0].id}"]`)).toHaveText('דנה לוי')
  await original.getByRole('button', { name: he.forms.buttons.next, exact: true }).click()
  await expect(original).toHaveAttribute('aria-busy', 'false')
  await original.locator('summary').click()
  await expect(original.locator('details')).toContainText('Rotated page two')
  await expect(original.locator('[data-zone-id]')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
})
