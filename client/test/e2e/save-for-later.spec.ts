import { expect, test, type APIRequestContext, type Page } from "@playwright/test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

/**
 * "שמירה והמשך אחר כך" end to end: a respondent saves a multi-step form on one
 * browser profile, and the emailed link opens it on another, with the answers
 * and the step, ready to send from there.
 *
 * Local only (nothing under test/e2e runs in CI): the worktree stack writes
 * mail to the API log (MAIL_MAILER=log, QUEUE_CONNECTION=sync), and the link is
 * read from there, as a respondent would read it from their inbox.
 */

test.setTimeout(240_000)

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089"
const API_LOG_DIR = process.env.PLAYWRIGHT_API_LOG_DIR || resolve(process.cwd(), "../api/storage/logs")
const SHOTS = process.env.SAVE_FOR_LATER_SHOTS_DIR
const seededUser = { email: "e2e@example.test", password: "Abcd@1234" }

type OwnedForm = { id: number, slug: string, token: string }
const owned: OwnedForm[] = []

test.beforeEach(({ baseURL }) => {
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL!).hostname)
  expect(["127.0.0.1", "localhost"]).toContain(new URL(API_BASE_URL).hostname)
})

test.afterEach(async ({ request }) => {
  for (const form of owned.splice(0)) {
    const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
    const current = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers })
    if (!current.ok()) continue
    const { definition_revision: revision } = await current.json()
    await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, { headers, data: { expected_revision: revision } })
    const trashed = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers })
    const latest = trashed.ok() ? (await trashed.json()).definition_revision : revision
    await request.delete(`${API_BASE_URL}/open/forms/${form.slug}/force`, { headers, data: { expected_revision: latest } })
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

async function apiCreateStepForm(request: APIRequestContext) {
  const token = await apiLogin(request)
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` }
  const workspaces = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(workspaces.ok()).toBeTruthy()
  const workspaceId = (await workspaces.json())[0].id as number
  const title = `Continue later ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`
  const response = await request.post(`${API_BASE_URL}/open/forms`, {
    headers,
    data: {
      title, visibility: "public", workspace_id: workspaceId, language: "he", theme: "default",
      presentation_style: "classic", width: "centered", size: "md", layout_rtl: true, border_radius: "small",
      dark_mode: "light", color: "#3B82F6", transparent_background: false, uppercase_labels: false,
      no_branding: false, re_fillable: false, re_fill_button_text: "Fill Again", submitted_text: "תודה!",
      submit_button_text: "Send it",
      max_submissions_reached_text: "The form is full.", editable_submissions_button_text: "Edit submission",
      auto_save: true, save_for_later: true, can_be_indexed: false, use_captcha: false, captcha_provider: "recaptcha",
      seo_meta: {}, settings: {}, analytics: [], tags: [],
      properties: [
        { id: "full_name", name: "שם מלא", type: "text", hidden: false, required: true },
        { id: "email", name: "אימייל", type: "email", hidden: false, required: true },
        { id: "break_one", name: "Page Break", type: "nf-page-break", next_btn_text: "Next", previous_btn_text: "Previous" },
        { id: "company", name: "שם החברה", type: "text", hidden: false, required: false },
        { id: "break_two", name: "Page Break", type: "nf-page-break", next_btn_text: "Next", previous_btn_text: "Previous" },
        { id: "notes", name: "הערות", type: "text", hidden: false, required: false },
        { id: "signature", name: "חתימה", type: "signature", hidden: false, required: false },
      ],
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  const { form } = await response.json()
  owned.push({ id: form.id, slug: form.slug, token })
  return { id: form.id as number, slug: form.slug as string, headers }
}

/** The newest resume link mailed to this address for this form. */
function mailedResumeLink(slug: string, email: string): string | null {
  const logs = readdirSync(API_LOG_DIR)
    .filter(name => name.endsWith(".log"))
    .map(name => join(API_LOG_DIR, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  for (const file of logs) {
    // Undo quoted-printable: soft line breaks, then escaped "=".
    const text = readFileSync(file, "utf8").replace(/=\r?\n/g, "").replace(/=3D/gi, "=")
    const entries = text.split(/\n(?=\[\d{4}-\d{2}-\d{2})/).filter(entry => entry.includes(email))
    for (const entry of entries.reverse()) {
      const match = [...entry.matchAll(new RegExp(`/forms/${slug}#resume=([A-Za-z0-9]{40})`, "g"))].pop()
      if (match) return match[0].slice(match[0].indexOf("/forms/"))
    }
  }
  return null
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/**
 * The public form is server-rendered: keys pressed before Vue hydrates it land
 * in markup without handlers, and hydration then resets the inputs.
 */
