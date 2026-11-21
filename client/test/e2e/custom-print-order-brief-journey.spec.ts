import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'custom-print-order-brief-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  contact: 'cp-contact-name',
  business: 'cp-business',
  email: 'cp-email',
  phone: 'cp-phone',
  customerReference: 'cp-customer-reference',
  productType: 'cp-product-type',
  productDetails: 'cp-product-details',
  quantity: 'cp-quantity-total',
  sizes: 'cp-size-breakdown',
  colors: 'cp-color-breakdown',
  locations: 'cp-print-locations',
  printSize: 'cp-print-size',
  technique: 'cp-technique',
  artworkLink: 'cp-artwork-link',
  artworkFile: 'cp-artwork-file',
  artworkVersion: 'cp-artwork-version',
  artworkStatus: 'cp-artwork-status',
  rights: 'cp-rights-declaration',
  proof: 'cp-proof-required',
  deadline: 'cp-deadline',
  delivery: 'cp-delivery-method',
  approvalReference: 'cp-production-approval-reference',
  notes: 'cp-notes',
}
const requiredIds = [
  ids.contact, ids.email, ids.productType, ids.quantity, ids.sizes, ids.colors,
  ids.locations, ids.artworkVersion, ids.artworkStatus, ids.rights, ids.proof,
  ids.deadline, ids.delivery,
]
const optionalIds = [
  ids.business, ids.phone, ids.customerReference, ids.productDetails,
  ids.printSize, ids.technique, ids.artworkLink, ids.artworkFile,
  ids.approvalReference, ids.notes,
]
const artworkNew = 'עיצוב חדש, נשלח בפעם הראשונה'
const artworkRevised = 'גרסה מתוקנת שמחליפה גרסה קודמת'
const proofRequired = 'כן, נדרשת דוגמה או פרוסט לאישור לפני ייצור'
const owned: Array<{ id: number, token: string }> = []
test.setTimeout(240_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })

test.beforeEach(({ baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(apiBase).hostname)
})

test.afterEach(async ({ request }) => {
  for (const form of owned.splice(0)) {
    const response = await request.delete(`${apiBase}/open/forms/${form.id}`, {
      headers: { Authorization: `Bearer ${form.token}`, Accept: 'application/json' },
    })
    expect(response.ok()).toBe(true)
  }
})

async function ready(page: Page) {
  // The dev server compiles a route on first request, which the 5s default
  // expect timeout races; the page must still reach a fully hydrated state.
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 60_000 }).toBe(false)
  for (const name of ['דילוג על הסיור', 'הכרחיות בלבד']) {
    const button = page.getByRole('button', { name, exact: true })
    if (await button.isVisible()) await button.click()
  }
}

