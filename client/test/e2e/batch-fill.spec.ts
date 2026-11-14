import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

/**
 * Batch fill (מילוי מרוכז): the monthly flow a house committee runs, end to end
 * on the worktree stack. Build the list by paste, tick the apartments that
 * paid, preview, check, confirm, watch the rows get their numbers, download the
 * ZIP, then come back "next month" and find who has not had a receipt.
 *
 * Runs against the worktree stack only (`./scripts/codex-worktree-test-e2e.sh`
 * or PLAYWRIGHT_NO_WEB_SERVER=1 with PLAYWRIGHT_BASE_URL/PLAYWRIGHT_API_BASE_URL),
 * where the seeded account is on a plan with batch fill and the queue is
 * synchronous. Every form it creates is deleted afterwards, responses included.
 */

test.setTimeout(300_000)

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089"
const seededUser = { email: "e2e@example.test", password: "Abcd@1234" }

const ROSTER = [
  "התקבל מאת\tמספר דירה\tסכום\tאימייל",
  "משה כהן\t1\t350\tmoshe@example.test",
  "רינה לוי\t2\t1,450\trina@example.test",
  "דוד ישראלי\t3\t₪350\t",
].join("\n")

type OwnedForm = { id: number, slug: string, title: string, workspaceId: number, token: string }
const owned: OwnedForm[] = []

test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL!).hostname)
  expect(["127.0.0.1", "localhost"]).toContain(new URL(API_BASE_URL).hostname)
})

test.afterAll(async ({ request }) => {
  for (const form of owned.splice(0)) {
    const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
    const current = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers })
    if (!current.ok()) continue
    const { definition_revision: revision } = await current.json()
    expect((await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, { headers, data: { expected_revision: revision } })).ok()).toBe(true)
    const trashed = await request.get(`${API_BASE_URL}/open/workspaces/${form.workspaceId}/forms/trashed`, {
      headers, params: { search: form.title },
    })
    const match = (await trashed.json()).data.find((candidate: { id: number }) => candidate.id === form.id)
    expect(match).toBeTruthy()
    expect((await request.delete(`${API_BASE_URL}/open/forms/${form.slug}/force`, {
      headers, data: { expected_revision: match.definition_revision },
    })).ok()).toBe(true)
  }
})

async function apiLogin(request: APIRequestContext) {
  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { ...seededUser, remember: false },
    headers: { Accept: "application/json" },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()).token as string
}

