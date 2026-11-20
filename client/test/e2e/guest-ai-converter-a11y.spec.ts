import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page, type Route } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { WCAG_TAGS } from "../../scripts/a11y/browser-audit.mjs"

/**
 * Accessibility audit of the no-signup converter on
 * /features/paper-form-to-digital, one state at a time: axe (WCAG 2.0 and
 * 2.1, A and AA - the tags `npm run a11y:check` uses) on the converter's
 * section, plus what axe cannot see: where focus lands after each
 * transition, which live region carries the news, the keyboard order, RTL
 * reading order, reflow, text spacing and reduced motion.
 *
 * The page decides on the server whether to render the converter, so the
 * stack's API must have it open: the go-live code with
 * FORMY_GUEST_AI_ENABLED=true, any OpenAI key, and reCAPTCHA keys - Google's
 * public test keys will do. Everything the widget asks the API after its
 * status check is answered here, so no provider is called and no production
 * key is needed.
 *
 * Off unless FORMY_GUEST_AI_A11Y=1: until the go-live, no stack has the
 * converter open, and every test here would fail on a page without it.
 *
 *   FORMY_GUEST_AI_A11Y=1 PLAYWRIGHT_NO_WEB_SERVER=1 \
 *     PLAYWRIGHT_BASE_URL=<web> PLAYWRIGHT_API_BASE_URL=<api> \
 *     A11Y_LOGIN_EMAIL=<seeded account> A11Y_LOGIN_PASSWORD=<its password> \
 *     npx playwright test test/e2e/guest-ai-converter-a11y.spec.ts --workers=1
 *
 * Each state writes its evidence (JSON, and a screenshot) to
 * .playwright/a11y/guest-ai-converter/, which git ignores. Passing is not a
 * screen-reader test or a conformance claim.
 */

test.skip(process.env.FORMY_GUEST_AI_A11Y !== "1", "Needs a stack with the no-signup converter open; see the header")
test.setTimeout(150_000)
// The dev server compiles a component the first time it is asked for.
test.use({ navigationTimeout: 120_000, actionTimeout: 30_000 })

const PAGE = "/features/paper-form-to-digital"
const SECTION = '[data-testid="paper-form-guest-converter"]'
const WIDGET = '[data-testid="guest-ai-converter"]'
const PREVIEW = '[data-testid="guest-ai-preview"]'
const RECAPTCHA_ANCHOR = 'iframe[src*="recaptcha/api2/anchor"]'
const OUT = resolve(process.cwd(), "../.playwright/a11y/guest-ai-converter")
const API = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8000"
const STUB_RECAPTCHA = process.env.A11Y_RECAPTCHA_STUB === "1"
const STAND_IN = "[data-a11y-stand-in]"

const OPEN_STATUS = {
  enabled: true,
  reason: null,
  limits: { files: 1, accepted_types: ["application/pdf", "image/jpeg", "image/png"], max_bytes: 5_242_880, max_pages: 3, per_device_daily: 2 },
  preview_minutes: 30,
  claim_minutes: 60,
  consent_version: "2026-10-17",
  captcha: { provider: "recaptcha", site_key: null },
}

const ACCEPTED = () => ({
  message: "ממירים את הטופס.",
  capability: "a11y-capability",
  expires_at: new Date(Date.now() + 1_800_000).toISOString(),
  claimable_until: new Date(Date.now() + 3_600_000).toISOString(),
})

// The result as the generator stores it: FormBlueprintSanitizer gives every
// block an id, and the form keys each answer and ties each label by it. A
// block without one (the first run's fixture) shares one answer with every
// other such block and loses its label: axe then reports `label`, which a
// real result cannot produce.
const READY_RESULT = {
  title: "בקשה לאישור עבודה נוספת",
  properties: [
    { id: "6f0d1c2e-0000-4000-8000-000000000001", name: "שם מלא", type: "text", required: true },
    { id: "6f0d1c2e-0000-4000-8000-000000000002", name: "מספר זהות", type: "text", required: true },
    { id: "6f0d1c2e-0000-4000-8000-000000000003", name: "דואר אלקטרוני", type: "email" },
    { id: "6f0d1c2e-0000-4000-8000-000000000004", name: "תאריך הבקשה", type: "date" },
    { id: "6f0d1c2e-0000-4000-8000-000000000005", name: "מחלקה", type: "select", select: { options: [{ id: "a", name: "כספים" }, { id: "b", name: "משאבי אנוש" }] } },
    { id: "6f0d1c2e-0000-4000-8000-000000000006", name: "אני מצהיר/ה שהפרטים נכונים", type: "checkbox", required: true },
  ],
}

