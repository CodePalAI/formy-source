import { errors, expect, test, type APIRequestContext, type Page } from "@playwright/test"
import he from "../../i18n/lang/he.json" with { type: "json" }

test.setTimeout(120_000)
test.use({ actionTimeout: 15_000 })

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089"
const seededUser = { email: "e2e@example.test", password: "Abcd@1234" }
const supportDialog = (page: Page) => page.getByRole("dialog", { name: he.support.title, exact: true })

test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL!).hostname)
  expect(["127.0.0.1", "localhost"]).toContain(new URL(API_BASE_URL).hostname)
})

async function dismissTour(page: Page) {
  await page.waitForLoadState("networkidle")
  const skip = page.locator(".formy-tour-skip").first()
  const appeared = await skip.waitFor({ state: "visible", timeout: 10_000 }).then(
    () => true,
    error => {
      if (error instanceof errors.TimeoutError) return false
      throw error
    },
  )
  if (appeared) {
    await skip.click()
    await expect(page.locator(".driver-overlay")).toBeHidden()
  }
}

async function login(page: Page) {
  await page.goto("/login")
  await expect(page.locator("#support-launcher")).toBeVisible({ timeout: 60_000 })
  await page.locator('input[name="email"]').fill(seededUser.email)
  await page.locator('input[name="password"]').fill(seededUser.password)
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 })
  await dismissTour(page)
}

