/**
 * A form saved to a phone's home screen opens as its own app: on the form, not
 * on Formy's homepage, with the technician's prefilled link intact, and never
 * stuck on yesterday's thank-you screen.
 */
import { randomUUID } from 'node:crypto'
import { devices, expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(180_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })

const api = process.env.PLAYWRIGHT_API_BASE_URL
const technicianField = randomUUID()
type Owned = { id: number, slug: string, title: string, headers: Record<string, string> }
let owned: Owned | null = null

const authHeaders = async (request: APIRequestContext) => {
  const login = await request.post(`${api}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(login.ok(), `login HTTP ${login.status()}`).toBe(true)
  return { Accept: 'application/json', Authorization: `Bearer ${(await login.json()).token}` }
}

async function createFieldReport(request: APIRequestContext, overrides: Record<string, unknown> = {}) {
  const headers = await authHeaders(request)
  const workspaces = await request.get(`${api}/open/workspaces`, { headers })
  expect(workspaces.ok()).toBe(true)
  const workspace = (await workspaces.json())[0]
  const title = `דוח ביקור טכנאי באתר לקוח - ארבל מערכות ${randomUUID().slice(0, 8)}`
  const created = await request.post(`${api}/open/forms`, {
    headers,
    data: {
      title, workspace_id: workspace.id, visibility: 'public',
      properties: [{ id: technicianField, name: 'שם הטכנאי', type: 'text', required: true, hidden: false }],
      language: 'he', layout_rtl: true, theme: 'default', presentation_style: 'classic',
      width: 'centered', size: 'md', border_radius: 'small', dark_mode: 'light', color: '#3B82F6',
      transparent_background: false, uppercase_labels: false, no_branding: false,
      use_captcha: false, captcha_provider: 'recaptcha', auto_save: false, enable_partial_submissions: false,
      re_fillable: false, submitted_text: 'הדוח נשלח', seo_meta: {}, settings: {}, analytics: [], tags: [],
      ...overrides,
    },
  })
  expect(created.ok(), await created.text()).toBe(true)
  const { form } = await created.json()
  owned = { id: form.id, slug: form.slug, title, headers }
  return owned
}

test.beforeEach(async ({ page, baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(api!).hostname)
  const origins = [new URL(baseURL!).origin, new URL(api!).origin]
  await page.context().route('**/*', route => origins.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))
})

// Deleting a form is guarded by its revision, and moving it to the trash is
// itself a revision.
const ifMatch = (id: number, revision: number) => ({ 'If-Match': `"form-${id}-v${revision}"` })

test.afterEach(async ({ request }) => {
  if (!owned) return
  const { id, slug, title, headers } = owned
  const current = await request.get(`${api}/open/forms/${slug}`, { headers })
  expect(current.ok()).toBe(true)
  const form = await current.json()
  expect(form).toMatchObject({ id, slug, title })
  const trashed = await request.delete(`${api}/open/forms/${id}`, { headers: { ...headers, ...ifMatch(id, form.definition_revision) } })
  expect(trashed.ok(), await trashed.text()).toBe(true)
  const trash = await request.get(`${api}/open/workspaces/${form.workspace_id}/forms/trashed`, { headers, params: { search: title } })
  const [inTrash] = (await trash.json()).data.filter((candidate: { id: number }) => candidate.id === id)
  expect(inTrash).toMatchObject({ id, slug, title })
  const purged = await request.delete(`${api}/open/forms/${slug}/force`, { headers: { ...headers, ...ifMatch(id, inTrash.definition_revision) } })
  expect(purged.ok(), await purged.text()).toBe(true)
  owned = null
})

const hydrated = (page: Page) => expect.poll(() => page.locator('#__nuxt').evaluate(root =>
  Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
), { timeout: 30_000 }).toBe(false)

const headTags = (page: Page) => page.evaluate(() => ({
  manifests: [...document.querySelectorAll('link[rel="manifest"]')].map(link => link.getAttribute('href')),
  appleTitles: [...document.querySelectorAll('meta[name="apple-mobile-web-app-title"]')].map(meta => meta.getAttribute('content')),
  applicationNames: [...document.querySelectorAll('meta[name="application-name"]')].map(meta => meta.getAttribute('content')),
  touchIcons: [...document.querySelectorAll('link[rel="apple-touch-icon"]')].map(link => link.getAttribute('href')),
}))

/** What an installed web app launches as: no browser chrome, nothing to reload. */
const asHomeScreenApp = (page: Page) => page.addInitScript(() => {
  const native = window.matchMedia.bind(window)
  window.matchMedia = (query: string) => query.includes('display-mode: standalone')
    ? { ...native(query), matches: true, media: query, addEventListener() {}, removeEventListener() {} } as MediaQueryList
    : native(query)
  Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
})

const submitReport = async (page: Page, slug: string) => {
  const answer = page.waitForResponse(response =>
    response.url() === `${api}/forms/${slug}/answer` && response.request().method() === 'POST')
  await page.locator('.open-complete-form button[type="submit"]').click()
  expect((await answer).ok()).toBe(true)
  await expect(page.getByText('הדוח נשלח')).toBeVisible()
}

test('a form page names its own home-screen app, and the rest of the site stays Formy', async ({ page, request }) => {
  const form = await createFieldReport(request)
  const prefill = new URLSearchParams({ [technicianField]: 'דורון' }).toString()
  const response = await page.goto(`/forms/${form.slug}?${prefill}`)
  // Server-rendered, so an iPhone reads it at "Add to Home Screen" time even
  // before any script runs.
  const html = await response!.text()
  expect(html.match(/rel="manifest"/g)).toHaveLength(1)
  expect(html).toContain(`href="/_manifest/forms/${form.slug}?`)
  expect(html).not.toContain('/site.webmanifest')

  await hydrated(page)
  const tags = await headTags(page)
  expect(tags.manifests).toHaveLength(1)
  expect(tags.appleTitles).toEqual([form.title])
  expect(tags.applicationNames).toEqual([form.title])
  expect(tags.touchIcons).toEqual(['/apple-touch-icon.png'])

  const manifestResponse = await page.request.get(new URL(tags.manifests[0]!, page.url()).href)
  expect(manifestResponse.status()).toBe(200)
  expect(manifestResponse.headers()['content-type']).toContain('application/manifest+json')
  const manifest = await manifestResponse.json()
  const startUrl = `/forms/${form.slug}?${prefill}`
  expect(manifest).toMatchObject({
    id: startUrl, start_url: startUrl, scope: `/forms/${form.slug}`,
    name: form.title, display: 'standalone', lang: 'he', dir: 'rtl',
  })
  expect([...manifest.short_name].length).toBeLessThanOrEqual(12)
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))

  // Installed from the plain link and from a technician's link, side by side.
  const plain = await (await page.request.get(`/_manifest/forms/${form.slug}`)).json()
  expect(plain.id).toBe(`/forms/${form.slug}`)
  expect(plain.id).not.toBe(manifest.id)

  // Never a way out of the form, nor a way to read another one.
  const escaped = await (await page.request.get(`/_manifest/forms/${form.slug}?start=${encodeURIComponent('//evil.example/forms/x')}`)).json()
  expect(escaped.start_url).toBe(`/forms/${form.slug}`)
  expect((await page.request.get(`/_manifest/forms/no-such-form-${randomUUID()}`)).status()).toBe(404)

  await page.goto('/')
  await hydrated(page)
  const site = await headTags(page)
  expect(site.manifests).toEqual(['/site.webmanifest'])
  expect(site.appleTitles).toEqual(['Formy'])
  expect(site.applicationNames).toEqual(['Formy'])
})

