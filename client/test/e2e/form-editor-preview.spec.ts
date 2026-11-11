import { expect, test, type APIRequestContext, type Page } from "@playwright/test"
import { join } from "node:path"

/**
 * Formy: the editor preview is a live rendering of the form being edited, so a
 * setting that changes the *value* of a field (not just its markup) has to reach
 * it too. `prefill_today` used to be applied once at initialization, which meant
 * toggling it in the editor left the preview stale until a full reload.
 *
 * Locators here avoid UI copy wherever possible (the dashboard is Hebrew-first),
 * so this spec stays valid if the wording changes.
 */

test.setTimeout(240_000)

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089"
const seededUser = {
  email: "e2e@example.test",
  password: "Abcd@1234",
}

const DATE_FIELD_NAME = "Appointment date"
const TEXT_FIELD_NAME = "Full name"

type OwnedPreviewForm = {
  id: number
  slug: string
  title: string
  workspace_id: number
  token: string
}
const ownedForms = new Map<string, OwnedPreviewForm[]>()

test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL!).hostname)
  expect(["127.0.0.1", "localhost"]).toContain(new URL(API_BASE_URL).hostname)
})

test.afterEach(async ({ page, request }, testInfo) => {
  const forms = ownedForms.get(testInfo.testId)
  if (!forms?.length) return
  if (!page.isClosed()) await page.close()
  for (const form of forms) {
    const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
    const current = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers })
    expect(current.ok()).toBe(true)
    const observed = await current.json()
    expect(observed).toMatchObject({
      id: form.id, slug: form.slug, title: form.title, workspace_id: form.workspace_id,
    })
    const submissions = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers })
    expect(submissions.ok()).toBe(true)
    const responses = await submissions.json()
    expect(responses.data, "Refusing to delete a preview fixture containing unexpected responses").toEqual([])
    expect(responses.meta.total).toBe(0)
    expect((await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, {
      headers, data: { expected_revision: observed.definition_revision },
    })).ok()).toBe(true)

    const trashed = await request.get(`${API_BASE_URL}/open/workspaces/${form.workspace_id}/forms/trashed`, {
      headers, params: { search: form.title },
    })
    expect(trashed.ok()).toBe(true)
    const matches = (await trashed.json()).data.filter(candidate => candidate.id === form.id)
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({ id: form.id, slug: form.slug, title: form.title })
    expect((await request.delete(`${API_BASE_URL}/open/forms/${form.slug}/force`, {
      headers, data: { expected_revision: matches[0].definition_revision },
    })).ok()).toBe(true)
    expect((await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers })).status()).toBe(404)
  }
  ownedForms.delete(testInfo.testId)
})

function uniqueTitle() {
  return `Preview Prefill ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`
}

function todayAsDisplayed() {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, "0")
  // DateInput always renders dd/MM/yyyy, regardless of form language.
  return `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`
}

async function apiLogin(request: APIRequestContext) {
  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { email: seededUser.email, password: seededUser.password, remember: false },
    headers: { Accept: "application/json" },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()).token as string
}

async function apiWorkspaceId(request: APIRequestContext, token: string) {
  const response = await request.get(`${API_BASE_URL}/open/workspaces`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json())[0].id as number
}