async function untilHydrated(page: Page) {
  await page.waitForFunction(() => {
    type NuxtRoot = Element & { __vue_app__?: { $nuxt?: { isHydrating?: boolean } } }
    return (document.querySelector("#__nuxt") as NuxtRoot | null)?.__vue_app__?.$nuxt?.isHydrating === false
  }, undefined, { timeout: 60_000 })
}

test("saves on one device and continues on another, at the same step", async ({ browser, request }) => {
  const form = await apiCreateStepForm(request)
  const email = `resume-${Date.now()}@example.test`

  // A phone: fill the first step, move on, answer part of the second, save.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: "he-IL" })
  const page = await phone.newPage()
  await page.goto(`/forms/${form.slug}`)
  await expect(page.locator("#public-form")).toBeVisible()
  await untilHydrated(page)
  await page.locator("#block-full_name input").fill("נועה לוי")
  await page.locator("#block-email input").fill(email)
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page.locator("#block-company input")).toBeVisible()
  await page.locator("#block-company input").fill("Acme Ltd")

  const trigger = page.getByTestId("save-for-later-trigger")
  await expect(trigger).toBeVisible()
  await trigger.click()
  const panel = page.getByTestId("save-for-later-panel")
  await expect(panel).toHaveAttribute("data-phase", "compose")
  await expect(panel.locator('input[name="save_for_later_email"]')).toHaveValue(email)
  await expect(panel.getByTestId("save-for-later-note-signature")).toBeVisible()
  await shot(page, "phone-compose")
  await panel.getByTestId("save-for-later-send").click()
  await expect(panel).toHaveAttribute("data-phase", "sent")
  await expect(panel.getByTestId("save-for-later-sent-email")).toHaveText(email)
  await shot(page, "phone-sent")

  // The owner sees the draft as an in-progress response.
  const listed = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers: form.headers })
  expect(listed.ok()).toBeTruthy()
  const drafts = (await listed.json()).data
  expect(drafts).toHaveLength(1)
  expect(drafts[0].data.status).toBe("partial")

  const link = mailedResumeLink(form.slug, email)
  expect(link, "the resume email should be in the API log").toBeTruthy()

  // Another browser profile: nothing local, everything from the link.
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "he-IL" })
  const other = await desktop.newPage()
  await other.goto(link!)
  await untilHydrated(other)
  const notice = other.getByTestId("resume-link-notice")
  await expect(notice).toHaveAttribute("data-status", "open")
  await expect(other).not.toHaveURL(/#resume=/)
  await expect(other.locator("#block-company input")).toHaveValue("Acme Ltd")
  await shot(other, "desktop-resumed")

  await other.getByRole("button", { name: "Previous", exact: true }).click()
  await expect(other.locator("#block-full_name input")).toHaveValue("נועה לוי")
  await expect(other.locator("#block-email input")).toHaveValue(email)
  await other.getByRole("button", { name: "Next", exact: true }).click()
  await other.getByRole("button", { name: "Next", exact: true }).click()
  await other.locator("#block-notes input").fill("Sent from the desktop")
  await other.getByRole("button", { name: "Send it", exact: true }).click()
  await expect(other.getByText("תודה!")).toBeVisible({ timeout: 30_000 })

  const after = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers: form.headers })
  const responses = (await after.json()).data
  expect(responses).toHaveLength(1)
  expect(responses[0].data.status).toBe("completed")
  expect(responses[0].data).toMatchObject({ full_name: "נועה לוי", email, company: "Acme Ltd", notes: "Sent from the desktop" })

  // The link has done its job, and says so kindly on any device.
  const again = await desktop.newPage()
  await again.goto(link!)
  await untilHydrated(again)
  await expect(again.getByTestId("resume-link-notice")).toHaveAttribute("data-status", "completed")
  await shot(again, "desktop-completed")

  await phone.close()
  await desktop.close()
})
