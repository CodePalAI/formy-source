import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

/**
 * Formy: the organization brand, set once for every form (workspace settings,
 * the "מיתוג" tab).
 *
 * - A colour typed as a code applies at once, waits in the save bar, and is
 *   what the API stores.
 * - Editing the letterhead turns the preview to the PDF, which shows a first
 *   page and a following page.
 * - Unsaved work is never dropped: Escape and the X ask first, "later" keeps
 *   the draft, "save" stores it and leaves the editor behind as it was, and
 *   the dialogs on the way hand focus back.
 * - On the brand's page background, a notice above the form (here, a
 *   "continue later" link that did not open) keeps a solid ground.
 *
 * The spec saves the workspace brand, so it puts the original back afterwards.
 * Locators use test ids, and copy comes from he.json.
 */

test.setTimeout(240_000)

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const DECLINED = encodeURIComponent(JSON.stringify({ version: 1, analytics: false, marketing: false, updated_at: null }))
const BRAND_KEYS = ['logo_picture', 'color', 'font_family', 'page_background', 'letterhead'] as const
type Brand = Record<(typeof BRAND_KEYS)[number], unknown>

let restoreBrand: (() => Promise<void>) | null = null

test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
})

test.afterEach(async () => {
  await restoreBrand?.()
  restoreBrand = null
})

function brandOf(stored: Record<string, unknown> | null | undefined): Brand {
  return Object.fromEntries(BRAND_KEYS.map(key => [key, stored?.[key] ?? null])) as Brand
}

