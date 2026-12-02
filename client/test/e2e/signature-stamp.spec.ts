import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test"

/**
 * "חתימה וחותמת": a signer adds a company stamp in a signature field, places it
 * and signs over it. The spec runs the public form against a worktree stack
 * (pricing off, so the seeded owner has every plan feature):
 *
 *   - a required stamp blocks the submission at the field, in Hebrew;
 *   - a stamp made in the form, moved with the keyboard and signed over,
 *     submits, and the response records where the stamp came from;
 *   - on a phone the field opens a full-screen dialog, and "סיום" returns
 *     focus to the field.
 *
 * Fixtures are created and deleted through the API; nothing is left behind.
 */

test.setTimeout(240_000)

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089"
const seededUser = { email: "e2e@example.test", password: "Abcd@1234" }
const FIELD_ID = "stamp_sig"
const owned = new Map<string, Array<{ id: number, slug: string, token: string }>>()

test.beforeEach(({ baseURL }) => {
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL!).hostname)
  expect(["127.0.0.1", "localhost"]).toContain(new URL(API_BASE_URL).hostname)
})

test.afterEach(async ({ page, request }, testInfo) => {
  const forms = owned.get(testInfo.testId) ?? []
  owned.delete(testInfo.testId)
  if (!forms.length) return
  if (!page.isClosed()) await page.close()
  for (const form of forms) {
    const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
    const current = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers })
    expect(current.ok()).toBe(true)
    const observed = await current.json()
    expect((await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, {
      headers, data: { expected_revision: observed.definition_revision },
    })).ok()).toBe(true)
    const trashed = await request.get(`${API_BASE_URL}/open/workspaces/${observed.workspace_id}/forms/trashed`, {
      headers, params: { search: observed.title },
    })
    expect(trashed.ok()).toBe(true)
    const match = (await trashed.json()).data.find((candidate: { id: number }) => candidate.id === form.id)
    expect(match).toBeTruthy()
    expect((await request.delete(`${API_BASE_URL}/open/forms/${form.slug}/force`, {
      headers, data: { expected_revision: match.definition_revision },
    })).ok()).toBe(true)
  }
})

async function apiToken(request: APIRequestContext) {
  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { ...seededUser, remember: false },
    headers: { Accept: "application/json" },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()).token as string
}