// --- evidence ------------------------------------------------------------------

function record(name: string, data: unknown) {
  mkdirSync(OUT, { recursive: true })
  writeFileSync(resolve(OUT, `${name}.json`), JSON.stringify(data, null, 2))
}

// --- the API, answered here -------------------------------------------------

type Handler = (route: Route) => Promise<void> | void
type GuestRoutes = { status?: Handler; generate?: Handler; completion?: Handler }

function json(route: Route, status: number, body: unknown) {
  const request = route.request()
  const origin = request.headers().origin || new URL(request.frame().url()).origin
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": request.headers()["access-control-request-headers"] || "Content-Type, Accept",
      "Cache-Control": "no-store",
      Vary: "Origin",
    },
    body: status === 204 ? "" : JSON.stringify(body),
  })
}

async function guestApi(page: Page, routes: GuestRoutes) {
  await page.route(/\/forms\/ai-guest\/(status|generate|completion)(\?.*)?$/, (route) => {
    if (route.request().method() === "OPTIONS") return json(route, 204, null)
    const name = new URL(route.request().url()).pathname.split("/").pop() as keyof GuestRoutes
    const handler = routes[name]
    return handler ? handler(route) : route.continue()
  })
}

/** A response held until `release()`, so the state stays on screen to be audited. */
function held() {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolveGate) => { release = resolveGate })
  return { gate, release }
}

/**
 * A stand-in for Google's widget in the flows that submit: solving the real
 * one headless is not deterministic, and what is audited there is the
 * converter's own states. Excluded from axe; the real widget is audited in
 * the idle, keyboard, reflow and missing-CAPTCHA tests.
 */
async function stubRecaptcha(page: Page) {
  await page.route(/\/recaptcha\/api\.js/, route => route.fulfill({
    contentType: "text/javascript",
    body: `window.grecaptcha = { render(el, opts) { const box = document.createElement('button'); box.type = 'button';
      box.setAttribute('data-a11y-stand-in', ''); box.setAttribute('role', 'checkbox'); box.setAttribute('aria-checked', 'false');
      box.textContent = 'reCAPTCHA (stand-in)';
      box.addEventListener('click', () => { box.setAttribute('aria-checked', 'true'); opts.callback('a11y-stub-token') });
      el.appendChild(box); return 1 }, reset() {}, ready(cb) { cb() } };`,
  }))
}

// --- the page ----------------------------------------------------------------

async function open(page: Page, routes: GuestRoutes = {}, waitFor: "form" | "widget" = "form", { standIn = STUB_RECAPTCHA } = {}) {
  if (standIn) await stubRecaptcha(page)
  await guestApi(page, routes)
  await page.goto(PAGE, { waitUntil: "domcontentloaded" })
  await page.waitForFunction(() => {
    const root = document.getElementById("__nuxt") as (HTMLElement & { __vue_app__?: { $nuxt?: { isHydrating?: boolean } } }) | null
    return !root || root.__vue_app__?.$nuxt?.isHydrating === false
  }, null, { timeout: 120_000 })
  await page.locator(WIDGET).waitFor({ state: "visible", timeout: 60_000 })
  if (waitFor === "form") {
    await page.locator(`${WIDGET} form`).waitFor({ state: "visible", timeout: 60_000 })
    await page.locator(standIn ? `${WIDGET} ${STAND_IN}` : `${WIDGET} ${RECAPTCHA_ANCHOR}`).waitFor({ state: "attached", timeout: 60_000 })
  }
}

