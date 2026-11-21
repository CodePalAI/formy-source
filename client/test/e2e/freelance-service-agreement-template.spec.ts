import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'freelance-service-agreement-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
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
  ), { timeout: 60_000 }).toBe(false)
}

async function dismissOverlays(page: Page) {
  const tour = page.getByRole('button', { name: 'דילוג על הסיור', exact: true })
  if (await tour.isVisible()) await tour.click()
  const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await consent.isVisible()) await consent.click()
}

const input = (page: Page, id: string) => page.locator(`input[id="${id}"], textarea[id="${id}"]`)

async function pickDate(page: Page, id: string, day: string) {
  const trigger = page.locator(`button[id="${id}"]`)
  const cell = page.locator('.vc-day.in-month .vc-day-content').filter({ hasText: new RegExp(`^${day}$`) }).first()
  await expect(async () => {
    if (!await cell.isVisible()) await trigger.click()
    await expect(cell).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
  await cell.click()
  await page.keyboard.press('Escape')
  await expect(trigger).toContainText(`${day}/`)
}

async function choose(page: Page, name: string) {
  const option = page.getByRole('radio', { name, exact: true })
  await option.focus()
  await page.keyboard.press('Space')
  await expect(option).toHaveAttribute('aria-checked', 'true')
}

/** Two genuinely different engagements by the same fictional provider. */
const engagements = [
  {
    reference: 'DEMO-14 ליווי תוכן',
    client: 'לקוח בדיקה אלף',
    contact: 'איש קשר אלף',
    email: 'client-a@example.test',
    scope: 'ליווי תוכן חודשי: תכנון, כתיבה ועריכה של פרסומים.',
    deliverables: 'שמונה פרסומים בחודש בפורמט מסמך, עד שני סבבי תיקון לכל פרסום.',
    exclusions: 'עיצוב גרפי, קידום ממומן ותרגום אינם כלולים.',
    fee: '9000',
    feeModel: 'סכום קבוע לפרויקט',
    basis: 'לפני מע"מ',
    terms: 'שוטף + 30',
    change: 'בקשת שינוי נשלחת באימייל ומאושרת בכתב לפני ביצוע.',
    rights: 'הזכויות עוברות ללקוח לאחר תשלום מלא',
    confidentiality: 'סודיות הדדית',
    decision: 'מאשר את ההסכם כפי שנוסח',
    day: '15',
  },
  {
    reference: 'DEMO-27 עבודה לפי שעה',
    client: 'לקוח בדיקה בית',
    contact: 'איש קשר בית',
    email: 'client-b@example.test',
    scope: 'ייעוץ לפי שעה בנושא תהליכי עבודה, עד עשרים שעות בחודש.',
    deliverables: 'סיכום כתוב אחרי כל פגישה ומסמך המלצות בסיום.',
    exclusions: 'אין ליווי יישום ואין זמינות מחוץ לשעות העבודה.',
    fee: '0',
    feeModel: 'תעריף לשעה',
    basis: 'עוסק פטור - ללא מע"מ',
    terms: 'תשלום לפי אבני דרך',
    change: 'חריגה מתקרת השעות טעונה אישור מראש בכתב.',
    rights: 'טרם סוכם - יועבר לבדיקה משפטית',
    confidentiality: 'קיים הסכם סודיות נפרד',
    decision: 'מבקש שינויים לפני אישור',
    day: '20',
  },
]

async function fillAgreement(page: Page, index: number) {
  const data = engagements[index]
  await hydrated(page)
  await input(page, 'freelance-agreement-reference').fill(data.reference)
  await pickDate(page, 'freelance-agreement-date', data.day)
  await input(page, 'freelance-provider-name').fill('נותן שירות פיקטיבי')
  await input(page, 'freelance-provider-email').focus()
  await page.keyboard.type('provider@example.test')
  await input(page, 'freelance-client-name').fill(data.client)
  await input(page, 'freelance-client-contact-name').fill(data.contact)
  await input(page, 'freelance-client-email').fill(data.email)
  await input(page, 'freelance-services-scope').fill(data.scope)
  await input(page, 'freelance-deliverables').fill(data.deliverables)
  await input(page, 'freelance-exclusions').fill(data.exclusions)
  await pickDate(page, 'freelance-start-date', data.day)
  await choose(page, data.feeModel)
  await input(page, 'freelance-fee-amount').fill(data.fee)
  await choose(page, data.basis)
  await choose(page, data.terms)
  await input(page, 'freelance-change-process').fill(data.change)
  await choose(page, data.rights)
  await choose(page, data.confidentiality)
  await choose(page, data.decision)
  if (index) await input(page, 'freelance-client-comments').fill('סעיף הזכויות דורש שינוי לפני אישור.')
  const ack = page.locator('#freelance-client-review-ack')
  await ack.focus()
  await page.keyboard.press('Space')
  await expect(ack).toBeChecked()
}

function expectAgreementDefaults(form) {
  expect(form.properties).toHaveLength(30)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(30)
  expect(form.properties.every(field => field.id.startsWith('freelance-'))).toBe(true)
  expect(form.properties.filter(field => field.required)).toHaveLength(20)
  const byId = id => form.properties.find(field => field.id === id)
  for (const id of ['freelance-provider-email', 'freelance-client-email']) {
    expect(byId(id)).toMatchObject({ type: 'email', required: true })
  }
  expect(byId('freelance-fee-amount')).toMatchObject({ type: 'number', min_value: 0 })
  expect(byId('freelance-client-decision').select.options).toHaveLength(3)
  expect(byId('freelance-ip-arrangement').select.options).toHaveLength(4)
  // Ink is optional; the explicit written decision is what the template requires.
  expect(byId('freelance-client-signature')).toMatchObject({ type: 'signature', required: false })
  expect(byId('freelance-client-review-ack')).toMatchObject({ type: 'checkbox', required: true })
  expect(form.properties.some(field => field.type === 'files')).toBe(false)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the freelance agreement and records two separate engagements with RTL, mobile and export', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(30)
  expect(source.types).toEqual(['legal_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('הסכם עם עצמאי, לא חוזה העסקה')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('הסכם פרילנסר | תבנית הסכם התקשרות למתן שירותים - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('אינה ייעוץ משפטי')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(3)
  expect(html).toContain('href="/templates/types/legal_forms"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of ['price-quote-form-template', 'contract-proposal-submission-form-template', 'employment-agreement-form-template']) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/הסכם פרילנסר/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /הסכם פרילנסר/)
  await dismissOverlays(page)
  await expect(page.locator('#freelance-services-scope')).toBeVisible({ timeout: 60_000 })
  await input(page, 'freelance-provider-name').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'freelance-provider-business-id')).toBeFocused()
  await fillAgreement(page, 0)
  await page.getByRole('button', { name: 'שמירת ההסכם ושליחת ההחלטה', exact: true }).click()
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
  expectAgreementDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectAgreementDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  await page.goto(`/templates/${slug}`)
  await hydrated(page)
  await expect(page.locator(`a[href*="/forms/create?"][href*="template=${slug}"]`).first()).toBeVisible({ timeout: 30_000 })

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const client = await context.newPage()
  for (const index of [0, 1]) {
    if (index) await client.setViewportSize({ width: 390, height: 844 })
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    for (const id of ['freelance-agreement-reference', 'freelance-client-email', 'freelance-fee-amount']) {
      await expect(input(client, id)).toHaveValue('')
    }
    await fillAgreement(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index) {
      await test.info().attach('freelance-agreement-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שמירת ההסכם ושליחת ההחלטה', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    await expect(client.getByText('ההתקשרות נשמרה עם ההחלטה שנבחרה.', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // A negative agreed fee is rejected by the actual API, not just the UI.
      const negative = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'freelance-fee-amount': -1 },
      })
      expect(negative.status()).toBe(422)
      expect((await negative.json()).errors).toHaveProperty('freelance-fee-amount')
      // Zero is a legitimate agreed amount and must stay accepted. Give it its own
      // reference so it cannot be confused with the UI submission in the export.
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'freelance-agreement-reference': 'DEMO-00 בדיקת אפס', 'freelance-fee-amount': 0 },
      })).ok()).toBe(true)
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'freelance-client-email': 'not-an-email' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional fields, including the signature, must never be forced.
      for (const id of ['freelance-client-signature', 'freelance-signature-date', 'freelance-milestones', 'freelance-expenses', 'freelance-provider-phone', 'freelance-termination-notice']) {
        expect(errors).not.toHaveProperty(id)
      }
    }
  }
  await context.close()

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers,
    data: { format: 'csv', columns: Object.fromEntries(form.properties.filter(field => field.type !== 'nf-text').map(field => [field.id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  const rows = csv.split('\n')
  // Each reference must identify exactly one exported row, otherwise the
  // per-row assertions below could silently read a different submission.
  for (const reference of ['DEMO-14', 'DEMO-27', 'DEMO-00']) {
    expect(rows.filter(row => row.includes(reference))).toHaveLength(1)
  }
  const first = rows.find(row => row.includes('DEMO-14'))!
  const second = rows.find(row => row.includes('DEMO-27'))!
  const zero = rows.find(row => row.includes('DEMO-00'))!
  expect(zero).toContain('בדיקת אפס')
  for (const value of ['לקוח בדיקה אלף', 'client-a@example.test', '9000', 'מאשר את ההסכם כפי שנוסח']) {
    expect(first).toContain(value)
    expect(second).not.toContain(value)
  }
  for (const value of ['לקוח בדיקה בית', 'client-b@example.test', 'מבקש שינויים לפני אישור', 'סעיף הזכויות דורש שינוי לפני אישור.']) {
    expect(second).toContain(value)
    expect(first).not.toContain(value)
  }
  await test.info().attach('freelance-agreement-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration and welcome preserve the selected agreement through first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`freelance-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('פרילנסר פיקטיבי חדש')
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
  expectAgreementDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