async function apiCreateForm(request: APIRequestContext, properties: Record<string, unknown>[]) {
  const token = await apiLogin(request)
  const workspaceId = await apiWorkspaceId(request, token)
  const title = uniqueTitle()

  const response = await request.post(`${API_BASE_URL}/open/forms`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    data: {
      title,
      visibility: "public",
      workspace_id: workspaceId,
      properties,
      language: "he",
      theme: "default",
      presentation_style: "classic",
      width: "centered",
      size: "md",
      layout_rtl: true,
      border_radius: "small",
      dark_mode: "light",
      color: "#3B82F6",
      transparent_background: false,
      uppercase_labels: false,
      no_branding: false,
      re_fillable: false,
      re_fill_button_text: "Fill Again",
      submitted_text: "Thanks!",
      max_submissions_reached_text: "This form has reached the maximum number of submissions.",
      editable_submissions_button_text: "Edit submission",
      auto_save: true,
      can_be_indexed: true,
      use_captcha: false,
      captcha_provider: "recaptcha",
      seo_meta: {},
      settings: {},
      analytics: [],
      tags: [],
    },
  })

  expect(response.ok(), await response.text()).toBeTruthy()
  const { form } = await response.json()
  expect(form).toMatchObject({ title, workspace_id: workspaceId })
  expect(Number.isInteger(form.id) && form.id > 0).toBe(true)
  expect(form.slug).toMatch(/^[a-z0-9-]+$/)
  const owned = { id: form.id, slug: form.slug, title, workspace_id: workspaceId, token }
  const forms = ownedForms.get(test.info().testId) || []
  forms.push(owned)
  ownedForms.set(test.info().testId, forms)
  await test.info().attach("owned-preview-form", {
    body: JSON.stringify({ id: form.id, slug: form.slug, title, workspace_id: workspaceId }),
    contentType: "application/json",
  })
  return { id: form.id, slug: form.slug, title, token }
}

function apiCreateDateForm(request: APIRequestContext) {
  return apiCreateForm(request, [
    { id: "preview_name", name: TEXT_FIELD_NAME, type: "text", hidden: false, required: false },
    {
      id: "preview_date",
      name: DATE_FIELD_NAME,
      type: "date",
      hidden: false,
      required: false,
      with_time: false,
      date_range: false,
      time_only: false,
      prefill_today: false,
    },
  ])
}

function apiCreatePagedForm(
  request: APIRequestContext,
  { required = false, firstPageContent = "" }: { required?: boolean; firstPageContent?: string } = {},
) {
  return apiCreateForm(request, [
    { id: "page_one_field", name: "Page one field", type: "text", hidden: false, required },
    ...(firstPageContent ? [richTextBlock("page_one_content", "Sample content", firstPageContent)] : []),
    { id: "break_one", name: "Page Break", type: "nf-page-break", next_btn_text: "Next", previous_btn_text: "Previous" },
    { id: "page_two_field", name: "Page two field", type: "text", hidden: false, required: false },
    { id: "break_two", name: "Page Break", type: "nf-page-break", next_btn_text: "Next", previous_btn_text: "Previous" },
    { id: "page_three_field", name: "Page three field", type: "text", hidden: false, required: false },
  ])
}

function richTextBlock(id: string, name: string, content: string) {
  return {
    id, name, content, type: "nf-text", hidden: false,
    // Materialize editor defaults so the save counter isolates rich-text edits.
    width: "full", align: "right", ai_locked: false,
  }
}