/** Submitting flows always open with the stand-in, so this never solves Google's widget. */
async function solveCaptcha(page: Page) {
  if (await page.locator(`${WIDGET} ${STAND_IN}`).count()) {
    await page.locator(`${WIDGET} ${STAND_IN}`).click()
    return
  }
  const anchor = page.frameLocator(`${WIDGET} ${RECAPTCHA_ANCHOR}`).locator("#recaptcha-anchor")
  await anchor.click()
  await expect(anchor).toHaveAttribute("aria-checked", "true", { timeout: 20_000 })
}

async function chooseFile(page: Page) {
  await page.locator(`${WIDGET} input[type="file"]`).setInputFiles({
    name: "טופס בקשה.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% accessibility audit\n%%EOF\n"),
  })
}

async function fillValid(page: Page) {
  await chooseFile(page)
  await page.locator(`${WIDGET} input[type="checkbox"]`).check()
  await solveCaptcha(page)
}

async function submit(page: Page) {
  await page.locator(`${WIDGET} button[type="submit"]`).click()
}

async function focused(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null
    if (!element || element === document.body) return { where: "body", name: "", inWidget: false, focusVisible: false }
    const style = getComputedStyle(element)
    const label = element instanceof HTMLInputElement && element.labels?.length ? element.labels[0].textContent : null
    return {
      where: `${element.tagName.toLowerCase()}${element.getAttribute("role") ? `[role=${element.getAttribute("role")}]` : ""}${element.getAttribute("type") ? `[type=${element.getAttribute("type")}]` : ""}`,
      name: (element.getAttribute("aria-label") || label || element.getAttribute("title") || element.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80),
      inWidget: !!element.closest('[data-testid="guest-ai-converter"]'),
      focusVisible: (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none",
    }
  })
}

async function liveRegions(page: Page) {
  return page.locator(`${WIDGET} [role="status"], ${WIDGET} [role="alert"], ${WIDGET} [aria-live]`).evaluateAll(elements => elements.map(element => ({
    role: element.getAttribute("role") || `aria-live=${element.getAttribute("aria-live")}`,
    text: (element.textContent || "").trim().replace(/\s+/g, " ").slice(0, 160),
  })))
}

async function overflow(page: Page) {
  return page.evaluate((widget) => {
    const box = document.querySelector(widget) as HTMLElement
    const viewport = document.documentElement.clientWidth
    const pageOverflows = document.documentElement.scrollWidth > innerWidth + 1
    const outside = (element: Element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && (rect.left < -1 || rect.right > viewport + 1)
    }
    const clipped = (element: Element) => {
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowX !== "visible") return true
      }
      return false
    }
    const describe = (element: Element) => {
      const rect = element.getBoundingClientRect()
      const id = element.id ? `#${element.id}` : ""
      const testId = element.getAttribute("data-testid") ? `[data-testid=${element.getAttribute("data-testid")}]` : ""
      const title = element.getAttribute("title") ? `[title=${element.getAttribute("title")}]` : ""
      return `${element.tagName.toLowerCase()}${id}${testId}${title} ${Math.round(rect.left)}..${Math.round(rect.right)}`
    }
    // The outermost elements past an edge of the viewport that no scroller
    // clips: what makes the page scroll sideways.
    const found: Element[] = []
    if (pageOverflows) {
      for (const element of Array.from(document.body.querySelectorAll("*"))) {
        if (found.some(outer => outer.contains(element)) || !outside(element)) continue
        if (getComputedStyle(element).position === "fixed" || clipped(element)) continue
        found.push(element)
        if (found.length >= 8) break
      }
    }
    return {
      page: pageOverflows,
      widget: box.scrollWidth > box.clientWidth + 1,
      widgetWidth: Math.round(box.getBoundingClientRect().width),
      viewport: innerWidth,
      offenders: found.map(describe),
    }
  }, WIDGET)
}

