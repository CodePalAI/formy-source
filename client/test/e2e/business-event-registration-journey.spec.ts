import { readFileSync } from "node:fs"
import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

/**
 * Formy: the business event registration template, end to end.
 *
 * The template is Formy-original (client/data/templates/content/<slug>.json), and its page makes
 * promises this journey checks on the real renderer:
 * - the page states the limits plainly: no tickets, no reminders, no payment or seating;
 * - "use this template" gives the organiser the template's own fields, with auto-save off;
 * - the response limit, set where the page says ("אבטחה וגישה", "מגבלת מספר תגובות"), closes
 *   registration at capacity and shows the capacity message;
 * - the diet question shows its six options at once, as a radio group that takes one tap or one key;
 * - attendees register on a desktop with the mouse and on a phone with the keyboard alone, a
 *   colleague registers at the same desk with the re-fill button, and an unsent form is gone after a reload;
 * - the organiser sees every registrant in one table and exports them, diet and car plate included.
 */

test.setTimeout(300_000)

const SLUG = "business-event-registration-form-template"
const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089"
const seededUser = { email: "e2e@example.test", password: "Abcd@1234" }

const content = JSON.parse(readFileSync(new URL(`../../data/templates/content/${SLUG}.json`, import.meta.url), "utf8"))
const structure = content.template.structure
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
// Strings the attendee sees, taken from the template so copy edits don't break the journey.
const SUBMIT: string = structure.submit_button_text
const REFILL: string = structure.re_fill_button_text
const THANKS: string = structure.submitted_text.match(/<strong>([^<]+)<\/strong>/)[1]
const REACHED: string = plain(structure.max_submissions_reached_text).split(",")[0]
// The form title is a screen-reader-only h1 on the public page; the name the attendee sees is this heading.
const HEADING: string = structure.properties.find((block: { id: string }) => block.id === "ber-event-details").content.match(/<h2>([^<]+)<\/h2>/)[1]
const DIETS: string[] = structure.properties.find((block: { id: string }) => block.id === "ber-dietary").select.options.map((option: { name: string }) => option.name)
const CAPACITY = 3

type OwnedForm = { id: number, slug: string, token: string }
type Attendee = { name: string, email: string, diet: string, plate?: string }
const ownedForms = new Map<string, OwnedForm[]>()

test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL!).hostname)
  expect(["127.0.0.1", "localhost"]).toContain(new URL(API_BASE_URL).hostname)
})

test.afterEach(async ({ request }, testInfo) => {
  for (const form of ownedForms.get(testInfo.testId) || []) {
    const headers = { Accept: "application/json", Authorization: `Bearer ${form.token}` }
    await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, { headers })
    await request.delete(`${API_BASE_URL}/open/forms/${form.slug}/force`, { headers })
  }
  ownedForms.delete(testInfo.testId)
})

async function apiLogin(request: APIRequestContext) {
  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { email: seededUser.email, password: seededUser.password, remember: false },
    headers: { Accept: "application/json" },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()).token as string
}

async function uiLogin(page: Page) {
  // The worktree auto-login plugin bails under automation, so sign in for real.
  await page.goto("/login")
  await page.locator('input[type="email"]').first().fill(seededUser.email)
  await page.locator('input[type="password"]').first().fill(seededUser.password)
  await page.locator('button[type="submit"]').first().click()
  await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 60_000 })
}

const field = (page: Page, id: string) =>
  page.locator(`#${id}:is(input, textarea), #${id} :is(input, textarea):not([type=hidden]), :is(input, textarea)[name="${id}"]`).first()

/**
 * The public form is server-rendered. Keys pressed before Vue hydrates it land in HTML that has no
 * handlers yet, and hydration then resets every input from the still-empty answers, so an attendee's
 * steps wait for Nuxt to finish hydrating the page.
 */
async function untilHydrated(page: Page) {
  await page.waitForFunction(() => {
    type NuxtRoot = Element & { __vue_app__?: { $nuxt?: { isHydrating?: boolean } } }
    return (document.querySelector("#__nuxt") as NuxtRoot | null)?.__vue_app__?.$nuxt?.isHydrating === false
  }, undefined, { timeout: 60_000 })
}