async function readRichTextBody(
  request: APIRequestContext,
  form: Pick<OwnedPreviewForm, "slug" | "token">,
  fieldId: string,
): Promise<string | null> {
  const response = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${form.token}` },
  })
  expect(response.ok()).toBe(true)
  const body = (await response.json()).properties.find(field => field.id === fieldId)?.content
  if (body === null || typeof body === "string") return body
  throw new Error(`The owned fixture must contain rich-text field ${fieldId}`)
}

async function dismissCookieBanner(page: Page) {
  const acceptAll = page.getByRole("button", { name: /אישור הכול|accept all/i }).first()
  if (await acceptAll.isVisible().catch(() => false)) {
    await acceptAll.click()
    await expect(acceptAll).toBeHidden({ timeout: 10_000 })
  }
}

async function dismissGuidedTour(page: Page) {
  const skip = page.locator(".formy-tour-skip").first()
  const appeared = await skip.waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false)

  if (!appeared) return

  await skip.click()
  await expect(page.locator(".driver-overlay")).toBeHidden({ timeout: 10_000 })
}

/**
 * Hydration can land between the keystrokes and the submit and reset the form,
 * so keep filling until *both* fields hold their value at the same time.
 */
async function fillCredentials(page: Page) {
  const email = page.locator('input[name="email"]')
  const password = page.locator('input[name="password"]')

  await expect(async () => {
    for (const [input, value] of [[email, seededUser.email], [password, seededUser.password]] as const) {
      await input.click()
      await input.fill("")
      await input.pressSequentially(value)
    }
    await expect(email).toHaveValue(seededUser.email, { timeout: 2_000 })
    await expect(password).toHaveValue(seededUser.password, { timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
}

async function loginUi(page: Page) {
  await page.goto("/login")
  await expect(page.locator('input[name="email"]')).toBeEnabled({ timeout: 60_000 })
  await page.waitForLoadState("networkidle").catch(() => {})
  await dismissCookieBanner(page)

  // Hydration can land after the fields are filled and wipe them, so retry the
  // whole submit until it takes.
  await expect(async () => {
    if (/\/home$/.test(new URL(page.url()).pathname)) return

    await fillCredentials(page)
    await dismissCookieBanner(page)
    await page.locator('form button[type="submit"]').first().click()
    await expect(page).toHaveURL(/\/home$/, { timeout: 10_000 })
  }).toPass({ timeout: 90_000 })

  await dismissGuidedTour(page)
}

async function openEditor(page: Page, slug: string) {
  await page.goto(`/forms/${slug}/edit`)
  await expect(page.locator("#form-editor")).toBeVisible({ timeout: 30_000 })
  await expect(page.locator(".form-editor-preview")).toBeVisible({ timeout: 30_000 })
  await dismissGuidedTour(page)
}

async function openFieldSettings(
  page: Page,
  fieldName: string,
  readyIndicator = page.getByRole("button", { name: "מתקדם", exact: true }),
) {
  const row = page.locator('[role="listitem"]').filter({ hasText: fieldName }).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  // Initial hydration can replace the editor just after its first visible frame.
  await expect(async () => {
    await row.locator(".field-settings-button").click()
    await expect(readyIndicator).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
}

function previewText(page: Page) {
  return page.locator(".form-editor-preview")
}

test.describe("form editor preview stays in sync with prefill settings", () => {
  test("toggling prefill_today updates the preview in both directions", async ({ page, request }) => {
    const form = await apiCreateDateForm(request)
    await loginUi(page)
    await openEditor(page, form.slug)
    await openFieldSettings(page, DATE_FIELD_NAME)

    const today = todayAsDisplayed()
    await expect(previewText(page)).not.toContainText(today)

    const prefillToday = page.locator('[data-setting="prefill_today"]').getByRole("switch")
    await expect(prefillToday).toBeVisible({ timeout: 30_000 })

    await prefillToday.click()
    await expect(previewText(page)).toContainText(today, { timeout: 15_000 })

    await prefillToday.click()
    await expect(previewText(page)).not.toContainText(today, { timeout: 15_000 })
  })

  test("editing a text prefill updates the preview without clobbering typed input", async ({ page, request }) => {
    const form = await apiCreateDateForm(request)
    await loginUi(page)
    await openEditor(page, form.slug)
    await openFieldSettings(page, TEXT_FIELD_NAME)

    await page.getByRole("button", { name: "מתקדם", exact: true }).click()
    const prefill = page.locator('#prefill, input[name="prefill"]').first()
    await expect(prefill).toBeVisible({ timeout: 30_000 })
    await prefill.fill("Ada Lovelace")

    const previewInput = previewText(page).locator('input[type="text"]').first()
    await expect(previewInput).toHaveValue("Ada Lovelace", { timeout: 15_000 })

    // A respondent's own answer wins over later prefill edits.
    await previewInput.fill("Grace Hopper")
    await prefill.fill("Alan Turing")
    await expect(previewInput).toHaveValue("Grace Hopper", { timeout: 5_000 })
  })

  test("prefill today and \"no past dates\" can be on at the same time", async ({ page, request }) => {
    const form = await apiCreateDateForm(request)
    await loginUi(page)
    await openEditor(page, form.slug)
    await openFieldSettings(page, DATE_FIELD_NAME)

    const prefillToday = page.locator('[data-setting="prefill_today"]').getByRole("switch")
    const disablePast = page.locator('[data-setting="disable_past_dates"]').getByRole("switch")
    await expect(prefillToday).toBeVisible({ timeout: 30_000 })
    await expect(disablePast).toBeVisible({ timeout: 30_000 })

    await prefillToday.click()
    await expect(prefillToday).toHaveAttribute("aria-checked", "true")

    // Today is not a past date: the canonical appointment-booking setup has to
    // be expressible, and neither toggle may silently switch the other off.
    await disablePast.click()
    await expect(disablePast).toHaveAttribute("aria-checked", "true")
    await expect(prefillToday).toHaveAttribute("aria-checked", "true")
    await expect(previewText(page)).toContainText(todayAsDisplayed(), { timeout: 15_000 })
  })
})

test.describe("form editor preview follows structure changes", () => {
  test("web preview page bar supports direct, native, and keyboard navigation", async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    const form = await apiCreatePagedForm(request, {
      required: true,
      firstPageContent: "<p>תוכן לדוגמה לבדיקת גלילה בין עמודי הטופס.</p>".repeat(56),
    })
    await loginUi(page)
    await openEditor(page, form.slug)

    const preview = previewText(page)
    page.setDefaultTimeout(15_000)
    const navigation = preview.getByTestId("web-preview-pagination")
    const picker = navigation.getByRole("combobox", { name: "בחירת עמוד" })
    const previous = navigation.getByRole("button", { name: "עמוד קודם", exact: true })
    const next = navigation.getByRole("button", { name: "עמוד הבא", exact: true })
    const counter = navigation.getByRole("status")
    const scrollViewport = preview.locator(".editor-preview-content:not([data-overlayscrollbars]), .editor-preview-content [data-overlayscrollbars-viewport]")
    const screenshotsDir = process.env.PLAYWRIGHT_PREVIEW_SCREENSHOTS_DIR
    const capture = async (name: string, fieldId = "page_three_field") => {
      if (screenshotsDir) {
        await expect(preview.locator(`#block-${fieldId} input`)).toBeVisible()
        await expect(preview.locator(".form-group")).not.toHaveClass(/fade-(enter|leave)-/)
        await expect(preview.locator(".form-group")).toHaveCSS("opacity", "1")
        await page.screenshot({ path: join(screenshotsDir, `${name}.png`), fullPage: true, animations: "disabled" })
      }
    }

    await expect(navigation).toBeVisible()
    await expect(counter).toHaveText("עמוד 1 מתוך 3")
    await expect(previous).toBeDisabled()
    await expect.poll(() => scrollViewport.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(300)
    await scrollViewport.evaluate(element => { element.scrollTop = element.scrollHeight })
    await expect(navigation).toBeInViewport()

    // The required first answer is still empty: author navigation is not validation.
    await next.click()
    await expect(preview.locator("#block-page_two_field input")).toBeVisible()
    await expect(counter).toHaveText("עמוד 2 מתוך 3")
    await expect.poll(() => scrollViewport.evaluate(element => element.scrollTop)).toBeLessThan(2)
    await preview.locator("#block-page_two_field input").fill("Sample answer")

    await picker.click()
    await preview.getByRole("option", { name: "עמוד 3 מתוך 3", exact: true }).click()
    await expect(preview.locator("#block-page_three_field input")).toBeVisible()
    await expect(next).toBeDisabled()
    await previous.click()
    await expect(preview.locator("#block-page_two_field input")).toHaveValue("Sample answer")

    await preview.getByRole("button", { name: "Previous", exact: true }).click()
    await expect(counter).toHaveText("עמוד 1 מתוך 3")
    await preview.getByRole("button", { name: "Next", exact: true }).click()
    await expect(counter).toHaveText("עמוד 2 מתוך 3")
    await expect(preview.locator("#block-page_two_field input")).toHaveValue("Sample answer")

    await next.click()
    await expect(counter).toHaveText("עמוד 3 מתוך 3")
    await expect(preview.locator("#block-page_three_field input")).toBeVisible()
    await capture("desktop")

    await preview.getByRole("radio", { name: "PDF", exact: true }).click()
    await expect(navigation).toBeHidden()
    await preview.getByRole("radio", { name: "אינטרנט", exact: true }).click()
    await expect(counter).toHaveText("עמוד 3 מתוך 3")

    await preview.getByRole("radio", { name: "נייד", exact: true }).click()
    await expect(preview.locator(".editor-preview-web-form--phone")).toBeVisible()
    await capture("phone-preview")

    await preview.getByRole("button", { name: "הרחבה", exact: true }).click()
    await expect(preview).toHaveAttribute("role", "dialog")
    await picker.focus()
    await picker.press("Enter")
    await expect(preview.getByRole("listbox")).toBeVisible()
    await expect(preview.getByRole("option", { name: "עמוד 3 מתוך 3", exact: true })).toBeFocused()
    await page.keyboard.press("Home")
    await expect(preview.getByRole("option", { name: "עמוד 1 מתוך 3", exact: true })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(counter).toHaveText("עמוד 1 מתוך 3")
    await next.click()
    await expect(preview.locator("#block-page_two_field input")).toHaveValue("Sample answer")
    await picker.click()
    await expect(preview.getByRole("listbox")).toBeVisible()
    await capture("expanded", "page_two_field")
    await page.keyboard.press("Escape")
    await expect(preview.getByRole("listbox")).toBeHidden()
    await expect(preview).toHaveAttribute("role", "dialog")
    await page.keyboard.press("Escape")
    await expect(preview).not.toHaveAttribute("role", "dialog")

    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole("radio", { name: "תצוגה מקדימה", exact: true }).click()
    await expect(navigation).toBeInViewport()
    await expect(counter).toHaveText("עמוד 2 מתוך 3")
    await expect(navigation.evaluate(element => element.scrollWidth <= element.clientWidth)).resolves.toBe(true)
    await next.click()
    await expect(counter).toHaveText("עמוד 3 מתוך 3")
    await expect(preview.locator("#block-page_three_field input")).toBeVisible()
    await capture("mobile")

    await page.setViewportSize({ width: 1440, height: 1000 })
    await openFieldSettings(page, "Page two field")
    await expect(counter).toHaveText("עמוד 2 מתוך 3")

    await page.goto(`/forms/${form.slug}`)
    await expect(page.locator("#block-page_one_field input")).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId("web-preview-pagination")).toHaveCount(0)
  })

  test("deleting the last page's field pulls the preview back to a page that exists", async ({ page, request }) => {
    const form = await apiCreatePagedForm(request)
    await loginUi(page)
    await openEditor(page, form.slug)

    const preview = previewText(page)
    await expect(preview).toContainText("Page one field")

    await preview.getByRole("button", { name: "Next" }).click()
    await expect(preview).toContainText("Page two field")
    await preview.getByRole("button", { name: "Next" }).click()
    await expect(preview).toContainText("Page three field")
    await expect(preview.getByTestId("web-preview-pagination").getByRole("status")).toHaveText("עמוד 3 מתוך 3")

    // Deleting the only field on the last page removes the page itself, while
    // the preview is sitting on it.
    const lastField = page.locator('[role="listitem"]').filter({ hasText: "Page three field" }).first()
    await lastField.locator(".field-settings-button").click()
    await page.getByRole("button", { name: /פעולות נוספות|more actions/i }).click()
    await page.getByRole("menuitem", { name: /הסרה|remove/i }).click()

    await expect(page.locator('[role="listitem"]')).toHaveCount(4, { timeout: 15_000 })
    // The last page is gone; the preview has to land on a page that still has
    // fields instead of rendering nothing.
    await expect(preview).toContainText("Page two field", { timeout: 15_000 })
    await expect(preview.getByTestId("web-preview-pagination").getByRole("status")).toHaveText("עמוד 2 מתוך 2")
  })

  // FORMY-PHP-45/46: opened from another page, the editor mounts while the
  // outgoing page is still fading out. The page picker portalled its menu by
  // `#id`, which resolves to nothing then, so the menu never mounted and the
  // first page change took the whole editor down.
  test("an editor opened from another page survives a page change", async ({ page, request }) => {
    const form = await apiCreatePagedForm(request)
    const crashes: string[] = []
    page.on("pageerror", error => crashes.push(error.message))
    page.on("console", (message) => {
      if (/Teleport target|emitsOptions/.test(message.text())) crashes.push(message.text())
    })
    await loginUi(page)
    // Load the editor's code once, as a returning author's browser already
    // has it, so the in-app navigation below lands inside the page transition.
    await openEditor(page, form.slug)
    await page.goto(`/forms/${form.slug}/show/submissions`)
    await page.addLocatorHandler(page.locator(".formy-tour-skip").first(), skip => skip.click())
    await page.locator(`a[href$="/forms/${form.slug}/edit"]`).first().click()

    const preview = previewText(page)
    const counter = preview.getByTestId("web-preview-pagination").getByRole("status")
    await expect(counter).toHaveText("עמוד 1 מתוך 3", { timeout: 30_000 })
    // Selecting a field moves the preview to that field's page.
    await openFieldSettings(page, "Page three field")
    await expect(counter).toHaveText("עמוד 3 מתוך 3")
    await preview.getByRole("combobox", { name: "בחירת עמוד" }).click()
    await preview.getByRole("option", { name: "עמוד 1 מתוך 3", exact: true }).click()
    await expect(counter).toHaveText("עמוד 1 מתוך 3")
    expect(crashes).toEqual([])
  })
})