/**
 * Whether Google's widget drew a CAPTCHA or an error. Its public test key
 * answered «Invalid site key» on 2026-10-24, so where only that key may be
 * used the real widget can be audited from the outside only.
 */
async function recaptchaState(page: Page) {
  const anchor = page.frameLocator(`${WIDGET} ${RECAPTCHA_ANCHOR}`)
  const error = (await anchor.locator(".rc-anchor-error-msg").first().textContent({ timeout: 5_000 }).catch(() => null))?.trim() || null
  const checkbox = await anchor.locator("#recaptcha-anchor").count().catch(() => 0)
  const frame = await page.locator(`${WIDGET} ${RECAPTCHA_ANCHOR}`).first().evaluate(element => ({
    width: Math.round(element.getBoundingClientRect().width),
    height: Math.round(element.getBoundingClientRect().height),
    size: new URL((element as HTMLIFrameElement).src).searchParams.get("size"),
  })).catch(() => null)
  return { drawn: checkbox > 0 && !error, error, frame }
}

/** axe on the converter's section, and what a screen reader would be handed. */
async function audit(page: Page, state: string, extra: Record<string, unknown> = {}) {
  const axe = await new AxeBuilder({ page })
    .include(SECTION)
    // Google's own widget, and the test's stand-in for it: not Formy's markup.
    .exclude(RECAPTCHA_ANCHOR)
    .exclude(STAND_IN)
    .withTags(WCAG_TAGS)
    .analyze()
  mkdirSync(OUT, { recursive: true })
  await page.locator(SECTION).screenshot({ path: resolve(OUT, `${state}.png`) })
  const evidence = {
    state,
    violations: axe.violations.map(violation => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.map(node => node.target.join(" ")),
    })),
    incomplete: axe.incomplete.map(item => ({ id: item.id, nodes: item.nodes.map(node => node.target.join(" ")) })),
    passes: axe.passes.length,
    focus: await focused(page),
    live: await liveRegions(page),
    aria: await page.locator(WIDGET).ariaSnapshot(),
    ...extra,
  }
  record(`state-${state}`, evidence)
  expect.soft(evidence.violations.map(violation => `${violation.id}: ${violation.nodes.join(", ")}`), `${state}: axe`).toEqual([])
  return evidence
}

// --- states --------------------------------------------------------------------

test("checking: the status is being read", async ({ page }) => {
  const status = held()
  await open(page, { status: async (route) => { await status.gate; await route.continue() } }, "widget")
  await expect(page.locator(`${WIDGET} [role="status"]`)).toBeVisible({ timeout: 60_000 })
  await audit(page, "checking")
  status.release()
})

for (const reason of ["disabled", "paused"] as const) {
  test(`${reason === "paused" ? "paused" : "closed"}: no form, a way to an account`, async ({ page }) => {
    await open(page, { status: route => json(route, 200, { ...OPEN_STATUS, enabled: false, reason }) }, "widget")
    await expect(page.locator(`${WIDGET} a`).first()).toBeVisible({ timeout: 60_000 })
    await audit(page, reason === "paused" ? "paused" : "closed")
  })
}