async function signIn(page: Page, request: APIRequestContext, baseURL: string) {
  const login = await request.post(`${API_BASE_URL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  await page.context().addCookies([
    { name: 'opnform_token', value: token, url: baseURL },
    { name: 'formy_cookie_consent', value: DECLINED, url: baseURL },
  ])

  const workspaces = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(workspaces.ok()).toBe(true)
  const workspace = (await workspaces.json()).find((candidate: { is_admin?: boolean }) => candidate.is_admin)
  expect(workspace, 'the seeded user administers a workspace').toBeTruthy()

  const readBrand = async (): Promise<Brand> => {
    const response = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
    expect(response.ok()).toBe(true)
    const current = (await response.json()).find((candidate: { id: number }) => candidate.id === workspace.id)
    return brandOf(current?.settings?.brand)
  }
  const putBrand = async (brand: Brand) => {
    const response = await request.put(`${API_BASE_URL}/open/workspaces/${workspace.id}/brand`, { headers, data: brand })
    expect(response.ok(), await response.text()).toBe(true)
  }

  const original = await readBrand()
  restoreBrand = () => putBrand(original)

  const forms = await request.get(`${API_BASE_URL}/open/workspaces/${workspace.id}/forms`, { headers })
  expect(forms.ok()).toBe(true)
  const list = (await forms.json()).data ?? []
  const form = list[0]
  expect(form, 'the seeded workspace has a form').toBeTruthy()
  const published = list.find((candidate: { visibility?: string }) => candidate.visibility === 'public')

  return { readBrand, putBrand, formSlug: form.slug as string, publicSlug: (published?.slug ?? null) as string | null }
}

const panel = (page: Page) => page.getByTestId('workspace-brand-settings')
const saveBar = (page: Page) => page.getByTestId('workspace-brand-savebar')
const leaveLater = (page: Page) => page.getByTestId('workspace-brand-leave-later')
const previewShown = (page: Page) => page.getByTestId('workspace-brand-preview-switch').locator('[role="radio"][aria-checked="true"]')

async function openBrandFromEditor(page: Page, slug: string) {
  await page.goto(`/forms/${slug}/edit`)
  await page.getByRole('radio', { name: he.editor.tabs.design, exact: true }).first().click()
  await page.getByTestId('design-brand-in-use').getByRole('button', { name: he.brand.editor.card_edit, exact: true }).click()
  await expect(panel(page)).toBeVisible({ timeout: 30_000 })
}

test('a colour typed as a code applies, waits for saving, and is saved', async ({ page, request, baseURL }) => {
  const { readBrand, putBrand } = await signIn(page, request, baseURL!)
  await putBrand(brandOf({ color: '#1E3A8A' }))

  await page.goto('/home?workspace-settings=brand')
  await expect(panel(page)).toBeVisible({ timeout: 30_000 })

  const hex = panel(page).getByTestId('workspace-brand-color-hex')
  await hex.fill('12')
  await hex.press('Tab')
  await expect(panel(page).getByTestId('workspace-brand-color-hex-hint')).toBeVisible()
  await expect(panel(page).getByTestId('workspace-brand-color')).toHaveValue('#1e3a8a')

  await hex.fill('0f766e')
  await expect(panel(page).getByTestId('workspace-brand-color')).toHaveValue('#0f766e')
  await hex.press('Enter')
  await expect(hex).toHaveValue('#0F766E')
  await expect(saveBar(page)).toBeVisible()
  await expect(page.getByTestId('workspace-brand-status')).toHaveText(he.brand.workspace.unsaved)

  await page.getByTestId('workspace-brand-save').click()
  await expect(saveBar(page)).toHaveCount(0)
  await expect.poll(async () => String((await readBrand()).color).toLowerCase()).toBe('#0f766e')
})

test('the letterhead turns the preview to the PDF, and unsaved work is kept on the way out', async ({ page, request, baseURL }) => {
  const { putBrand, formSlug } = await signIn(page, request, baseURL!)
  await putBrand(brandOf({ color: '#1E3A8A' }))
  await openBrandFromEditor(page, formSlug)
  await expect(previewShown(page)).toHaveText(he.brand.workspace.preview_web)

  // A composed letterhead: the preview turns to the PDF, two pages.
  await panel(page).getByTestId('letterhead-mode').getByRole('option', { name: he.brand.letterhead.mode_composed }).click()
  await panel(page).locator('input[name="workspace_brand_letterhead_name"]').fill('ארגון לדוגמה')
  await panel(page).locator('input[name="workspace_brand_letterhead_contact"]').fill('טלפון: 03-0000000')
  await expect(previewShown(page)).toHaveText(he.brand.workspace.preview_pdf)
  const preview = page.getByTestId('workspace-brand-preview')
  await expect(preview.locator('[data-testid^="letterhead-preview-page-"]')).toHaveCount(2, { timeout: 30_000 })

  // The large preview closes on Escape without asking to leave, and hands
  // focus back to its button.
  const openLarge = preview.getByRole('button', { name: he.brand.letterhead.preview_open_large })
  await openLarge.click()
  const large = page.getByTestId('workspace-brand-large-preview')
  await expect(large).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(large).toBeHidden()
  await expect(leaveLater(page)).toHaveCount(0)
  await expect(openLarge).toBeFocused()

  // Escape with unsaved work asks first; Escape on the question stays.
  await page.keyboard.press('Escape')
  await expect(leaveLater(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(leaveLater(page)).toHaveCount(0)
  await expect(panel(page)).toBeVisible()
  await expect(saveBar(page)).toBeVisible()
  await expect(openLarge).toBeFocused()

  // The X asks too; "later" closes the settings and keeps the draft.
  await page.getByRole('dialog').filter({ has: panel(page) })
    .getByRole('button', { name: he.common.close, exact: true }).first().click()
  await expect(leaveLater(page)).toBeVisible()
  await leaveLater(page).click()
  await expect(panel(page)).toHaveCount(0)

  await page.getByTestId('design-brand-in-use').getByRole('button', { name: he.brand.editor.card_edit, exact: true }).click()
  await expect(panel(page)).toBeVisible()
  await expect(saveBar(page)).toBeVisible()
  await expect(panel(page).locator('input[name="workspace_brand_letterhead_contact"]')).toHaveValue('טלפון: 03-0000000')

  await page.getByTestId('workspace-brand-discard').click()
  await expect(saveBar(page)).toHaveCount(0)
})

test('saving on the way out stores the brand and leaves the editor where it was', async ({ page, request, baseURL }) => {
  const { readBrand, putBrand, formSlug } = await signIn(page, request, baseURL!)
  await putBrand(brandOf({ color: '#1E3A8A' }))
  await openBrandFromEditor(page, formSlug)

  const hex = panel(page).getByTestId('workspace-brand-color-hex')
  await hex.fill('0f766e')
  await hex.press('Enter')
  await expect(saveBar(page)).toBeVisible()

  await page.getByRole('dialog').filter({ has: panel(page) })
    .getByRole('button', { name: he.common.close, exact: true }).first().click()
  await page.getByTestId('workspace-brand-leave-save').click()
  await expect(panel(page)).toHaveCount(0)
  await expect.poll(async () => String((await readBrand()).color).toLowerCase()).toBe('#0f766e')

  // The editor behind the settings is the same one: still on the design tab,
  // with the brand card in view.
  await expect(page.getByRole('radio', { name: he.editor.tabs.design, exact: true }).first()).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('design-brand-in-use')).toBeVisible()
})

test('a notice above the form keeps a solid ground on the brand\'s page background', async ({ page, request, baseURL }) => {
  const { putBrand, publicSlug } = await signIn(page, request, baseURL!)
  expect(publicSlug, 'the seeded workspace has a public form').toBeTruthy()
  await putBrand(brandOf({ page_background: { type: 'color', color: '#1E293B' } }))

  for (const viewport of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    // A link that names no draft: the page says so above the form. The page
    // drops the fragment once read, so each pass loads it afresh.
    await page.goto('about:blank')
    await page.goto(`/forms/${publicSlug}#resume=${'a'.repeat(40)}`)
    await expect(page.getByTestId('form-page-background')).toHaveAttribute('data-background-type', 'color')
    const notice = page.getByTestId('resume-link-notice')
    await expect(notice).toBeVisible({ timeout: 30_000 })
    await expect(notice.locator('xpath=ancestor::div[contains(concat(" ", @class, " "), " bg-white/95 ")][1]')).toHaveCount(1)
    await page.screenshot({ path: test.info().outputPath(`notice-on-background-${viewport.width}.png`) })
  }
})
