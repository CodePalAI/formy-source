import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

/**
 * Formy: the employee onboarding template, end to end.
 *
 * Run it against a disposable Codex stack (scripts/codex-worktree-test-e2e.sh), never production:
 * it signs in the seeded owner, registers a synthetic one, creates forms and submissions, and
 * deletes the forms it made.
 *
 * The template is Formy-owned (client/data/templates/content/<slug>.json). What the new hire and
 * the owner read comes from that file or from he.json, so a copy edit does not break the journey;
 * the block ids, the required answers and the logic are pinned, because the page describes them.
 * - A guest fills the three-page demo, and the template survives sign-in into the first save.
 * - The saved form keeps the template's settings: no draft in the browser, no partial
 *   submissions, no search indexing, one submission per hire.
 * - The API refuses a hire without the required answers, and asks for the fund's name and the
 *   emergency number only when an earlier answer calls for them.
 * - One hire on a desktop and one on a phone, an unsent form gone after a reload, and both
 *   answers in the owner's export.
 * - A new owner who registers from the template page arrives holding the template.
 */

const SLUG = 'employee-onboarding-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const content = JSON.parse(readFileSync(new URL(`../../data/templates/content/${SLUG}.json`, import.meta.url), 'utf8'))
const template = content.template
const structure = template.structure

type Block = { id: string, type: string, content?: string, select?: { options: { id: string, name: string }[] } }
const blocks: Block[] = structure.properties
const block = (id: string) => blocks.find(entry => entry.id === id)!
const inputIds = blocks.filter(entry => !entry.type.startsWith('nf-')).map(entry => entry.id)
const strong = (html: string) => html.match(/<strong>([^<]+)<\/strong>/)![1]
const options = (id: string) => block(id).select!.options.map(option => option.name)

const NEXT: string = he.forms.buttons.next
const SUBMIT: string = structure.submit_button_text
const THANKS = strong(structure.submitted_text)
const MINOR_NOTE = strong(block('eon-minor-note').content!)
const PRIVACY_NOTICE = strong(block('eon-privacy-notice').content!)
const PAGE_HEADINGS = ['eon-welcome', 'eon-pay-heading', 'eon-first-day-heading']
  .map(id => block(id).content!.match(/^<h2>([^<]+)<\/h2>/)![1])
const [ADULT, MINOR] = options('eon-age')
const [HAS_FUND, NO_FUND] = options('eon-pension')

const REQUIRED = [
  'eon-first-name', 'eon-last-name', 'eon-mobile-phone', 'eon-role', 'eon-age',
  'eon-bank-name', 'eon-bank-branch', 'eon-bank-account', 'eon-pension',
]
const OPTIONAL = inputIds.filter(id => !REQUIRED.includes(id))

type Hire = {
  firstName: string, lastName: string, phone: string, email?: string, role: string, startDate?: string,
  minor?: boolean, bank: [string, string, string], pension: string, fund?: string,
  emergency?: { name: string, phone: string }, needs?: string,
}

const owned: Array<{ id: number, slug: string, token: string }> = []
test.setTimeout(300_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })

test.beforeEach(({ baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(apiBase).hostname)
})

test.afterEach(async ({ request }) => {
  for (const form of owned.splice(0)) {
    const headers = { Authorization: `Bearer ${form.token}`, Accept: 'application/json' }
    // A delete names the revision it removes (FormRevision: expected_revision or If-Match), as the dashboard does.
    const current = await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json()
    const response = await request.delete(`${apiBase}/open/forms/${form.id}`, {
      headers, data: { expected_revision: current.definition_revision },
    })
    expect(response.ok()).toBe(true)
  }
})

async function ready(page: Page) {
  // The dev server compiles a route on its first request; wait for a hydrated page.
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 60_000 }).toBe(false)
  for (const name of [he.editor.tour.skip, 'הכרחיות בלבד']) {
    const button = page.getByRole('button', { name, exact: true })
    if (await button.isVisible()) await button.click()
  }
}