test("idle: the form, its keyboard order, RTL order and focus indicators", async ({ page }) => {
  await open(page)
  await audit(page, "idle")

  await page.locator(`${WIDGET} input[type="file"]`).focus()
  const order = []
  for (let step = 0; step < 10; step++) {
    order.push(await focused(page))
    if ((await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute("type"))) === "submit") break
    await page.keyboard.press("Tab")
  }
  const ownStops = order.filter(stop => stop.inWidget && !stop.where.startsWith("iframe"))
  const recaptcha = await recaptchaState(page)
  // CaptchaInput offers «נסו שוב» only while Google's widget is failing.
  const retry = order.some(stop => stop.where === "button[type=button]" && stop.name === "נסו שוב")
  const rtl = await page.evaluate((widget) => {
    const heading = document.getElementById("paper-try-heading")!
    const box = document.querySelector(widget)!
    const checkbox = box.querySelector('input[type="checkbox"]')!
    const consentLabel = box.querySelector(`label[for="${checkbox.id}"]`)!
    return {
      htmlLang: document.documentElement.lang,
      htmlDir: document.documentElement.dir,
      widgetDirection: getComputedStyle(box).direction,
      copyColumnOnTheRight: heading.getBoundingClientRect().right > box.getBoundingClientRect().right,
      copyBeforeWidgetInDom: !!(heading.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING),
      checkboxRightOfItsLabel: checkbox.getBoundingClientRect().right > consentLabel.getBoundingClientRect().right,
    }
  }, WIDGET)
  record("keyboard-and-rtl", { order, ownStops, rtl, recaptcha, retryOffered: retry })

  expect.soft(ownStops.map(stop => stop.where)).toEqual([
    "input[type=file]", "input[type=checkbox]", "a", ...(retry ? ["button[type=button]"] : []), "a", "button[type=submit]",
  ])
  expect.soft(order.some(stop => stop.where.startsWith("iframe")), "the reCAPTCHA checkbox is in the tab order").toBe(true)
  for (const stop of ownStops) expect.soft(stop.focusVisible, `focus indicator on ${stop.where} "${stop.name}"`).toBe(true)
  expect.soft({ ...rtl, htmlLang: /^he(-|$)/.test(rtl.htmlLang) }).toEqual({ htmlLang: true, htmlDir: "rtl", widgetDirection: "rtl", copyColumnOnTheRight: true, copyBeforeWidgetInDom: true, checkboxRightOfItsLabel: true })
})

test("validation: the first invalid field takes focus and says why", async ({ page }) => {
  await open(page)
  await submit(page)
  const file = page.locator(`${WIDGET} input[type="file"]`)
  await expect(file).toBeFocused({ timeout: 10_000 })
  const describedBy = await file.getAttribute("aria-describedby")
  expect.soft(await file.getAttribute("aria-invalid")).toBe("true")
  expect.soft((describedBy || "").split(" ").some(id => id.endsWith("-error")), "the error is in the file input's description").toBe(true)
  await audit(page, "validation", { describedBy })
})

test("validation: a missing CAPTCHA takes focus to a named region that gives the reason", async ({ page }) => {
  await open(page)
  await chooseFile(page)
  await page.locator(`${WIDGET} input[type="checkbox"]`).check()
  await submit(page)
  await page.waitForTimeout(250)
  const region = await page.evaluate(() => {
    const element = document.activeElement as HTMLElement
    const ids = (attribute: string) => (element.getAttribute(attribute) || "").split(" ").filter(Boolean)
    const text = (list: string[]) => list.map(id => document.getElementById(id)?.textContent?.trim() || "").join(" ").trim()
    return {
      where: element === document.body ? "body" : element.tagName.toLowerCase(),
      role: element.getAttribute("role"),
      name: element.getAttribute("aria-label") || text(ids("aria-labelledby")) || null,
      description: text(ids("aria-describedby")),
    }
  })
  await audit(page, "captcha-missing", { region })
  expect.soft(region.role, "the focused CAPTCHA region has a role").toBe("group")
  expect.soft(region.name, "the focused CAPTCHA region has a name").toBeTruthy()
  expect.soft(region.description, "the focused CAPTCHA region describes the error").toContain("סמנו את תיבת האימות")
})

test("uploading and working: focus stays in the widget and the status is announced", async ({ page }) => {
  const accepted = held()
  await open(page, {
    generate: async (route) => { await accepted.gate; await json(route, 201, ACCEPTED()) },
    completion: route => json(route, 200, { status: "pending", result: null, error_code: null, message: null }),
  }, "form", { standIn: true })
  const before = await liveRegions(page)
  await fillValid(page)
  await submit(page)
  await expect(page.locator(WIDGET)).toContainText("מעלים", { timeout: 30_000 })
  const uploading = await audit(page, "uploading", { liveRegionsBeforeSubmit: before })
  expect.soft(uploading.focus.where, "uploading: focus is not lost to the page when the form gives way").not.toBe("body")

  accepted.release()
  await expect(page.locator(WIDGET)).toContainText("ממירים", { timeout: 30_000 })
  const working = await audit(page, "working")
  expect.soft(working.focus.where, "working: focus is not lost to the page").not.toBe("body")

  await page.emulateMedia({ reducedMotion: "reduce" })
  const spinner = await page.locator(`${WIDGET} svg`).first().evaluate(element => getComputedStyle(element).animationName)
  record("reduced-motion", { spinnerAnimation: spinner })
  expect.soft(spinner, "no spinning under prefers-reduced-motion").toBe("none")
})