test('opened from the home screen, a sent report is never a dead end', async ({ page, request }) => {
  const form = await createFieldReport(request)
  await asHomeScreenApp(page)
  await page.clock.install()
  await page.goto(`/forms/${form.slug}?${new URLSearchParams({ [technicianField]: 'דורון' })}`)
  await hydrated(page)
  const technician = page.locator(`input[id="${technicianField}"]`)
  await expect(technician).toHaveValue('דורון')

  await submitReport(page, form.slug)
  const again = page.getByTestId('form-success-new-response')
  await expect(again).toHaveText(he.forms.buttons.re_fill)
  await again.click()
  await expect(technician).toHaveValue('דורון')

  // The next morning: the phone resumes the app where it was left.
  await submitReport(page, form.slug)
  const setVisibility = (state: 'hidden' | 'visible') => page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { value, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)
  await setVisibility('hidden')
  await page.clock.fastForward('02:00')
  await setVisibility('visible')
  await expect(page.getByTestId('form-success-new-response')).toBeVisible()
  await setVisibility('hidden')
  await page.clock.fastForward('20:00')
  await setVisibility('visible')
  await expect(technician).toHaveValue('דורון')
  await expect(page.getByTestId('form-success-new-response')).toHaveCount(0)
})

test('in a browser tab, the thank-you screen is unchanged', async ({ page, request }) => {
  const form = await createFieldReport(request)
  await page.goto(`/forms/${form.slug}`)
  await hydrated(page)
  await page.locator(`input[id="${technicianField}"]`).fill('דורון')
  await submitReport(page, form.slug)
  await expect(page.getByTestId('form-success-new-response')).toHaveCount(0)
})