// The date field is a popover calendar: its trigger carries the field id and each day an id-YYYY-MM-DD class.
async function pickDate(page: Page, root: Locator, id: string, iso: string) {
  const trigger = root.locator(`[id="${id}"]`)
  await trigger.scrollIntoViewIfNeeded()
  await trigger.click()
  await page.locator(`.vc-day.id-${iso} .vc-day-content`).first().click()
  await page.keyboard.press('Escape')
  await expect(trigger).toContainText(iso.split('-').reverse().join('/'))
}

async function choose(root: Locator, id: string, option: string) {
  // Both choices are on screen at once: a radio group, not a dropdown to open first.
  const group = root.locator(`[id="${id}"]`)
  await expect(group).toHaveAttribute('role', 'radiogroup')
  const radio = group.getByRole('radio', { name: option, exact: true })
  await radio.scrollIntoViewIfNeeded()
  await radio.click()
  await expect(radio).toHaveAttribute('aria-checked', 'true')
}

async function type(root: Locator, id: string, value: string) {
  const input = root.locator(`:is(input, textarea)[id="${id}"]`)
  await expect(input, `${id} is missing from the form`).toBeVisible()
  await input.scrollIntoViewIfNeeded()
  await input.fill(value)
}

async function nextPage(root: Locator, heading: string) {
  await root.getByRole('button', { name: NEXT, exact: true }).click()
  await expect(root.getByRole('heading', { level: 2, name: heading })).toBeVisible({ timeout: 30_000 })
}

/** One hire through the three pages, by block id, ending on the thank-you text. */
async function fillHire(page: Page, root: Locator, hire: Hire) {
  await expect(root.getByRole('heading', { level: 2, name: PAGE_HEADINGS[0] })).toBeVisible({ timeout: 60_000 })
  await type(root, 'eon-first-name', hire.firstName)
  await type(root, 'eon-last-name', hire.lastName)
  await type(root, 'eon-mobile-phone', hire.phone)
  if (hire.email) await type(root, 'eon-email', hire.email)
  await type(root, 'eon-role', hire.role)
  if (hire.startDate) await pickDate(page, root, 'eon-start-date', hire.startDate)
  // The under-18 note appears only for the hire who has not turned 18.
  await choose(root, 'eon-age', hire.minor ? MINOR : ADULT)
  if (hire.minor) await expect(root.getByText(MINOR_NOTE)).toBeVisible()
  else await expect(root.getByText(MINOR_NOTE)).toBeHidden()
  await nextPage(root, PAGE_HEADINGS[1])

  await type(root, 'eon-bank-name', hire.bank[0])
  await type(root, 'eon-bank-branch', hire.bank[1])
  await type(root, 'eon-bank-account', hire.bank[2])
  // The fund's name stays on screen for every hire; only a hire who names a fund fills it in.
  await choose(root, 'eon-pension', hire.pension)
  await expect(root.locator('input[id="eon-pension-fund"]')).toBeVisible()
  if (hire.fund) await type(root, 'eon-pension-fund', hire.fund)
  else await expect(root.locator('input[id="eon-pension-fund"]')).toHaveValue('')
  await nextPage(root, PAGE_HEADINGS[2])

  if (hire.emergency) {
    await type(root, 'eon-emergency-name', hire.emergency.name)
    await type(root, 'eon-emergency-phone', hire.emergency.phone)
  }
  if (hire.needs) await type(root, 'eon-first-day-needs', hire.needs)
  // The privacy notice sits right above the submit button.
  await expect(root.getByText(PRIVACY_NOTICE)).toBeVisible()
  await root.getByRole('button', { name: SUBMIT, exact: true }).click()
}

function expectSavedDefaults(form) {
  expect(form.properties.map(field => field.id)).toEqual(blocks.map(entry => entry.id))
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(REQUIRED)
  expect(form.properties.some(field => ['signature', 'files', 'payment'].includes(field.type))).toBe(false)
  expect(form).toMatchObject({
    layout_rtl: true,
    language: 'he',
    presentation_style: 'classic',
    auto_save: false,
    enable_partial_submissions: false,
    can_be_indexed: false,
    show_progress_bar: true,
    re_fillable: false,
    // Model-visible (not in Form::$hidden), so the public payload carries it too.
    editable_submissions: false,
    submit_button_text: SUBMIT,
  })
}

