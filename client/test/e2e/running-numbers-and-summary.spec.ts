import AxeBuilder from "@axe-core/playwright"
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { join } from "node:path"

/**
 * Running numbers and Summary totals, end to end on a real stack:
 * the numbering panel previews, refuses a number a response already holds,
 * offers the next free one and applies a new next number; the summary then
 * adds the amounts up and splits them by payment kind. Respondents submit the
 * public form itself on a phone and on a desktop, numbered and plain.
 *
 * Run against a worktree stack:
 *   PLAYWRIGHT_NO_WEB_SERVER=1 PLAYWRIGHT_DEV_SERVER=1 PLAYWRIGHT_BASE_URL=<UI> \
 *   PLAYWRIGHT_API_BASE_URL=<API> npx playwright test test/e2e/running-numbers-and-summary.spec.ts
 * Set QA_SCREENSHOT_DIR to keep desktop and phone captures for review.
 */

test.setTimeout(240_000)

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089"
const SCREENSHOT_DIR = process.env.QA_SCREENSHOT_DIR || ""
const seededUser = { email: "e2e@example.test", password: "Abcd@1234" }

type ReceiptForm = { id: number, slug: string, revision: number, token: string }

const formSettings = {
  theme: "default", presentation_style: "classic", width: "centered", size: "md", border_radius: "small",
  dark_mode: "auto", color: "#2563eb", uppercase_labels: false, no_branding: false, transparent_background: false,
  language: "he", visibility: "public",
}

async function apiToken(request: APIRequestContext) {
  const response = await request.post(`${API_BASE_URL}/login`, { data: seededUser, headers: { Accept: "application/json" } })
  expect(response.ok()).toBe(true)
  return (await response.json()).token as string
}