/**
 * One registration, by field id: the template's car-plate logic keys on these ids, so the journey
 * fails loudly if a copy of the template loses them.
 */
async function register(page: Page, attendee: Attendee, keyboardOnly = false) {
  await untilHydrated(page)
  const type = async (id: string, value: string) => {
    const input = field(page, id)
    await expect(input, `${id} is missing from the published form`).toBeVisible()
    await input.scrollIntoViewIfNeeded()
    if (keyboardOnly) {
      await input.focus()
      await expect(input).toBeFocused()
      await page.keyboard.type(value)
    } else {
      await input.fill(value)
    }
    await expect(input).toHaveValue(value)
  }

  await type("ber-full-name", attendee.name)
  await type("ber-email", attendee.email)

  // Every diet option is on screen at once: a radio group, not a dropdown to open first.
  const diet = page.locator("#ber-dietary")
  await expect(diet).toHaveAttribute("role", "radiogroup")
  await expect(diet.getByRole("radio")).toHaveCount(DIETS.length)
  const choice = diet.getByRole("radio", { name: attendee.diet, exact: true })
  if (keyboardOnly) {
    // With nothing chosen, the first option holds the group's tab stop, and Space picks it.
    expect(attendee.diet).toBe(DIETS[0])
    const tabStop = diet.locator('[role="radio"][tabindex="0"]')
    await tabStop.focus()
    await expect(tabStop).toBeFocused()
    await page.keyboard.press("Space")
  } else {
    await choice.click()
  }
  await expect(choice).toHaveAttribute("aria-checked", "true")

  // The plate is asked only of attendees who come by car, and is then required.
  await expect(page.locator("#ber-car-plate")).toBeHidden()
  if (attendee.plate) {
    await page.locator('label[for="ber-parking"]').first().click()
    await type("ber-car-plate", attendee.plate)
  }

  const submit = page.getByRole("button", { name: SUBMIT })
  if (keyboardOnly) {
    await submit.focus()
    await expect(submit).toBeFocused()
    await page.keyboard.press("Enter")
  } else {
    await submit.click()
  }
  await expect(page.getByText(THANKS)).toBeVisible({ timeout: 60_000 })
}

