// Helpers for product stills (blog-stills.mjs): browser contexts that look
// like a visitor's, a settle-then-shoot still with its metadata, and the
// editor and public-form moves the stills need. The flows mirror the how-to
// videos' (client/scripts/how-to-videos), without their pointer overlay: a
// still shows only the product.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const HERE = dirname(fileURLToPath(import.meta.url))
export const CLIENT_DIR = resolve(HERE, '../../../..')
export const REPO_DIR = resolve(CLIENT_DIR, '..')
export const API_DIR = join(REPO_DIR, 'api')

export const DESKTOP = Object.freeze({ width: 1280, height: 800, deviceScaleFactor: 2 })
export const PHONE = Object.freeze({ width: 390, height: 844, deviceScaleFactor: 3 })

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// The stills are of a local stack only.
export function localUrl(value, what) {
  const url = new URL(value)
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error(`${what} must be on 127.0.0.1 or localhost, not ${url.hostname}`)
  return url.origin
}

// What measures or reports: a still is not a visit.
const BLOCKED_HOSTS = ['googletagmanager.com', 'google-analytics.com', 'analytics.google.com', 'doubleclick.net', 'facebook.net', 'facebook.com',
  'clarity.ms', 'hotjar.com', 'posthog.com', 'sentry.io', 'crisp.chat', 'intercom.io', 'tiktok.com', 'linkedin.com', 'licdn.com']

// A visitor who declined optional cookies: no consent banner.
const DECLINED_CONSENT = encodeURIComponent(JSON.stringify({ version: 1, analytics: false, marketing: false, updated_at: null }))

// The floating help launcher sits over every screen and is not the subject of
// any still (the how-to videos hide it the same way).
const PAGE_CSS = '[aria-label="עזרה ויצירת קשר"] { visibility: hidden !important; }'

// Only for the moment of the still: everything at its end state, no caret, no scrollbars.
const STILL_CSS = `*, *::before, *::after { transition: none !important; animation-duration: 0s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; caret-color: transparent !important; }
html, body, * { scrollbar-width: none !important; }
*::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
.os-scrollbar { visibility: hidden !important; }`

// A phone browser draws no resize grip on a text area.
const PHONE_STILL_CSS = 'textarea::-webkit-resizer { display: none !important; }'

// The user agents this same Chromium sends when it runs with a window: headless
// mode says "HeadlessChrome", which a signed PDF's certificate would print. The
// phone is Chrome on Android, the browser whose engine draws the phone stills.
let agents = null