async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  await expect(async () => {
    if (dayShown.test(await trigger.innerText())) return
    if (await trigger.getAttribute('aria-expanded') !== 'true') {
      await trigger.scrollIntoViewIfNeeded()
      await trigger.click()
    }
    const popover = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`)
    await popover.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
      .filter({ hasText: new RegExp(`^${day}$`) }).first().click({ force: true })
    await expect(trigger).toContainText(dayShown, { timeout: 8_000 })
  }).toPass({ timeout: 45_000 })
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
}

async function choose(page: Page, id: string, value: string) {
  const field = page.locator(`[id="${id}"]`)
  // Radio-style fields render the options inline; dropdown fields put the id on
  // the trigger button and reveal role="option" items once opened.
  if (await field.getAttribute('role') === 'radiogroup') {
    await field.getByText(value, { exact: true }).first().click()
    return
  }
  await field.scrollIntoViewIfNeeded()
  await field.click()
  await page.getByRole('option', { name: value, exact: true }).first().click()
}

async function chooseMany(page: Page, id: string, values: string[]) {
  const field = page.locator(`[id="${id}"]`)
  await field.scrollIntoViewIfNeeded()
  await field.click()
  for (const value of values) {
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
  await page.keyboard.press('Escape')
}

type Brief = {
  contact: string, product: string, quantity: string, sizes: string, colors: string,
  locations: string[], artworkVersion: string, artworkStatus: string, proof: string,
  delivery: string, deadlineDay: number,
  business?: string, customerReference?: string, printSize?: string,
  technique?: string, artworkLink?: string, notes?: string,
}

async function fillBrief(page: Page, brief: Brief, email: string) {
  await ready(page)
  await page.locator(`input[id="${ids.contact}"]`).fill(brief.contact)
  if (brief.business) await page.locator(`input[id="${ids.business}"]`).fill(brief.business)
  await page.locator(`input[id="${ids.email}"]`).fill(email)
  if (brief.customerReference) await page.locator(`input[id="${ids.customerReference}"]`).fill(brief.customerReference)
  await choose(page, ids.productType, brief.product)
  await page.locator(`input[id="${ids.quantity}"]`).fill(brief.quantity)
  await page.locator(`input[id="${ids.sizes}"]`).fill(brief.sizes)
  await page.locator(`input[id="${ids.colors}"]`).fill(brief.colors)
  await chooseMany(page, ids.locations, brief.locations)
  if (brief.printSize) await page.locator(`input[id="${ids.printSize}"]`).fill(brief.printSize)
  if (brief.technique) await choose(page, ids.technique, brief.technique)
  if (brief.artworkLink) await page.locator(`input[id="${ids.artworkLink}"]`).fill(brief.artworkLink)
  await page.locator(`input[id="${ids.artworkVersion}"]`).fill(brief.artworkVersion)
  await choose(page, ids.artworkStatus, brief.artworkStatus)
  await page.locator(`input[type="checkbox"][id="${ids.rights}"]`).check()
  await choose(page, ids.proof, brief.proof)
  await pickDate(page, ids.deadline, brief.deadlineDay)
  await choose(page, ids.delivery, brief.delivery)
  if (brief.notes) await page.locator(`input[id="${ids.notes}"]`).fill(brief.notes)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(24)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(24)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives in these two fields: the exact artwork version and
  // whether it replaces something already proofed.
  expect(byId[ids.artworkVersion]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.artworkStatus].select.options.map(option => option.name)).toEqual([
    artworkNew, artworkRevised, 'חזרה על עיצוב שכבר יוצר, ללא שינוי',
  ])
  expect(byId[ids.proof].select.options.map(option => option.name)).toEqual([
    proofRequired, 'לא, אפשר לייצר לפי הקובץ כפי שנשלח', 'לפי המלצת בית הדפוס',
  ])
  expect(byId[ids.locations]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.artworkLink]).toMatchObject({ type: 'url', required: false })
  // The upload is genuinely optional, so the whole brief can be filed on a plan
  // that does not allow respondent uploads at all.
  expect(byId[ids.artworkFile]).toMatchObject({ type: 'files', required: false })
  expect(byId[ids.rights]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.approvalReference].required ?? false).toBe(false)
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a linked-artwork order and a revised version needing a new proof', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(13)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מספר או שם גרסת הקובץ הגרפי')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס הזמנת הדפסה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /אינה אישור פרוסט ואינה אישור ייצור/)

  await fillBrief(page, {
    contact: 'בדיקת תצוגה מקדימה', product: 'חולצת טי', quantity: '10',
    sizes: 'M-10', colors: 'שחור', locations: ['חזה שמאל'],
    artworkVersion: 'DEMO-V0', artworkStatus: artworkNew,
    proof: proofRequired, delivery: 'איסוף עצמי מבית הדפוס', deadlineDay: 15,
  }, 'preview@example.test')
  await page.getByRole('button', { name: 'שליחת בריף ההזמנה', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()
  await page.locator('.template-demo-success a').click()
  await expect(page).toHaveURL(new RegExp(`/register\\?.*template=${slug}`))
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await ready(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`))
  await expect(page.getByTestId('save-form-button')).toBeVisible()
  await ready(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  const valid = {
    [ids.contact]: 'בדיקת לקוח', [ids.email]: 'brief@example.test',
    [ids.productType]: 'חולצת טי', [ids.quantity]: 24, [ids.sizes]: 'S-6, M-10, L-8',
    [ids.colors]: 'שחור', [ids.locations]: ['חזה שמאל'],
    [ids.artworkVersion]: 'LOGO-V3', [ids.artworkStatus]: artworkNew,
    [ids.rights]: true, [ids.proof]: proofRequired,
    [ids.deadline]: '2026-09-20', [ids.delivery]: 'איסוף עצמי מבית הדפוס',
  }
  for (const [override, invalidId] of [
    // Without a version the shop cannot know which file to print, which is the
    // failure this template exists to prevent.
    [{ [ids.artworkVersion]: undefined }, ids.artworkVersion],
    [{ [ids.artworkStatus]: undefined }, ids.artworkStatus],
    // An unticked rights declaration must block the brief rather than pass as
    // an implied yes.
    [{ [ids.rights]: false }, ids.rights],
    [{ [ids.proof]: undefined }, ids.proof],
    [{ [ids.sizes]: undefined }, ids.sizes],
    [{ [ids.locations]: undefined }, ids.locations],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.artworkStatus]: 'cp-artwork-new' }, ids.artworkStatus],
    [{ [ids.locations]: ['cp-location-left-chest'] }, `${ids.locations}.0`],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    // A rejected member of a multi_select is reported per index ("<id>.0"), so
    // the key is compared literally rather than as a nested property path.
    const errors = Object.keys((await response.json()).errors)
    expect(errors).toContain(invalidId)
    for (const optional of optionalIds) expect(errors).not.toContain(optional)
  }

  // The ticket's two synthetic cases: a small order whose artwork arrives as a
  // link with no upload, and a revised version that has to be proofed again.
  const cases: Array<Brief & { viewport: { width: number, height: number }, keyboard: boolean }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      contact: 'בדיקת לקוח קפה', business: 'קפה שדרות, עסק בדיוני',
      customerReference: 'PO-DEMO-118', product: 'חולצת טי', quantity: '24',
      sizes: 'S-6, M-10, L-8', colors: 'שחור-24', locations: ['חזה שמאל'],
      printSize: '8x8 בחזה שמאל', technique: 'הדפסת רשת (סילק)',
      artworkLink: 'https://example.test/demo-artwork/logo-v3',
      artworkVersion: 'LOGO-V3', artworkStatus: artworkNew,
      proof: proofRequired, delivery: 'איסוף עצמי מבית הדפוס', deadlineDay: 20,
      notes: 'הקובץ נמסר בקישור בלבד, בלי העלאה',
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      contact: 'בדיקת לקוח קפה', business: 'קפה שדרות, עסק בדיוני',
      customerReference: 'PO-DEMO-119', product: 'חולצת טי', quantity: '24',
      sizes: 'S-6, M-10, L-8', colors: 'שחור-24', locations: ['חזה שמאל', 'גב'],
      printSize: '8x8 בחזה שמאל, 28x30 בגב', technique: 'הדפסת רשת (סילק)',
      artworkLink: 'https://example.test/demo-artwork/logo-v4',
      artworkVersion: 'LOGO-V4', artworkStatus: artworkRevised,
      proof: proofRequired, delivery: 'משלוח לכתובת שתימסר', deadlineDay: 24,
      notes: 'שינוי צבע בלוגו מול הגרסה הקודמת, נדרשת החלטת פרוסט חדשה',
    },
  ]
  for (const [index, brief] of cases.entries()) {
    const context = await browser.newContext({ viewport: brief.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.artworkVersion}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שליחת בריף ההזמנה', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.artworkVersion}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.sizes}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillBrief(respondent, brief, 'brief@example.test')
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'custom-print-mobile-rtl.png' : 'custom-print-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const submit = respondent.getByRole('button', { name: 'שליחת בריף ההזמנה', exact: true })
    if (brief.keyboard) {
      await submit.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await submit.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen has to deny the approval a customer would assume.
    await expect(respondent.getByText('אין אישור פרוסט', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אין שמירת מלאי ואין התחלת ייצור', { exact: false })).toBeVisible()
    await context.close()
  }

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  expect(new Set(records.data.map(record => record.id)).size).toBe(2)
  const rows = records.data.map(record => record.data)
  const first = rows.find(row => row[ids.customerReference] === 'PO-DEMO-118')
  const revised = rows.find(row => row[ids.customerReference] === 'PO-DEMO-119')

  // Case one: artwork by link, nothing uploaded, and the version is explicit.
  expect(first[ids.artworkVersion]).toBe('LOGO-V3')
  expect(first[ids.artworkStatus]).toBe(artworkNew)
  expect(first[ids.artworkLink]).toBe('https://example.test/demo-artwork/logo-v3')
  expect(first[ids.artworkFile] ?? null).toBeNull()
  expect(first[ids.sizes]).toBe('S-6, M-10, L-8')
  expect(first[ids.locations]).toEqual(['חזה שמאל'])

  // Case two: the same customer and the same garment, but a different artwork
  // version that is marked as replacing the earlier one - which is exactly what
  // makes a fresh proof decision necessary instead of reusing the old approval.
  expect(revised[ids.artworkVersion]).toBe('LOGO-V4')
  expect(revised[ids.artworkVersion]).not.toBe(first[ids.artworkVersion])
  expect(revised[ids.artworkStatus]).toBe(artworkRevised)
  expect(revised[ids.proof]).toBe(proofRequired)
  expect(revised[ids.locations]).toEqual(['חזה שמאל', 'גב'])
  expect(revised[ids.locations]).not.toEqual(first[ids.locations])
  expect(revised[ids.delivery]).not.toBe(first[ids.delivery])
  // Neither brief carries a production approval, because sending one is not an
  // approval and the form never fills that field on the customer's behalf.
  expect(first[ids.approvalReference] ?? null).toBeNull()
  expect(revised[ids.approvalReference] ?? null).toBeNull()
  expect(first[ids.rights]).toBeTruthy()
  expect(revised[ids.rights]).toBeTruthy()

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['PO-DEMO-118', 'PO-DEMO-119', 'LOGO-V3', 'LOGO-V4', 'S-6, M-10, L-8']) {
    expect(csv).toContain(text)
  }
  // Exactly one of the two is a revision, so a shop reading the export can tell
  // which job needs a new proof without opening either record.
  expect(csv.split(artworkRevised)).toHaveLength(2)
  await test.info().attach('custom-print-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the print brief intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`print-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת בעל בית דפוס')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  await expect(page).toHaveURL(new RegExp(`/welcome\\?.*template=${slug}`))
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible()
  await ready(page)
  const created = page.waitForResponse(result => result.url() === `${apiBase}/open/forms` && result.request().method() === 'POST')
  const saveKey = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta+s' : 'Control+s')
  await page.keyboard.press(saveKey)
  const saved = await created
  expect(saved.ok()).toBe(true)
  const { form } = await saved.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
