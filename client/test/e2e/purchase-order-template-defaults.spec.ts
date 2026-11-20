import { expect, test, type Page } from '@playwright/test'

// Requires the original public starter in a disposable Codex database.
const slug = 'purchase-order-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  number: 'da19a0a7-3199-4bff-9cbf-dff6b9ee6bd7',
  supplier: '5583a68d-abe9-47be-92cf-7fe5fbf03cc9',
  item: 'ad646a0a-1313-4199-97fa-1610692a4ef3',
  quantity: '5567485d-256f-4fe9-a2fa-fbd16f292a51',
  price: '8d76005d-1a95-4d75-af46-5eab8c92149d',
  total: '15ae9e73-9d76-45c2-8882-b018cae114cc',
  notes: 'b8ed24b3-c8f0-4dfc-80cf-24a81d01932e',
}
const owned: Array<{ id: number, token: string }> = []
test.setTimeout(180_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })

test.beforeEach(({ baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(apiBase).hostname)
})

test.afterEach(async ({ request }) => {
  for (const form of owned.splice(0)) {
    expect((await request.delete(`${apiBase}/open/forms/${form.id}`, {
      headers: { Authorization: `Bearer ${form.token}`, Accept: 'application/json' },
    })).ok()).toBe(true)
  }
})

async function hydrated(page: Page) {
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  )).toBe(false)
}

async function dismissOverlays(page: Page) {
  const tour = page.getByRole('button', { name: 'דילוג על הסיור', exact: true })
  if (await tour.isVisible()) await tour.click()
  const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await consent.isVisible()) await consent.click()
}

async function pickDate(page: Page, id: string) {
  const trigger = page.locator(`button[id="${id}"]`)
  await trigger.focus()
  await page.keyboard.press('Enter')
  await page.locator('.vc-day.in-month .vc-day-content').filter({ hasText: /^15$/ }).first().click()
  await page.keyboard.press('Escape')
  await expect(trigger).toContainText('15/')
}

const input = (page: Page, id: string) => page.locator(`input[id="${id}"], textarea[id="${id}"]`)

async function fillOrder(page: Page, index: number) {
  await hydrated(page)
  await input(page, ids.number).fill(`PO-DEMO-${101 + index}`)
  await pickDate(page, 'purchase-order-date')
  await input(page, 'purchase-order-buyer-company').fill(`רוכש בדיקה ${index + 1}`)
  await input(page, 'purchase-order-buyer-contact').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'purchase-order-buyer-email')).toBeFocused()
  await page.keyboard.type(`buyer-${index}@example.test`)
  await input(page, ids.supplier).fill(`ספק בדיקה ${index + 1}`)
  await input(page, 'purchase-order-supplier-email').fill(`supplier-${index}@example.test`)
  await input(page, ids.item).fill(index ? 'פריט הדגמה ללא עלות' : 'שירות תרגום פיקטיבי')
  await input(page, ids.quantity).fill(index ? '1' : '2.5')
  await input(page, 'purchase-order-unit').fill(index ? 'יחידות' : 'שעות')
  await input(page, ids.price).fill(index ? '0' : '100.5')
  await input(page, 'purchase-order-currency').fill(index ? 'USD' : 'ILS')
  await input(page, ids.total).fill(index ? '0' : '251.25')
  if (!index) {
    await input(page, ids.quantity).fill('3')
    await expect(input(page, ids.total)).toHaveValue('251.25')
    await input(page, ids.quantity).fill('2.5')
  }
  await input(page, 'purchase-order-total-basis').fill(index ? 'פריט הדגמה ללא תמורה' : 'הסכום בדוגמה ללא תוספות')
  await input(page, 'purchase-order-delivery-instructions').fill(index ? 'איסוף עצמי בתיאום' : 'קובץ באימייל')
  await input(page, 'purchase-order-payment-terms').fill(index ? 'ללא תשלום' : 'בהתאם להצעה הפיקטיבית Q-DEMO-12')
  if (index) {
    await input(page, 'purchase-order-buyer-contact').fill('אשת קשר רוכשת')
    await input(page, 'purchase-order-supplier-contact').fill('איש קשר ספק')
    await pickDate(page, 'purchase-order-delivery-date')
    await input(page, ids.notes).fill('הערה להזמנה שנייה בלבד')
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(21)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(21)
  expect(form.properties.filter(field => field.required)).toHaveLength(15)
  for (const id of Object.values(ids)) expect(form.properties.some(field => field.id === id)).toBe(true)
  for (const id of ['purchase-order-buyer-email', 'purchase-order-supplier-email']) {
    expect(form.properties.find(field => field.id === id)).toMatchObject({ type: 'email', required: true })
  }
  expect(form.properties.find(field => field.id === ids.quantity).min_value).toBe(0.001)
  for (const id of [ids.price, ids.total]) expect(form.properties.find(field => field.id === id).min_value).toBe(0)
  expect(form.properties.some(field => ['signature', 'files'].includes(field.type))).toBe(false)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
  expect(form.save_for_later).toBe(false)
}