async function publicFormSlug(request: APIRequestContext) {
  const loginResponse = await request.post(`${API_BASE_URL}/login`, {
    data: { ...seededUser, remember: false },
    headers: { Accept: "application/json" },
  })
  expect(loginResponse.ok()).toBe(true)
  const { token } = await loginResponse.json()
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` }
  const workspaceResponse = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(workspaceResponse.ok()).toBe(true)
  const workspace = (await workspaceResponse.json())[0]
  const formsResponse = await request.get(`${API_BASE_URL}/open/workspaces/${workspace.id}/forms`, { headers })
  expect(formsResponse.ok()).toBe(true)
  const { data } = await formsResponse.json()
  const form = data.find((candidate: { visibility: string }) => candidate.visibility === "public")
  expect(form?.slug).toBeTruthy()
  return form.slug as string
}

test("a mobile guest can retry and send without accepting cookies or losing a draft on navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/login")
  const launcher = page.locator("#support-launcher")
  const banner = page.locator('[aria-labelledby="cookie-consent-title"]')
  await expect(launcher).toBeVisible({ timeout: 60_000 })
  await expect(banner).toBeVisible()
  const launcherBox = await launcher.boundingBox()
  const bannerBox = await banner.boundingBox()
  expect(launcherBox!.y + launcherBox!.height).toBeLessThan(bannerBox!.y)
  await launcher.focus()
  await launcher.press("Enter")
  const dialog = supportDialog(page)
  await expect(dialog.locator("#support-email")).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await dialog.locator("#support-email").fill("support-e2e@example.test")
  await dialog.locator("#support-topic").click()
  await page.getByRole("option", { name: he.support.topics.feedback, exact: true }).click()
  await expect(page.locator('[role="listbox"]')).toHaveCount(0)
  const message = "E2E support check. Please ignore this local test message."
  await dialog.locator("#support-message").fill(message)

  const attempts: Record<string, unknown>[] = []
  await page.route("**/support/contact", async route => {
    attempts.push(route.request().postDataJSON())
    if (attempts.length === 1) await route.abort("failed")
    else await route.continue()
  })
  await dialog.getByRole("button", { name: he.support.send, exact: true }).click()
  await expect(dialog.getByRole("alert")).toHaveText(he.support.uncertain)
  expect(attempts).toHaveLength(1)
  await expect(dialog.locator("#support-message")).toHaveValue(message)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(launcher).toBeFocused()
  await page.locator('a[href="/register"]').first().click()
  await expect(page).toHaveURL(/\/register$/)
  await launcher.click()
  await expect(dialog.locator("#support-message")).toHaveValue(message)
  await expect(dialog.locator("#support-email")).toHaveValue("support-e2e@example.test")

  const responsePromise = page.waitForResponse(response =>
    response.url().endsWith("/support/contact") && response.request().method() === "POST",
  )
  await dialog.getByRole("button", { name: he.support.retry, exact: true }).click()
  const response = await responsePromise
  expect(response.status()).toBe(202)
  const { reference } = await response.json()
  await expect(dialog.getByTestId("support-success")).toContainText(reference)
  await expect(dialog.getByTestId("support-success")).toBeFocused()
  expect(attempts).toHaveLength(2)
  expect(attempts[1]).toEqual(attempts[0])
  expect(attempts[1].topic).toBe("feedback")
  await expect(banner).toBeVisible()
})

test("signed-in owners can reach support from editor menus and above settings without leaving their work", async ({ page, request }) => {
  const slug = await publicFormSlug(request)
  await login(page)
  await page.locator("#support-launcher").click()
  const dialog = supportDialog(page)
  await expect(dialog.locator("#support-email")).toHaveValue(seededUser.email)
  await expect(dialog.locator("#support-message")).toBeFocused()
  await dialog.locator("#support-email").fill("alternate-reply@example.test")
  await dialog.getByRole("button", { name: he.support.close, exact: true }).click()
  await page.locator("#support-launcher").click()
  await expect(dialog.locator("#support-email")).toHaveValue("alternate-reply@example.test")
  await page.keyboard.press("Escape")

  await page.goto(`/forms/${slug}/edit`)
  await expect(page.locator("#form-editor")).toBeVisible({ timeout: 60_000 })
  await dismissTour(page)
  await page.getByRole("button", { name: he.editor.help_button, exact: true }).click()
  await page.getByRole("menuitem", { name: he.support.launcher, exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(page.locator('[role="menu"]')).toHaveCount(0)
  await expect(dialog.locator("#support-message")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()

  await page.getByRole("button", { name: he.editor.settings_button, exact: true }).click()
  const settings = page.locator('[role="dialog"]').filter({ has: page.getByTestId("settings-support") })
  await expect(settings).toBeVisible()
  const settingsTitle = await settings.locator("header h2").innerText()
  await settings.getByTestId("settings-support").click()
  await expect(dialog).toBeVisible()
  await dialog.locator("#support-message").fill("Please help without closing my form settings.")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(settings).toBeVisible()
  await expect(settings.locator("header h2")).toHaveText(settingsTitle)
  await expect(settings.getByTestId("settings-support")).toBeFocused()
  await expect(page).toHaveURL(new RegExp(`/forms/${slug}/edit$`))
  await settings.getByRole("button", { name: he.common.close, exact: true }).click()
  await expect(settings).toBeHidden()

  const preview = page.locator(".form-editor-preview")
  await preview.getByRole("button", { name: he.editor.preview.expand, exact: true }).click()
  await expect(preview).toHaveAttribute("role", "dialog")
  await expect(preview).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(preview).not.toHaveAttribute("role", "dialog")

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole("button", { name: he.editor.more_actions, exact: true }).click()
  await page.getByRole("menuitem", { name: he.support.launcher, exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.locator("#support-message")).toHaveValue("Please help without closing my form settings.")
})

test("marketing, recovery, registration, and error screens all retain guest support access", async ({ page }) => {
  for (const path of ["/", "/password/email", "/register", "/support-access-missing-page"]) {
    await page.goto(path)
    const launcher = page.locator("#support-launcher")
    await expect(launcher).toBeVisible({ timeout: 60_000 })
    await launcher.click()
    await expect(supportDialog(page)).toBeVisible()
    await expect(supportDialog(page).locator("#support-email")).toBeEditable()
    await page.keyboard.press("Escape")
    await expect(supportDialog(page)).toBeHidden()
  }
})

test("public forms, signing links, and embedded pages do not display the support interface", async ({ page, request }) => {
  const slug = await publicFormSlug(request)
  for (const path of [`/forms/${slug}`, "/signing/support-access-invalid-token"]) {
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.locator("body")).toContainText(/.+/)
    await expect(page.getByTestId("support-widget")).toHaveCount(0)
    await expect(page.getByTestId("support-form")).toHaveCount(0)
  }

  await page.goto("/login")
  await expect(page.locator("#support-launcher")).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => {
    const frame = document.createElement("iframe")
    frame.id = "support-embed-check"
    frame.src = "/login"
    document.body.appendChild(frame)
  })
  const frame = page.frameLocator("#support-embed-check")
  await expect(frame.locator('input[name="email"]')).toBeVisible({ timeout: 60_000 })
  const embeddedPage = page.frames().find(candidate => candidate.parentFrame() === page.mainFrame())
  expect(embeddedPage).toBeTruthy()
  await embeddedPage!.waitForLoadState("networkidle")
  await expect(frame.getByTestId("support-widget")).toHaveCount(0)
  await expect(frame.getByTestId("support-form")).toHaveCount(0)
})