async function loggedIn(browser: Browser, baseURL: string, options: Parameters<Browser['newContext']>[0] = {}) {
  const context = await browser.newContext({ ...options, baseURL })
  const origins = [new URL(baseURL).origin, new URL(api!).origin]
  await context.route('**/*', route => origins.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort('blockedbyclient'))
  const page = await context.newPage()
  await page.addLocatorHandler(page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), locator => locator.click())
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())
  await page.goto('/login')
  await expect(page.locator('form').filter({ has: page.locator('input[name="email"]') })).toHaveAttribute('aria-busy', 'false')
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 })
  return page
}

// A click on the server-rendered disclosure before hydration would be lost.
const hydrated = (page: Page) => expect.poll(() => page.locator('#__nuxt').evaluate(root =>
  Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
), { timeout: 60_000 }).toBe(false)

test('the share page shows how to put the form on a phone', async ({ browser, request, baseURL }) => {
  const form = await createFieldReport(request)
  const copy = he.forms.share.home_screen

  const desktop = await loggedIn(browser, baseURL!, { viewport: { width: 1440, height: 1000 } })
  await desktop.goto(`/forms/${form.slug}/show/share`)
  // Folded behind its disclosure so the link leads the page.
  const toggle = desktop.getByTestId('share-more-home-screen-toggle')
  await expect(desktop.getByRole('heading', { name: copy.title })).toBeVisible({ timeout: 60_000 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await hydrated(desktop)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const section = desktop.getByTestId('share-home-screen')
  await expect(section).toBeVisible()
  await expect(section.getByTestId('home-screen-qr').locator('img')).toHaveAttribute('src', /^data:image\/png/)
  await expect(section.getByTestId('home-screen-open-form')).toHaveCount(0)
  await expect(section.getByRole('tab', { name: copy.platform_ios })).toHaveAttribute('aria-selected', 'true')
  await section.getByRole('tab', { name: copy.platform_ios }).focus()
  await desktop.keyboard.press('ArrowLeft')
  await expect(section.getByRole('tab', { name: copy.platform_android })).toBeFocused()
  await expect(section.getByRole('tabpanel')).toContainText('התקנה ויצירת קיצור דרך')
  await desktop.context().close()

  const phone = await loggedIn(browser, baseURL!, { ...devices['Pixel 7'] })
  await phone.goto(`/forms/${form.slug}/show/share`)
  await hydrated(phone)
  await phone.getByTestId('share-more-home-screen-toggle').click()
  const onPhone = phone.getByTestId('share-home-screen')
  await expect(onPhone.getByRole('tab', { name: copy.platform_android })).toHaveAttribute('aria-selected', 'true', { timeout: 60_000 })
  await expect(onPhone.getByTestId('home-screen-qr')).toHaveCount(0)
  await expect(onPhone.getByTestId('home-screen-open-form')).toHaveAttribute('href', `${baseURL}/forms/${form.slug}`)
  await phone.context().close()
})