export async function launch() {
  const browser = await chromium.launch({ headless: true })
  const major = browser.version().split('.')[0]
  agents = {
    desktop: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
    phone: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`,
  }
  return browser
}

export function userAgents() {
  return { ...agents }
}

export async function newContext(browser, { base, phone = false, storageState, external }) {
  const shape = phone ? PHONE : DESKTOP
  const context = await browser.newContext({
    viewport: { width: shape.width, height: shape.height },
    deviceScaleFactor: shape.deviceScaleFactor,
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    userAgent: phone ? agents.phone : agents.desktop,
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    ...(storageState ? { storageState } : {}),
  })
  await context.addCookies([{ name: 'formy_cookie_consent', value: DECLINED_CONSENT, url: base }])
  await context.addInitScript((css) => {
    const add = () => {
      if (document.getElementById('blog-stills-page-css')) return
      const style = document.createElement('style')
      style.id = 'blog-stills-page-css'
      style.textContent = css
      document.documentElement.appendChild(style)
    }
    if (document.documentElement) add()
    else document.addEventListener('DOMContentLoaded', add)
  }, PAGE_CSS)
  await context.route('**/*', (route) => {
    const { hostname, protocol } = new URL(route.request().url())
    if (BLOCKED_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))) return route.abort()
    if (external && /^https?:$/.test(protocol) && !['127.0.0.1', 'localhost'].includes(hostname)) external.add(hostname)
    return route.continue()
  })
  return context
}

// Signs in through the login page (the auto-login plugin stands down under
// automation) and returns the storage state.
export async function signIn(browser, { base, email, password }) {
  const context = await newContext(browser, { base })
  const page = await context.newPage()
  try {
    await page.goto(`${base}/login`, { timeout: 120000 })
    const field = page.locator('fieldset:not([disabled]) input[type=email], fieldset:not([disabled]) input[name=email]').first()
    await field.waitFor({ state: 'visible', timeout: 120000 })
    await field.fill(email)
    await page.locator('fieldset:not([disabled]) input[type=password]').first().fill(password)
    await page.locator('button[type=submit]').first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60000 })
    await sleep(800)
    return await context.storageState()
  } finally {
    await context.close()
  }
}

const BUSY_SELECTOR = '.animate-spin, .animate-pulse, [aria-busy="true"], [data-skeleton], .skeleton'
const TOAST_SELECTOR = '[data-slot="viewport"] li, ol[data-sonner-toaster] li, [role="region"] li[role="status"]'

// Waits until the screen is still: requests done, fonts in, no spinner,
// skeleton or toast. Returns what was still busy when it gave up.
export async function settle(page, { quiet = 700, timeout = 20000 } = {}) {
  await page.waitForLoadState('networkidle', { timeout }).catch(() => {})
  await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {})
  const deadline = Date.now() + timeout
  let busy = []
  for (;;) {
    busy = await page.evaluate(([busySelector, toastSelector]) => {
      const visible = (el) => {
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
          && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05
      }
      const describe = (el) => `${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className ?? '').trim().split(/\s+/).slice(0, 4).join('.')}`
      return [...document.querySelectorAll(busySelector), ...document.querySelectorAll(toastSelector)].filter(visible).map(describe)
    }, [BUSY_SELECTOR, TOAST_SELECTOR]).catch(() => [])
    if (!busy.length || Date.now() > deadline) break
    await sleep(300)
  }
  await sleep(quiet)
  return busy
}

export async function clearPointerAndFocus(page, { phone = false } = {}) {
  if (!phone) await page.mouse.move(-20, -20).catch(() => {})
  await page.evaluate(() => {
    const active = document.activeElement
    if (active && active !== document.body && typeof active.blur === 'function') active.blur()
    window.getSelection?.()?.removeAllRanges?.()
  }).catch(() => {})
}

// A rectangle in CSS px around the boxes, padded and kept inside the viewport.
export function cropAround(boxes, viewport, { pad = 16, minWidth = 0, minHeight = 0 } = {}) {
  const list = boxes.filter(Boolean)
  if (!list.length) return null
  let x0 = Math.min(...list.map((b) => b.x)) - pad
  let y0 = Math.min(...list.map((b) => b.y)) - pad
  let x1 = Math.max(...list.map((b) => b.x + b.width)) + pad
  let y1 = Math.max(...list.map((b) => b.y + b.height)) + pad
  if (x1 - x0 < minWidth) { const grow = (minWidth - (x1 - x0)) / 2; x0 -= grow; x1 += grow }
  if (y1 - y0 < minHeight) { const grow = (minHeight - (y1 - y0)) / 2; y0 -= grow; y1 += grow }
  x0 = Math.max(0, Math.floor(x0))
  y0 = Math.max(0, Math.floor(y0))
  x1 = Math.min(viewport.width, Math.ceil(x1))
  y1 = Math.min(viewport.height, Math.ceil(y1))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

export async function boxOf(locator) {
  const box = await locator.boundingBox().catch(() => null)
  return box && box.width > 0 && box.height > 0 ? box : null
}

// One still: the full viewport, once the screen is settled. Returns the
// file name and what the manifest records about the moment.
export async function shoot(page, { dir, id, phone = false, before }) {
  const busy = await settle(page)
  await clearPointerAndFocus(page, { phone })
  if (before) await before()
  const style = await page.addStyleTag({ content: phone ? `${STILL_CSS}\n${PHONE_STILL_CSS}` : STILL_CSS })
  try {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    await sleep(350)
    const file = `${id}.png`
    mkdirSync(dir, { recursive: true })
    await page.screenshot({ path: join(dir, file), animations: 'disabled', caret: 'hide', scale: 'device' })
    return { file, url: new URL(page.url()).pathname + new URL(page.url()).search, busyAtShot: busy }
  } finally {
    await style.evaluate((node) => node.remove()).catch(() => {})
  }
}

// ISO 8601 with the Asia/Jerusalem offset.
export function jerusalemIso(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).map((p) => [p.type, p.value]))
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  const offset = Math.round((local - Math.floor(date.getTime() / 1000) * 1000) / 60000)
  const sign = offset >= 0 ? '+' : '-'
  const hh = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')
  const mm = String(Math.abs(offset) % 60).padStart(2, '0')
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${sign}${hh}:${mm}`
}