// The 15th of this month, which the calendar opens on.
const midMonth = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-15`
}

test('a guest tries the three-page demo, signs in, and the first save keeps the template', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${SLUG}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  // The API serves the owned file, not the record it used to proxy.
  expect(original.provenance).toMatchObject({ origin: 'formy', replaced: 'upstream_proxy' })
  expect(original.structure.properties.map(field => field.id)).toEqual(blocks.map(entry => entry.id))

  const html = await (await request.get(`${baseURL}/templates/${SLUG}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('application/ld+json')

  await page.goto(`/templates/${SLUG}`)
  await ready(page)
  expect(await page.title()).toContain(template.seo_title.split(' | ')[0])
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${SLUG}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', template.seo_description)
  await expect(page.locator('h1').first()).toHaveText(template.h1)
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
  for (const [, sectionHeading] of template.description.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)) {
    expect(body, `the page shows "${sectionHeading}"`).toContain(sectionHeading)
  }

  // The demo: a long template opens collapsed, behind a disclosure button.
  const expand = page.getByTestId('template-preview-expand')
  if (await expand.isVisible()) await expand.click()
  const demo = page.locator('#template-preview-form')
  await fillHire(page, demo, {
    firstName: 'בדיקת', lastName: 'תצוגה', phone: '0501234567', role: 'בדיקת תצוגה',
    bank: ['בנק הבדיקה', '123', '456789'], pension: NO_FUND,
  })
  await expect(page.locator('.template-demo-success')).toBeVisible()
  await page.locator('.template-demo-success a').click()
  await page.waitForURL(new RegExp(`/register\\?.*template=${SLUG}`), { timeout: 30_000 })
  await page.locator(`a[href*="/login?"][href*="template=${SLUG}"]`).first().click()
  await expect(page.getByRole('heading', { name: he.auth.login.title, exact: true })).toBeVisible()
  await ready(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  await page.waitForURL(new RegExp(`/forms/create\\?.*template=${SLUG}`), { timeout: 30_000 })
  // The template arrives on the method step as one way to start; choosing it opens the editor.
  await page.getByTestId('create-method-predefined').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 60_000 })
  await ready(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, slug: form.slug, token })
  expectSavedDefaults(form)
  // The template page is where the guest started, so the save names it as the ref.
  expect(createdResponse.request().postDataJSON().template_source).toEqual({ contract: 'template-origin-v1', slug: SLUG, ref: 'templates_detail' })
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectSavedDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  // The API takes no hire without the required answers, and asks nothing else.
  const answer = data => request.post(`${apiBase}/forms/${form.slug}/answer`, { data, headers: { Accept: 'application/json' } })
  const empty = await answer({})
  expect(empty.status()).toBe(422)
  const emptyErrors = Object.keys((await empty.json()).errors)
  for (const id of REQUIRED) expect(emptyErrors, id).toContain(id)
  for (const id of OPTIONAL) expect(emptyErrors, id).not.toContain(id)
  const complete = {
    'eon-first-name': 'בדיקת', 'eon-last-name': 'אימות', 'eon-mobile-phone': '+972501234567', 'eon-role': 'בדיקה',
    'eon-age': ADULT, 'eon-bank-name': 'בנק הבדיקה', 'eon-bank-branch': '123', 'eon-bank-account': '456789',
  }
  // Naming a fund makes its name required; a name for an emergency contact needs a number.
  const hasFund = await answer({ ...complete, 'eon-pension': HAS_FUND, 'eon-emergency-name': 'איש קשר לבדיקה' })
  expect(hasFund.status()).toBe(422)
  expect(Object.keys((await hasFund.json()).errors).sort()).toEqual(['eon-emergency-phone', 'eon-pension-fund'])
  const malformed = await answer({ ...complete, 'eon-pension': NO_FUND, 'eon-email': 'not-an-email' })
  expect(malformed.status()).toBe(422)
  expect(Object.keys((await malformed.json()).errors)).toEqual(['eon-email'])

  const hires: Hire[] = [
    {
      firstName: 'בדיקת', lastName: 'עובדת ראשונה', phone: '0501234567', email: 'hire-desk@example.test',
      role: 'שירות לקוחות לבדיקה', startDate: midMonth(), bank: ['בנק הבדיקה', '123', '111222'],
      pension: HAS_FUND, fund: 'קרן הבדיקה', emergency: { name: 'איש קשר לבדיקה, אח', phone: '0521234567' },
      needs: 'חולצת עבודה במידה M',
    },
    {
      firstName: 'בדיקת', lastName: 'עובד שני', phone: '0541234567', role: 'מלצרות לבדיקה', minor: true,
      bank: ['בנק הבדיקה', '456', '333444'], pension: NO_FUND,
    },
  ]
  for (const [index, hire] of hires.entries()) {
    const context = await browser.newContext({ viewport: index ? { width: 390, height: 844 } : { width: 1280, height: 900 } })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`)
    await ready(respondent)
    const live = respondent.locator('.open-complete-form')
    await expect(live).toHaveAttribute('dir', 'rtl')
    // Search engines are asked to stay away from the hiring link.
    await expect(respondent.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    if (index) {
      // Nothing is kept in the browser: an unsent form is gone after a reload. Both fields are on the first page.
      await type(live, 'eon-first-name', 'טיוטה שלא נשלחה')
      await type(live, 'eon-last-name', 'שם שלא נשלח')
      await respondent.waitForTimeout(3_000)
      await respondent.reload()
      await ready(respondent)
      await expect(live.locator('[id="eon-first-name"]')).toHaveValue('', { timeout: 60_000 })
      await expect(live.locator('[id="eon-last-name"]')).toHaveValue('')
    } else {
      // The first page will not move on without its required answers, and asks nothing optional.
      await live.getByRole('button', { name: NEXT, exact: true }).click()
      for (const id of ['eon-first-name', 'eon-last-name', 'eon-mobile-phone', 'eon-role', 'eon-age']) {
        await expect(live.locator(`[id="${id}"]`), id).toHaveAttribute('aria-invalid', 'true', { timeout: 30_000 })
      }
      await expect(live.locator('[id="eon-email"]')).not.toHaveAttribute('aria-invalid', 'true')
    }
    await fillHire(respondent, live, hire)
    await expect(respondent.getByText(THANKS)).toBeVisible({ timeout: 60_000 })
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index) await test.info().attach('onboarding-phone-thanks.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    await respondent.goto(`${baseURL}/forms/${form.slug}`)
    await ready(respondent)
    for (const id of ['eon-first-name', 'eon-last-name', 'eon-role']) {
      await expect(live.locator(`[id="${id}"]`)).toHaveValue('')
    }
    await context.close()
  }

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  const byLastName = Object.fromEntries(records.data.map(record => [record.data['eon-last-name'], record.data]))
  expect(byLastName[hires[0].lastName]).toMatchObject({ 'eon-age': ADULT, 'eon-pension': HAS_FUND, 'eon-pension-fund': hires[0].fund })
  expect(byLastName[hires[1].lastName]).toMatchObject({ 'eon-age': MINOR, 'eon-pension': NO_FUND })
  expect(byLastName[hires[1].lastName]['eon-pension-fund'] || null).toBeNull()
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(inputIds.map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const hire of hires) {
    expect(csv).toContain(hire.lastName)
    expect(csv).toContain(hire.bank[2])
  }
  expect(csv.split(hires[0].fund!)).toHaveLength(2)
  await test.info().attach('onboarding-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${SLUG}`)).json()).structure).toEqual(original.structure)
})

test('a new owner who registers from the template page arrives holding the template', async ({ page }) => {
  await page.goto(`/templates/${SLUG}`)
  await ready(page)
  await page.getByRole('link', { name: he.templates_page.use_template, exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`onboarding-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מעסיקה חדשה')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  await page.waitForURL(new RegExp(`/forms/create\\?.*template=${SLUG}`), { timeout: 30_000 })
  await page.getByTestId('create-method-predefined').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 60_000 })
  await ready(page)
  const created = page.waitForResponse(result => result.url() === `${apiBase}/open/forms` && result.request().method() === 'POST')
  const saveKey = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta+s' : 'Control+s')
  await page.keyboard.press(saveKey)
  const saved = await created
  expect(saved.ok()).toBe(true)
  const { form } = await saved.json()
  owned.push({ id: form.id, slug: form.slug, token })
  expectSavedDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(SLUG)
})