test.describe("rich-text fields do not edit themselves", () => {
  test("a delayed tab cannot overwrite a newer save and retains its local draft without retrying", async ({ page, context, request }) => {
    const fieldId = "shared_body"
    const form = await apiCreateForm(request, [richTextBlock(fieldId, "Shared body", "<p>Original body</p>")])
    await loginUi(page)
    await openEditor(page, form.slug)
    const other = await context.newPage()
    let latest: Page | undefined
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    let held = false
    let writes = 0
    let expectedTag: string | undefined
    try {
      await openEditor(other, form.slug)
      const localBody = page.locator("#content .ql-editor")
      const remoteBody = other.locator("#content .ql-editor")
      await openFieldSettings(page, "Shared body", localBody)
      await openFieldSettings(other, "Shared body", remoteBody)
      await page.route(`${API_BASE_URL}/open/forms/${form.id}`, async route => {
        if (route.request().method() === "PUT") {
          writes += 1
          expectedTag = route.request().headers()["if-match"]
          held = true
          await pending
        }
        await route.continue()
      })

      await localBody.fill("First tab local draft")
      await page.keyboard.press("ControlOrMeta+s")
      await expect.poll(() => held).toBe(true)
      expect(expectedTag).toBe(`"form-${form.id}-v1"`)

      const committed = other.waitForResponse(response =>
        response.request().method() === "PUT" && new URL(response.url()).pathname === `/open/forms/${form.id}`)
      await remoteBody.fill("Second tab persisted")
      await other.keyboard.press("ControlOrMeta+s")
      const winning = await committed
      expect(winning.status()).toBe(200)
      expect((await winning.json()).form.definition_revision).toBe(2)

      const rejected = page.waitForResponse(response =>
        response.request().method() === "PUT" && new URL(response.url()).pathname === `/open/forms/${form.id}`)
      release()
      const losing = await rejected
      expect(losing.status()).toBe(412)
      expect((await losing.json()).code).toBe("form_revision_conflict")
      expect(await readRichTextBody(request, form, fieldId)).toContain("Second tab persisted")

      const reviewLatest = page.getByRole("button", { name: /גרסה.*לשונית|latest.*tab/i })
      await expect(reviewLatest).toBeVisible()
      const opened = context.waitForEvent("page")
      await reviewLatest.click()
      latest = await opened
      await expect(latest).toHaveURL(new RegExp(`/forms/${form.slug}/edit`))
      await expect(page).toHaveURL(new RegExp(`/forms/${form.slug}/edit`))
      await expect(localBody).toContainText("First tab local draft")
      await expect(latest.locator("#form-editor")).toBeVisible({ timeout: 30_000 })
      await openFieldSettings(latest, "Shared body", latest.locator("#content .ql-editor"))
      await expect(latest.locator("#content .ql-editor")).toContainText("Second tab persisted")

      await localBody.fill("First tab still retained")
      await page.keyboard.press("ControlOrMeta+s")
      await page.waitForTimeout(6_500)
      expect(writes).toBe(1)
      expect(await readRichTextBody(request, form, fieldId)).toContain("Second tab persisted")
      await test.info().attach("retained-concurrent-tab-draft", {
        body: await page.screenshot(), contentType: "image/png",
      })
    } finally {
      release()
      await other.close()
      await latest?.close()
    }
  })

  test("idle selection and canonical save responses never duplicate or rewrite the body", async ({ page, request }) => {
    const fieldId = "quote_body"
    const form = await apiCreateForm(request, [
      richTextBlock(fieldId, "Quote body", "<h2>Example quote</h2><p>Reference Q-731</p><p><br /></p><p>Scope details</p>"),
      richTextBlock("other_body", "Other body", "<p>Another paragraph</p>"),
    ])
    const readBody = () => readRichTextBody(request, form, fieldId)
    const initialBody = await readBody()
    let saveRequests = 0
    page.on("request", request => {
      if (request.method() === "PUT" && new URL(request.url()).pathname === `/open/forms/${form.id}`) {
        saveRequests++
      }
    })

    await loginUi(page)
    await openEditor(page, form.slug)
    const richText = page.locator("#content .ql-editor")
    await openFieldSettings(page, "Quote body", richText)
    await expect(richText).toBeVisible({ timeout: 30_000 })
    await richText.click()

    // Observe multiple complete 2s autosave windows, not just the first render.
    await page.waitForTimeout(8_500)
    const idleBody = await readBody()
    await test.info().attach("rich-text-idle-observation", {
      body: JSON.stringify({ saveRequests, initialBody, idleBody }),
      contentType: "application/json",
    })
    expect(idleBody).toBe(initialBody)
    expect(saveRequests).toBe(0)
    await test.info().attach("rich-text-idle-stable", {
      body: await page.screenshot(),
      contentType: "image/png",
    })

    await richText.press("ControlOrMeta+End")
    await richText.pressSequentially(" Approved")
    await expect.poll(readBody, { timeout: 15_000 }).toContain("Approved")
    const editedBody = await readBody()
    expect(editedBody?.match(/Example quote/g)).toHaveLength(1)
    await page.waitForTimeout(6_500)
    expect(await readBody()).toBe(editedBody)
    expect(saveRequests).toBe(1)

    await openFieldSettings(page, "Other body", richText)
    await openFieldSettings(page, "Quote body", richText)
    await expect(richText).toContainText("Approved")
    await page.waitForTimeout(4_500)
    expect(await readBody()).toBe(editedBody)
    expect(saveRequests).toBe(1)

    await page.locator(".ql-fullscreen").click()
    const fullscreen = page.getByRole("dialog")
    await expect(fullscreen.locator(".ql-editor")).toContainText("Approved")
    await page.keyboard.press("Escape")
    await expect(fullscreen).toBeHidden()
    await expect(richText).toContainText("Approved")
    await page.waitForTimeout(4_500)
    expect(await readBody()).toBe(editedBody)
    expect(saveRequests).toBe(1)

    await richText.fill("")
    await expect.poll(readBody, { timeout: 15_000 }).toBeNull()
    await page.waitForTimeout(4_500)
    expect(await readBody()).toBeNull()
    expect(saveRequests).toBe(2)
  })

  test("opening an empty rich-text block preserves its stored value without autosaving", async ({ page, request }) => {
    const form = await apiCreateForm(request, [richTextBlock("blank_body", "Blank body", "<p><br /></p>")])
    const readBody = () => readRichTextBody(request, form, "blank_body")
    const initialBody = await readBody()
    let saveRequests = 0
    page.on("request", request => {
      if (request.method() === "PUT" && new URL(request.url()).pathname === `/open/forms/${form.id}`) {
        saveRequests++
      }
    })
    await loginUi(page)
    await openEditor(page, form.slug)
    await openFieldSettings(page, "Blank body", page.locator("#content .ql-editor"))
    await expect(page.locator("#content .ql-editor")).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(6_500)
    expect(await readBody()).toBe(initialBody)
    expect(saveRequests).toBe(0)
  })
})