test.describe("business event registration template", () => {
  test("the page says what the template does and what Formy does not", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const response = await page.goto(`/templates/${SLUG}`)
    expect(response?.status()).toBe(200)

    await expect(page.locator("h1").first()).toHaveText(content.template.h1)
    // The description and FAQ render through v-html, so a heading in the copy could add a second h1.
    await expect(page.locator("h1")).toHaveCount(1)
    expect(await page.locator("html").getAttribute("lang")).toMatch(/^he\b/)
    await expect(page.locator('[dir="rtl"]').first()).toBeVisible()

    const body = (await page.locator("body").innerText()).replace(/\s+/g, " ")
    for (const statement of [
      "כל משתתף נרשם בנפרד ומקבל שורה משלו",
      "Formy לא מנפיקה לנרשמים כרטיס או קוד QR",
      "אין תזכורת אוטומטית לפני המועד",
      "בתבנית אין שדה תשלום, מפת מושבים או רשימת המתנה",
    ]) {
      expect(body, `the page must say "${statement}"`).toContain(statement)
    }
    // Promises an earlier version of this page made, which the product never kept.
    // The last one said an abandoned form leaves nothing for the next person; the open tab still shows it until a reload.
    for (const removedClaim of ["לנהל תפוסה", "מיילי אישור ותזכורת אוטומטיים", "נשלח אליכם אימייל אישור", "לא משאיר את הפרטים שלו למי שבא אחריו"]) {
      expect(body, `the page must not promise "${removedClaim}"`).not.toContain(removedClaim)
    }

    await page.screenshot({ path: "test-results/ber-template-page-desktop.png", fullPage: false })
  })

  test("an organiser caps the event, attendees fill it on desktop and phone, and one table holds them all", async ({ page, request, browser }) => {
    const token = await apiLogin(request)
    const headers = { Accept: "application/json", Authorization: `Bearer ${token}` }

    // 1. The organiser starts from the template page, signed in.
    await uiLogin(page)
    await page.goto(`/templates/${SLUG}`)
    // The CTA renders before the client knows who is signed in; wait for the authenticated target.
    const cta = page.locator('a[href*="/forms/create"]').filter({ visible: true }).first()
    await expect(cta).toHaveAttribute("href", new RegExp(`template=${SLUG}`), { timeout: 60_000 })
    await cta.scrollIntoViewIfNeeded()
    await cta.click()
    await page.waitForURL(/\/forms\/create/, { timeout: 60_000 })
    // `?template=` opens the method screen with this template on the predefined row; the organiser picks it.
    await page.getByTestId("create-method-predefined").click({ timeout: 120_000 })

    const saveButton = page.getByTestId("save-form-button")
    await expect(saveButton).toBeVisible({ timeout: 180_000 })
    // The first visit to the builder opens the guided tour; dismiss it like a real user.
    const tourOverlay = page.locator(".driver-overlay")
    if (await tourOverlay.count()) {
      await page.keyboard.press("Escape")
      await expect(tourOverlay.first()).toBeHidden({ timeout: 30_000 })
    }

    // 2. The seat limit, exactly where the page tells organisers to set it.
    await page.getByRole("button", { name: "הגדרות", exact: true }).first().click()
    // The cookie banner is a role="dialog" too and stays up for a new visitor, so pick the settings dialog by its section.
    const settings = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "אבטחה וגישה" }) })
    await settings.getByRole("button", { name: "אבטחה וגישה" }).first().click()
    await settings.locator('input[name="max_submissions_count"]').fill(String(CAPACITY))
    await settings.getByRole("button", { name: "סגירה", exact: true }).click()
    await expect(settings).toBeHidden({ timeout: 30_000 })

    await saveButton.click()
    await page.waitForURL(/\/forms\/[^/]+\/(show|share)/, { timeout: 120_000 })
    const createdSlug = page.url().match(/\/forms\/([^/]+)\/(?:show|share)/)![1]
    const created = await (await request.get(`${API_BASE_URL}/open/forms/${createdSlug}`, { headers })).json()
    expect(created.slug).toBe(createdSlug)
    ownedForms.set(test.info().testId, [{ id: created.id, slug: created.slug, token }])

    // The organiser got the template's own fields and settings, not the generic defaults.
    const templateIds = structure.properties.map((property: { id: string }) => property.id)
    expect(created.properties.map((property: { id: string }) => property.id)).toEqual(templateIds)
    expect(created.properties.filter((property: { required?: boolean }) => property.required).map((property: { id: string }) => property.id))
      .toEqual(["ber-full-name", "ber-email", "ber-dietary"])
    expect(created.auto_save).toBe(false)
    expect(created.properties.find((property: { id: string }) => property.id === "ber-dietary").without_dropdown).toBe(true)
    expect(created.re_fillable).toBe(true)
    expect(Number(created.max_submissions_count)).toBe(CAPACITY)

    const formUrl = `${new URL(page.url()).origin}/forms/${created.slug}`

    // 3. A registration desk on a laptop: one attendee comes by car, then a colleague uses the re-fill button.
    const desk = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await desk.goto(formUrl)
    await expect(desk.getByRole("heading", { level: 2, name: HEADING })).toBeVisible()
    // Before hydration the browser's own required check would answer this click; the test is of Formy's.
    await untilHydrated(desk)
    // An empty submit sends nothing, flags exactly the three required questions, the diet group included,
    // and takes the attendee to the first of them.
    await desk.getByRole("button", { name: SUBMIT }).click()
    await expect(field(desk, "ber-full-name")).toHaveAttribute("aria-invalid", "true", { timeout: 30_000 })
    await expect(field(desk, "ber-email")).toHaveAttribute("aria-invalid", "true")
    await expect(desk.locator("#ber-dietary")).toHaveAttribute("aria-invalid", "true")
    for (const id of ["ber-organization", "ber-job-title"]) {
      await expect(field(desk, id), `${id} is optional`).not.toHaveAttribute("aria-invalid", "true")
    }
    await expect(field(desk, "ber-full-name")).toBeFocused()
    await expect(desk.getByText(THANKS)).toHaveCount(0)
    await register(desk, { name: "עדי כהן", email: "adi.cohen@example.test", diet: "צמחוני", plate: "12-345-67" })
    await desk.getByRole("button", { name: REFILL }).click()
    await expect(field(desk, "ber-full-name")).toHaveValue("")
    await register(desk, { name: "נועם לוי", email: "noam.levi@example.test", diet: "ללא העדפה מיוחדת" })
    await desk.screenshot({ path: "test-results/ber-desk-thanks.png", fullPage: false })
    await desk.close()

    // 4. A phone, keyboard only. An unsent form is gone after a reload: auto-save and partial submissions
    //    are off, so the browser stores nothing for the next person at a shared device.
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await phone.goto(formUrl)
    await untilHydrated(phone)
    await field(phone, "ber-full-name").fill("טיוטה שלא נשלחה")
    await phone.waitForTimeout(3_000)
    // Still there before the reload, so the empty field after it is the product's doing, not hydration's.
    await expect(field(phone, "ber-full-name")).toHaveValue("טיוטה שלא נשלחה")
    await phone.reload()
    await untilHydrated(phone)
    await expect(field(phone, "ber-full-name")).toHaveValue("")
    await register(phone, { name: "מאיה אברהם", email: "maya.avraham@example.test", diet: "ללא העדפה מיוחדת" }, true)
    await phone.screenshot({ path: "test-results/ber-phone-thanks.png", fullPage: true })
    await phone.close()

    // 5. The fourth visitor finds the event full, with no way to submit.
    const late = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await late.goto(formUrl)
    await expect(late.getByText(REACHED)).toBeVisible({ timeout: 60_000 })
    await expect(late.getByRole("button", { name: SUBMIT })).toHaveCount(0)
    await late.screenshot({ path: "test-results/ber-capacity-reached.png", fullPage: false })
    await late.close()

    // 6. Every registrant in one table, one row each.
    const names = ["עדי כהן", "נועם לוי", "מאיה אברהם"]
    // The first visit to the responses page opens its own short tour over the view toggle; skip it like a real user.
    await page.addLocatorHandler(page.locator(".formy-tour-skip").first(), skip => skip.click())
    await page.goto(`/forms/${created.slug}/show/submissions`)
    // The responses page opens in card view; the page promises a table.
    await page.getByTestId("submissions-view-table").click({ timeout: 60_000 })
    const table = page.getByTestId("submissions-table")
    await expect(table).toBeVisible({ timeout: 60_000 })
    for (const name of names) await expect(table).toContainText(name)
    await page.screenshot({ path: "test-results/ber-organiser-table.png", fullPage: false })

    const submissions = await (await request.get(`${API_BASE_URL}/open/forms/${created.id}/submissions`, { headers })).json()
    expect(submissions.meta.total).toBe(CAPACITY)
    const byName = Object.fromEntries(
      submissions.data.map((row: { data: Record<string, unknown> }) => [row.data["ber-full-name"], row.data]),
    )
    expect(Object.keys(byName).sort()).toEqual([...names].sort())
    expect(byName["עדי כהן"]["ber-dietary"]).toBe("צמחוני")
    expect(byName["עדי כהן"]["ber-car-plate"]).toBe("12-345-67")
    expect(byName["נועם לוי"]["ber-car-plate"] || null).toBeNull()

    // 7. The export the page promises: CSV and Excel, with diet and plate for the caterer and the gate.
    const columns = Object.fromEntries(
      created.properties
        .filter((property: { type: string }) => !property.type.startsWith("nf-"))
        .map((property: { id: string }) => [property.id, true]),
    )
    const csv = await request.post(`${API_BASE_URL}/open/forms/${created.id}/submissions/export`, {
      headers, data: { columns, format: "csv" },
    })
    expect(csv.ok(), await csv.text()).toBe(true)
    const csvBody = await csv.text()
    for (const value of [...names, "צמחוני", "12-345-67"]) expect(csvBody).toContain(value)

    const xlsx = await request.post(`${API_BASE_URL}/open/forms/${created.id}/submissions/export`, {
      headers, data: { columns, format: "xlsx" },
    })
    expect(xlsx.ok()).toBe(true)
    expect((await xlsx.body()).subarray(0, 2).toString("latin1")).toBe("PK")
  })
})