export function gitInfo() {
  const git = (...args) => execFileSync('git', ['-C', REPO_DIR, ...args], { encoding: 'utf8' }).trim()
  const status = git('status', '--porcelain')
  return { commit: git('rev-parse', 'HEAD'), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), clean: status === '', changes: status ? status.split('\n') : [] }
}

// --- the editor -------------------------------------------------------------

// A blank form in the classic style, as "התחלה מטופס ריק" makes it.
export async function openBlankEditor(page, base) {
  await page.goto(`${base}/forms/create`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('create-method-blank').click({ timeout: 60000 })
  const classic = page.getByTestId('experience-choice-classic')
  await classic.waitFor({ state: 'visible', timeout: 15000 }).then(() => classic.click()).catch(() => {})
  await page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
  await settle(page, { quiet: 500 })
}

export async function setFormTitle(page, title) {
  const input = page.getByLabel('שם הטופס').first()
  await input.click()
  await input.fill(title)
  await page.keyboard.press('Enter')
  await sleep(400)
}

// Adds a field from the "add field" panel and names it in its settings.
export async function addField(page, type, name) {
  const back = page.getByRole('button', { name: 'חזרה להוספת שדה' })
  if (await back.isVisible().catch(() => false)) {
    await back.click()
    await sleep(500)
  }
  await page.getByRole('button', { name: type, exact: true }).first().click()
  await sleep(800)
  if (name) {
    const input = page.getByLabel('שם השדה', { exact: true }).first()
    await input.scrollIntoViewIfNeeded()
    await input.fill(name)
    await sleep(250)
  }
}

// The choices of the selected field, in order; extra default choices are removed.
export async function setOptions(page, options) {
  for (const [i, text] of options.entries()) {
    let input = page.locator(`[name="option_${i}_name"]`).first()
    if (!await input.count()) {
      await page.getByRole('button', { name: 'הוספת אפשרות' }).first().click()
      await sleep(300)
      input = page.locator(`[name="option_${i}_name"]`).first()
    }
    await input.scrollIntoViewIfNeeded()
    await input.fill(text)
    await sleep(120)
  }
  // The option editor (select_option_images, on in production) titles each
  // row's trash button "הסרת אפשרות", in option order.
  for (let guard = 0; guard < 30; guard += 1) {
    const extra = page.locator(`[name="option_${options.length}_name"]`).first()
    if (!await extra.count()) break
    await page.getByRole('button', { name: 'הסרת אפשרות' }).nth(options.length).click()
    await sleep(300)
  }
  await page.keyboard.press('Tab').catch(() => {})
}

export async function settingsSwitch(page, label, on = true) {
  const control = page.getByRole('switch', { name: label }).first()
  await control.scrollIntoViewIfNeeded()
  const checked = (await control.getAttribute('aria-checked')) === 'true'
  if (checked !== on) {
    await control.click()
    await sleep(400)
  }
}

export async function setFieldState(page, state) {
  // "מצב השדה" is a listbox of option buttons; clicking the selected one
  // clears it, so click only when it is not selected yet.
  const option = page.getByRole('listbox', { name: 'מצב השדה' }).getByRole('option', { name: state, exact: true }).first()
  await option.scrollIntoViewIfNeeded()
  if ((await option.getAttribute('aria-selected')) !== 'true') {
    await option.click()
    await sleep(400)
  }
}

export async function selectFieldInEditor(page, name) {
  const button = page.getByRole('button', { name: new RegExp(`^פתיחת ההגדרות של ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first()
  await button.scrollIntoViewIfNeeded()
  await button.click()
  await sleep(900)
}

// Saves the form the first time (publishing it) and returns the created form.
// Publishes the form open in the editor ("פרסום"). A blank form is kept as a
// private draft from its first change, so publishing is usually an update
// (PUT) rather than the create (POST); either way the product then opens the
// form's share page.
export async function publishNewForm(page, api) {
  const saves = []
  const onResponse = (response) => {
    const { pathname } = new URL(response.url())
    if (response.url().startsWith(api) && /\/open\/forms(\/\d+)?$/.test(pathname) && ['POST', 'PUT'].includes(response.request().method())) saves.push(response)
  }
  page.on('response', onResponse)
  try {
    await page.getByTestId('save-form-button').click()
    await page.waitForURL(/\/forms\/[^/]+\/show/, { timeout: 90000 })
  } finally {
    page.off('response', onResponse)
  }
  for (const response of saves.reverse()) {
    if (!response.ok()) continue
    const body = await response.json().catch(() => null)
    if (body?.form?.slug && body.form.visibility === 'public') return body.form
  }
  throw new Error(`publishing gave no public form (${saves.length} saves seen)`)
}

// The editor's save status reads "נשמר..." once the draft is kept.
export async function waitSaved(page, timeout = 20000) {
  await page.getByRole('status').filter({ hasText: /^(?!.*לא נשמר).*נשמר/ }).first().waitFor({ state: 'visible', timeout })
}

// Scrolls every scrollable box around the element back to its top.
export async function scrollAncestorsToTop(locator) {
  await locator.evaluate((node) => {
    for (let el = node.parentElement; el; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 2 && el.scrollTop > 0) el.scrollTop = 0
    }
  })
  await sleep(250)
}

// Scrolls the element's scrolling panel so that its top sits `gap` px below
// whatever sticks to the top of that panel (the field settings header).
export async function scrollBelowSticky(locator, gap = 12) {
  await locator.evaluate((node, gap) => {
    let scroller = node.parentElement
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 2 && /(auto|scroll|overlay)/.test(getComputedStyle(scroller).overflowY))) {
      scroller = scroller.parentElement
    }
    if (!scroller) {
      node.scrollIntoView({ block: 'start' })
      return
    }
    const frame = scroller.getBoundingClientRect()
    let top = frame.top
    for (const el of scroller.querySelectorAll('*')) {
      if (getComputedStyle(el).position !== 'sticky') continue
      const box = el.getBoundingClientRect()
      if (box.height > 0 && box.top <= frame.top + 2 && box.bottom > top) top = box.bottom
    }
    scroller.scrollTop += node.getBoundingClientRect().top - top - gap
  }, gap)
  await sleep(300)
}

// Updates an existing form from the editor ("שמירה").
export async function saveForm(page, api) {
  const saved = page.waitForResponse((r) => r.url().startsWith(`${api}/open/forms`) && ['POST', 'PUT'].includes(r.request().method()), { timeout: 60000 })
  await page.getByTestId('save-form-button').click()
  const response = await saved
  if (!response.ok()) throw new Error(`saving the form failed: HTTP ${response.status()} ${(await response.text()).slice(0, 300)}`)
  return (await response.json()).form
}

// --- the public form --------------------------------------------------------

export async function openPublicForm(page, base, slug) {
  await page.goto(`${base}/forms/${slug}`, { waitUntil: 'domcontentloaded' })
  await page.locator('form').first().waitFor({ state: 'visible', timeout: 60000 })
  await settle(page, { quiet: 400 })
}

export async function choose(page, fieldId, text) {
  const field = page.locator(`[id="${fieldId}"]`).first()
  if (['radiogroup', 'group'].includes(await field.getAttribute('role'))) {
    await field.getByText(text, { exact: true }).first().click()
  } else {
    await field.click()
    await page.getByRole('option', { name: text, exact: true }).first().click()
  }
  await sleep(250)
}

// Draws a handwritten-looking signature on a pad, with the mouse or a finger.
export async function drawSignature(page, canvas, strokes, { touch = false } = {}) {
  await canvas.scrollIntoViewIfNeeded()
  if (!touch) {
    for (const stroke of strokes) {
      await page.mouse.move(stroke[0][0], stroke[0][1])
      await page.mouse.down()
      for (const [x, y] of stroke.slice(1)) await page.mouse.move(x, y, { steps: 2 })
      await page.mouse.up()
    }
    return
  }
  const cdp = await page.context().newCDPSession(page)
  try {
    for (const stroke of strokes) {
      const point = ([x, y]) => [{ x, y, radiusX: 2, radiusY: 2, force: 0.6, id: 1 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(stroke[0]) })
      for (const p of stroke.slice(1)) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(p) })
        await sleep(8)
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await sleep(60)
    }
  } finally {
    await cdp.detach().catch(() => {})
  }
}

// Where a failed step left the screen, for the run's logs.
export async function evidence(page, dir, name) {
  mkdirSync(dir, { recursive: true })
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: false }).catch(() => {})
  const snapshot = await page.locator('body').ariaSnapshot({ timeout: 10000 }).catch(() => '')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(join(dir, `${name}.aria.txt`), `${page.url()}\n\n${snapshot}`)
}