test("ready: the read-only preview, focus on its heading, and reflow at 320px", async ({ page }) => {
  // Vite's dev server reloads the page when the preview's components bring
  // dependencies it has not optimized yet: warm it up before auditing.
  let reloads = -1
  page.on("load", () => { reloads++ })
  await open(page, {
    generate: route => json(route, 201, ACCEPTED()),
    completion: route => json(route, 200, { status: "completed", result: READY_RESULT, error_code: null, message: null }),
  }, "form", { standIn: true })
  await fillValid(page)
  await submit(page)
  await expect(page.locator(`${WIDGET} h3`)).toBeFocused({ timeout: 60_000 })
  await expect(page.locator(PREVIEW)).toContainText("שם מלא", { timeout: 90_000 }).catch((error: Error) => {
    throw reloads > 0 ? new Error(`the dev server reloaded the page ${reloads} time(s) under the test; warm it up first. ${error.message}`) : error
  })
  // Nothing can be sent from a read-only preview: its send button is shown
  // switched off, and says why.
  const buttons = await page.locator(`${PREVIEW} button`).evaluateAll(elements => elements.map(element => ({
    text: (element.textContent || "").trim(),
    type: element.getAttribute("type"),
    disabled: (element as HTMLButtonElement).disabled,
    description: (element.getAttribute("aria-describedby") || "").split(" ").filter(Boolean)
      .map(id => document.getElementById(id)?.textContent?.trim() || "").join(" "),
  })))
  await audit(page, "ready", { reloads, buttons })
  expect.soft(buttons.filter(button => !button.disabled && button.type === "submit"), "nothing in the preview can be sent").toEqual([])
  expect.soft(buttons.some(button => button.disabled && button.description.includes("לא שולח")), "the send button is switched off and says why").toBe(true)

  await page.setViewportSize({ width: 320, height: 900 })
  await page.waitForTimeout(300)
  const narrow = await overflow(page)
  await page.locator(SECTION).screenshot({ path: resolve(OUT, "ready-reflow-320.png") })
  record("ready-reflow-320", narrow)
  expect.soft({ page: narrow.page, widget: narrow.widget }, "ready at 320px: no horizontal scrolling").toEqual({ page: false, widget: false })
})

const OUTCOMES: Array<{ state: string; routes: GuestRoutes; text: string }> = [
  {
    state: "refused",
    routes: { generate: route => json(route, 429, { message: "בלי הרשמה אפשר להמיר עד 2 טפסים ביום. כדי להמשיך עכשיו, פתחו חשבון חינמי.", reason: "device_limit" }) },
    text: "בלי הרשמה",
  },
  {
    state: "failed",
    routes: {
      generate: route => json(route, 201, ACCEPTED()),
      completion: route => json(route, 200, { status: "failed", result: null, error_code: "unreadable", message: "לא הצלחנו לפתוח את הקובץ או לספור את העמודים שלו. נסו קובץ אחר." }),
    },
    text: "לא הצלחנו",
  },
  {
    state: "expired",
    routes: {
      generate: route => json(route, 201, ACCEPTED()),
      completion: route => json(route, 410, { message: "הזמן לצפייה בהמרה הזו עבר. אפשר להעלות את הקובץ שוב.", reason: "expired" }),
    },
    text: "הזמן לצפייה",
  },
  {
    state: "paused-after-submit",
    routes: { generate: route => json(route, 503, { message: "הממיר בלי הרשמה מושהה כרגע. אפשר להמיר את הטופס עם חשבון חינמי.", reason: "paused" }) },
    text: "מושהה",
  },
]