async function createReceiptForm(request: APIRequestContext) {
  const token = await apiLogin(request)
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` }
  const workspaces = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  const workspaceId = (await workspaces.json())[0].id as number
  const title = `קבלות ועד ${Date.now()}`

  const response = await request.post(`${API_BASE_URL}/open/forms`, {
    headers,
    data: {
      title,
      visibility: "public",
      workspace_id: workspaceId,
      language: "he",
      layout_rtl: true,
      properties: [
        { id: "receipt_no", name: "מספר קבלה", type: "text", hidden: true, generates_auto_increment_id: true },
        { id: "payer", name: "התקבל מאת", type: "text", required: true },
        { id: "apartment", name: "מספר דירה", type: "text", required: true },
        { id: "amount", name: "סכום", type: "number", required: true },
        { id: "payer_email", name: "אימייל", type: "email", required: false },
        { id: "paid_on", name: "תאריך התשלום", type: "date", required: true },
        { id: "covers", name: "עבור", type: "text", required: true },
      ],
      theme: "default",
      presentation_style: "classic",
      width: "centered",
      size: "md",
      border_radius: "small",
      dark_mode: "light",
      color: "#3B82F6",
      submitted_text: "תודה",
      seo_meta: {},
      settings: {},
      analytics: [],
      tags: [],
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  const { form } = await response.json()
  owned.push({ id: form.id, slug: form.slug, title, workspaceId, token })
  return { id: form.id as number, slug: form.slug as string, token, title }
}

async function dismissCookieBanner(page: Page) {
  const acceptAll = page.getByRole("button", { name: /אישור הכול|accept all/i }).first()
  if (await acceptAll.isVisible().catch(() => false)) await acceptAll.click()
}

async function loginUi(page: Page) {
  await page.goto("/login")
  await expect(page.locator('input[name="email"]')).toBeEnabled({ timeout: 60_000 })
  await dismissCookieBanner(page)
  await expect(async () => {
    if (/\/home$/.test(new URL(page.url()).pathname)) return
    await page.locator('input[name="email"]').fill(seededUser.email)
    await page.locator('input[name="password"]').fill(seededUser.password)
    await page.locator('form button[type="submit"]').first().click()
    await expect(page).toHaveURL(/\/home$/, { timeout: 10_000 })
  }).toPass({ timeout: 90_000 })
  const skip = page.locator(".formy-tour-skip").first()
  if (await skip.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) await skip.click()
}

async function runMonthlyFlow(page: Page, request: APIRequestContext, { mobile }: { mobile: boolean }) {
  const form = await createReceiptForm(request)
  await loginUi(page)
  await page.goto(`/forms/${form.slug}/show/batch-fill`)

  // First run: the intro teaches, and the paste box takes the roster.
  await expect(page.getByTestId("batch-fill-intro")).toBeVisible({ timeout: 60_000 })
  await page.getByTestId("batch-fill-intro-paste").fill(ROSTER)
  await page.getByTestId("batch-fill-intro-continue").click()

  // The preview maps the header by field name and shows three rows.
  const importSheet = page.getByTestId("batch-fill-import")
  await expect(importSheet).toBeVisible()
  await importSheet.getByTestId("batch-fill-import-next").click().catch(() => {})
  await importSheet.getByTestId("batch-fill-import-add").click()
  await expect(importSheet).toBeHidden({ timeout: 30_000 })

  const rows = mobile ? page.getByTestId("batch-fill-cards") : page.getByTestId("batch-fill-grid")
  await expect(rows).toContainText("רינה לוי")
  await expect(rows).toContainText("1,450")

  // Shared values: the date starts today; "עבור" is never carried over.
  const shared = page.getByTestId("batch-fill-shared")
  await expect(shared).toBeVisible()
  await shared.getByRole("textbox", { name: /עבור/ }).fill("אוקטובר 2026")

  // Tick two apartments; the bar counts them and sums the amounts.
  await rows.getByRole("checkbox", { name: /משה כהן/ }).check()
  await rows.getByRole("checkbox", { name: /רינה לוי/ }).check()
  const bar = page.getByTestId("batch-fill-bar")
  await expect(bar).toContainText("2")
  await expect(bar).toContainText("1,800")

  // Preview the exact receipt for a row.
  await bar.getByTestId("batch-fill-preview").click()
  const preview = page.getByTestId("batch-fill-preview-panel")
  await expect(preview).toContainText("משה כהן")
  await page.keyboard.press("Escape")
  await expect(preview).toBeHidden()

  // Check, confirm, create.
  await bar.getByTestId("batch-fill-check").click()
  const confirm = page.getByTestId("batch-fill-confirm")
  await expect(confirm).toBeVisible({ timeout: 60_000 })
  await expect(confirm).toContainText("2")
  await confirm.getByTestId("batch-fill-create").click()

  const strip = page.getByTestId("batch-fill-run-strip")
  await expect(strip).toBeVisible({ timeout: 120_000 })
  await expect(strip).toContainText(/נוצרו 2/, { timeout: 120_000 })

  // The ZIP of both receipts downloads.
  const download = page.waitForEvent("download", { timeout: 120_000 })
  await strip.getByTestId("batch-fill-zip").click()
  expect((await download).suggestedFilename()).toMatch(/\.zip$/)

  // The responses exist, with their provenance, and survive a reload.
  const submissions = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${form.token}` },
  })
  const listed = (await submissions.json()).data
  expect(listed).toHaveLength(2)
  expect(listed.every((row: any) => row.meta?.batch_fill?.created_by?.id)).toBe(true)

  // After a reload the tab opens on the monthly question: "no response since
  // the 1st" is on, so only the apartment without a receipt is left.
  await page.reload()
  await expect(rows).toContainText("דוד ישראלי", { timeout: 60_000 })
  await expect(rows).not.toContainText("משה כהן")
  await expect(rows).not.toContainText("רינה לוי")

  // Switching the filter off shows everyone, with each row's last receipt.
  await page.getByTestId("batch-fill-filter").click()
  await expect(rows).toContainText("משה כהן")
  await expect(rows).toContainText("רינה לוי")
}

test.describe("batch fill, desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test("builds the list by paste and creates numbered receipts for the ticked rows", async ({ page, request }) => {
    await runMonthlyFlow(page, request, { mobile: false })
  })
})

test.describe("batch fill, phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("runs the same month on a phone, with cards and the sticky bar", async ({ page, request }) => {
    await runMonthlyFlow(page, request, { mobile: true })
  })
})