test('preview to login, published supplier order, numeric edges and two separate RTL/mobile records with export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties).toHaveLength(8)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('הזמנת רכש לספק, לא בקשת הצעת מחיר')
  expect(html).toContain('application/ld+json')
  expect(html).toContain('href="/templates/types/purchase_order_forms"')
  expect(html).not.toContain('href="/templates/types/payment_forms"')
  for (const related of ['vendor-registration-form-template', 'product-inquiry-and-quote-request-form-template', 'price-quote-form-template']) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  expect(html).not.toContain('href="/templates/wire-transfer-request-form-template"')
  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס הזמנת רכש לספק/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /כמות כפול מחיר מחושבת לבד/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /טופס הזמנת רכש לספק/)
  await fillOrder(page, 0)
  await page.getByRole('button', { name: 'שמירת פרטי הזמנת הרכש', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()
  await page.locator('.template-demo-success a').click()
  await expect(page).toHaveURL(new RegExp(`/register\\?.*template=${slug}`))
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await dismissOverlays(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`))
  await expect(page.getByTestId('save-form-button')).toBeVisible()
  await dismissOverlays(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())
  await page.goto(`/templates/${slug}`)
  await expect(page.locator(`a[href*="/forms/create?"][href*="template=${slug}"]`).first()).toBeVisible()

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const respondent = await context.newPage()
  for (const index of [0, 1]) {
    if (index) await respondent.setViewportSize({ width: 390, height: 844 })
    await respondent.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    for (const id of [...Object.values(ids), 'purchase-order-buyer-email', 'purchase-order-currency']) {
      await expect(input(respondent, id)).toHaveValue('')
    }
    await fillOrder(respondent, index)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index) await test.info().attach('purchase-order-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: 'שמירת פרטי הזמנת הרכש', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    await expect(respondent.getByText('פרטי הזמנת הרכש נשמרו.', { exact: false })).toBeVisible()
    if (!index) {
      const validPayload = result.request().postDataJSON()
      for (const quantity of [0, -1]) {
        const invalid = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
          headers: { Accept: 'application/json' },
          data: { ...validPayload, [ids.quantity]: quantity, [ids.price]: -0.5, [ids.total]: -0.5 },
        })
        expect(invalid.status()).toBe(422)
        const errors = (await invalid.json()).errors
        for (const id of [ids.quantity, ids.price, ids.total]) expect(errors).toHaveProperty(id)
      }
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'purchase-order-buyer-email': 'not-an-email' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      for (const id of ['purchase-order-buyer-contact', 'purchase-order-supplier-contact', 'purchase-order-delivery-date', ids.notes]) {
        expect(errors).not.toHaveProperty(id)
      }
    }
  }
  await context.close()
  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  expect(new Set(records.data.map(record => record.id)).size).toBe(2)
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers,
    data: { format: 'csv', columns: Object.fromEntries(form.properties.filter(field => field.type !== 'nf-text').map(field => [field.id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  const first = csv.split('\n').find(row => row.includes('PO-DEMO-101'))!
  const second = csv.split('\n').find(row => row.includes('PO-DEMO-102'))!
  for (const value of ['רוכש בדיקה 1', 'supplier-0@example.test', '2.5', '100.5', '251.25', 'ILS', 'שעות', 'קובץ באימייל', 'Q-DEMO-12']) {
    expect(first).toContain(value)
    expect(second).not.toContain(value)
  }
  for (const value of ['רוכש בדיקה 2', 'supplier-1@example.test', 'USD', 'ללא תשלום', 'הערה להזמנה שנייה בלבד']) {
    expect(second).toContain(value)
    expect(first).not.toContain(value)
  }
  await test.info().attach('purchase-order-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('registration and welcome preserve the selected supplier order through first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`purchase-order-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('רוכש פיקטיבי חדש')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  await expect(page).toHaveURL(new RegExp(`/welcome\\?.*template=${slug}`))
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible()
  await dismissOverlays(page)
  const created = page.waitForResponse(result => result.url() === `${apiBase}/open/forms` && result.request().method() === 'POST')
  await page.keyboard.press(await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta+s' : 'Control+s'))
  const saved = await created
  expect(saved.ok()).toBe(true)
  const { form } = await saved.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