test("admin preview follows field visibility without enabling form editing", async ({ page, request }) => {
  const hiddenHeading = "<h1>Hidden legacy heading</h1>"
  const form = await apiCreateForm(request, [
    { ...richTextBlock("hidden_heading", "Hidden heading", hiddenHeading), hidden: true },
    richTextBlock("visible_body", "Visible body", "<h2>Visible quote</h2><p>Scope details</p>"),
    {
      id: "contact_name",
      name: TEXT_FIELD_NAME,
      type: "text",
      hidden: false,
      required: false,
      prefill: "Read-only value",
    },
  ])
  const writes: string[] = []
  page.on("request", request => {
    const url = new URL(request.url())
    if (url.origin === new URL(API_BASE_URL).origin && url.pathname.includes("/forms/")
      && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) {
      writes.push(`${request.method()} ${url.pathname}`)
    }
  })
  await loginUi(page)
  await page.goto(`/admin/forms/${form.slug}`)
  const adminPreview = page.locator(".open-complete-form")
  await expect(adminPreview).toBeVisible({ timeout: 30_000 })
  await expect(adminPreview.getByText("Hidden legacy heading", { exact: true })).toBeHidden()
  await expect(adminPreview.getByText("Visible quote", { exact: true })).toBeVisible()
  await expect(adminPreview.locator('input[type="text"]')).toBeDisabled()
  await expect(adminPreview.locator('input[type="text"]')).toHaveValue("Read-only value")
  const typography = (element: Element) => {
    const style = getComputedStyle(element)
    return { fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight }
  }
  const adminTypography = await adminPreview.getByText("Visible quote", { exact: true }).evaluate(typography)
  await page.waitForTimeout(4_500)
  expect(writes).toEqual([])
  expect(await readRichTextBody(request, form, "hidden_heading")).toBe(hiddenHeading)
  await test.info().attach("admin-read-only-preview", {
    body: await adminPreview.screenshot(),
    contentType: "image/png",
  })

  await openEditor(page, form.slug)
  const editorPreview = previewText(page)
  await expect(editorPreview.getByText("Hidden legacy heading", { exact: true })).toBeHidden()
  await expect(editorPreview.getByText("Visible quote", { exact: true })).toBeVisible()
  expect(await editorPreview.getByText("Visible quote", { exact: true }).evaluate(typography)).toEqual(adminTypography)
})