async function createStampForm(request: APIRequestContext, testId: string, mode: "required" | "optional") {
  const token = await apiToken(request)
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` }
  const workspaces = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(workspaces.ok()).toBe(true)
  const workspaceId = (await workspaces.json())[0].id as number
  const response = await request.post(`${API_BASE_URL}/open/forms`, {
    headers,
    data: {
      title: `Signature stamp ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`,
      visibility: "public",
      workspace_id: workspaceId,
      language: "he",
      layout_rtl: true,
      properties: [
        { id: "company", name: "שם החברה", type: "text", required: true },
        {
          id: FIELD_ID,
          name: "חתימה וחותמת",
          type: "signature",
          required: true,
          signature_stamp: mode,
        },
      ],
      theme: "default",
      presentation_style: "classic",
      width: "centered",
      size: "md",
      border_radius: "small",
      dark_mode: "light",
      color: "#3B82F6",
      transparent_background: false,
      uppercase_labels: false,
      no_branding: false,
      submitted_text: "<p>תודה!</p>",
      seo_meta: {},
      settings: {},
      analytics: [],
      tags: [],
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  const body = await response.json()
  const form = body.form ?? body.data ?? body
  expect(form.properties.find((field: { id: string }) => field.id === FIELD_ID)?.signature_stamp).toBe(mode)
  owned.set(testId, [...(owned.get(testId) ?? []), { id: form.id, slug: form.slug, token }])
  return { id: form.id as number, slug: form.slug as string, token }
}

async function openForm(page: Page, slug: string) {
  await page.goto(`/forms/${slug}`)
  // The form is server-rendered: a box ticked before Vue hydrates it is
  // ticked in the HTML only, and the signing consent never hears of it.
  await page.waitForFunction(() => {
    const root = document.getElementById("__nuxt")
    return root && Reflect.get(root, "__vue_app__")?.$nuxt?.isHydrating === false
  }, undefined, { timeout: 60_000 })
  const acceptAll = page.getByRole("button", { name: /אישור הכול|accept all/i }).first()
  if (await acceptAll.isVisible().catch(() => false)) await acceptAll.click()
  await page.getByLabel("שם החברה").fill("חברת הדוגמה בע\"מ")
  const field = page.locator(`[data-field-id="${FIELD_ID}"]`).first()
  await field.scrollIntoViewIfNeeded()
  // A new form keeps the signature consent on: the composer opens once it is
  // ticked. The field itself loads lazily, so wait for whichever comes first.
  // The box goes away as soon as the consent is recorded, so it is clicked:
  // `check()` would keep looking for a box that is no longer there.
  const consent = field.getByRole("checkbox").first()
  const composer = field.locator(".stamp-composer").first()
  await expect(consent.or(composer).first()).toBeVisible({ timeout: 30_000 })
  if (await consent.isVisible()) await consent.click()
  await expect(composer).toBeVisible()
  return field
}

async function drawOn(page: Page, target: Locator) {
  const box = (await target.boundingBox())!
  const y = box.y + box.height * 0.55
  await page.mouse.move(box.x + box.width * 0.25, y)
  await page.mouse.down()
  for (let step = 1; step <= 24; step++) {
    await page.mouse.move(box.x + box.width * (0.25 + step * 0.02), y + Math.sin(step / 2) * box.height * 0.12)
  }
  await page.mouse.up()
}

async function submit(page: Page) {
  await page.getByRole("button", { name: /שליחה|שלח/ }).last().click()
}

test("a required stamp blocks the submission until the signer adds one and signs over it", async ({ page, request }, testInfo) => {
  const form = await createStampForm(request, testInfo.testId, "required")
  const field = await openForm(page, form.slug)
  const composer = field.locator(".stamp-composer").first()
  await expect(composer).toBeVisible()

  await composer.getByRole("radio", { name: /^חתימה/ }).click()
  await drawOn(page, composer.locator(".stamp-sheet").first())
  await submit(page)
  await expect(field.getByText("בשדה הזה צריך גם חותמת. הוסיפו חותמת, והחתימה שלכם תישאר מעליה.").first()).toBeVisible()

  await composer.getByRole("radio", { name: /^חותמת/ }).click()
  await composer.getByRole("button", { name: /הוספת חותמת/ }).first().click()
  await composer.getByRole("button", { name: /יצירת חותמת/ }).click()
  await composer.getByLabel("שם החברה או העסק").fill("חברת הדוגמה בע\"מ")
  await composer.getByLabel("מספר", { exact: true }).fill("51-000000-0")
  await composer.getByRole("button", { name: "שימוש בחותמת" }).click()

  const stamp = composer.locator(".stamp-sheet__item--stamp").first()
  await expect(stamp).toBeVisible()
  const before = await stamp.getAttribute("aria-label")
  await stamp.focus()
  await page.keyboard.press("Equal")
  await page.keyboard.press("BracketRight")
  await expect(stamp).not.toHaveAttribute("aria-label", before!)

  await composer.getByRole("button", { name: "לחתימה מעל החותמת" }).click()
  await drawOn(page, composer.locator(".stamp-sheet").first())
  await expect(composer.getByRole("radio", { name: /יש חותמת/ })).toBeVisible()
  await expect(composer.getByRole("radio", { name: /יש חתימה/ })).toBeVisible()

  const answer = page.waitForResponse(response => response.url().includes("/answer") && response.request().method() === "POST")
  await submit(page)
  expect((await answer).ok()).toBe(true)

  const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
  await expect(async () => {
    const list = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers })
    expect(list.ok()).toBe(true)
    const [row] = (await list.json()).data
    expect(row?.meta?.signature_stamps?.[FIELD_ID]?.source).toBe("maker")
    expect(String(row?.data?.[FIELD_ID] ?? "")).not.toBe("")
  }).toPass({ timeout: 60_000 })
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test("the field opens a full-screen dialog and \"סיום\" returns to the field", async ({ page, request }, testInfo) => {
    const form = await createStampForm(request, testInfo.testId, "optional")
    const field = await openForm(page, form.slug)
    const card = field.locator(".stamp-composer__card").first()
    await expect(card).toContainText("כאן חותמים. אפשר להוסיף גם חותמת.")
    await card.click()

    const dialog = page.getByRole("dialog", { name: "חתימה וחותמת" })
    await expect(dialog).toBeVisible()
    const box = (await dialog.boundingBox())!
    expect(Math.round(box.width)).toBe(390)
    await expect(dialog.getByRole("button", { name: /הוספת חותמת/ }).first()).toBeVisible()

    await dialog.getByRole("button", { name: "סיום" }).click()
    await expect(dialog).toBeHidden()
    await expect(card).toBeFocused()
  })

  test("closing the sheet while making a stamp keeps what was typed", async ({ page, request }, testInfo) => {
    const form = await createStampForm(request, testInfo.testId, "required")
    const field = await openForm(page, form.slug)
    const card = field.locator(".stamp-composer__card").first()
    await card.click()

    const dialog = page.getByRole("dialog", { name: "חתימה וחותמת" })
    await dialog.getByRole("button", { name: "הוספת חותמת" }).click()
    await dialog.getByRole("button", { name: /יצירת חותמת/ }).click()
    await dialog.getByLabel("שם החברה או העסק").fill("חברת הדוגמה בע\"מ")
    await dialog.getByRole("button", { name: "סגירה" }).click()
    await expect(dialog).toBeHidden()

    await card.click()
    await expect(dialog.getByLabel("שם החברה או העסק")).toHaveValue("חברת הדוגמה בע\"מ")
  })
})