async function createReceiptForm(request: APIRequestContext, { numbered = true, plainReceipt = false } = {}): Promise<ReceiptForm> {
  const token = await apiToken(request)
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` }
  const workspaces = await (await request.get(`${API_BASE_URL}/open/workspaces`, { headers })).json()
  const receipt = {
    id: "receipt", type: "text", name: "מספר קבלה", hidden: true, generates_auto_increment_id: true,
    auto_increment_prefix: "2027-", auto_increment_min_digits: 4,
  }
  const response = await request.post(`${API_BASE_URL}/open/forms`, {
    headers,
    data: {
      ...formSettings,
      title: `${numbered ? "Receipts" : "Payments"} ${Date.now()}`,
      workspace_id: workspaces[0].id,
      submit_button_text: "שליחה",
      submitted_text: "<p>התשלום נרשם.</p>",
      ...(numbered ? { auto_increment_next: 41 } : {}),
      properties: [
        ...(numbered ? [receipt] : plainReceipt ? [{ id: "receipt", type: "text", name: "מספר קבלה" }] : []),
        { id: "apartment", type: "text", name: "מספר דירה" },
        {
          id: "kind", type: "select", name: "סוג תשלום",
          select: { options: [{ id: "dues", name: "דמי ועד" }, { id: "lift", name: "תיקון מעלית" }] },
        },
        { id: "amount", type: "number", name: "סכום" },
      ],
    },
  })
  expect(response.ok(), await response.text()).toBe(true)
  const form = (await response.json()).form
  return { id: form.id, slug: form.slug, revision: form.definition_revision, token }
}

async function answer(request: APIRequestContext, form: ReceiptForm, data: Record<string, unknown>) {
  // The editor may have saved the form since it was created.
  const current = await (await request.get(`${API_BASE_URL}/forms/${form.slug}`, { headers: { Accept: "application/json" } })).json()
  const response = await request.post(`${API_BASE_URL}/forms/${form.slug}/answer`, {
    headers: { Accept: "application/json" },
    data: { ...data, expected_form_revision: current.definition_revision },
  })
  expect(response.ok(), await response.text()).toBe(true)
}

async function loginUi(page: Page) {
  await page.goto("/login")
  await expect(page.locator('input[name="email"]')).toBeEnabled({ timeout: 60_000 })
  await page.waitForLoadState("networkidle").catch(() => {})
  await expect(async () => {
    if (/\/home$/.test(new URL(page.url()).pathname)) return
    const acceptAll = page.getByRole("button", { name: /אישור הכול|accept all/i }).first()
    if (await acceptAll.isVisible().catch(() => false)) await acceptAll.click()
    await page.locator('input[name="email"]').fill(seededUser.email)
    await page.locator('input[name="password"]').fill(seededUser.password)
    await page.locator('form button[type="submit"]').first().click()
    await expect(page).toHaveURL(/\/home$/, { timeout: 10_000 })
  }).toPass({ timeout: 90_000 })
  const skip = page.locator(".formy-tour-skip").first()
  if (await skip.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) await skip.click()
}

// WCAG 2.1 A/AA within one region; the rest of the page has its own audits.
async function expectNoAxeViolations(page: Page, selector: string) {
  const result = await new AxeBuilder({ page }).include(selector)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
  expect(result.violations.map(({ id, impact, nodes }) => ({ id, impact, targets: nodes.map(node => node.target) }))).toEqual([])
}

async function capture(page: Page, name: string, target = page.locator("body")) {
  if (!SCREENSHOT_DIR) return
  mkdirSync(SCREENSHOT_DIR, { recursive: true })
  await target.screenshot({ path: join(SCREENSHOT_DIR, `${name}.png`) })
}

async function openNumbering(page: Page, form: ReceiptForm) {
  await page.goto(`/forms/${form.slug}/edit`)
  await expect(page.locator("#form-editor")).toBeVisible({ timeout: 30_000 })
  const skip = page.locator(".formy-tour-skip").first()
  if (await skip.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) await skip.click()
  const row = page.locator('[role="listitem"]').filter({ hasText: "מספר קבלה" }).first()
  // The group's name carries its badge count ("מתקדם 1").
  const advanced = page.getByRole("button", { name: /^מתקדם/ })
  await expect(async () => {
    await row.locator(".field-settings-button").click()
    await expect(advanced).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  if (await advanced.getAttribute("aria-expanded") !== "true") await advanced.click()
  const panel = page.getByTestId("auto-number-options")
  await expect(panel).toBeVisible()
  return panel
}

test("running numbers continue a receipt book and never repeat", async ({ page, request }) => {
  const form = await createReceiptForm(request)
  await answer(request, form, { apartment: "12", kind: "דמי ועד", amount: 350 })
  await answer(request, form, { apartment: "7", kind: "תיקון מעלית", amount: 1200.5 })
  await answer(request, form, { apartment: "12", kind: "דמי ועד", amount: 350 })

  await loginUi(page)
  const panel = await openNumbering(page, form)
  await expect(panel.getByTestId("auto-number-preview-value")).toHaveText("2027-0044")
  await capture(page, "numbering-resting-desktop", panel)

  const next = panel.locator('input[name="next"]')
  await next.fill("42")
  // The taken value is the next number's error, and the outcome line marks it as taken.
  await expect(next).toHaveAttribute("aria-invalid", "true")
  await expect(panel.locator('[id$="-next-error"]')).toContainText("2027-0042")
  await expect(panel.getByTestId("auto-number-preview-value")).toHaveText("2027-0042")
  await expect(panel.getByTestId("auto-number-use-next-free")).toContainText("2027-0044")
  await expect(panel.getByTestId("auto-number-save")).toBeDisabled()
  await expectNoAxeViolations(page, '[data-testid="auto-number-options"]')
  await capture(page, "numbering-conflict-desktop", panel)

  await panel.getByTestId("auto-number-use-next-free").click()
  await expect(next).toHaveValue("44")
  await expect(next).toBeFocused()
  await expect(panel.getByTestId("auto-number-conflict")).toHaveCount(0)

  await next.fill("1000")
  await expect(panel.getByTestId("auto-number-preview-value")).toHaveText("2027-1000")
  await panel.getByTestId("auto-number-save").click()
  await expect(panel.getByTestId("auto-number-saved")).toContainText("2027-1000")
  await capture(page, "numbering-saved-desktop", panel)

  await answer(request, form, { apartment: "3", kind: "דמי ועד", amount: 350 })
  const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
  const state = await (await request.get(`${API_BASE_URL}/open/forms/${form.id}/auto-number`, { headers })).json()
  expect(state.next).toBe(1001)
  // Moving the counter is not a definition change.
  const definition = await (await request.get(`${API_BASE_URL}/forms/${form.slug}`, { headers: { Accept: "application/json" } })).json()
  expect(state.definition_revision).toBe(definition.definition_revision)

  await page.setViewportSize({ width: 390, height: 844 })
  await capture(page, "numbering-saved-phone", page.getByTestId("auto-number-options"))
})

test("switching numbering on in a saved form opens its settings once the autosave lands", async ({ page, request }) => {
  // A saved form whose "מספר קבלה" is still a plain text field.
  const plain = await createReceiptForm(request, { numbered: false, plainReceipt: true })

  await loginUi(page)
  await page.goto(`/forms/${plain.slug}/edit`)
  await expect(page.locator("#form-editor")).toBeVisible({ timeout: 30_000 })
  const skip = page.locator(".formy-tour-skip").first()
  if (await skip.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) await skip.click()
  const row = page.locator('[role="listitem"]').filter({ hasText: "מספר קבלה" }).first()
  const advanced = page.getByRole("button", { name: /^מתקדם/ })
  await expect(async () => {
    await row.locator(".field-settings-button").click()
    await expect(advanced).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  if (await advanced.getAttribute("aria-expanded") !== "true") await advanced.click()

  await page.getByRole("switch", { name: "מספר רץ אוטומטי" }).click()
  const panel = page.getByTestId("auto-number-options")
  const next = panel.locator('input[name="next"]')
  // Until the autosave reaches the server the panel says numbering starts on save...
  await expect(panel).toBeVisible()
  // ...and once it lands the inputs open by themselves: no reload, no re-opening.
  await expect(next).toBeEnabled({ timeout: 20_000 })
  await expect(panel.getByTestId("auto-number-awaiting-save")).toHaveCount(0)
  await expect(next).toHaveValue("1")
  await expect(panel.getByTestId("auto-number-preview-value")).toHaveText("1")
  await next.fill("1044")
  await expect(panel.getByTestId("auto-number-preview-value")).toHaveText("1044")
  await expect(panel.getByTestId("auto-number-save")).toBeEnabled({ timeout: 10_000 })
})

test("the summary adds the amounts up and splits them by payment kind", async ({ page, request }) => {
  const form = await createReceiptForm(request)
  await answer(request, form, { apartment: "12", kind: "דמי ועד", amount: 350 })
  await answer(request, form, { apartment: "7", kind: "תיקון מעלית", amount: 1200.5 })
  await answer(request, form, { apartment: "12", kind: "דמי ועד", amount: 350 })

  await loginUi(page)
  await page.goto(`/forms/${form.slug}/show/summary`)
  const card = page.getByTestId("numeric-readout").first()
  await expect(card).toBeVisible({ timeout: 30_000 })
  // The total keeps the answers' own decimals: 350, 1200.5 and 350.
  await expect(page.getByTestId("numeric-lead-value").first()).toHaveText("1,900.5")

  await page.getByTestId("numeric-breakdown-select").first().click()
  await page.getByRole("option", { name: "סוג תשלום" }).click()
  const table = page.getByTestId("numeric-breakdown-table").first()
  await expect(table).toBeVisible()
  await expect(table.locator("tbody tr").first()).toContainText("תיקון מעלית")
  await expect(table.locator("tbody tr").nth(1)).toContainText("דמי ועד")
  await expect(table.locator("tfoot")).toContainText("1,900.5")
  await expectNoAxeViolations(page, '[data-testid="numeric-readout"]')
  await expectNoAxeViolations(page, '[data-testid="numeric-breakdown"]')
  await capture(page, "summary-breakdown-desktop", page.locator("[data-testid=numeric-readout]").first().locator("xpath=../.."))

  await page.setViewportSize({ width: 390, height: 844 })
  await capture(page, "summary-breakdown-phone", page.locator("[data-testid=numeric-readout]").first().locator("xpath=../.."))
})

test("the breakdown keeps every group's label readable on a phone, a tablet and a desktop", async ({ browser, baseURL, request }) => {
  const form = await createReceiptForm(request)
  const longName = "משפחת בן־שושן כהן־לוי, דירה 12 בקומה השלישית"
  await answer(request, form, { apartment: longName, kind: "דמי ועד", amount: 350 })
  await answer(request, form, { apartment: "7", kind: "תיקון מעלית", amount: 1200.5 })

  // 736px is where a summary card is about a third of the screen: viewport
  // breakpoints there once left the label column 0px wide.
  for (const { width, height, touch } of [
    { width: 390, height: 844, touch: true },
    { width: 736, height: 900, touch: false },
    { width: 1440, height: 900, touch: false },
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, baseURL })
    const page = await context.newPage()
    await loginUi(page)
    await page.goto(`/forms/${form.slug}/show/summary`)
    const breakdown = page.getByTestId("numeric-breakdown").first()
    await expect(breakdown).toBeVisible({ timeout: 30_000 })
    const select = breakdown.getByTestId("numeric-breakdown-select")
    const option = page.getByRole("option", { name: "מספר דירה" })
    // A real tap on a phone, a pointer click elsewhere.
    if (touch) {
      await select.tap()
      await option.tap()
    } else {
      await select.click()
      await option.click()
    }
    const labels = breakdown.getByTestId("numeric-breakdown-label")
    await expect(labels).toHaveCount(2)
    for (const label of await labels.all()) {
      await expect(label).toBeVisible()
      expect((await label.boundingBox())!.width, `label width at ${width}px`).toBeGreaterThan(60)
    }
    await expect(labels.filter({ hasText: longName })).toHaveCount(1)
    await expect(breakdown.getByTestId("numeric-breakdown-table").locator("tfoot")).toContainText("1,550.5")
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await capture(page, `summary-breakdown-labels-${width}`, breakdown)
    await context.close()
  }
})

async function storedAnswers(request: APIRequestContext, form: ReceiptForm) {
  const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
  const response = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers })
  expect(response.ok(), await response.text()).toBe(true)
  return ((await response.json()).data as Array<{ data: Record<string, unknown> }>).map(row => row.data)
}

// A respondent on the public page, in a fresh browser, as the release smoke test does.
async function submitPublicForm(browser: Browser, baseURL: string, form: ReceiptForm, viewport: { width: number, height: number }, answers: { apartment: string, amount: string }) {
  const context = await browser.newContext({ viewport, baseURL })
  const respondent = await context.newPage()
  await respondent.goto(`/forms/${form.slug}`, { waitUntil: "domcontentloaded" })
  await expect.poll(() => respondent.locator("#__nuxt").evaluate(root =>
    Reflect.get(root, "__vue_app__")?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 30_000 }).toBe(false)
  const essentialOnly = respondent.getByRole("button", { name: "הכרחיות בלבד", exact: true })
  if (await essentialOnly.isVisible().catch(() => false)) await essentialOnly.click()
  // The running number is the form's own: the respondent never sees the field.
  await expect(respondent.locator('input[name="receipt"]')).toHaveCount(0)
  await respondent.locator('input[name="apartment"]').fill(answers.apartment)
  await respondent.locator('input[name="amount"]').fill(answers.amount)
  expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === "POST")
  await respondent.getByRole("button", { name: "שליחה", exact: true }).click()
  expect((await submitted).ok()).toBe(true)
  await expect(respondent.locator(".open-complete-form")).toContainText("התשלום נרשם.")
  await context.close()
}

test("respondents submit the public form on a phone and a desktop, numbered and plain", async ({ browser, baseURL, request }) => {
  const numbered = await createReceiptForm(request)
  await submitPublicForm(browser, baseURL!, numbered, { width: 390, height: 844 }, { apartment: "12", amount: "350" })
  await submitPublicForm(browser, baseURL!, numbered, { width: 1280, height: 900 }, { apartment: "7", amount: "1200.5" })
  const receipts = (await storedAnswers(request, numbered)).map(answers => answers.receipt).sort()
  expect(receipts).toEqual(["2027-0041", "2027-0042"])

  const plain = await createReceiptForm(request, { numbered: false })
  await submitPublicForm(browser, baseURL!, plain, { width: 1280, height: 900 }, { apartment: "3", amount: "350" })
  const [answers] = await storedAnswers(request, plain)
  expect(answers.apartment).toBe("3")
  expect(Number(answers.amount)).toBe(350)
  expect(answers).not.toHaveProperty("receipt")
})