for (const { state, routes, text } of OUTCOMES) {
  test(`${state}: the news takes focus inside the widget`, async ({ page }) => {
    await open(page, routes, "form", { standIn: true })
    await fillValid(page)
    await submit(page)
    await expect(page.locator(WIDGET)).toContainText(text, { timeout: 60_000 })
    await page.waitForTimeout(250)
    const evidence = await audit(page, state)
    expect.soft(evidence.focus.where, `${state}: focus is not lost to the page`).not.toBe("body")
    expect.soft(evidence.focus.inWidget, `${state}: focus is on the news, inside the widget`).toBe(true)
  })
}

test("reflow, 200% text and text spacing keep the form whole", async ({ page }) => {
  const results: Record<string, Awaited<ReturnType<typeof overflow>>> = {}

  const recaptcha: Record<string, Awaited<ReturnType<typeof recaptchaState>>> = {}
  for (const [label, width] of [["reflow-320", 320], ["zoom-200-at-1280-is-640", 640]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.unrouteAll({ behavior: "ignoreErrors" })
    await open(page)
    recaptcha[label] = await recaptchaState(page)
    results[label] = await overflow(page)
    await page.locator(SECTION).screenshot({ path: resolve(OUT, `${label}.png`) })
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.unrouteAll({ behavior: "ignoreErrors" })
  await open(page)
  const zoom = await page.addStyleTag({ content: "html { font-size: 200% !important; }" })
  await page.waitForTimeout(300)
  results["text-200"] = await overflow(page)
  await page.locator(SECTION).screenshot({ path: resolve(OUT, "text-200.png") })
  await zoom.evaluate(element => (element as Element).remove())

  await page.addStyleTag({ content: "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }" })
  await page.waitForTimeout(300)
  results["text-spacing"] = await overflow(page)
  await page.locator(SECTION).screenshot({ path: resolve(OUT, "text-spacing.png") })

  record("resize", { ...results, recaptcha })
  for (const [label, result] of Object.entries(results)) {
    expect.soft({ page: result.page, widget: result.widget }, `${label}: no horizontal scrolling`).toEqual({ page: false, widget: false })
  }
})

test("the CAPTCHA alternative leads to a Google sign-up reachable by keyboard", async ({ page }) => {
  await open(page)
  const alternative = page.locator(`${WIDGET} a`, { hasText: "פתיחת חשבון" }).first()
  await expect(alternative).toBeVisible()
  await alternative.click()
  await page.waitForURL(/\/register/)
  const google = page.getByRole("button", { name: /Google/ })
  await expect(google).toBeVisible({ timeout: 90_000 })
  let reached = false
  let presses = 0
  while (!reached && presses < 60) {
    await page.keyboard.press("Tab")
    presses++
    reached = await google.evaluate(element => element === document.activeElement)
  }
  record("captcha-alternative", { registerUrl: page.url(), googleButton: await google.textContent(), reachedByTab: reached, tabPresses: presses })
  expect.soft(reached, "the Google sign-up is reachable with Tab").toBe(true)
})

test("signed in: no converter, a way to the account's own import", async ({ page, context }) => {
  test.skip(!process.env.A11Y_LOGIN_EMAIL, "needs a seeded account (A11Y_LOGIN_EMAIL, A11Y_LOGIN_PASSWORD)")
  const login = await page.request.post(`${API}/login`, {
    data: { email: process.env.A11Y_LOGIN_EMAIL, password: process.env.A11Y_LOGIN_PASSWORD, remember: false },
    headers: { Accept: "application/json" },
  })
  expect(login.ok(), `login answered ${login.status()}`).toBe(true)
  const { token } = await login.json()
  await context.addCookies([{ name: "token", value: token, url: test.info().project.use.baseURL as string }])
  await open(page, {}, "widget")
  await expect(page.locator(WIDGET)).toContainText("אתם מחוברים", { timeout: 60_000 })
  await audit(page, "signed-in")
})
